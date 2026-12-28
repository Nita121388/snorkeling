// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Button } from "@/app/element/button";
import { Input, InputGroup, InputRightElement } from "@/app/element/input";
import { AppSelect } from "@/app/element/select";
import { Modal } from "@/app/modals/modal";
import { atoms } from "@/app/store/global";
// R6 防御：agent emoji picker 的全屏 backdrop（z-index 10019）压过 .modal-wrapper(500)，
// 若它在上次会话里残留打开，Compose 弹窗整体点不动/聚焦不了。
import { closeAgentEmojiPicker } from "@/app/agent-persona/picker-host";
import { SessionTagChips } from "@/app/view/aisessions/session-tag-chips";
import {
    extractSessionTagsFromNote,
    removeSessionTagFromNote,
    stripSessionTagHashes,
} from "@/app/view/aisessions/session-tags";
import { formatSessionDateCompact, formatSessionRelativeTime } from "@/app/view/aisessions/utils";
import { fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clearEditorDraft, loadEditorDraft, saveEditorDraft } from "./commontext-editor-draft";
import { computeEditorMaxHeight, isCollapsedEditorOverflowing } from "./commontext-editor-size";
import { OpenCommonTextSearchEvent, type CommonTextSearchDetail } from "./commontext-events";
// 标签属性浮层：与 md 预览属性卡 / AISessions 属性面板共用的 Wolai 风格编辑器，
// 避免同一个标签交互在三个面各自漂移。
import { PropertyTagEditor, PropertyValuePopover } from "@/app/element/property-editor";
import { MarkdownReadonly } from "@/app/element/markdown-readonly";
import { i18n } from "@/i18n/config";
import { useTranslation } from "react-i18next";
import { commonTextFreshnessTier, formatCommonTextFreshnessCompact } from "./commontext-freshness";
import { CommonTextFreshnessSquare } from "./commontext-freshness-square";
import { copyCommonText } from "./commontext-insert";
import {
    DefaultCommonTextSortKey,
    approveCommonTextItem,
    caretContextSignature,
    commonTextItemMatchesCreator,
    commonTextItemMatchesDevice,
    deleteCommonTextItem,
    filterCommonTextItemsByTags,
    getCommonTextCreatorKind,
    getCommonTextDeviceSummaries,
    getCommonTextItems,
    getCommonTextItemsFromSettings,
    getCommonTextOriginDeviceId,
    getCommonTextOriginDeviceName,
    getCommonTextTagSummaries,
    getLiveCommonTextItems,
    isPendingCommonTextReview,
    normalizeCommonTextTags,
    recordCommonTextUse,
    rejectPendingCommonTextItem,
    searchCommonTextComposeItemsFromBase,
    sortCommonTextItemsBy,
    upsertCommonTextItem,
    type CommonTextCreatorFilter,
    type CommonTextItem,
    type CommonTextSortKey,
} from "./commontext-model";
import { PageIconSlot } from "./commontext-page-icon";
import {
    materializePastedImages,
    pickPastedImages,
    spliceTextAtRange,
    type PasteImageInsertResult,
} from "./commontext-paste-image";
import { CommontextSendButton } from "./commontext-send-button";
import { loadCommonTextSortKey, saveCommonTextSortKey } from "./commontext-sort-preference";
import { DefaultHubClient, type HubViewId } from "./hub/hub-model";
import { HubViewSwitcherBar, HubWorkspace } from "./hub/hub-views";

const LIST_LIMIT = 500;
const MAX_TAG_CHIPS = 16;
// 三维性能开关：窗口化 / 缓存与行 memo / 输入快照。默认开启，置 false 回到旧行为。
const COMMONTEXT_PERF_INPUT_ENABLED = true;
const COMMONTEXT_PERF_CACHE_ENABLED = true;
const COMMONTEXT_PERF_WINDOWING_ENABLED = true;
const ROW_HEIGHT = 52;
const ROW_TAGS_MAX = 3;
const OVERSCAN = 8;
const SEARCH_COMMIT_DEBOUNCE_MS = 80;
const EMPTY_ITEMS: CommonTextItem[] = [];

/** 创建者筛选三档：图标 + 计数，含义全走 title / aria-label（与排序控件同口径）。 */
const CommonTextCreatorFilters = [
    { key: "all", icon: "fa-solid fa-layer-group", labelKey: "commontext:meta.creatorAll" },
    { key: "human", icon: "fa-solid fa-user", labelKey: "commontext:meta.creatorHuman" },
    { key: "agent", icon: "fa-solid fa-robot", labelKey: "commontext:meta.creatorAgent" },
] as const satisfies { key: CommonTextCreatorFilter; icon: string; labelKey: string }[];

/** 排序控件：只用图标，含义全走 title / aria-label（不占左栏宽度）。 */
const CommonTextSortOptions = [
    { key: "lastused-desc", icon: "fa-clock-rotate-left", labelKey: "commontext:meta.sortLastUsed" },
    { key: "updated-desc", icon: "fa-pen", labelKey: "commontext:meta.sortUpdated" },
    { key: "created-desc", icon: "fa-calendar-plus", labelKey: "commontext:meta.sortCreated" },
    { key: "usage-desc", icon: "fa-fire", labelKey: "commontext:meta.sortUsage" },
    { key: "title-asc", icon: "fa-arrow-down-a-z", labelKey: "commontext:meta.sortTitle" },
] as const satisfies { key: CommonTextSortKey; icon: string; labelKey: string }[];

/**
 * 同步状态的唯一文案来源：列表圆点 tooltip 与详情页脚都读它。
 * pending 说的是「云端还没收到这一份内容」，不是「正在上传」——上传是整包同步，没有单条进度。
 */
function describeCommonTextSyncState(item: CommonTextItem): string {
    if (item.syncstate === "synced") {
        const rev = item.syncedrev != null && item.syncedrev > 0 ? ` · rev ${item.syncedrev}` : "";
        return `${i18n.t("commontext:compose.synced")}${rev}`;
    }
    return i18n.t("commontext:meta.pendingUpload");
}

/** 列表行标题右侧的小圆点：只在 pending 时出现，已同步不占布局。 */
function CommonTextSyncDot({ item }: { item: CommonTextItem }) {
    const pending = item.syncstate !== "synced";
    if (!pending) return null;
    return (
        <span
            data-commontext-sync-state={item.syncstate}
            title={describeCommonTextSyncState(item)}
            aria-label={describeCommonTextSyncState(item)}
            className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-warn"
        />
    );
}

/** 时间一律走会话列表同一套口径（formatSessionDateCompact），不另写一套格式化。 */
/** 徽标上的名字：agent 显示 agent 名，human 显示人名；都没名就退回类型名。 */
function describeCommonTextCreatorName(item: CommonTextItem): string {
    const name = item.createdby?.name?.trim();
    if (name != null && name !== "") return name;
    return getCommonTextCreatorKind(item) === "agent"
        ? i18n.t("commontext:meta.agentKind")
        : i18n.t("commontext:meta.humanKind");
}

/** 徽标的 tooltip：谁 + 哪台机器 + 什么时候建的。 */
function describeCommonTextSource(item: CommonTextItem, now = Date.now()): string {
    const kind = getCommonTextCreatorKind(item);
    const who = describeCommonTextCreatorName(item);
    const device = getCommonTextOriginDeviceName(item);
    const platform = item.origin?.platform?.trim();
    const deviceLabel = platform != null && platform !== "" ? `${device} · ${platform}` : device;
    const created = compactCommonTextTime(item.createdat, true, now);
    return i18n.t("commontext:meta.createdByOn", {
        who: kind === "agent" ? `${i18n.t("commontext:meta.agentPrefix")} ${who}` : who,
        device: deviceLabel,
        created: created ? ` · ${created}` : "",
    });
}

function compactCommonTextTime(timestamp: number | undefined, withTime = false, now = Date.now()): string {
    if (timestamp == null) return i18n.t("commontext:meta.never");
    return formatSessionDateCompact(timestamp, now, withTime) || i18n.t("commontext:meta.never");
}

/** 列表行与详情页脚的完整时间信息：不可图标化的语义全下沉到 tooltip。 */
function describeCommonTextTime(item: CommonTextItem, now = Date.now()): string {
    return [
        i18n.t("commontext:meta.timeCreated", { time: compactCommonTextTime(item.createdat, true, now) }),
        i18n.t("commontext:meta.timeUpdated", { time: compactCommonTextTime(item.updatedat, true, now) }),
        i18n.t("commontext:meta.timeLastUsed", { time: compactCommonTextTime(item.lastusedat, true, now) }),
        i18n.t("commontext:meta.usedTimes", { count: item.usagecount ?? 0 }),
    ].join("\n");
}

type CommonTextRowProps = {
    item: CommonTextItem;
    index: number;
    selected: boolean;
    nowMinute: number;
    language: string;
    onSelect: (item: CommonTextItem) => void;
    onApprove: (item: CommonTextItem) => void;
    onReject: (item: CommonTextItem) => void;
};

/**
 * 列表行。父层只传稳定回调与 item，行内自算 tooltip/预览，不随打字逐帧重跑。
 *
 * 2026-11-20（commontext-compose-polish R4）：行内悬浮「插入到聚焦目标」按钮已移除——
 * 用户扫行时机不稳定、hover 按钮又把右槽的「次数 + 更新时间」顶掉，误点率高于收益。
 * 插入动作只保留右侧详情栏的 Insert 按钮（有明确目标说明与 tooltip）。
 */
const CommonTextRow = memo(function CommonTextRowImpl({
    item,
    index,
    selected,
    nowMinute,
    language,
    onSelect,
    onApprove,
    onReject,
}: CommonTextRowProps) {
    const metaTooltip = useMemo(() => describeCommonTextTime(item, nowMinute), [item, nowMinute, language]);
    const sourceTooltip = useMemo(() => describeCommonTextSource(item, nowMinute), [item, nowMinute, language]);
    const preview = useMemo(() => makePreview(item.text), [item, language]);
    const creatorKind = getCommonTextCreatorKind(item);
    // 行内标签：最多 ROW_TAGS_MAX 颗 + `+N`。不换行、不换行成第三行——行高是虚拟化的单一常量。
    const rowTags = item.tags ?? [];
    const shownTags = rowTags.slice(0, ROW_TAGS_MAX);
    const hiddenTagCount = rowTags.length - shownTags.length;
    const pending = isPendingCommonTextReview(item);

    return (
        <div
            data-common-text-index={index}
            data-commontext-title={item.title}
            data-commontext-pending={pending ? "1" : undefined}
            style={{ height: ROW_HEIGHT }}
            className={
                "flex items-start gap-1.5 overflow-hidden border-l-2 px-3 py-2 cursor-pointer transition-colors " +
                // shrink-0 不能省：列表容器是 `flex flex-col` 滚动容器，而行自己是 flex 子项，
                // 又带 `overflow-hidden`（CSS 规定 overflow≠visible 时 min-height:auto 解析为 0）。
                // 少了它，N 行 52px 会被 flex 收缩按比例摊薄成十几像素一行，行内容被裁掉大半 ——
                // 真机表现为「列表字缩成一条细线、行叠在一起、底部凭空多出空白」。
                "shrink-0 " +
                (selected
                    ? "border-actionsoftborder bg-actionsoft"
                    : pending
                      ? "border-warn/50 bg-warn/5 hover:bg-hoverbg"
                      : "border-transparent hover:bg-hoverbg")
            }
            // hover 仅高亮行、不联动右侧详情：避免鼠标在列表里扫过时右侧
            // 详情随每一行跳变。这里绝不能 setState：每次 setState 触发整弹窗重渲染。
            onClick={() => onSelect(item)}
        >
            <div className="pt-0.5 w-4 shrink-0 text-secondary">
                {item.pinned ? (
                    <i
                        className="fa fa-solid fa-thumbtack text-[11px]"
                        title={i18n.t("commontext:compose.pinTitle")}
                        aria-label={i18n.t("commontext:compose.pinTitle")}
                    />
                ) : null}
            </div>
            {/* 行内两段：主区（标题 / 摘要+标签）与固定宽槽（次数 + 新鲜度）。 */}
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {/* line1：标题 + pending 圆点占左侧全部可用宽度，创建者徽章靠右。
                    徽章原来紧跟标题，位置随标题长度漂移，跳行扫「谁创建的」对不齐；
                    靠右后所有徽章右缘对齐，和右侧 meta 列成一条竖线。 */}
                <div className="flex min-w-0 items-center gap-1.5">
                    <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="min-w-0 truncate text-xs font-medium">{item.title}</span>
                        <CommonTextSyncDot item={item} />
                    </span>
                    {/* 人批闸门（INBOX #18）：待批准卡带明确标记 + 批准/拒绝两个动作。
                        只有这里（用户自己的渲染进程）能清 pendingreview，外部 agent 的
                        patch 面没有该字段。按钮 stopPropagation：不触发选中/进详情。 */}
                    {isPendingCommonTextReview(item) && (
                        <span className="flex shrink-0 items-center gap-1" data-commontext-pending-actions="">
                            <span
                                data-commontext-pending-badge=""
                                title={i18n.t("commontext:compose.pendingReviewTitle")}
                                className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-warn/40 bg-warn/10 px-1 py-px text-[9.5px] leading-none text-warn"
                            >
                                <i className="fa-solid fa-hourglass-half text-[8px]" />
                                <span className="truncate">{i18n.t("commontext:compose.pendingReview")}</span>
                            </span>
                            <button
                                type="button"
                                data-commontext-approve=""
                                title={i18n.t("commontext:compose.approvePending")}
                                aria-label={i18n.t("commontext:compose.approvePending")}
                                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-success/40 bg-success/10 text-success hover:bg-success/20"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onApprove(item);
                                }}
                            >
                                <i className="fa-solid fa-check text-[8px]" />
                            </button>
                            <button
                                type="button"
                                data-commontext-reject=""
                                title={i18n.t("commontext:compose.rejectPending")}
                                aria-label={i18n.t("commontext:compose.rejectPending")}
                                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-error/40 bg-error/10 text-error hover:bg-error/20"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onReject(item);
                                }}
                            >
                                <i className="fa-solid fa-xmark text-[8px]" />
                            </button>
                        </span>
                    )}
                    <span
                        data-commontext-creator-badge={creatorKind}
                        title={sourceTooltip}
                        className={
                            "ml-auto inline-flex max-w-[96px] shrink-0 items-center gap-1 rounded-sm border px-1 py-px text-[9.5px] leading-none " +
                            (creatorKind === "agent"
                                ? "border-sky-500/30 bg-sky-500/10 text-sky-300"
                                : "border-orange-400/30 bg-orange-400/10 text-orange-300")
                        }
                    >
                        <i
                            className={
                                creatorKind === "agent" ? "fa-solid fa-robot text-[8px]" : "fa-solid fa-user text-[8px]"
                            }
                        />
                        <span className="min-w-0 truncate">{describeCommonTextCreatorName(item)}</span>
                    </span>
                </div>
                {/* line2：摘要（吃掉剩下宽度）+ 行内标签同行。tags 用静态 span，不用 button：
                    disabled button 会把 click 吞掉，整行就点不中进详情。 */}
                <div className="flex min-w-0 items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[11px] leading-4 text-secondary">{preview}</span>
                    {shownTags.length > 0 && (
                        <span
                            className="flex min-w-0 max-w-[52%] shrink-0 items-center justify-end gap-1 overflow-hidden"
                            data-commontext-row-tags={rowTags.length}
                            title={i18n.t("commontext:meta.tagsList", { tags: rowTags.join(" · ") })}
                        >
                            {shownTags.map((tag) => (
                                <span
                                    key={tag}
                                    className="inline-flex h-4 max-w-[96px] shrink-0 items-center rounded border border-border bg-surface-soft px-1 text-[9.5px] leading-none text-secondary"
                                >
                                    <span className="truncate">{tag}</span>
                                </span>
                            ))}
                            {hiddenTagCount > 0 && (
                                <span className="shrink-0 text-[9.5px] leading-none text-muted">+{hiddenTagCount}</span>
                            )}
                        </span>
                    )}
                </div>
            </div>
            {/* 右侧固定宽槽：「次数 + 更新时间」列常显。
                R4 之后不再被 hover 插入按钮顶掉——行内不再提供插入动作。 */}
            <div
                className="relative shrink-0 self-center w-[58px] h-7 flex items-center justify-end"
                data-commontext-meta=""
            >
                <div
                    className="flex flex-col items-end gap-0.5 whitespace-nowrap text-[10px] leading-none tabular-nums text-secondary"
                    title={metaTooltip}
                >
                    <span
                        data-commontext-usage={item.usagecount ?? 0}
                        className={
                            "inline-flex items-center gap-1 " + ((item.usagecount ?? 0) === 0 ? "text-muted" : "")
                        }
                        title={i18n.t("commontext:compose.usedTimes", { count: item.usagecount ?? 0 })}
                    >
                        {item.usagecount ?? 0}
                    </span>
                    <span data-commontext-updated="" className="inline-flex items-center gap-1">
                        <CommonTextFreshnessSquare
                            tier={commonTextFreshnessTier(item)}
                            title={i18n.t("commontext:compose.updatedTitle", {
                                time: compactCommonTextTime(item.updatedat, true, nowMinute),
                            })}
                            ariaLabel={i18n.t("commontext:compose.updatedAria", {
                                time: formatSessionRelativeTime(item.updatedat, nowMinute),
                            })}
                        />
                        <span data-commontext-updated-rel="" aria-hidden="true">
                            {formatCommonTextFreshnessCompact(item.updatedat, nowMinute)}
                        </span>
                    </span>
                </div>
            </div>
        </div>
    );
});

type ComposeState = {
    open: boolean;
    editor: string;
    editorCaret: number;
    // 搜索快照：只有文本或 caret 所在行/词变化时才推进，避免每次光标移动重算全表。
    searchText: string;
    searchCaret: number;
    caretTokenRevision: string;
    editorFilterDismissed: boolean;
    manualQuery: string;
    selectedTags: string[];
    // 无标签筛选：与 selectedTags 互斥（开启时清空 tag 选择）。
    untaggedOnly: boolean;
    // 来源筛选（与 tag/查询正交叠加）：创建者类型 + 设备。
    creatorFilter: CommonTextCreatorFilter;
    deviceFilter: string;
    selectedIndex: number;
    // 详情区当前展示的 item id —— hover/键盘 ↑↓/单击 同步它，但不触发插入。
    // 与 selectedIndex 解耦：selectedIndex 仍服务于列表行高亮与键盘导航边界，
    // detailId 才是右侧详情区渲染的真源。
    detailId: string | null;
    // 详情区就地编辑态：editing 进入时由 detail item 拷贝而来，Cancel 丢弃、Save upsert。
    // detailEmoji 是页面 icon（Notion 式页面头），空串表示未设置。
    detailEmoji: string;
    detailTitle: string;
    detailText: string;
    detailDirty: boolean;
    insertedIds: string[];
    // 浏览态列表排序键（localStorage 持久化）。搜索态下由相关度接管，这里只当并列 tie-break。
    sortKey: CommonTextSortKey;
    status: string;
    statusKind: "info" | "ok" | "err";
};

// 进程内草稿已不再需要：editor 文本落 localStorage 持久草稿（跨重启不丢），见
// commontext-editor-draft.ts。带 detail.query 的外部触发（如选区 overlay 复制场景）不读草稿，
// 避免与外部文本冲突。

// 弹窗尺寸偏好持久化：用户拖动右下角 resize 手柄后无感记入 localStorage，下次打开沿用。
// 无设置 UI、无 schema 文件；存储失败（隐私模式等）静默 fallback 到默认尺寸。
const ComposeModalSizeKey = "commontext:composeModalSize";
const ComposeModalDefaultW = "min(85vw, 900px)";
const ComposeModalDefaultH = "min(78vh, 620px)";
const ComposeModalMinW = 500;
const ComposeModalMinH = 350;
// 收起态单行高度（= h-9 = leading-5 20px + p-2×2 16px）：拖高过（resize-y 会在元素上留下浏览器
// 写入的 inline height）的 editor 收起时必须显式盖掉，否则 inline 高度压过 h-9、收不回一行。
const EDITOR_COLLAPSED_HEIGHT_PX = 36;
// Editor 展开/收起时的高度过渡时长（ms）：由 commontext-compose-modal.tsx 的
// setEditorExpandedAnimated 用 WAAPI 一次性播（不靠 CSS transition）。
const EDITOR_ANIM_MS = 240;
// Editor 持久草稿防抖窗口：与详情区自动保存（800ms）同节奏。
const EDITOR_DRAFT_DEBOUNCE_MS = 800;

type ComposeModalSize = { w: string; h: string };

function loadComposeModalSize(): ComposeModalSize | null {
    try {
        const raw = localStorage.getItem(ComposeModalSizeKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<ComposeModalSize>;
        if (typeof parsed.w !== "string" || typeof parsed.h !== "string") return null;
        if (parsed.w.trim() === "" || parsed.h.trim() === "") return null;
        return { w: parsed.w, h: parsed.h };
    } catch {
        return null;
    }
}

function saveComposeModalSize(size: ComposeModalSize): void {
    try {
        localStorage.setItem(ComposeModalSizeKey, JSON.stringify(size));
    } catch {
        // 隐私模式 / 配额满：静默忽略，下次仍可临时 resize 当次会话内有效。
    }
}

const initialOpenState = (manualQuery = ""): ComposeState => ({
    open: true,
    editor: "",
    editorCaret: 0,
    searchText: "",
    searchCaret: 0,
    caretTokenRevision: "",
    editorFilterDismissed: false,
    manualQuery,
    selectedTags: [],
    untaggedOnly: false,
    creatorFilter: "all",
    deviceFilter: "any",
    selectedIndex: 0,
    detailId: null,
    detailEmoji: "",
    detailTitle: "",
    detailText: "",
    detailDirty: false,
    insertedIds: [],
    sortKey: DefaultCommonTextSortKey,
    status: "",
    statusKind: "info",
});

const restoreOpenState = (): ComposeState => {
    // 持久草稿（localStorage）：同进程重开与跨重启统一走这一条路径。
    const draft = loadEditorDraft();
    if (draft == null) return initialOpenState();
    return {
        ...initialOpenState(),
        editor: draft.text,
        // caret 落盘时可能因外部编辑器变更越界，clamp 回文本长度。
        editorCaret: Math.min(draft.caret, draft.text.length),
        searchText: draft.text,
        searchCaret: Math.min(draft.caret, draft.text.length),
        caretTokenRevision: caretContextSignature(draft.text, Math.min(draft.caret, draft.text.length)),
        insertedIds: draft.insertedIds,
    };
};

function computeFilteredItems(
    state: ComposeState,
    baseItems: CommonTextItem[],
    searchText: string,
    searchCaret: number
): CommonTextItem[] {
    if (!state.open) return EMPTY_ITEMS;
    return searchCommonTextComposeItemsFromBase(
        baseItems,
        state.editorFilterDismissed ? "" : searchText,
        state.manualQuery,
        {
            limit: LIST_LIMIT,
            caret: searchCaret,
            insertedIds: state.insertedIds,
        }
    );
}

const CommonTextComposeModal = memo(() => {
    const { t } = useTranslation("commontext");
    const [state, setState] = useState<ComposeState>(() => ({ ...initialOpenState(), open: false }));
    const [activeHubView, setActiveHubView] = useState<HubViewId>("text");
    const [hubPendingCount, setHubPendingCount] = useState(0);
    const [hubDynamicViews, setHubDynamicViews] = useState<HubLayoutViewSpec[]>([]);
    // 最新 state 镜像：卸载清理闭包里拿不到最新 state，草稿兜底落盘用它。
    const stateRef = useRef(state);
    stateRef.current = state;
    // 待提交的搜索快照与提交定时器：Enter / 行内插入前会先 flush，不允许拿旧列表。
    const pendingSearchRef = useRef({ text: "", caret: 0, revision: "" });
    const searchCommitTimerRef = useRef<number>(null);
    // editor 默认收缩为单行高度（与 Title/Action 控件视觉对齐），聚焦时再撑开到多行，
    // 避免每次打开弹窗都被一个 120px 的 textarea 撑高、抢走主视觉。
    // "草稿含换行"会作为初始展开判定，防止多行草稿被压缩成单行截断。
    const [editorExpanded, setEditorExpanded] = useState(false);
    // 手动收起态：置位后 onFocus 不再自动展开（否则收起按钮一点就"失效"）。
    // 这是多行草稿唯一的收窄通道——失焦折叠判定见 valueHasNewline 会一直保持展开。
    const [editorManuallyCollapsed, setEditorManuallyCollapsed] = useState(false);
    // 收起态单行溢出提示（INBOX 2026-12-15 #32）：收起态是 overflow-hidden 单行，
    // 长文本被静默裁切毫无提示——量一下 scrollWidth > clientWidth，给右侧渐隐。
    const [editorCollapsedOverflow, setEditorCollapsedOverflow] = useState(false);
    // 详情属性网格默认折叠成一行 icon 摘要，chevron 展开完整网格；每次打开弹窗重置。
    const [propertiesExpanded, setPropertiesExpanded] = useState(false);
    // Tags 属性行的浮层编辑态：锚定值单元格，PropertyValuePopover portal 到 body。
    const [tagsEditing, setTagsEditing] = useState(false);
    // 详情正文默认编辑态（既有测试/快捷输入零退化）；右上角轻量切换可只读预览 Markdown。
    const [detailPreviewMode, setDetailPreviewMode] = useState<"edit" | "preview">("edit");
    const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
        try {
            const raw = Number(globalThis.localStorage?.getItem("snorkeling:commontext:sidebar-width"));
            if (Number.isFinite(raw) && raw >= 240 && raw <= 620) {
                return Math.round(raw);
            }
        } catch {
            // ignore storage errors
        }
        return 340;
    });
    const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
        try {
            return globalThis.localStorage?.getItem("snorkeling:commontext:sidebar-collapsed") === "1";
        } catch {
            return false;
        }
    });
    const masterDetailRef = useRef<HTMLDivElement>(null);
    const updateSidebarWidth = useCallback((next: number) => {
        const clamped = Math.max(240, Math.min(620, Math.round(next)));
        setSidebarWidth(clamped);
        try {
            globalThis.localStorage?.setItem("snorkeling:commontext:sidebar-width", String(clamped));
        } catch {
            // ignore storage errors
        }
    }, []);
    const toggleSidebarCollapsed = useCallback((next: boolean) => {
        setSidebarCollapsed(next);
        try {
            globalThis.localStorage?.setItem("snorkeling:commontext:sidebar-collapsed", next ? "1" : "0");
        } catch {
            // ignore storage errors
        }
    }, []);
    const handleSidebarResizeStart = useCallback(
        (event: React.MouseEvent<HTMLDivElement>) => {
            event.preventDefault();
            const startX = event.clientX;
            const startWidth = sidebarWidth;
            const onMove = (mv: MouseEvent) => {
                updateSidebarWidth(startWidth + (mv.clientX - startX));
            };
            const onUp = () => {
                window.removeEventListener("mousemove", onMove);
                window.removeEventListener("mouseup", onUp);
            };
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
        },
        [sidebarWidth, updateSidebarWidth]
    );
    const tagsValueRef = useRef<HTMLDivElement>(null);
    // 详情区最后聚焦的可编辑控件：弹窗内点死区（页脚/属性行空白/外边距）会把焦点掉到 body，
    // 由 onBlurCapture 回收到这里（任务 11-23-commontext-modal-focus，AC3）。
    const lastEditableRef = useRef<HTMLElement>(null);
    // 详情区合成期标记：合成中不重置 detailTitle/detailText（重置 = 拼音被打断 + 光标丢）。
    // 合成结束后靠 detailCompositionTick 触发联动 effect 再校正一次。
    const detailComposingRef = useRef(false);
    const detailCompositionEndRafRef = useRef<number>(null);
    const [detailCompositionTick, setDetailCompositionTick] = useState(0);
    const settings = useAtomValue(atoms.settingsAtom);
    const editorRef = useRef<HTMLTextAreaElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const listScrollRef = useRef<HTMLDivElement>(null);
    // 详情区 textarea 聚焦目标：新建条目落库后聚焦这里，承接后续原地编辑。
    const detailTextRef = useRef<HTMLTextAreaElement>(null);
    const modalRef = useRef<HTMLDivElement>(null);
    // 当前生效的尺寸样式；打开弹窗时由 loadComposeModalSize() 初始化，resize 时实时更新。
    // useState 而非纯 ref：尺寸变化要触发 modal 节点 style 重渲染，光改 ref 不够。
    const [modalSize, setModalSize] = useState<ComposeModalSize>(
        () => loadComposeModalSize() ?? { w: ComposeModalDefaultW, h: ComposeModalDefaultH }
    );
    // 列表窗口：只随滚动/筛选变化，不随打字逐帧变化。
    const [listScrollTop, setListScrollTop] = useState(0);
    const [listViewportHeight, setListViewportHeight] = useState(0);
    // 行内相对时间只按分钟刷新，不随每次输入重算。
    const [nowMinute, setNowMinute] = useState(() => Date.now());
    // 展开态 Editor 上限随弹窗高度缩放：modalSize.h 在用户拖拽时被 ResizeObserver 写成真实 px；
    // 首次打开存的可能是 "min(78vh, 620px)" 兜底字符串，parseFloat 拿不到就回退 modalRef 实测高度。
    // ponytail: 回退常量 620 只在首帧生效，RO 首 tick 后 modalSize.h 即变真实像素，无需额外监听。
    const editorMaxHeight = useMemo(() => {
        const parsed = parseFloat(modalSize.h);
        const modalH = Number.isFinite(parsed) && parsed > 0 ? parsed : (modalRef.current?.offsetHeight ?? 620);
        return computeEditorMaxHeight(modalH, window.innerHeight);
    }, [modalSize.h]);
    const isComposingRef = useRef(false);
    const compositionEndTimerRef = useRef<number>(null);
    // editor blur 后延时折叠的 timer：onFocus 时取消，给用户从 editor 移动到
    // Send/Copy 等按钮留出 600ms 落点窗口，避免按钮还没点 editor 已塌回单行。
    const editorCollapseTimerRef = useRef<number>(null);
    // 详情区自动保存防抖 timer：detailTitle/detailText 变化触发，800ms 后落盘。
    // 切项/关闭/卸载前会被强制 flush（auto-save 兜底），timer 清理在 effect cleanup 里同步处理。
    const detailSaveTimerRef = useRef<number>(null);
    // "Saved" 文字淡回 idle 的延时 timer——避免停留在 footer 右下角，但又给用户一个落盘确认。
    const detailSaveFadeRef = useRef<number>(null);
    const DETAIL_SAVE_DEBOUNCE_MS = 800;
    // 自动保存状态：与 state.status（Send/Copy/Delete 瞬时反馈）分开，贴在 footer 右下角。
    const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "err">("idle");
    const saveStatusMsgRef = useRef<string>("");
    // 持久草稿（localStorage）：落盘指示与防抖计时。
    const [draftStatus, setDraftStatus] = useState<"idle" | "saved">("idle");
    const editorDraftTimerRef = useRef<number>(null);
    const draftStatusFadeRef = useRef<number>(null);
    // 已落盘的草稿文本基线：打开/还原时对齐它，只有「本次会话里用户改过文本」才写回，
    // 避免外部 query 打开（editor 空、不动）时误清持久草稿。
    const lastDraftTextRef = useRef<string>("");
    // unmount/closing guard——组件关闭或同步 flush 中途被卸载时置 true，
    // 之后所有 await 之 setState 都跳过，避免"setState on unmounted component"触发 React 19 卸载期 throw 白屏。
    const unmountedRef = useRef(false);

    // 墓碑（已删除、等同步上传的条目）不进列表/标签统计：它们在库里存在只是为了把删除推出去。
    // 关闭态不构造派生数据：settings 更新只会在下次打开时重算一次。
    const allItems = useMemo(
        () => (state.open ? getLiveCommonTextItems(getCommonTextItemsFromSettings(settings)) : EMPTY_ITEMS),
        [settings, state.open]
    );
    const tagSummaries = useMemo(() => getCommonTextTagSummaries(allItems).slice(0, MAX_TAG_CHIPS), [allItems]);
    // 无标签条目数：驱动 untagged chip 的计数展示，与筛选走同一 normalize 口径。
    const untaggedCount = useMemo(
        () => filterCommonTextItemsByTags(allItems, [], { untagged: true }).length,
        [allItems]
    );
    // editor 当前正文里嵌入的 #tag：在 Send 右侧渲染成可删 chip，点 × 把字面从 editor 抹掉，
    // 这样剩余正文 send/copy 出去时不带走 #tag。
    const editorTags = useMemo(() => extractSessionTagsFromNote(state.editor).tags, [state.editor]);

    // 计数与设备清单按「当前 tag/查询过滤后的集合」统计，与列表实际可见范围一致：
    // 若按全量统计，chip 上的数字会与点下去后的行数不符。
    const sourceScopeItems = useMemo(
        () => filterCommonTextItemsByTags(allItems, state.selectedTags, { untagged: state.untaggedOnly }),
        [allItems, state.selectedTags, state.untaggedOnly]
    );
    const creatorCounts = useMemo(() => {
        let human = 0;
        let agent = 0;
        for (const item of sourceScopeItems) {
            if (getCommonTextCreatorKind(item) === "agent") agent++;
            else human++;
        }
        return { all: sourceScopeItems.length, human, agent } as Record<CommonTextCreatorFilter, number>;
    }, [sourceScopeItems]);
    const deviceSummaries = useMemo(() => getCommonTextDeviceSummaries(sourceScopeItems), [sourceScopeItems]);

    // baseItems 只依赖配置与筛选，不依赖输入。打字时复用，不再重做 filter + sort。
    const baseItems = useMemo(() => {
        if (!state.open) return EMPTY_ITEMS;
        const sourceFiltered = allItems.filter(
            (item) =>
                commonTextItemMatchesCreator(item, state.creatorFilter) &&
                commonTextItemMatchesDevice(item, state.deviceFilter)
        );
        return sortCommonTextItemsBy(
            filterCommonTextItemsByTags(sourceFiltered, state.selectedTags, { untagged: state.untaggedOnly }),
            state.sortKey
        );
    }, [
        allItems,
        state.creatorFilter,
        state.deviceFilter,
        state.open,
        state.selectedTags,
        state.sortKey,
        state.untaggedOnly,
    ]);

    const filteredItems = useMemo(
        () => computeFilteredItems(state, baseItems, state.searchText, state.searchCaret),
        [
            baseItems,
            state.editorFilterDismissed,
            state.insertedIds,
            state.manualQuery,
            state.open,
            state.searchCaret,
            state.searchText,
            state.caretTokenRevision,
        ]
    );
    const baseItemsRef = useRef(baseItems);
    baseItemsRef.current = baseItems;

    const listWindow = useMemo(() => {
        if (!COMMONTEXT_PERF_WINDOWING_ENABLED) {
            return { start: 0, end: filteredItems.length };
        }
        const visibleCount = Math.max(1, Math.ceil((listViewportHeight || 600) / ROW_HEIGHT));
        const maxStart = Math.max(0, filteredItems.length - visibleCount);
        const start = Math.max(0, Math.min(maxStart, Math.floor(listScrollTop / ROW_HEIGHT) - OVERSCAN));
        const end = Math.min(filteredItems.length, start + visibleCount + OVERSCAN * 2);
        return { start, end };
    }, [filteredItems.length, listScrollTop, listViewportHeight]);

    const commitPendingSearch = useCallback(() => {
        const pending = pendingSearchRef.current;
        const current = stateRef.current;
        if (
            pending.text === current.searchText &&
            pending.caret === current.searchCaret &&
            pending.revision === current.caretTokenRevision
        ) {
            return;
        }
        setState((cur) => ({
            ...cur,
            searchText: pending.text,
            searchCaret: pending.caret,
            caretTokenRevision: pending.revision,
        }));
    }, []);

    const queueSearchCommit = useCallback(
        (text: string, caret: number, immediate = false) => {
            pendingSearchRef.current = { text, caret, revision: caretContextSignature(text, caret) };
            if (searchCommitTimerRef.current != null) {
                window.clearTimeout(searchCommitTimerRef.current);
            }
            searchCommitTimerRef.current = window.setTimeout(
                () => {
                    searchCommitTimerRef.current = null;
                    commitPendingSearch();
                },
                immediate ? 0 : SEARCH_COMMIT_DEBOUNCE_MS
            );
        },
        [commitPendingSearch]
    );

    const flushSearch = useCallback(() => {
        if (searchCommitTimerRef.current != null) {
            window.clearTimeout(searchCommitTimerRef.current);
            searchCommitTimerRef.current = null;
        }
        commitPendingSearch();
        const pending = pendingSearchRef.current;
        return computeFilteredItems(stateRef.current, baseItemsRef.current, pending.text, pending.caret);
    }, [commitPendingSearch]);
    const flushSearchRef = useRef(flushSearch);
    flushSearchRef.current = flushSearch;
    // 空结果文案按起因分流：查询无命中 vs 筛选把结果清空，两种情况用户要做的事不一样。
    const sourceFilterActive = state.creatorFilter !== "all" || state.deviceFilter !== "any";
    // 筛选条是否有任一条件生效：标签与无标签也计入（否则空态会说成「没匹配」）。
    const filterBarDirty = sourceFilterActive || state.selectedTags.length > 0 || state.untaggedOnly;
    // 一次清空筛选条的四个维度；不动搜索框/编辑器过滤（那两个是用户主动输入的内容）。
    const clearAllFilters = () =>
        setState((cur) => ({
            ...cur,
            creatorFilter: "all",
            deviceFilter: "any",
            selectedTags: [],
            untaggedOnly: false,
            selectedIndex: 0,
        }));
    const emptyListMessage =
        allItems.length === 0
            ? i18n.t("commontext:list.emptyNoItems")
            : filteredItems.length === 0 && filterBarDirty
              ? i18n.t("commontext:list.emptyFilter")
              : i18n.t("commontext:list.emptySearch");
    const editorFilterActive =
        !state.editorFilterDismissed && state.manualQuery.trim() === "" && state.editor.trim() !== "";
    // 相关度接管列表次序的两种情形：搜索框有字（手动搜索），或编辑器过滤生效。
    // 此时排序控件点了也没效果，所以禁用并点亮相关度图标，不留假控件。
    const relevanceActive = state.manualQuery.trim() !== "" || editorFilterActive;

    // 详情区当前展示/编辑的 item。以 detailId 为准；若 detailId 为 null 或已不在
    // 当前筛选结果里（被 tag 过滤掉等），回退到 selectedIndex 指向的行 —— 这样
    // 键盘 ↑↓ / hover 不丢详情。
    const detailItem = useMemo(() => {
        if (!state.open) return null;
        if (state.detailId != null) {
            const byId = filteredItems.find((it) => it.id === state.detailId);
            if (byId != null) return byId;
        }
        if (filteredItems.length === 0) return null;
        const idx = Math.min(state.selectedIndex, filteredItems.length - 1);
        return filteredItems[idx] ?? null;
    }, [filteredItems, state.detailId, state.selectedIndex, state.open]);

    // 详情区 tags 是结构化唯一权威（item.tags，读路径已含历史字面迁移合并）；不再从正文抽取。
    // 正文编辑不动 tags，tags 增删也不改正文——内容与标签分离。
    const detailTags = useMemo(() => detailItem?.tags ?? [], [detailItem]);

    // Notion 式属性网格：来源信息是只读的（由写入侧决定），所以这里全部是派生值。
    // 值里的次要文本用独立 span，不嵌套 grid 项——嵌套会继承行样式把行高压乱。
    const detailProperties = useMemo(() => {
        const item = detailItem;
        if (item == null) return [] as { label: string; value: React.ReactNode }[];
        const kind = getCommonTextCreatorKind(item);
        const device = getCommonTextOriginDeviceName(item);
        const platform = item.origin?.platform?.trim();
        const deviceId = getCommonTextOriginDeviceId(item);
        return [
            {
                label: i18n.t("commontext:meta.createdBy"),
                value: (
                    <span className="inline-flex items-center gap-1">
                        <i
                            className={
                                kind === "agent"
                                    ? "fa-solid fa-robot text-[9px] text-sky-300"
                                    : "fa-solid fa-user text-[9px] text-orange-300"
                            }
                        />
                        <span>{describeCommonTextCreatorName(item)}</span>
                        <span className="text-muted">· {kind}</span>
                    </span>
                ),
            },
            {
                label: i18n.t("commontext:meta.computer"),
                value: (
                    // gap-1 的间距会被 truncate 吃掉（flex 子项收缩到 0 宽时中间空隙不可见），
                    // 所以分隔符显式带空格，不依赖弹性间距。
                    <span className="inline-flex min-w-0 items-center">
                        <span className="truncate">{device}</span>
                        {platform != null && platform !== "" && (
                            <span className="shrink-0 text-muted">&nbsp;{platform}</span>
                        )}
                        <span className="shrink-0 truncate font-mono text-[10px] text-muted">&nbsp;· {deviceId}</span>
                    </span>
                ),
            },
            {
                label: i18n.t("commontext:meta.created"),
                value: <span>{compactCommonTextTime(item.createdat, true)}</span>,
            },
            {
                label: i18n.t("commontext:meta.updated"),
                value: <span>{formatSessionRelativeTime(item.updatedat)}</span>,
            },
            {
                label: i18n.t("commontext:meta.used"),
                value: (
                    <span>
                        {i18n.t("commontext:meta.usedCount", { count: item.usagecount ?? 0 })}
                        {item.lastusedat != null && item.lastusedat > 0 && (
                            <span className="text-muted">
                                {" "}
                                · {i18n.t("commontext:meta.lastUsed")} {formatSessionRelativeTime(item.lastusedat)}
                            </span>
                        )}
                    </span>
                ),
            },
        ];
    }, [detailItem]);

    // 折叠态属性摘要：icon + 短值，完整语义走 tooltip。与展开网格同源（同一批派生字段），
    // 不再重复算一遍 device/platform。
    const detailPropertySummary = useMemo(() => {
        const item = detailItem;
        if (item == null)
            return [] as { key: string; icon: string; iconClass: string; text: React.ReactNode; title: string }[];
        const kind = getCommonTextCreatorKind(item);
        const device = getCommonTextOriginDeviceName(item);
        const deviceId = getCommonTextOriginDeviceId(item);
        return [
            {
                key: "tags",
                icon: "fa-hashtag",
                iconClass: "text-muted",
                // 折叠态有标签时渲染层接管（与展开态同一个 chip 组件），空态给 0 占位。
                text: detailTags.length === 0 ? "0" : "",
                title:
                    detailTags.length === 0
                        ? i18n.t("commontext:meta.noTags")
                        : i18n.t("commontext:meta.tagsList", {
                              tags: detailTags.map((t) => "#" + t).join(" "),
                          }),
            },
            {
                key: "creator",
                icon: kind === "agent" ? "fa-robot" : "fa-user",
                iconClass: kind === "agent" ? "text-sky-300" : "text-orange-300",
                text: describeCommonTextCreatorName(item),
                title: describeCommonTextSource(item),
            },
            {
                key: "computer",
                icon: "fa-computer",
                iconClass: "text-muted",
                text: device,
                title: `${device} · ${deviceId}`,
            },
            {
                key: "updated",
                icon: "fa-pen",
                iconClass: "text-muted",
                text: formatSessionRelativeTime(item.updatedat),
                title: i18n.t("commontext:meta.timeUpdated", {
                    time: compactCommonTextTime(item.updatedat, true),
                }),
            },
            {
                key: "used",
                icon: "fa-repeat",
                iconClass: "text-muted",
                text: String(item.usagecount ?? 0),
                title: i18n.t("commontext:meta.usedTimes", { count: item.usagecount ?? 0 }),
            },
        ];
    }, [detailItem, detailTags]);

    // 详情区一旦选中某 item 即永远编辑态（点选即编辑），不存在只读中间态。
    // detailDirty 仅用来提示"有未保存改动"，控制 footer 上 Save 行为是否禁言。

    // Compose Modal open/close wiring.
    useEffect(() => {
        const handleOpen = (event: Event) => {
            const detail = (event as CustomEvent<CommonTextSearchDetail>).detail ?? {};
            const hasExternalQuery = (detail.query ?? "").trim() !== "";
            const manualQuery = detail.query ?? "";
            if (compositionEndTimerRef.current != null) {
                window.clearTimeout(compositionEndTimerRef.current);
                compositionEndTimerRef.current = null;
            }
            isComposingRef.current = false;
            // 外部带入 query（选区 overlay 找条目）走全新状态；纯打开尝试还原上次草稿。
            const next = hasExternalQuery ? initialOpenState(manualQuery) : restoreOpenState();
            // 排序偏好不在草稿里（草稿只存 editor 文本）：每次打开都从 localStorage 读。
            next.sortKey = loadCommonTextSortKey();
            // 当传入 editItemId 时（灯泡保存后的 Tag 入口）：定位到该条目并打开详情面板，
            // 用户可直接在详情区 Tags 属性行补标签；清空 query 保证条目在列表可见。
            if (detail.editItemId != null && detail.editItemId !== "") {
                const targetItem = getCommonTextItems().find((i) => i.id === detail.editItemId);
                if (targetItem) {
                    next.detailId = targetItem.id;
                    next.detailTitle = targetItem.title;
                    next.detailText = targetItem.text;
                    next.manualQuery = "";
                }
            }
            setState(next);
            setActiveHubView(detail.hubView ?? "text");
            // 新一轮打开：上次会话留在 lastEditableRef 里的可编辑控件已随卸载断连，
            // 清掉它，否则「不偷焦点」守卫会把这次打开的自动聚焦误判成「用户已聚焦」。
            lastEditableRef.current = null;
            // 开弹窗前先关掉可能残留的全局 emoji picker：它的全屏 backdrop 挂在 body、
            // z-index 10019 压过 .modal-wrapper(500)，残留时整个弹窗都吃不到鼠标。
            closeAgentEmojiPicker();
            if (searchCommitTimerRef.current != null) {
                window.clearTimeout(searchCommitTimerRef.current);
                searchCommitTimerRef.current = null;
            }
            pendingSearchRef.current = {
                text: next.searchText,
                caret: next.searchCaret,
                revision: next.caretTokenRevision,
            };
            // 草稿基线对齐本次打开后的 editor 内容：之后只有真正被用户改过才写回 localStorage。
            if (editorDraftTimerRef.current != null) {
                window.clearTimeout(editorDraftTimerRef.current);
                editorDraftTimerRef.current = null;
            }
            lastDraftTextRef.current = next.editor;
            setDraftStatus("idle");
            // 不主动聚焦 editor：避免一打开就把弹窗撑成编辑多行态。多行草稿按文本本身初始展开，
            // 让用户视觉上立刻知道草稿还在；单行草稿保持紧凑单行高，等用户点进去再撑开。
            setEditorExpanded(next.editor.includes("\n"));
            // 每次打开都从「自动展开 + 属性折叠」的默认态开始，不继承上次的手动收起。
            setEditorManuallyCollapsed(false);
            setPropertiesExpanded(false);
            setTagsEditing(false);
        };
        window.addEventListener(OpenCommonTextSearchEvent, handleOpen);
        return () => window.removeEventListener(OpenCommonTextSearchEvent, handleOpen);
    }, []);

    // Load approved declarative hub:views tabs when the modal opens so
    // HubViewSwitcherBar renders them without requiring a separate tab visit.
    useEffect(() => {
        if (!state.open || DefaultHubClient.listLayoutViews == null) {
            return;
        }
        let alive = true;
        fireAndForget(async () => {
            try {
                const specs = (await DefaultHubClient.listLayoutViews?.()) ?? [];
                if (alive) {
                    setHubDynamicViews(specs);
                }
            } catch {
                // Silent fallback: keep built-in tabs intact if RPC is unavailable.
            }
        });
        return () => {
            alive = false;
        };
    }, [state.open]);

    // 弹窗打开时自动聚焦搜索框——用户可直接打字搜索，无需手动点一下。
    // 但不偷已有焦点：rAF 到期时如果用户（或快捷键/读屏）已把焦点落进弹窗内的可编辑控件
    // （lastEditableRef 有值——onFocusCapture 只对弹窗内可编辑控件记账），就不再拉回搜索框。
    // 真机上 rAF 会因主线程负载推迟到几十~百毫秒后，这一帧的竞态会把刚点进详情区/
    // 编辑器的焦点偷走（也就是「详情焦点保护」两条用例间歇红的根因，2026-12-08 INBOX 既有红）。
    // 清理时 cancel，避免弹窗关掉后还有排队的聚焦回调。
    useEffect(() => {
        if (!state.open) return;
        const raf = window.requestAnimationFrame(() => {
            if (lastEditableRef.current != null) return;
            searchInputRef.current?.focus();
        });
        return () => window.cancelAnimationFrame(raf);
    }, [state.open]);

    // 用户拖动 resize 手柄（右下角）改变弹窗尺寸 → ResizeObserver 写入 localStorage 无感持久化。
    // 拖拽期间回调只写 modalRef 的内联宽高（视觉即时跟随），state 与 localStorage 走
    // 150ms 静默提交：连拖不再每帧 setState → 不再每帧重渲染整个弹窗；提交前比较新旧值，
    // 值相同则跳过 setState，避免 inline 写回触发观察循环。
    // 注意：尺寸最小值由 CSS min-w/min-h 限定（与 ComposeModalMinW/MinH 对应），此处不再 clamp。
    useEffect(() => {
        if (!state.open) return;
        const node = modalRef.current;
        if (node == null) return;
        const RESIZE_COMMIT_MS = 150;
        let pending: { w: number; h: number } | null = null;
        let commitTimer: number | null = null;
        const applyInline = (w: number, h: number) => {
            node.style.width = `${w}px`;
            node.style.height = `${h}px`;
        };
        const commit = () => {
            commitTimer = null;
            if (pending == null) return;
            const next = { w: `${pending.w}px`, h: `${pending.h}px` };
            pending = null;
            setModalSize((cur) => (cur.w === next.w && cur.h === next.h ? cur : next));
            saveComposeModalSize(next);
        };
        const ro = new ResizeObserver(() => {
            const w = node.offsetWidth;
            const h = node.offsetHeight;
            if (w < ComposeModalMinW || h < ComposeModalMinH) return;
            pending = { w, h };
            // 拖拽中先写 inline：视觉即时跟随，不依赖 setState→render 的往返。
            applyInline(w, h);
            if (commitTimer != null) window.clearTimeout(commitTimer);
            commitTimer = window.setTimeout(commit, RESIZE_COMMIT_MS);
        });
        ro.observe(node);
        return () => {
            ro.disconnect();
            if (commitTimer != null) {
                window.clearTimeout(commitTimer);
                commitTimer = null;
                // 关闭/卸载落在静默窗口内：最后一次尺寸不丢（只落盘，不 setState）。
                if (pending != null) {
                    saveComposeModalSize({ w: `${pending.w}px`, h: `${pending.h}px` });
                    pending = null;
                }
            }
            // 交还 inline 控制权给 React style prop，避免残留写死的 px。
            node.style.width = "";
            node.style.height = "";
        };
    }, [state.open]);

    // detailId 与 selectedIndex 的联动：列表过滤变化、键盘导航移动、外部 detailId
    // 失效时，统一回退到 selectedIndex 指向的行，并丢弃就地编辑态草稿。
    //
    // 合成期守卫：中文输入法正在合字时不能重置 detailTitle/detailText —— 受控值被改写会
    // 打断合成、光标当场丢失（composer 早就有同口径守卫，详情区到 2026-11-23 才补）。
    // 合成结束后由 detailCompositionTick 触发本 effect 再校正一次。
    useEffect(() => {
        if (!state.open) return;
        if (detailComposingRef.current) return;
        if (filteredItems.length === 0) {
            if (state.detailId != null || state.detailDirty) {
                setState((cur) => ({
                    ...cur,
                    detailId: null,
                    detailEmoji: "",
                    detailTitle: "",
                    detailText: "",
                    detailDirty: false,
                }));
            }
            return;
        }
        const cur = detailItem;
        if (cur == null || cur.id !== state.detailId) {
            setState((s) => ({
                ...s,
                detailId: cur?.id ?? null,
                detailEmoji: cur?.emoji ?? "",
                detailTitle: cur?.title ?? "",
                detailText: cur?.text ?? "",
                detailDirty: false,
            }));
        }
    }, [filteredItems, detailItem, state.detailId, state.detailDirty, state.open, detailCompositionTick]);

    useEffect(() => {
        if (!state.open) return;
        if (state.selectedIndex >= filteredItems.length) {
            setState((cur) => ({ ...cur, selectedIndex: Math.max(0, filteredItems.length - 1) }));
        }
    }, [filteredItems.length, state.open, state.selectedIndex]);

    // 切换排序键后让行高亮跟上详情区：以 detailId 为准回填 selectedIndex，避免"右侧显示 A、
    // 左侧高亮 B"。**必须用 ref 门控成"只在排序键变化时触发"**：无门控版本会在任何
    // filteredItems 变化时执行，把 setManualQuery / setEditor / toggleTag 们"重置到第 0 行"的
    // 意图又拽回 detailId —— 搜索态下相关度第一名就不再是高亮行，Enter 会打开错条目（已实测）。
    const alignedSortKeyRef = useRef<CommonTextSortKey>(state.sortKey);
    useEffect(() => {
        if (!state.open) return;
        if (alignedSortKeyRef.current === state.sortKey) return;
        alignedSortKeyRef.current = state.sortKey;
        setState((cur) => {
            if (cur.detailId == null) return cur;
            const index = filteredItems.findIndex((it) => it.id === cur.detailId);
            if (index < 0 || index === cur.selectedIndex) return cur;
            return { ...cur, selectedIndex: index };
        });
    }, [filteredItems, state.sortKey, state.open]);

    useEffect(() => {
        if (!state.open) return;
        setNowMinute(Date.now());
        const timer = window.setInterval(() => setNowMinute(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, [state.open]);

    // 窗口化滚动：直接用行号换算，不再查离屏 DOM 节点。
    const scrollListToIndex = useCallback((index: number) => {
        const node = listScrollRef.current;
        if (node == null) return;
        if (!COMMONTEXT_PERF_WINDOWING_ENABLED) {
            node.querySelector(`[data-common-text-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
            return;
        }
        const targetTop = index * ROW_HEIGHT;
        const viewTop = node.scrollTop;
        const viewBottom = viewTop + node.clientHeight;
        if (targetTop < viewTop + ROW_HEIGHT) {
            node.scrollTop = Math.max(0, targetTop - ROW_HEIGHT);
        } else if (targetTop + ROW_HEIGHT > viewBottom) {
            node.scrollTop = targetTop + ROW_HEIGHT - node.clientHeight;
        }
        setListScrollTop(node.scrollTop);
    }, []);

    const handleListScroll = useCallback(() => {
        const node = listScrollRef.current;
        if (node != null) setListScrollTop(node.scrollTop);
    }, []);

    useEffect(() => {
        if (!state.open || !COMMONTEXT_PERF_WINDOWING_ENABLED) return;
        const node = listScrollRef.current;
        if (node == null) return;
        const sync = () => setListViewportHeight(node.clientHeight);
        sync();
        const ro = new ResizeObserver(sync);
        ro.observe(node);
        return () => ro.disconnect();
    }, [state.open]);

    useEffect(() => {
        if (!state.open) return;
        const node = listScrollRef.current;
        if (node != null) {
            node.scrollTo({ top: 0 });
            setListScrollTop(0);
        }
    }, [
        state.caretTokenRevision,
        state.insertedIds,
        state.manualQuery,
        state.open,
        state.searchText,
        state.selectedTags,
        state.untaggedOnly,
    ]);

    useEffect(() => {
        if (!state.open) return;
        scrollListToIndex(state.selectedIndex);
    }, [state.open, state.selectedIndex, scrollListToIndex]);

    useEffect(() => {
        return () => {
            if (searchCommitTimerRef.current != null) {
                window.clearTimeout(searchCommitTimerRef.current);
                searchCommitTimerRef.current = null;
            }
            if (compositionEndTimerRef.current != null) {
                window.clearTimeout(compositionEndTimerRef.current);
                window.cancelAnimationFrame(compositionEndTimerRef.current);
                compositionEndTimerRef.current = null;
            }
            if (editorCollapseTimerRef.current != null) {
                window.clearTimeout(editorCollapseTimerRef.current);
            }
            // 卸载前若还有未 flush 的 detail 草稿，强制存盘兜底（关弹窗已 flush，这里只是 React
            // 卸载流的最后保险，避免极小窗口内的改动丢失）。
            if (detailSaveTimerRef.current != null) {
                window.clearTimeout(detailSaveTimerRef.current);
                detailSaveTimerRef.current = null;
            }
            if (detailSaveFadeRef.current != null) {
                window.clearTimeout(detailSaveFadeRef.current);
                detailSaveFadeRef.current = null;
            }
            // 卸载前若草稿防抖还挂着：直接同步落盘（组件即将消失，setState 不再可用，只写不报状态）。
            if (editorDraftTimerRef.current != null) {
                window.clearTimeout(editorDraftTimerRef.current);
                editorDraftTimerRef.current = null;
                saveEditorDraft({
                    text: stateRef.current.editor,
                    caret: stateRef.current.editorCaret,
                    insertedIds: stateRef.current.insertedIds,
                });
            }
            if (draftStatusFadeRef.current != null) {
                window.clearTimeout(draftStatusFadeRef.current);
                draftStatusFadeRef.current = null;
            }
            if (detailCompositionEndRafRef.current != null) {
                window.cancelAnimationFrame(detailCompositionEndRafRef.current);
                detailCompositionEndRafRef.current = null;
            }
            // 关闭弹窗已在 close() 里执行强制 flush，此处 React 卸载流不再重复 fire——
            // 避免组件已卸载却仍调用 setState（saveStatus / detailDirty）触发 React 卸载期 throw 白屏。
            unmountedRef.current = true;
        };
    }, []);

    // 草稿落盘指示：saved 显示 1.5s 后淡回 idle，让自动保存可感知又不长期占位。
    const markDraftSaved = () => {
        setDraftStatus("saved");
        if (draftStatusFadeRef.current != null) {
            window.clearTimeout(draftStatusFadeRef.current);
        }
        draftStatusFadeRef.current = window.setTimeout(() => {
            draftStatusFadeRef.current = null;
            if (!unmountedRef.current) {
                setDraftStatus((cur) => (cur === "saved" ? "idle" : cur));
            }
        }, 1500);
    };

    // 强制落盘：close / 卸载前的兑底。文本与基线相同（本次只是还原或查阅）则跳过，
    // 避免外部 query 打开后直接关闭误清持久草稿。
    const flushEditorDraft = () => {
        if (editorDraftTimerRef.current != null) {
            window.clearTimeout(editorDraftTimerRef.current);
            editorDraftTimerRef.current = null;
        }
        if (state.editor === lastDraftTextRef.current) return;
        saveEditorDraft({ text: state.editor, caret: state.editorCaret, insertedIds: state.insertedIds });
        lastDraftTextRef.current = state.editor;
    };

    // 防抖自动保存：文本与已落盘值不同才排 800ms 写；pending 中即使文本未变（仅 caret/insertedIds
    // 变动）也重排，避免后一次状态更新把前一次还没落盘的文本改动吞掉。
    useEffect(() => {
        if (!state.open) return;
        const textChanged = state.editor !== lastDraftTextRef.current;
        if (!textChanged && editorDraftTimerRef.current == null) return;
        if (editorDraftTimerRef.current != null) {
            window.clearTimeout(editorDraftTimerRef.current);
        }
        editorDraftTimerRef.current = window.setTimeout(() => {
            editorDraftTimerRef.current = null;
            saveEditorDraft({ text: state.editor, caret: state.editorCaret, insertedIds: state.insertedIds });
            lastDraftTextRef.current = state.editor;
            if (!unmountedRef.current) markDraftSaved();
        }, EDITOR_DRAFT_DEBOUNCE_MS);
        // 依赖列表故意省略：markDraftSaved 是稳定的本地闭包
    }, [state.open, state.editor, state.editorCaret, state.insertedIds]);

    const close = () => {
        if (searchCommitTimerRef.current != null) {
            window.clearTimeout(searchCommitTimerRef.current);
            searchCommitTimerRef.current = null;
        }
        if (compositionEndTimerRef.current != null) {
            // compositionEndTimerRef 既能容纳 setTimeout 也能容纳 rAF 的 numeric id
            // （两者共用同一 numeric handle 空间），所以两种调度都尝试取消。
            window.clearTimeout(compositionEndTimerRef.current);
            window.cancelAnimationFrame(compositionEndTimerRef.current);
            compositionEndTimerRef.current = null;
        }
        if (editorCollapseTimerRef.current != null) {
            window.clearTimeout(editorCollapseTimerRef.current);
            editorCollapseTimerRef.current = null;
        }
        // 关闭前强制 flush 详情草稿——auto-save 防抖窗口内未落盘的改动在关弹窗这一刻统一存盘。
        if (detailSaveTimerRef.current != null) {
            window.clearTimeout(detailSaveTimerRef.current);
            detailSaveTimerRef.current = null;
        }
        if (detailSaveFadeRef.current != null) {
            window.clearTimeout(detailSaveFadeRef.current);
            detailSaveFadeRef.current = null;
        }
        fireAndForget(() => flushDetailSave({ keepDirty: true }));
        isComposingRef.current = false;
        // 关闭前强制落草稿：防抖窗口内的最后一刻改动也要保住（同进程重开与跨重启都能还原）。
        flushEditorDraft();
        setState((cur) => ({ ...cur, open: false }));
    };

    const update = (patch: Partial<ComposeState>) => setState((cur) => ({ ...cur, ...patch }));

    const setEditor = (editor: string, editorCaret: number) => {
        const revision = caretContextSignature(editor, editorCaret);
        const patch: Partial<ComposeState> = {
            editor,
            editorCaret,
            editorFilterDismissed: false,
            selectedIndex: 0,
        };
        if (!COMMONTEXT_PERF_INPUT_ENABLED) {
            patch.searchText = editor;
            patch.searchCaret = editorCaret;
            patch.caretTokenRevision = revision;
            update(patch);
            return;
        }
        update(patch);
        queueSearchCommit(editor, editorCaret);
    };

    // Editor 展开/收起时的高度过渡（R2）。
    //
    // 为什么用 WAAPI 一次性动画而不是 CSS transition：React 把 `editorExpanded` 提交到 DOM
    // 之后（高度已变成目标值）才轮到 effect 挂过渡类名，那时已经无值可插值，动画跑不出来。
    // WAAPI 能拿「刚变之前的 offsetHeight」反向 hold 一帧再冲到目标值，且跑完即释放——
    // 不会像常驻 transition 那样把用户拖拽 resize-y 的每一帧都缓动成「跟不上手」的糊跟随。
    const animateEditorHeight = useCallback((fromPx: number) => {
        const el = editorRef.current;
        if (el == null) return;
        // 减动效偏好：用户开了系统级 reduce 时直接切换，不放动画。
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
        // 下一帧量目标高度：此时 React 已把展开态 class / inline style 写进 DOM。
        window.requestAnimationFrame(() => {
            const toPx = el.offsetHeight;
            if (!Number.isFinite(toPx) || toPx <= 0 || toPx === fromPx) return;
            // jsdom / 老运行时没有 WAAPI：降级为直接切换（无动画，不报错）。
            el.animate?.([{ height: `${fromPx}px` }, { height: `${toPx}px` }], {
                duration: EDITOR_ANIM_MS,
                easing: "cubic-bezier(0.33, 1, 0.68, 1)",
            });
        });
    }, []);

    const setEditorExpandedAnimated = useCallback(
        (next: boolean) => {
            const fromPx = editorRef.current?.offsetHeight;
            setEditorExpanded(next);
            if (fromPx == null || fromPx <= 0) return;
            animateEditorHeight(fromPx);
        },
        [animateEditorHeight]
    );

    // Editor 收起/展开切换：手动收起优先于聚焦自动展开；再次点按钮恢复自动行为。
    // 收起不清正文——内容仍留在 textarea 里，展开即恢复。
    const toggleEditorCollapse = () => {
        if (editorExpanded) {
            setEditorManuallyCollapsed(true);
            setEditorExpandedAnimated(false);
        } else {
            setEditorManuallyCollapsed(false);
            setEditorExpandedAnimated(true);
        }
    };

    // 收起态溢出检测：正文长/弹窗宽度变化都要重测（收起态才有意义，展开态走滚动条）。
    useEffect(() => {
        if (editorExpanded) {
            setEditorCollapsedOverflow(false);
            return;
        }
        const el = editorRef.current;
        if (el == null) {
            setEditorCollapsedOverflow(false);
            return;
        }
        setEditorCollapsedOverflow(isCollapsedEditorOverflowing(el.scrollWidth, el.clientWidth));
    }, [editorExpanded, state.editor, modalSize.w]);

    const setManualQuery = (manualQuery: string) => update({ manualQuery, selectedIndex: 0 });

    const updateEditorCaret = (target: HTMLTextAreaElement) => {
        const caret = target.selectionStart ?? target.value.length;
        const editor = target.value;
        const revision = caretContextSignature(editor, caret);
        const changed = revision !== stateRef.current.caretTokenRevision;
        const patch: Partial<ComposeState> = { editorCaret: caret };
        if (changed) patch.selectedIndex = 0;
        if (!COMMONTEXT_PERF_INPUT_ENABLED) {
            patch.searchText = editor;
            patch.searchCaret = caret;
            patch.caretTokenRevision = revision;
            update(patch);
            return;
        }
        update(patch);
        if (changed) queueSearchCommit(editor, caret, true);
    };

    const toggleTag = (tag: string) => {
        setState((cur) => {
            const present = cur.selectedTags.some((t) => t.toLowerCase() === tag.toLowerCase());
            const selectedTags = present
                ? cur.selectedTags.filter((t) => t.toLowerCase() !== tag.toLowerCase())
                : [...cur.selectedTags, tag];
            // 选了具体 tag 就退出"无标签"筛选（互斥）。
            return { ...cur, selectedTags, untaggedOnly: false, selectedIndex: 0 };
        });
    };

    // 无标签筛选开关：开启时清空已选 tag（互斥，避免"有 X 标签 AND 无标签"空集）；
    // 关闭时保留现有 tag 选择不变。
    const toggleUntagged = () => {
        setState((cur) => ({
            ...cur,
            untaggedOnly: !cur.untaggedOnly,
            selectedTags: cur.untaggedOnly ? cur.selectedTags : [],
            selectedIndex: 0,
        }));
    };

    const setStatus = (status: string, statusKind: "info" | "ok" | "err" = "info") => update({ status, statusKind });

    // 排序键切换：写 localStorage → 列表重排（filteredItems memo 依赖 sortKey）。
    // 点击时不动 selectedIndex —— 由 detailId 同步 effect 把它带到新位置。
    const handleSortChange = (sortKey: CommonTextSortKey) => {
        if (sortKey === state.sortKey) return;
        saveCommonTextSortKey(sortKey);
        update({ sortKey });
    };

    // 从 editor 正文里抹掉某个 #tag 字面并保持 caret 在原位置附近。tags 字段不用单独维护：
    // 它始终由 editor 文本派生（extractSessionTagsFromNote），抹掉字面后下一次 memo 自动重算。
    const removeEditorTag = (tag: string) => {
        const editor = editorRef.current;
        const prevCaret = editor?.selectionStart ?? state.editor.length;
        const newText = removeSessionTagFromNote(state.editor, tag);
        const nextCaret = Math.min(prevCaret, newText.length);
        setEditor(newText, nextCaret);
        if (newText === state.editor) return;
        if (editor != null) {
            requestAnimationFrame(() => {
                editor.focus();
                editor.setSelectionRange(Math.min(prevCaret, newText.length), Math.min(prevCaret, newText.length));
            });
        }
    };

    // 列表行 click —— Master-Detail 模式下进入详情就地编辑态：
    // 不再"只选中"再点 Edit，而是一点进编辑态（title input + body textarea 直接出现，
    // footer 直接是 Save/Cancel）。这样省掉只读中间态、减少需要手点 Edit 的步骤。
    // 列表行 click —— Master-Detail 模式下进入详情就地编辑态：title input + body textarea
    // 直接出现。切项前先 flush 当前 detail 草稿（auto-save 兜底），避免漏存上一项的改动；
    // 新项目从已存数据开始，dirty=false（除非用户 T1 刚看到 B 就改了它，那时 onChange 才置 dirty）。
    const handleListItemClick = (item: CommonTextItem) => {
        if (state.detailId != null && state.detailId !== item.id) {
            if (detailSaveTimerRef.current != null) {
                window.clearTimeout(detailSaveTimerRef.current);
                detailSaveTimerRef.current = null;
            }
            fireAndForget(() => flushDetailSave({ keepDirty: true }));
        }
        setState((cur) => ({
            ...cur,
            detailId: item.id,
            detailEmoji: item.emoji ?? "",
            detailTitle: item.title,
            detailText: item.text,
            detailDirty: false,
            selectedIndex: filteredItems.findIndex((it) => it.id === item.id),
        }));
    };

    // 详情 footer 的 Insert 按钮：把详情当前 item.text 插进 editor caret 处。
    // 复用原 handleListItemSelected 的插入语义（caret 区间替换、recordCommonTextUse、
    // manualSearchActive 时把焦点送回 search 输入框）。
    const handleInsertDetail = (item: CommonTextItem) => {
        const editor = editorRef.current;
        const manualSearchActive = state.manualQuery.trim() !== "";
        const insertedIds = state.insertedIds.includes(item.id) ? state.insertedIds : [...state.insertedIds, item.id];
        if (editor == null) {
            const newEditor = state.editor + item.text;
            update({
                editor: newEditor,
                editorCaret: newEditor.length,
                searchText: newEditor,
                searchCaret: newEditor.length,
                caretTokenRevision: caretContextSignature(newEditor, newEditor.length),
                editorFilterDismissed: false,
                selectedIndex: 0,
                insertedIds,
            });
            if (manualSearchActive) {
                requestAnimationFrame(() => searchInputRef.current?.focus());
            }
            fireAndForget(() => recordCommonTextUse(item.id));
            return;
        }
        const start = editor.selectionStart ?? editor.value.length;
        const end = editor.selectionEnd ?? start;
        const newEditor = editor.value.slice(0, start) + item.text + editor.value.slice(end);
        if (!manualSearchActive) {
            editor.focus();
        }
        editor.setRangeText(item.text, start, end, "end");
        const nextCaret = start + item.text.length;
        update({
            editor: newEditor,
            editorCaret: nextCaret,
            searchText: newEditor,
            searchCaret: nextCaret,
            caretTokenRevision: caretContextSignature(newEditor, nextCaret),
            editorFilterDismissed: false,
            selectedIndex: 0,
            insertedIds,
        });
        if (manualSearchActive) {
            requestAnimationFrame(() => searchInputRef.current?.focus());
        }
        fireAndForget(() => recordCommonTextUse(item.id));
    };

    const handleCopy = async () => {
        const text = state.editor;
        if (text.trim() === "") {
            setStatus(i18n.t("commontext:status.nothingToCopy"), "err");
            return;
        }
        try {
            await copyCommonText(text);
            setStatus(i18n.t("commontext:status.copied"), "ok");
        } catch (err) {
            setStatus(
                i18n.t("commontext:status.copyFailed", {
                    error: (err as Error).message ?? i18n.t("commontext:status.unknown"),
                }),
                "err"
            );
        }
    };

    const handleListItemCopy = async (item: CommonTextItem) => {
        try {
            await copyCommonText(item.text);
            // 复制也是一次使用：此前只有 Insert/Send 计数，导致 usagecount 长期偏低。
            fireAndForget(() => recordCommonTextUse(item.id));
            setStatus(i18n.t("commontext:status.copied"), "ok");
        } catch (err) {
            setStatus(
                i18n.t("commontext:status.copyFailed", {
                    error: (err as Error).message ?? i18n.t("commontext:status.unknown"),
                }),
                "err"
            );
        }
    };

    const handleListItemDelete = async (item: CommonTextItem) => {
        if (!window.confirm(i18n.t("commontext:status.confirmDelete"))) {
            return;
        }
        try {
            await deleteCommonTextItem(item.id);
            setStatus(i18n.t("commontext:status.deleted"), "ok");
        } catch (err) {
            setStatus(
                i18n.t("commontext:status.deleteFailed", {
                    error: (err as Error).message ?? i18n.t("commontext:status.unknown"),
                }),
                "err"
            );
        }
    };

    // 人批闸门的确认动作：批准/拒绝待批准卡。两者都只改目标行，不触详情区选中态。
    const handleApprovePendingItem = async (item: CommonTextItem) => {
        try {
            await approveCommonTextItem(item.id);
            setStatus(i18n.t("commontext:status.approved"), "ok");
        } catch (err) {
            setStatus(
                i18n.t("commontext:status.approveFailed", {
                    error: (err as Error).message ?? i18n.t("commontext:status.unknown"),
                }),
                "err"
            );
        }
    };

    const handleRejectPendingItem = async (item: CommonTextItem) => {
        // 拒绝不再二次 confirm：点拒绝的是明确的卡片动作，且墓碑可由后端备份找回。
        try {
            await rejectPendingCommonTextItem(item.id);
            setStatus(i18n.t("commontext:status.rejected"), "ok");
        } catch (err) {
            setStatus(
                i18n.t("commontext:status.rejectFailed", {
                    error: (err as Error).message ?? i18n.t("commontext:status.unknown"),
                }),
                "err"
            );
        }
    };

    // 详情区自动保存：草稿态没有手动 Save/Cancel——typed 停手 800ms 后落盘。flushDetailSave 既是
    // 防抖到点的执行器，也是切项/关闭/卸载前的强制兜底，避免最后一次编辑丢失。
    // 空纯空白草稿跳过存储（当空草稿就意味着"清掉本文"会被显式点 Delete 处理），避免一改空就误空写。
    const flushDetailSave = async (opts?: { keepDirty?: boolean }) => {
        const id = state.detailId;
        if (id == null) return;
        if (!state.detailDirty) return;
        const text = state.detailText;
        if (text.trim() === "") return;
        const title = state.detailTitle.trim();
        if (!unmountedRef.current) {
            setSaveStatus("saving");
        }
        try {
            await upsertCommonTextItem(
                {
                    title,
                    text,
                    // 正文改动不动 tags（tags 是结构化权威，读路径迁移已合并历史字面）
                    tags: detailItem?.tags ?? [],
                    pinned: detailItem?.pinned ?? false,
                    emoji: state.detailEmoji,
                },
                id
            );
            if (!opts?.keepDirty && !unmountedRef.current) {
                setState((cur) => ({ ...cur, detailDirty: false }));
            }
            if (!unmountedRef.current) {
                setSaveStatus("saved");
            }
            saveStatusMsgRef.current = "";
            // "Saved" 在 1.5s 后淡回 idle，给用户一个落盘确认又不长期占着 footer 右下角。
            if (detailSaveFadeRef.current != null) {
                window.clearTimeout(detailSaveFadeRef.current);
            }
            detailSaveFadeRef.current = window.setTimeout(() => {
                detailSaveFadeRef.current = null;
                if (!unmountedRef.current) {
                    setSaveStatus((cur) => (cur === "saved" ? "idle" : cur));
                }
            }, 1500);
        } catch (err) {
            if (!unmountedRef.current) {
                setSaveStatus("err");
            }
            saveStatusMsgRef.current = (err as Error)?.message ?? i18n.t("commontext:status.saveFailedMsg");
        }
    };

    const handleListItemClickRef = useRef(handleListItemClick);
    handleListItemClickRef.current = handleListItemClick;

    // 稳定行回调：窗口化后行组件是 memo 的，不能每次父层渲染换闭包。
    const handleRowSelect = useCallback((item: CommonTextItem) => {
        if (COMMONTEXT_PERF_INPUT_ENABLED) {
            const items = flushSearchRef.current();
            const target = items.find((next) => next.id === item.id) ?? item;
            handleListItemClickRef.current(target);
            return;
        }
        handleListItemClickRef.current(item);
    }, []);

    // 防抖触发：detailDirty 被置 true 后排 800ms 一次性 flush，timer 在每次新改动时被清并重排。
    useEffect(() => {
        if (!state.detailDirty) return;
        // 重新打字进新一轮保存：把上一轮的 "Saved" 淡回 timer 取消，并立刻切 "Saving…" 以反映
        // 当前确实有未落盘改动（避免视觉上停在 "Saved" 让用户误以为已存）。
        if (detailSaveFadeRef.current != null) {
            window.clearTimeout(detailSaveFadeRef.current);
            detailSaveFadeRef.current = null;
        }
        setSaveStatus("saving");
        if (detailSaveTimerRef.current != null) {
            window.clearTimeout(detailSaveTimerRef.current);
        }
        detailSaveTimerRef.current = window.setTimeout(() => {
            detailSaveTimerRef.current = null;
            fireAndForget(() => flushDetailSave());
        }, DETAIL_SAVE_DEBOUNCE_MS);
        return () => {
            if (detailSaveTimerRef.current != null) {
                window.clearTimeout(detailSaveTimerRef.current);
                detailSaveTimerRef.current = null;
            }
        };
    }, [state.detailDirty, state.detailTitle, state.detailText, state.detailId]);

    if (!state.open) return null;

    // Tags 属性浮层提交（PropertyTagEditor 给最终 items）：直接写结构化权威字段 item.tags，
    // 不再改正文（内容与标签分离）。写前先 flush 正文草稿——两条"读全表→改→写全表"路径不能交错，
    // 否则刚 flush 的正文会被这次写回的旧副本覆盖。
    const applyDetailTags = async (nextTags: string[]) => {
        const item = detailItem;
        if (item == null) return;
        if (detailSaveTimerRef.current != null) {
            window.clearTimeout(detailSaveTimerRef.current);
            detailSaveTimerRef.current = null;
        }
        await flushDetailSave({ keepDirty: true });
        const tags = normalizeCommonTextTags(nextTags);
        try {
            await upsertCommonTextItem(
                {
                    title: state.detailTitle.trim(),
                    // 正文草稿为空说明用户正在清空正文（删除走显式 Delete）：保留后端正文，别误写空。
                    text: state.detailText.trim() === "" ? item.text : state.detailText,
                    tags,
                    pinned: item.pinned,
                    emoji: state.detailEmoji,
                },
                item.id
            );
        } catch (err) {
            setStatus(
                i18n.t("commontext:status.tagUpdateFailed", {
                    error: (err as Error).message ?? i18n.t("commontext:status.unknown"),
                }),
                "err"
            );
        }
    };

    // 详情区 Pin toggle 按钮：立即把 pinned 翻转写回 settings，与 tag 写入同属"点点即生效"。
    // 用后端当前 item 的 title/text 副本（不回写未 Save 的正文草稿）；tags 用结构化权威字段。
    const handleDetailTogglePin = async () => {
        if (detailItem == null) return;
        try {
            await upsertCommonTextItem(
                {
                    title: detailItem.title,
                    text: detailItem.text,
                    tags: detailItem.tags,
                    pinned: !detailItem.pinned,
                },
                detailItem.id
            );
            setStatus(
                detailItem.pinned ? i18n.t("commontext:status.unpinned") : i18n.t("commontext:status.pinned"),
                "ok"
            );
        } catch (err) {
            setStatus(
                i18n.t("commontext:status.pinFailed", {
                    error: (err as Error).message ?? i18n.t("commontext:status.unknown"),
                }),
                "err"
            );
        }
    };

    const handleClearEditor = () => {
        if (state.editor.trim() === "") return;
        setEditor("", 0);
        // 显式清空 = 用户主动丢弃草稿：立即清持久键，不等 800ms 防抖（否则关得快一点草稿又回来了）。
        clearEditorDraft();
        lastDraftTextRef.current = "";
        setDraftStatus("idle");
        requestAnimationFrame(() => editorRef.current?.focus());
    };

    // 「+」创建：草稿里的 #tag 字面在落条目那一刻拆分——tags 入结构化字段，
    // 正文剥掉字面只存内容（剥完为空则回退原文，避免空条目）。
    const handleSaveDialog = () => {
        const rawDraft = state.editor;
        if (rawDraft.trim() === "") {
            setStatus(i18n.t("commontext:status.nothingToSave"), "err");
            return;
        }
        const draftTags = extractSessionTagsFromNote(rawDraft).tags;
        const strippedDraft = stripSessionTagHashes(rawDraft);
        const text = strippedDraft.trim() === "" ? rawDraft : strippedDraft;
        // 不再弹独立的 SaveDialog：直接新建一条带 editor 正文的 item，让详情区接管就地编辑。
        // upsertCommonTextItem 收口 title 派生（normalizeCommonTextTitle）；新建后刷新 lastusedat
        // （让它排在默认「最近使用」排序的前排），但**不计 usagecount** —— 新建不是一次使用，
        // 之前记 1 次会让列表里的次数虚高。
        fireAndForget(async () => {
            const item = await upsertCommonTextItem({
                title: "",
                text,
                tags: draftTags,
                pinned: false,
            });
            await recordCommonTextUse(item.id, { countUsage: false });
            // 新条目落库后：
            // 1. 清空 editor + 折叠回单行——编辑已完成，左栏角色回到匹配/过滤通道
            // 2. 把新条目拉进详情区就地编辑
            // 3. 下一帧把光标聚焦到详情 textarea，让用户直接继续 refine
            setEditor("", 0);
            setEditorExpandedAnimated(false);
            // 已升格为列表条目：editor 里的草稿使命结束，立即清持久键。
            clearEditorDraft();
            lastDraftTextRef.current = "";
            setDraftStatus("idle");
            setState((cur) => ({
                ...cur,
                detailId: item.id,
                detailEmoji: item.emoji ?? "",
                detailTitle: item.title,
                detailText: item.text,
                detailDirty: false,
            }));
            requestAnimationFrame(() => detailTextRef.current?.focus());
        });
    };

    const handleListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === "ArrowDown") {
            event.preventDefault();
            const nextIndex = Math.min(state.selectedIndex + 1, Math.max(0, filteredItems.length - 1));
            update({ selectedIndex: nextIndex });
            scrollListToIndex(nextIndex);
            return;
        }
        if (event.key === "ArrowUp") {
            event.preventDefault();
            const nextIndex = Math.max(0, state.selectedIndex - 1);
            update({ selectedIndex: nextIndex });
            scrollListToIndex(nextIndex);
            return;
        }
        if (event.key === "Enter") {
            // Enter 不再插入 editor，而是与 click 同语义：把选中项拉进右侧详情就地编辑态。
            // 详情 textarea 自己有 Enter = 换行；这里只处理列表聚焦时的 Enter。
            event.preventDefault();
            const items = COMMONTEXT_PERF_INPUT_ENABLED ? flushSearchRef.current() : filteredItems;
            const index = Math.min(stateRef.current.selectedIndex, Math.max(0, items.length - 1));
            const selected = items[index];
            if (selected != null) handleListItemClick(selected);
            return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            close();
            return;
        }
    };

    const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        const isComposing =
            isComposingRef.current || event.nativeEvent?.isComposing || event.keyCode == 229 || event.key === "Process";
        if (isComposing) return;
        if (event.key === "Escape") {
            event.preventDefault();
            if (state.manualQuery.trim() === "") {
                close();
                return;
            }
            setManualQuery("");
            requestAnimationFrame(() => editorRef.current?.focus());
            return;
        }
        if (event.key === "ArrowDown") {
            event.preventDefault();
            const nextIndex = Math.min(state.selectedIndex + 1, Math.max(0, filteredItems.length - 1));
            update({ selectedIndex: nextIndex });
            scrollListToIndex(nextIndex);
            return;
        }
        if (event.key === "ArrowUp") {
            event.preventDefault();
            const nextIndex = Math.max(0, state.selectedIndex - 1);
            update({ selectedIndex: nextIndex });
            scrollListToIndex(nextIndex);
            return;
        }
        if (event.key === "Enter") {
            // Enter 不再插入 editor，与 click 同语义：进详情就地编辑态。
            event.preventDefault();
            const items = COMMONTEXT_PERF_INPUT_ENABLED ? flushSearchRef.current() : filteredItems;
            const index = Math.min(stateRef.current.selectedIndex, Math.max(0, items.length - 1));
            const selected = items[index];
            if (selected != null) handleListItemClick(selected);
        }
    };

    // 粘贴图片：Cmd/Ctrl+V 时若剪贴板里是 png/jpeg/gif/webp，接管这次粘贴——图片先落成
    // 附件文件，再在 caret 处插入 markdown 图片引用。纯文本粘贴不进入这个分支（直接
    // 放行给浏览器原生），所以既有文本插入/撤销行为完全不变。
    // 落盘与插入是异步的：先记下粘贴瞬间的 caret 区间，等文件写好再落到同一个位置。
    const handleEditorPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const images = pickPastedImages(event.clipboardData?.items ?? null);
        if (images.length === 0) {
            return;
        }
        event.preventDefault();
        const target = event.currentTarget;
        const start = target.selectionStart ?? target.value.length;
        const end = target.selectionEnd ?? start;
        fireAndForget(() => insertPastedImages(images, start, end));
    };

    const insertPastedImages = async (images: Blob[], start: number, end: number) => {
        const pasted: PasteImageInsertResult = await materializePastedImages(images);
        if (pasted.markdown !== "") {
            // 用 setState 的函数式更新拿最新 editor：写盘期间用户可能已经改过文本，
            // 用闭包里的旧 state.editor 会把这期间的输入抹掉。
            setState((cur) => {
                const next = spliceTextAtRange(cur.editor, start, end, pasted.markdown);
                return {
                    ...cur,
                    editor: next.text,
                    editorCaret: next.caret,
                    searchText: next.text,
                    searchCaret: next.caret,
                    caretTokenRevision: caretContextSignature(next.text, next.caret),
                    editorFilterDismissed: false,
                    selectedIndex: 0,
                };
            });
            // 图片引用是块级内容，粘完把 editor 撑开展示（折叠态只有一行高，看不见引用）。
            // 但手动收起优先：用户显式收起时不再自动弹开。
            if (!editorManuallyCollapsed) setEditorExpandedAnimated(true);
            const editor = editorRef.current;
            if (editor != null) {
                requestAnimationFrame(() => {
                    editor.focus();
                    const caret = Math.min(start + pasted.markdown.length, editor.value.length);
                    editor.setSelectionRange(caret, caret);
                });
            }
        }
        if (pasted.failures.length > 0) {
            setStatus(pasted.failures.join("; "), "err");
        } else if (pasted.written > 0) {
            setStatus(
                pasted.written === 1
                    ? i18n.t("commontext:status.pastedImage")
                    : i18n.t("commontext:status.pastedImages", { count: pasted.written }),
                "ok"
            );
        }
    };

    const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        const isComposing =
            isComposingRef.current || event.nativeEvent?.isComposing || event.keyCode == 229 || event.key === "Process";
        if (isComposing) return;
        if (event.key === "Escape") {
            event.preventDefault();
            close();
            return;
        }
        // Alt+↑ 快捷收起/展开 editor：不想用鼠标点右上角按钮时的键盘通道。
        if (event.altKey && event.key === "ArrowUp") {
            event.preventDefault();
            toggleEditorCollapse();
            return;
        }
    };

    const handleCompositionStart = () => {
        if (compositionEndTimerRef.current != null) {
            // compositionEndTimerRef 既能容纳 setTimeout 也能容纳 rAF 的 numeric id
            // （两者共用同一 numeric handle 空间），所以两种调度都尝试取消。
            window.clearTimeout(compositionEndTimerRef.current);
            window.cancelAnimationFrame(compositionEndTimerRef.current);
            compositionEndTimerRef.current = null;
        }
        isComposingRef.current = true;
    };

    const handleCompositionEnd = () => {
        if (compositionEndTimerRef.current != null) {
            window.clearTimeout(compositionEndTimerRef.current);
            window.cancelAnimationFrame(compositionEndTimerRef.current);
        }
        // 用 requestAnimationFrame 而非 setTimeout(0)：合成刚结束那一刻浏览器还要把
        // 提交的拼音落到 textarea 的 value 上、再触发 change/select 回灌 React。
        // setTimeout(0) 会和这次落地抢同一任务槽，导致正在合中文时被同帧重画打断、光标丢。
        // 推到下一帧，先把 isComposingRef 维持 true，让 onChange/keyboarddown 看到"还在合成中"而不
        // 误处理为普通键，给拼音真正落地一帧的时间窗口。
        compositionEndTimerRef.current = window.requestAnimationFrame(() => {
            isComposingRef.current = false;
            compositionEndTimerRef.current = null;
            if (COMMONTEXT_PERF_INPUT_ENABLED) {
                const editor = editorRef.current?.value ?? stateRef.current.editor;
                const caret = editorRef.current?.selectionStart ?? stateRef.current.editorCaret;
                queueSearchCommit(editor, caret, true);
            }
        });
    };

    // ── 详情区焦点保护（任务 11-23-commontext-modal-focus，AC3/AC4）──
    // 弹窗内非可聚焦区域（页脚空白、属性行、内边距）点一下就把焦点丢到 body：此后
    // 键入既放不进详情区、也不再是"看得见的地方在输"。这里只回收"掉到 body"那一种。
    const isEditableTarget = (el: EventTarget | null): el is HTMLElement => {
        if (!(el instanceof HTMLElement)) return false;
        return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable;
    };
    const handleModalFocusCapture = (event: React.FocusEvent<HTMLDivElement>) => {
        if (isEditableTarget(event.target)) {
            lastEditableRef.current = event.target;
        }
    };
    const handleModalBlurCapture = (event: React.FocusEvent<HTMLDivElement>) => {
        // 焦点在弹窗内控件之间移动（relatedTarget 非空）时不干预；只有掉到 body 才回收。
        if (event.relatedTarget != null) return;
        const last = lastEditableRef.current;
        if (last == null) return;
        requestAnimationFrame(() => {
            if (!stateRef.current.open) return;
            if (document.activeElement !== document.body) return;
            if (!last.isConnected) return;
            last.focus();
        });
    };
    const handleDetailCompositionStart = () => {
        if (detailCompositionEndRafRef.current != null) {
            window.cancelAnimationFrame(detailCompositionEndRafRef.current);
            detailCompositionEndRafRef.current = null;
        }
        detailComposingRef.current = true;
    };
    const handleDetailCompositionEnd = () => {
        if (detailCompositionEndRafRef.current != null) {
            window.cancelAnimationFrame(detailCompositionEndRafRef.current);
        }
        // 用 rAF 而非 setTimeout(0)：合成刚结束那一帧浏览器还要把结果落到 value 上，
        // 同帧重算联动会拿到旧文本（composer 的 handleCompositionEnd 同因同法）。
        detailCompositionEndRafRef.current = window.requestAnimationFrame(() => {
            detailCompositionEndRafRef.current = null;
            detailComposingRef.current = false;
            setDetailCompositionTick((v) => v + 1);
        });
    };

    return (
        <Modal
            ref={modalRef}
            // 尺寸由 modalSize state 驱动：用户 resize 后写成 px 精确尺寸，再次打开沿用；
            // 首次打开用兜底值（max(500px, min(85vw,900px)) / max(350px, min(78vh,620px))）。
            // min-w/min-h 写死，避免用户拖太小后塌缩；max-w/max-h 留屏幕边界。
            className={`commontext-compose-modal pt-6 pb-3`}
            style={{
                width: modalSize.w,
                height: modalSize.h,
                minWidth: `${ComposeModalMinW}px`,
                minHeight: `${ComposeModalMinH}px`,
                maxWidth: "96vw",
                maxHeight: "92vh",
            }}
            onClose={close}
            onClickBackdrop={close}
        >
            <div
                className="flex flex-col gap-2 flex-1 min-h-0"
                style={{ overflow: "hidden" }}
                data-commontext-modal-root=""
                onFocusCapture={handleModalFocusCapture}
                onBlurCapture={handleModalBlurCapture}
            >
                {/* Header —— 副标题已于 11-20（compose-polish R1）移除：弹窗自身的
                    交互已是自解释的，常驻教程文案只占纵向空间。 */}
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-base font-semibold">{t("commontext:compose.title")}</div>
                    <HubViewSwitcherBar
                        activeView={activeHubView}
                        pendingCount={hubPendingCount}
                        onSelectView={setActiveHubView}
                        dynamicViews={hubDynamicViews}
                    />
                </div>

                {activeHubView !== "text" ? (
                    <HubWorkspace
                        view={activeHubView}
                        onPendingCountChange={setHubPendingCount}
                        onLayoutViewsChange={setHubDynamicViews}
                    />
                ) : (
                    <>

                {/* Editor 包裹层：收起/展开按钮贴右上角，不占正文布局；点击不抢 editor 焦点。 */}
                <div className="relative shrink-0" data-commontext-editor-wrap="">
                    <button
                        type="button"
                        data-commontext-editor-toggle=""
                        aria-pressed={editorExpanded}
                        aria-label={
                            editorExpanded
                                ? t("commontext:compose.collapseEditor")
                                : t("commontext:compose.expandEditor")
                        }
                        title={
                            editorExpanded
                                ? t("commontext:compose.collapseEditorFull")
                                : t("commontext:compose.expandEditor")
                        }
                        // 不抢焦点：点按钮不触发 editor blur 的折叠计时，也不打断中文输入。
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={(event) => {
                            event.preventDefault();
                            toggleEditorCollapse();
                        }}
                        className={
                            "absolute right-1.5 top-1.5 z-10 inline-flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-hoverbg hover:text-primary cursor-pointer " +
                            (editorManuallyCollapsed ? "bg-modalbg/90 text-accent" : "bg-modalbg/70 text-secondary/50")
                        }
                    >
                        <i
                            className={
                                "fa fa-solid text-[10px] " + (editorExpanded ? "fa-chevron-up" : "fa-chevron-down")
                            }
                        />
                    </button>
                    <textarea
                        ref={editorRef}
                        // 验证台靠这个属性稳定拿到 editor（弹窗里还有详情 textarea）。
                        data-commontext-composer=""
                        // 展开态上限由 editorMaxHeight 动态给（随弹窗高度缩放），不再写死 max-h-[280px]；
                        // 收起态显式给 height：React 只在收起时设置这个 prop，展开时移除它——
                        // 这样既盖掉拖高留下的 inline 高度，又不影响展开后的拖高持久。
                        style={
                            editorExpanded
                                ? { maxHeight: editorMaxHeight }
                                : { height: `${EDITOR_COLLAPSED_HEIGHT_PX}px` }
                        }
                        className={
                            "block w-full resize-y rounded border border-border bg-[var(--form-element-bg-color)] text-[var(--form-element-text-color)] text-sm font-mono p-2 focus:outline-none focus:border-accent leading-relaxed " +
                            (editorExpanded
                                ? "min-h-[120px] overflow-y-auto overflow-x-hidden"
                                : "min-h-0 h-9 resize-none overflow-hidden whitespace-nowrap leading-5")
                        }
                        rows={editorExpanded ? undefined : 1}
                        value={state.editor}
                        onChange={(event) => {
                            const value = event.currentTarget.value;
                            // expanded 只由 onFocus 拉起、onBlur 依据文本收回——onChange 不去重置它，
                            // 否则用户在聚焦态敲普通字符（无换行）会被立即打回单行高度，
                            // 出现"聚焦时展开、一开始编辑又缩回"的闪烁。
                            setEditor(value, event.currentTarget.selectionStart ?? value.length);
                        }}
                        onFocus={() => {
                            // 取消还未触发的折叠延时，避免 editor 间切换/快速回流时被误塌。
                            if (editorCollapseTimerRef.current != null) {
                                window.clearTimeout(editorCollapseTimerRef.current);
                                editorCollapseTimerRef.current = null;
                            }
                            if (!editorManuallyCollapsed) setEditorExpandedAnimated(true);
                        }}
                        onBlur={(event) => {
                            // 手动收起态不受失焦折叠判定影响——多行草稿否则会一直保持展开。
                            if (editorManuallyCollapsed) return;
                            // 给 600ms 缓冲：让用户能从 editor 移动到下方 Send/Copy 等按钮，
                            // 期间 editor 暂时失焦但还未塌回单行，避免按钮还未点中 editor 已缩。
                            // 用事件目标当前值而非 state.editor，避开闭包陷阱拿到旧 text 导致失焦不收回。
                            const valueHasNewline = event.currentTarget.value.includes("\n");
                            if (editorCollapseTimerRef.current != null) {
                                window.clearTimeout(editorCollapseTimerRef.current);
                            }
                            editorCollapseTimerRef.current = window.setTimeout(() => {
                                editorCollapseTimerRef.current = null;
                                setEditorExpandedAnimated(valueHasNewline);
                            }, 600);
                        }}
                        onSelect={(event) => updateEditorCaret(event.currentTarget)}
                        onPaste={handleEditorPaste}
                        onKeyDown={handleEditorKeyDown}
                        onCompositionStart={handleCompositionStart}
                        onCompositionEnd={handleCompositionEnd}
                        placeholder={t("commontext:compose.editorPlaceholder")}
                        spellCheck={false}
                    />
                    {!editorExpanded && editorCollapsedOverflow && (
                        <div
                            data-commontext-editor-overflow=""
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-1 right-1 top-1 w-8 rounded-r bg-gradient-to-l from-[var(--form-element-bg-color)] to-transparent"
                        />
                    )}
                </div>

                {/* Action row */}
                <div className="shrink-0 flex items-center gap-2">
                    <button
                        type="button"
                        title={
                            state.editor.trim() === ""
                                ? t("commontext:compose.filterEnable")
                                : state.editorFilterDismissed
                                  ? t("commontext:compose.filterActive")
                                  : t("commontext:compose.filterStop")
                        }
                        disabled={state.editor.trim() === ""}
                        onClick={() =>
                            update({ editorFilterDismissed: !state.editorFilterDismissed, selectedIndex: 0 })
                        }
                        className={
                            "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded transition-colors " +
                            (state.editor.trim() === ""
                                ? "text-secondary/40 cursor-default"
                                : state.editorFilterDismissed
                                  ? "text-secondary hover:bg-hoverbg hover:text-primary cursor-pointer"
                                  : "text-accent bg-actionsoft hover:bg-actionsoft cursor-pointer")
                        }
                    >
                        <i className="fa fa-solid fa-filter text-[12px]" />
                    </button>
                    <Button
                        className="grey"
                        disabled={state.editor.trim() === ""}
                        onClick={handleClearEditor}
                        title={t("commontext:compose.clearEditor")}
                    >
                        <i className="fa fa-solid fa-eraser" />
                    </Button>
                    <Button className="grey" onClick={handleSaveDialog} title={t("commontext:compose.addItem")}>
                        <i className="fa fa-solid fa-plus" />
                    </Button>
                    <Button className="grey" onClick={handleCopy} title={t("commontext:compose.copyEditor")}>
                        <i className="fa fa-regular fa-copy" />
                    </Button>
                    <CommontextSendButton text={state.editor} onSent={close} onStatus={setStatus} />
                    {editorTags.length > 0 && (
                        <SessionTagChips
                            tags={editorTags.slice(0, MAX_TAG_CHIPS)}
                            removable
                            onRemove={removeEditorTag}
                            className="min-w-0 flex-1"
                        />
                    )}
                    <span
                        data-commontext-draft-status={draftStatus}
                        className={"shrink-0 text-[11px] text-muted " + (draftStatus === "idle" ? "hidden" : "")}
                    >
                        {draftStatus === "saved" ? t("commontext:compose.draftSaved") : ""}
                    </span>
                    {state.status && (
                        <span
                            className={
                                state.statusKind === "err"
                                    ? "text-xs text-error"
                                    : state.statusKind === "ok"
                                      ? "text-xs text-success"
                                      : "text-xs text-muted"
                            }
                        >
                            {state.status}
                        </span>
                    )}
                </div>

                {/* Master-Detail: 左列表与右详情共用同一个圆角矩形容器，中间只一条 border-r 软分隔线
                    （对齐 .mockup/_to-keep/commontext-compose-modal-improved.html 的 .md-body）。 */}
                <div
                    ref={masterDetailRef}
                    className="min-h-0 flex-1 flex border border-border rounded overflow-hidden"
                >
                    {sidebarCollapsed ? (
                        <div
                            data-commontext-sidebar-collapsed="1"
                            className="shrink-0 w-7 flex flex-col items-center pt-2 border-r border-border bg-modalbg"
                        >
                            <button
                                type="button"
                                data-commontext-sidebar-expand=""
                                title={t("commontext:compose.expandList")}
                                aria-label={t("commontext:compose.expandList")}
                                onClick={() => toggleSidebarCollapsed(false)}
                                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-secondary hover:bg-hover hover:text-primary"
                            >
                                <i className="fa fa-solid fa-angles-right text-[11px]" />
                            </button>
                        </div>
                    ) : (
                        <>
                            {/* 左：列表 —— 支持拖拽调宽（240..620px）与折叠收起 */}
                            <div
                                data-commontext-sidebar=""
                                style={{ width: sidebarWidth }}
                                className="shrink-0 min-w-[240px] max-w-[620px] flex flex-col bg-modalbg overflow-hidden"
                            >
                                <div
                                    className="shrink-0 p-2 border-b border-border"
                                    onCompositionStart={handleCompositionStart}
                                    onCompositionEnd={handleCompositionEnd}
                                >
                                    <div className="flex items-center gap-1.5">
                                        <div className="min-w-0 flex-1">
                                            <InputGroup>
                                                <Input
                                                    ref={searchInputRef}
                                                    value={state.manualQuery}
                                                    onChange={setManualQuery}
                                                    onKeyDown={handleSearchKeyDown}
                                                    placeholder={
                                                        state.editor.trim() !== ""
                                                            ? t("commontext:compose.searchOverridePlaceholder")
                                                            : t("commontext:compose.searchPlaceholder")
                                                    }
                                                />
                                                <InputRightElement>
                                                    <i className="fa-regular fa-magnifying-glass" />
                                                </InputRightElement>
                                            </InputGroup>
                                        </div>
                                        <button
                                            type="button"
                                            data-commontext-sidebar-collapse=""
                                            title={t("commontext:compose.collapseList")}
                                            aria-label={t("commontext:compose.collapseList")}
                                            onClick={() => toggleSidebarCollapsed(true)}
                                            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded border border-border/70 bg-surface-soft text-secondary hover:bg-hover hover:text-primary"
                                        >
                                            <i className="fa fa-solid fa-angles-left text-[11px]" />
                                        </button>
                                    </div>
                            {allItems.length > 0 && (
                                /* 筛选条（2026-11-21）：四层收敛成一行 —— 创建者分段 / 机器 / 排序 / 无标签 /
                                   标签条 / 清空。控件同高 26px、同圆角、同 6px 间距；窄列靠 flex-wrap
                                   自然折行（不写死断点：列宽由弹窗拖拽决定，媒体断点在这里没用）。
                                   data-commontext-source-row 仍是这一整条的锚点。 */
                                <div
                                    className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5"
                                    data-commontext-source-row=""
                                >
                                    {/* 创建者三档：分段控件（同一壳、内部只靠底色分隔） */}
                                    <div
                                        role="group"
                                        aria-label={t("commontext:compose.filterCreator")}
                                        className="inline-flex h-[26px] shrink-0 items-center overflow-hidden rounded-md border border-border bg-surface-soft"
                                    >
                                        {CommonTextCreatorFilters.map((option) => {
                                            const active = option.key === state.creatorFilter;
                                            return (
                                                <button
                                                    key={option.key}
                                                    type="button"
                                                    data-commontext-creator={option.key}
                                                    aria-pressed={active}
                                                    title={t(option.labelKey)}
                                                    aria-label={t(option.labelKey)}
                                                    onClick={() =>
                                                        setState((cur) => ({
                                                            ...cur,
                                                            creatorFilter: option.key,
                                                            selectedIndex: 0,
                                                        }))
                                                    }
                                                    className={
                                                        "inline-flex h-full items-center gap-1 px-2 text-[11px] leading-none cursor-pointer transition-colors " +
                                                        (active
                                                            ? "bg-actionsoft text-actionsofttext"
                                                            : "text-secondary hover:bg-hover hover:text-primary")
                                                    }
                                                >
                                                    <i className={option.icon + " text-[10px]"} />
                                                    <span
                                                        className="tabular-nums"
                                                        data-commontext-creator-count={option.key}
                                                    >
                                                        {creatorCounts[option.key]}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {/* 机器筛选：统一 AppSelect（值通道仍是隐藏原生 select，验证台口径不变），
                                        外壳与创建者分段同高同圆角，激活非 any 时 accent 底色。 */}
                                    {deviceSummaries.length > 1 && (
                                        <div
                                            data-commontext-device-chip=""
                                            title={t("commontext:compose.filterComputerTitle")}
                                            className={
                                                "inline-flex h-[26px] min-w-0 max-w-[200px] shrink items-center gap-1 rounded-md border pr-0.5 text-[11px] leading-none transition-colors " +
                                                (state.deviceFilter === "any"
                                                    ? "border-border bg-surface-soft text-secondary"
                                                    : "border-accent/50 bg-actionsoft text-accent")
                                            }
                                        >
                                            <i className="fa-solid fa-computer ml-1.5 shrink-0 text-[10px]" />
                                            <AppSelect
                                                variant="bare"
                                                size="xs"
                                                className="min-w-0"
                                                data-commontext-device=""
                                                ariaLabel={t("commontext:compose.filterComputer")}
                                                value={state.deviceFilter}
                                                onChange={(nextDevice) =>
                                                    setState((cur) => ({
                                                        ...cur,
                                                        deviceFilter: nextDevice,
                                                        selectedIndex: 0,
                                                    }))
                                                }
                                                options={[
                                                    { value: "any", label: t("commontext:compose.anyComputer") },
                                                    ...deviceSummaries.map((d) => ({
                                                        value: d.deviceid,
                                                        label: `${d.devicename} (${d.count})`,
                                                    })),
                                                ]}
                                            />
                                        </div>
                                    )}
                                    {/* 排序（R4）：从 5 个裸图标换成「显示当前排序名」的 chip 菜单。
                                        值通道仍是隐藏原生 select（data-commontext-sort），验证台与 CDP
                                        靠 .value + change 驱动；搜索态 disabled 并给出原因。 */}
                                    <div
                                        data-commontext-sort-chip=""
                                        title={
                                            relevanceActive
                                                ? t("commontext:compose.sortDisabledTitle")
                                                : t("commontext:compose.sortList")
                                        }
                                        className={
                                            "inline-flex h-[26px] shrink-0 items-center gap-1 rounded-md border pl-1.5 pr-0.5 text-[11px] leading-none transition-colors " +
                                            (relevanceActive
                                                ? "border-border bg-surface-soft text-secondary/50"
                                                : "border-border bg-surface-soft text-secondary")
                                        }
                                    >
                                        <i className="fa-solid fa-arrow-down-wide-short shrink-0 text-[10px]" />
                                        <AppSelect
                                            variant="bare"
                                            size="xs"
                                            className="min-w-0"
                                            data-commontext-sort=""
                                            ariaLabel={t("commontext:compose.sortList")}
                                            disabled={relevanceActive}
                                            value={state.sortKey}
                                            onChange={handleSortChange}
                                            options={CommonTextSortOptions.map((option) => ({
                                                value: option.key,
                                                label: t(option.labelKey),
                                            }))}
                                        />
                                    </div>
                                    {relevanceActive && (
                                        <span
                                            data-commontext-sort-relevance=""
                                            role="img"
                                            aria-label={t("commontext:compose.relevanceAria")}
                                            title={t("commontext:compose.relevanceTitle")}
                                            className="inline-flex h-[26px] shrink-0 items-center gap-1 rounded-md bg-actionsoft px-1.5 text-accent"
                                        >
                                            <i className="fa fa-solid fa-wand-magic-sparkles text-[10px]" />
                                        </span>
                                    )}
                                    {/* 无标签 */}
                                    <button
                                        type="button"
                                        onClick={toggleUntagged}
                                        title={t("commontext:compose.showUntagged")}
                                        className={
                                            "inline-flex h-[26px] max-w-full shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] leading-none cursor-pointer transition-colors " +
                                            (state.untaggedOnly
                                                ? "border-transparent bg-accent/10 text-accent"
                                                : "border-border bg-surface-soft text-secondary hover:bg-hover hover:text-primary")
                                        }
                                    >
                                        <i className="fa-regular fa-square text-[10px]" />
                                        <span className="truncate">{t("commontext:compose.untagged")}</span>
                                        <span className="text-[10px] opacity-70">{untaggedCount}</span>
                                    </button>
                                    {/* 标签条：单行横向滚动 + 右缘渐隐（以前 flex-wrap，标签一多就把
                                        「无标签」和排序挤到下一排）。 */}
                                    {tagSummaries.length > 0 && (
                                        <div
                                            className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
                                            style={{
                                                scrollbarWidth: "none",
                                                maskImage:
                                                    "linear-gradient(90deg, #000 calc(100% - 18px), transparent)",
                                                WebkitMaskImage:
                                                    "linear-gradient(90deg, #000 calc(100% - 18px), transparent)",
                                            }}
                                        >
                                            <SessionTagChips
                                                tags={tagSummaries.map((s) => s.tag)}
                                                selectedTags={state.selectedTags}
                                                countMap={(() => {
                                                    const m = new Map<string, number>();
                                                    for (const s of tagSummaries) m.set(s.tag.toLowerCase(), s.count);
                                                    return m;
                                                })()}
                                                onClick={toggleTag}
                                                nowrap
                                                className="min-w-0"
                                            />
                                        </div>
                                    )}
                                    {/* 有筛选生效时才出现：一次清空创建者 / 机器 / 标签 / 无标签 */}
                                    {filterBarDirty && (
                                        <button
                                            type="button"
                                            data-commontext-filter-reset=""
                                            onClick={clearAllFilters}
                                            title={t("commontext:compose.clearFilters")}
                                            aria-label={t("commontext:compose.clearFilters")}
                                            className="inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md border border-transparent text-secondary transition-colors hover:bg-hover hover:text-primary cursor-pointer"
                                        >
                                            <i className="fa-solid fa-xmark text-[11px]" />
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                        <div
                            ref={listScrollRef}
                            className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col"
                            tabIndex={0}
                            onKeyDown={handleListKeyDown}
                            data-commontext-total={filteredItems.length}
                            data-commontext-window={`${listWindow.start}-${listWindow.end}`}
                            onScroll={COMMONTEXT_PERF_WINDOWING_ENABLED ? handleListScroll : undefined}
                            // 列表区有 tabIndex={0} 才能接键盘上下键，但也意味着鼠标点一下它就会
                            // 抢走 activeElement——上方 editor 的中文输入正合到一半时这是把焦点甩飞
                            // 的第二条暗道。mousedown 上 preventDefault 让"鼠标点列表"不再改焦点，
                            // click/键盘导航都不受影响。
                            onMouseDown={(e) => e.preventDefault()}
                        >
                            {filteredItems.length === 0 ? (
                                <div className="flex flex-1 min-h-[80px] items-center justify-center gap-2 text-secondary text-sm">
                                    <i className="fa fa-regular fa-quote-left text-xl opacity-60" />
                                    <div>{emptyListMessage}</div>
                                </div>
                            ) : (
                                <>
                                    {COMMONTEXT_PERF_WINDOWING_ENABLED && listWindow.start > 0 && (
                                        // 占位也是 flex 子项：不只被自身压缩，还会被摊薄到 0，
                                        // 让滚动高度与虚拟窗口脱钩（滚动条乱跳 / 跳到底部）。
                                        <div
                                            className="shrink-0"
                                            style={{ height: listWindow.start * ROW_HEIGHT }}
                                            aria-hidden="true"
                                        />
                                    )}
                                    {filteredItems.slice(listWindow.start, listWindow.end).map((item, index) => {
                                        const absoluteIndex = listWindow.start + index;
                                        if (COMMONTEXT_PERF_WINDOWING_ENABLED) {
                                            return (
                                                <CommonTextRow
                                                    key={item.id}
                                                    item={item}
                                                    index={absoluteIndex}
                                                    selected={state.selectedIndex === absoluteIndex}
                                                    nowMinute={nowMinute}
                                                    language={i18n.language}
                                                    onSelect={handleRowSelect}
                                                    onApprove={handleApprovePendingItem}
                                                    onReject={handleRejectPendingItem}
                                                />
                                            );
                                        }
                                        // 窗口化关闭时保留旧行 DOM，作为逐字节回滚基线。
                                        const metaTooltip = describeCommonTextTime(item);
                                        return (
                                            <div
                                                key={item.id}
                                                data-common-text-index={index}
                                                // 验证台按标题定位行：DOM 次序即真实排序结果，便于断言重排。
                                                data-commontext-title={item.title}
                                                className={
                                                    // shrink-0 与窗口化分支同因：同为 flex 列容器的子项，
                                                    // 不加会在行内容超出时被压缩（回滚基线样式必须一致）。
                                                    "shrink-0 group flex items-start gap-1.5 border-l-2 px-3 py-2 cursor-pointer transition-colors " +
                                                    (state.selectedIndex === index
                                                        ? "border-actionsoftborder bg-actionsoft"
                                                        : "border-transparent hover:bg-hoverbg")
                                                }
                                                // hover 仅高亮行、不联动右侧详情：避免鼠标在列表里扫过时右侧
                                                // 详情随每一行跳变。详情只在 click 时进编辑态。这里绝不能
                                                // setState(尤 selectedIndex)：每次 setState 触发整弹窗重渲染，
                                                // 上方 editor 的 textarea 会被 React 重新过一遍 DOM，正在用
                                                // 中文输入法合到一半的拼音就这一过被打飞，光标丢、字打不进。
                                                // 视觉上鼠标 hover 走下面 "hover:bg-hoverbg" 兜底，无需这里做事。
                                                onClick={() => handleListItemClick(item)}
                                            >
                                                <div className="pt-0.5 w-4 shrink-0 text-secondary">
                                                    {item.pinned ? (
                                                        <i className="fa fa-solid fa-thumbtack text-[11px]" />
                                                    ) : null}
                                                </div>
                                                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                                    <div className="flex min-w-0 items-center gap-1.5">
                                                        <span className="flex min-w-0 flex-1 items-center gap-1.5">
                                                            <span className="min-w-0 truncate text-xs font-medium">
                                                                {item.title}
                                                            </span>
                                                            <CommonTextSyncDot item={item} />
                                                        </span>
                                                        <span
                                                            data-commontext-creator-badge={getCommonTextCreatorKind(
                                                                item
                                                            )}
                                                            title={describeCommonTextSource(item)}
                                                            className={
                                                                "ml-auto inline-flex max-w-[96px] shrink-0 items-center gap-1 rounded-sm border px-1 py-px text-[9.5px] leading-none " +
                                                                (getCommonTextCreatorKind(item) === "agent"
                                                                    ? "border-sky-500/30 bg-sky-500/10 text-sky-300"
                                                                    : "border-orange-400/30 bg-orange-400/10 text-orange-300")
                                                            }
                                                        >
                                                            <i
                                                                className={
                                                                    getCommonTextCreatorKind(item) === "agent"
                                                                        ? "fa-solid fa-robot text-[8px]"
                                                                        : "fa-solid fa-user text-[8px]"
                                                                }
                                                            />
                                                            <span className="min-w-0 truncate">
                                                                {describeCommonTextCreatorName(item)}
                                                            </span>
                                                        </span>
                                                    </div>
                                                    <div className="flex min-w-0 items-center gap-1.5">
                                                        <div className="min-w-0 flex-1 truncate text-[11px] leading-4 text-secondary">
                                                            {makePreview(item.text)}
                                                        </div>
                                                        {(item.tags?.length ?? 0) > 0 && (
                                                            <div className="mt-0 min-w-0 max-w-[52%] shrink-0 overflow-hidden">
                                                                <SessionTagChips
                                                                    tags={item.tags?.slice(0, 4)}
                                                                    nowrap
                                                                    className="justify-end"
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                {/* 右侧固定宽槽：「次数 + 更新时间」列常显（R4：行内插入按钮已移除）。
                                                尺寸约束：次数行 10px + gap 2px + 方块 12px = 24px ≤ h-7(28px)。 */}
                                                <div
                                                    className="relative shrink-0 self-center w-[58px] h-7 flex items-center justify-end"
                                                    data-commontext-meta=""
                                                >
                                                    <div
                                                        className="flex flex-col items-end gap-0.5 whitespace-nowrap text-[10px] leading-none tabular-nums text-secondary"
                                                        title={metaTooltip}
                                                    >
                                                        <span
                                                            data-commontext-usage={item.usagecount ?? 0}
                                                            className={
                                                                "inline-flex items-center gap-1 " +
                                                                ((item.usagecount ?? 0) === 0 ? "text-muted" : "")
                                                            }
                                                            title={i18n.t("commontext:compose.usedTimes", {
                                                                count: item.usagecount ?? 0,
                                                            })}
                                                        >
                                                            {/* 计数不再配图标：那个循环箭头读起来是「重来/重跑」，
                                                            与「这条被用过多少次」不是一回事。同一右槽第二行已改成
                                                            「方块 + 时间数字」的纯数字列，计数留纯数字反而最安静、
                                                            也对齐了 tabular-nums 的右边界。 */}
                                                            {item.usagecount ?? 0}
                                                        </span>
                                                        <span
                                                            data-commontext-updated=""
                                                            className="inline-flex items-center gap-1"
                                                        >
                                                            {/* 图形 + 数字双出口：方块管「扫一眼比大小」（填充高度 + 浓度
                                                            双通道，5 档在 12px 里都能分开），紧跟着的数字管「精确到
                                                            第几天」——悬停才会显形的时间等于没有时间，而 `4h ago`
                                                            那种整句在扫视时要逐个读字。取 `3d` / `12m` 这种最短形式，
                                                            先把 `ago` 去掉：同一列里所有值都是「多久以前」。 */}
                                                            <CommonTextFreshnessSquare
                                                                tier={commonTextFreshnessTier(item)}
                                                                title={i18n.t("commontext:compose.updatedTitle", {
                                                                    time: compactCommonTextTime(item.updatedat, true),
                                                                })}
                                                                ariaLabel={i18n.t("commontext:compose.updatedAria", {
                                                                    time: formatSessionRelativeTime(item.updatedat),
                                                                })}
                                                            />
                                                            <span data-commontext-updated-rel="" aria-hidden="true">
                                                                {formatCommonTextFreshnessCompact(item.updatedat)}
                                                            </span>
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {COMMONTEXT_PERF_WINDOWING_ENABLED && listWindow.end < filteredItems.length && (
                                        <div
                                            style={{ height: (filteredItems.length - listWindow.end) * ROW_HEIGHT }}
                                            aria-hidden="true"
                                        />
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                    <div
                        role="separator"
                        aria-orientation="vertical"
                        data-commontext-sidebar-resizer=""
                        title={t("commontext:compose.resizeList")}
                        onMouseDown={handleSidebarResizeStart}
                        onDoubleClick={() => updateSidebarWidth(340)}
                        className="shrink-0 w-1 cursor-col-resize border-r border-border bg-transparent hover:bg-accent/40 transition-colors"
                    />
                    </>
                    )}

                    {/* 右：详情 —— 与左侧共用 panel surface，靠中间分隔线组织层级 */}
                    <div className="flex-1 min-w-0 flex flex-col bg-modalbg overflow-hidden">
                        {detailItem == null ? (
                            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-muted text-[13px] px-5 py-10 text-center">
                                <i className="fa fa-regular fa-square text-[28px] opacity-40" />
                                <div>{t("commontext:compose.noItemSelected")}</div>
                                <div className="text-[11px] text-muted/70">
                                    <kbd className="px-1.5 py-0.5 rounded border border-border bg-surface-soft">
                                        Enter
                                    </kbd>{" "}
                                    {t("commontext:compose.enterHint")}
                                </div>
                            </div>
                        ) : (
                            <div className="flex-1 min-h-0 p-4 flex flex-col gap-2.5 overflow-y-auto">
                                {/* 详情区外层 padding+gap；属性行只用分隔线组织，不形成嵌套卡片。 */}
                                {/* 详情 head：Notion 式页面 —— page icon（emoji 槽）+ 大标题 + 右侧 Pin。
                                    icon 槽与标题同一行：icon 是条目的「脸」，单独一行会把它变成装饰。 */}
                                <div className="shrink-0 flex items-start gap-2">
                                    <div className="shrink-0 pt-0.5">
                                        <PageIconSlot
                                            emoji={state.detailEmoji}
                                            title={detailItem.title}
                                            onChange={(emoji) =>
                                                setState((cur) => ({ ...cur, detailEmoji: emoji, detailDirty: true }))
                                            }
                                        />
                                    </div>
                                    <input
                                        type="text"
                                        value={state.detailTitle}
                                        onChange={(e) =>
                                            setState((cur) => ({
                                                ...cur,
                                                detailTitle: e.target.value,
                                                detailDirty: true,
                                            }))
                                        }
                                        placeholder={t("commontext:compose.untitled")}
                                        className="flex-1 min-w-0 h-8 px-1 -ml-1 rounded border border-transparent bg-transparent text-[17px] font-semibold leading-8 hover:bg-surface-soft focus:outline-none focus:border-border focus:bg-modalbg transition-colors"
                                        spellCheck={false}
                                        data-commontext-detail-title=""
                                        onCompositionStart={handleDetailCompositionStart}
                                        onCompositionEnd={handleDetailCompositionEnd}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => fireAndForget(async () => handleDetailTogglePin())}
                                        title={
                                            detailItem.pinned
                                                ? t("commontext:compose.unpin")
                                                : t("commontext:compose.pinToTop")
                                        }
                                        className={
                                            "shrink-0 mt-0.5 w-8 h-8 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer " +
                                            (detailItem.pinned
                                                ? "border-accent bg-highlightbg text-accent"
                                                : "border-border bg-modalbg text-secondary hover:border-accent/70 hover:text-primary")
                                        }
                                    >
                                        <i className="fa fa-solid fa-thumbtack text-sm" />
                                    </button>
                                </div>

                                {/* 属性区：默认折叠成一行 icon+数字摘要（完整语义走 tooltip），
                                    chevron 展开完整 5 行网格。折叠把纵向空间留给 Text 正文。 */}
                                <div
                                    className="shrink-0 flex flex-col"
                                    data-commontext-properties={propertiesExpanded ? "expanded" : "collapsed"}
                                >
                                    <button
                                        type="button"
                                        data-commontext-properties-toggle=""
                                        aria-expanded={propertiesExpanded}
                                        title={
                                            propertiesExpanded
                                                ? t("commontext:compose.hideProperties")
                                                : t("commontext:compose.showAllProperties")
                                        }
                                        onClick={() => setPropertiesExpanded((v) => !v)}
                                        className="flex w-full min-w-0 items-center gap-2 rounded px-1 -mx-1 py-1 text-[11px] leading-5 text-secondary hover:bg-surface-soft transition-colors cursor-pointer"
                                    >
                                        {detailPropertySummary.map((s) => (
                                            <span
                                                key={s.key}
                                                data-commontext-properties-summary={s.key}
                                                title={s.title}
                                                // 标签可能很多：tags 项允许收缩并换行（flex-wrap），
                                                // 不把 creator/computer/updated 等项挤出视口。
                                                className={
                                                    "inline-flex min-w-0 items-center gap-1 " +
                                                    (s.key === "tags" ? "" : "shrink-0")
                                                }
                                            >
                                                <i className={"fa fa-solid text-[9px] " + s.iconClass + " " + s.icon} />
                                                {s.key === "tags" && detailTags.length > 0 ? (
                                                    // 与展开态同一个 chip 组件：两态样式/尺寸一致
                                                    <SessionTagChips
                                                        tags={detailTags}
                                                        selectedTags={detailTags}
                                                        className="min-w-0 flex-wrap"
                                                    />
                                                ) : (
                                                    <span className="truncate tabular-nums">{s.text}</span>
                                                )}
                                            </span>
                                        ))}
                                        <i
                                            className={
                                                "ml-auto shrink-0 fa fa-solid fa-chevron-right text-[9px] text-muted transition-transform " +
                                                (propertiesExpanded ? "rotate-90" : "")
                                            }
                                        />
                                    </button>
                                    {/* 展开态：label 定宽 + 值，行间只用细分隔线（不套卡片）。
                                        值与 label 各自独立类名——嵌套会继承 grid 项样式把行高压乱。
                                        Tags 行排在第一：Notion/Obsidian 式属性选择——值区可点，
                                        唤起共享 PropertyTagEditor 浮层（输入过滤/全库候选带计数/创建）。 */}
                                    {propertiesExpanded && (
                                        <div
                                            data-commontext-property="Tags"
                                            className="flex items-start gap-2 border-b border-border/40 py-1"
                                        >
                                            <div className="w-[104px] shrink-0 text-[10.5px] leading-5 text-muted">
                                                {t("commontext:compose.tags")}
                                            </div>
                                            <div
                                                ref={tagsValueRef}
                                                data-commontext-tags-value=""
                                                onClick={() => setTagsEditing(true)}
                                                title={t("commontext:compose.editTags")}
                                                className="-mx-1 min-w-0 flex-1 flex flex-wrap items-center gap-1 rounded px-1 py-0.5 text-[11px] leading-5 hover:bg-surface-soft transition-colors cursor-pointer"
                                            >
                                                {detailTags.length === 0 ? (
                                                    <span className="text-muted/70">
                                                        {t("commontext:compose.tagsEmpty")}
                                                    </span>
                                                ) : (
                                                    <SessionTagChips tags={detailTags} selectedTags={detailTags} />
                                                )}
                                            </div>
                                        </div>
                                    )}
                                    {propertiesExpanded &&
                                        detailProperties.map((prop) => (
                                            <div
                                                key={prop.label}
                                                data-commontext-property={prop.label}
                                                className="flex items-start gap-2 border-b border-border/40 py-1 last:border-b-0"
                                            >
                                                <div className="w-[104px] shrink-0 text-[10.5px] leading-5 text-muted">
                                                    {prop.label}
                                                </div>
                                                <div className="min-w-0 flex-1 text-[11px] leading-5 text-secondary">
                                                    {prop.value}
                                                </div>
                                            </div>
                                        ))}
                                </div>

                                {/* 详情 body：默认永远 textarea 形态（点选即编辑），卡片样式对齐原型尺寸；
                                    右上角轻量「预览/编辑」切换：预览态用只读 Markdown 渲染，
                                    切回编辑态 textarea 内容完整保留。
                                    最小高度挂在**包裹层**上（flex 项），不能挂 textarea 自己：
                                    后者拿到 `h-full` 后会用 min-height 硬撞出 flex 槽位，
                                    在窗口变矮时把下面属性行 / 按钮直接盖住（内容不会被自身裁掉）。
                                    包裹层长到 200px 后，超出部分由详情列的 `overflow-y-auto` 接管滚动。 */}
                                <div className="flex items-center justify-end gap-1">
                                    <button
                                        type="button"
                                        data-testid="commontext-detail-mode-edit"
                                        aria-pressed={detailPreviewMode === "edit"}
                                        onClick={() => setDetailPreviewMode("edit")}
                                        className={
                                            "cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition-colors " +
                                            (detailPreviewMode === "edit"
                                                ? "border-accent/50 bg-accentbg text-accent"
                                                : "border-border text-secondary hover:text-primary")
                                        }
                                    >
                                        {t("commontext:compose.detailModeEdit")}
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="commontext-detail-mode-preview"
                                        aria-pressed={detailPreviewMode === "preview"}
                                        onClick={() => setDetailPreviewMode("preview")}
                                        className={
                                            "cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition-colors " +
                                            (detailPreviewMode === "preview"
                                                ? "border-accent/50 bg-accentbg text-accent"
                                                : "border-border text-secondary hover:text-primary")
                                        }
                                    >
                                        {t("commontext:compose.detailModePreview")}
                                    </button>
                                </div>
                                <div className="flex-1 min-h-[200px]">
                                    {detailPreviewMode === "preview" ? (
                                        <div className="h-full min-h-0 overflow-y-auto overflow-x-hidden rounded-lg border border-border bg-[var(--form-element-bg-color)] p-[14px_16px]">
                                            <MarkdownReadonly
                                                text={state.detailText}
                                                compact
                                                testId="commontext-detail-markdown-preview"
                                                className="text-[13.5px] leading-[1.7] text-[var(--form-element-text-color)]"
                                            />
                                        </div>
                                    ) : (
                                        <textarea
                                            ref={detailTextRef}
                                            value={state.detailText}
                                            onChange={(e) =>
                                                setState((cur) => ({
                                                    ...cur,
                                                    detailText: e.target.value,
                                                    detailDirty: true,
                                                }))
                                            }
                                            onCompositionStart={handleDetailCompositionStart}
                                            onCompositionEnd={handleDetailCompositionEnd}
                                            placeholder={t("commontext:compose.textToInsert")}
                                            className="w-full h-full min-h-0 resize-none rounded-lg border border-border bg-[var(--form-element-bg-color)] text-[var(--form-element-text-color)] text-[13.5px] font-mono p-[14px_16px] leading-[1.7] focus:outline-none focus:border-accent"
                                            spellCheck={false}
                                        />
                                    )}
                                </div>

                                {/* Tags 属性浮层：共享 Wolai 式编辑器（md 预览/AISessions 同源）。
                                    portal 到 body + 视口钳位，不会被详情列窄宽挤压。 */}
                                {tagsEditing && (
                                    <PropertyValuePopover
                                        open
                                        anchor={tagsValueRef.current}
                                        onClose={() => setTagsEditing(false)}
                                    >
                                        <PropertyTagEditor
                                            items={detailTags}
                                            options={tagSummaries.map((s) => s.tag)}
                                            optionCounts={(() => {
                                                const counts: Record<string, number> = {};
                                                for (const s of tagSummaries) counts[s.tag.toLowerCase()] = s.count;
                                                return counts;
                                            })()}
                                            multiple
                                            placeholder={t("commontext:compose.tagSearchPlaceholder")}
                                            onChange={(items) => applyDetailTags(items)}
                                            onClose={() => setTagsEditing(false)}
                                        />
                                    </PropertyValuePopover>
                                )}

                                {/* 详情 footer：自动保存模式——无 Save/Cancel，仅行为条 + 右侧自动保存状态。
                                    不带 border-t，靠外层 gap 与上面分隔。 */}
                                <div className="shrink-0 flex items-center gap-1.5 flex-wrap">
                                    <CommontextSendButton
                                        text={detailItem.text}
                                        onSent={() => {
                                            fireAndForget(() => recordCommonTextUse(detailItem.id));
                                            close();
                                        }}
                                        onStatus={setStatus}
                                    />
                                    <Button
                                        className="grey"
                                        onClick={() => fireAndForget(async () => handleListItemCopy(detailItem))}
                                        title={t("commontext:compose.copyThis")}
                                    >
                                        <i className="fa fa-regular fa-copy mr-1" />
                                        {t("commontext:compose.copy")}
                                    </Button>
                                    {/* 插入入口：R4 之后行内悬浮插入按钮已移除，这里是唯一可见的插入动作
                                        （验证台 `commontext-meta-sort` 按 data-commontext-detail-insert 定位）。 */}
                                    <Button
                                        data-commontext-detail-insert=""
                                        onClick={() => handleInsertDetail(detailItem)}
                                        title={t("commontext:compose.insertAtCaret")}
                                    >
                                        <i className="fa fa-solid fa-arrow-up mr-1" />
                                        {t("commontext:compose.insert")}
                                    </Button>
                                    {/* 详情元信息：同步状态 / 创建 / 更新 / 最近使用 / 次数。
                                        R5：图标与文字统一 14px 高的 inline-flex 对齐（旧的 leading-none 让
                                        9px 图标坐在 10.5px 文字基线上，读取时看起来总偏低）；
                                        相对时间改用列表同一套紧凑字形（now / 5m / 1h / 3d）。 */}
                                    <div
                                        data-commontext-detail-meta=""
                                        className="flex items-center gap-2 text-[10.5px] tabular-nums text-secondary"
                                    >
                                        <span
                                            data-commontext-detail-sync={detailItem.syncstate ?? "pending"}
                                            className={
                                                "inline-flex h-[14px] items-center gap-1 leading-none " +
                                                (detailItem.syncstate === "synced" ? "text-accent" : "text-warn")
                                            }
                                            title={describeCommonTextSyncState(detailItem)}
                                        >
                                            <i
                                                className={
                                                    detailItem.syncstate === "synced"
                                                        ? // “点亮的云”：实心 + accent 色（并接页面其他 accent 图标）。
                                                          "fa fa-solid fa-cloud text-[10px]"
                                                        : "fa fa-solid fa-cloud-arrow-up text-[10px]"
                                                }
                                            />
                                            {detailItem.syncstate === "synced"
                                                ? t("commontext:compose.synced")
                                                : t("commontext:compose.pending")}
                                        </span>
                                        <span
                                            className="inline-flex h-[14px] items-center gap-1 leading-none"
                                            title={i18n.t("commontext:meta.timeCreated", {
                                                time: compactCommonTextTime(detailItem.createdat, true),
                                            })}
                                        >
                                            <i className="fa fa-regular fa-calendar-plus text-[10px]" />
                                            {compactCommonTextTime(detailItem.createdat)}
                                        </span>
                                        <span
                                            className="inline-flex h-[14px] items-center gap-1 leading-none"
                                            title={i18n.t("commontext:meta.timeUpdated", {
                                                time: compactCommonTextTime(detailItem.updatedat, true),
                                            })}
                                        >
                                            <i className="fa fa-solid fa-pen text-[10px]" />
                                            {formatCommonTextFreshnessCompact(detailItem.updatedat)}
                                        </span>
                                        <span
                                            className="inline-flex h-[14px] items-center gap-1 leading-none"
                                            title={i18n.t("commontext:meta.timeLastUsed", {
                                                time: compactCommonTextTime(detailItem.lastusedat, true),
                                            })}
                                        >
                                            <i className="fa fa-solid fa-clock-rotate-left text-[10px]" />
                                            {detailItem.lastusedat != null
                                                ? formatCommonTextFreshnessCompact(detailItem.lastusedat)
                                                : t("commontext:meta.never")}
                                        </span>
                                        <span
                                            data-commontext-detail-usage={detailItem.usagecount ?? 0}
                                            className="inline-flex h-[14px] items-center gap-1 leading-none"
                                            title={i18n.t("commontext:meta.usedTimes", {
                                                count: detailItem.usagecount ?? 0,
                                            })}
                                        >
                                            <i className="fa fa-solid fa-repeat text-[10px]" />
                                            {detailItem.usagecount ?? 0}
                                        </span>
                                    </div>
                                    <div className="ml-auto flex items-center gap-2.5">
                                        {saveStatus !== "idle" && (
                                            <span
                                                className={
                                                    "text-[11px] " +
                                                    (saveStatus === "err"
                                                        ? "text-error"
                                                        : saveStatus === "saved"
                                                          ? "text-success"
                                                          : "text-muted")
                                                }
                                                title={saveStatus === "err" ? saveStatusMsgRef.current : undefined}
                                            >
                                                {saveStatus === "saving"
                                                    ? t("commontext:compose.saving")
                                                    : saveStatus === "saved"
                                                      ? t("commontext:compose.saved")
                                                      : t("commontext:compose.saveFailed")}
                                            </span>
                                        )}
                                        <button
                                            type="button"
                                            title={t("commontext:compose.deleteThis")}
                                            className="shrink-0 h-7 w-7 inline-flex items-center justify-center rounded bg-transparent border-0 text-secondary hover:text-error hover:bg-error/10 transition-colors duration-150 cursor-pointer"
                                            onClick={() => fireAndForget(async () => handleListItemDelete(detailItem))}
                                        >
                                            <i className="fa fa-regular fa-trash-can text-[12px]" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                    </>
                )}
            </div>
        </Modal>
    );
});

CommonTextComposeModal.displayName = "CommonTextComposeModal";

function makePreview(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

export { CommonTextComposeModal };
