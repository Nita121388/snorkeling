// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { openAgentEmojiPicker } from "@/app/agent-persona/picker-host";
import { getTabDisplayMode, subscribeTabDisplayMode } from "@/app/agent-persona/tab-display-store";
import { useAgentPersonas } from "@/app/agent-persona/use-agent-personas";
import { useSessionEmojis } from "@/app/agent-persona/use-session-personas";
import { ackAgentStatus } from "@/app/agent-status/agent-status-ack";
import { agentStatusDoneAckStore } from "@/app/agent-status/agent-status-done-ack-store";
import { AgentStatusStore } from "@/app/agent-status/agent-status-store";
import type { AgentStatus } from "@/app/agent-status/agent-status-types";
import { BlockInfoCard } from "@/app/block/block-info-card";
import { isChatBlockMeta, isSessionDetailBlockMeta } from "@/app/block/block-info-card-meta";
import { heroHeaderName, webPageTitleFromMeta } from "@/app/block/block-title";
import {
    BlockComponentModel2,
    BlockProps,
    FullBlockProps,
    FullSubBlockProps,
    SubBlockProps,
} from "@/app/block/blocktypes";
import { BlockLockMetaKey, buildInlineTabContextMenu } from "@/app/block/inlinetab-contextmenu";
import { useBlockSessionTitle } from "@/app/block/use-block-session-title";
import { OriginMetaKey, parseOriginMeta } from "@/app/view/aisessions/origin-state";
import { InfoCardPortal, useInfoCardHover } from "@/app/element/info-card";
import { Tooltip } from "@/app/element/tooltip";
import { SessionOverviewModel } from "@/app/session-overview/session-overview-model";
import { uxCloseBlock } from "@/app/store/keymodel";
import { useTabModel } from "@/app/store/tab-model";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { getBlockDirtyAtom } from "@/app/view/preview/preview-dirty-state";
import { getAgentIcon } from "@/app/view/term/agent-logo";
import { isAgentTerminalMeta, normalizeAgentProvider } from "@/app/view/term/agent-meta";
import { resolveAgentSessionId } from "@/app/view/term/agent-session";
import { useWaveEnv } from "@/app/waveenv/waveenv";
import { ErrorBoundary } from "@/element/errorboundary";
import { CenteredDiv } from "@/element/quickelems";
import { i18n } from "@/i18n/config";
import { I18nModel, useActiveLocale } from "@/i18n/i18nmodel";
import type { LayoutNode } from "@/layout/index";
import { getLayoutModelForTabById, TileItemType, useDebouncedNodeInnerRect } from "@/layout/index";
import {
    getLayoutDataActiveBlockId,
    getLayoutDataBlockIds,
    InlineTabDragItem,
    InlineTabDragItemType,
    InlineTabDropResult,
} from "@/layout/lib/inlineTabs";
import { counterInc } from "@/store/counters";
import {
    getBlockComponentModel,
    globalStore,
    registerBlockComponentModel,
    unregisterBlockComponentModel,
} from "@/store/global";
import { makeORef } from "@/store/wos";
import { focusedBlockId, getElemAsStr } from "@/util/focusutil";
import { displayPath, isBlank, makeIconClass, useAtomValueSafe } from "@/util/util";
import clsx from "clsx";
import type { Atom } from "jotai";
import { atom, useAtomValue } from "jotai";
import {
    memo,
    Suspense,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import { useDrag, useDrop } from "react-dnd";
import { useTranslation } from "react-i18next";
import { minimizeGroupToFloat } from "./block-minimize";
import {
    getInlineTabRuntimeOpts,
    getRemainingInlineTabBlockIds,
    isConfirmedMissingInlineTabBlock,
    shouldWarmupInlineTabController,
} from "./block-recovery";
import "./block.scss";
import { BlockEnv } from "./blockenv";
import { BlockFrame } from "./blockframe";
import { makeViewModel } from "./blockregistry";
import { blockViewToIcon, blockViewToName } from "./blockutil";
import { InlineTabGroupAddButton } from "./inlinetab-addmenu";
import { blockPathLocality, buildAgentStatusDot, getAgentStatusDotInAtom } from "./inlinetab-agent-status";
import { InlineTabDropdownMenu } from "./inlinetab-dropdown";

/**
 * 读取 InlineTabLabel 所属 agent block 的 canonical agent status.
 *
 * 旧实现直接复用 TermViewModel.agentStatusAtom, 但 InlineTabBlock 只渲染 active 子 block,
 * 切走的 tab 的 ViewModel 被 dispose, atom 消失 → 非激活 tab 状态点不显示.
 * 现改用全局 AgentStatusStore: 它对每个 blockId 自带一份 GetAgentStatus + agentstatus 事件订阅,
 * 生命周期与 ViewModel 解耦. 通过 acquire/release 引用计数管理订阅, 关闭的 block 释放订阅.
 *
 * 仍复用已有 TermViewModel 那条订阅的 active 块: 它本身行为不变 (term-model.ts 自带一份 atom),
 * 这里仅用于补齐非激活 tab 的状态来源.
 */
function useInlineTabAgentStatus(blockId: string): AgentStatus | null {
    const store = AgentStatusStore.getInstance();
    const [statusAtom, setStatusAtom] = useState<Atom<AgentStatus | null> | Atom<Promise<AgentStatus | null>> | null>(
        null
    );
    useEffect(() => {
        const atom = store.acquire(blockId);
        setStatusAtom(atom);
        return () => {
            store.release(blockId);
        };
    }, [store, blockId]);
    return useAtomValueSafe(statusAtom);
}

function getViewElem(
    blockId: string,
    blockRef: React.RefObject<HTMLDivElement>,
    contentRef: React.RefObject<HTMLDivElement>,
    blockView: string,
    viewModel: ViewModel
): React.ReactElement {
    if (isBlank(blockView)) {
        return <CenteredDiv>{i18n.t("block:view.noView")}</CenteredDiv>;
    }
    if (viewModel.viewComponent == null) {
        return <CenteredDiv>{i18n.t("block:view.noViewComponent")}</CenteredDiv>;
    }
    const VC = viewModel.viewComponent;
    return <VC key={blockId} blockId={blockId} blockRef={blockRef} contentRef={contentRef} model={viewModel} />;
}

function basename(path: string): string {
    if (isBlank(path)) {
        return "";
    }
    // 兼容 Windows 反斜杠路径,统一按 POSIX 风格切分
    const posixPath = path.replace(/\\/g, "/");
    const normalized = posixPath.endsWith("/") && posixPath.length > 1 ? posixPath.slice(0, -1) : posixPath;
    return normalized.split("/").pop() || normalized;
}

function getElementDimensions(element: HTMLElement): Dimensions | undefined {
    if (!element) {
        return;
    }
    const rect = element.getBoundingClientRect();
    return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}

type InlineTabLabelProps = {
    nodeId: string;
    blockId: string;
    allBlockIds: string[];
    layoutData: TabLayoutData;
    isActive: boolean;
    duplicateIndex?: number;
    index: number;
    onActivate: () => void;
    onClose: () => void;
    onCloseOthers: () => void;
    onCloseOthersExceptLocked: () => void;
    onCloseAll: () => void;
    onCloseAllExceptLocked: () => void;
    onMinimizeGroup: () => void;
    lockedBlockIds: Set<string>;
    onRename: (title: string) => void;
    onReorder: (dragBlockId: string, hoverIndex: number) => void;
    onDragEnd: () => void;
    sourceStripRef: React.RefObject<HTMLDivElement>;
};

const InlineTabLabel = memo(
    ({
        nodeId,
        blockId,
        allBlockIds,
        layoutData,
        isActive,
        duplicateIndex,
        index,
        onActivate,
        onClose,
        onCloseOthers,
        onCloseOthersExceptLocked,
        onCloseAll,
        onCloseAllExceptLocked,
        onMinimizeGroup,
        lockedBlockIds,
        onRename,
        onReorder,
        onDragEnd,
        sourceStripRef,
    }: InlineTabLabelProps) => {
        const { t } = useTranslation("block");
        // `viewName` 回退用了 blockViewToName()（本地化视图名），memo 依赖里要带 locale。
        const activeLocale = useActiveLocale();
        const waveEnv = useWaveEnv<BlockEnv>();
        const blockData = useAtomValue(waveEnv.wos.getWaveObjectAtom<Block>(makeORef("block", blockId)));
        const blockView = useAtomValue(waveEnv.getBlockMetaKeyAtom(blockId, "view")) ?? "";
        const frameTitle = useAtomValue(waveEnv.getBlockMetaKeyAtom(blockId, "frame:title"));
        const filePath = typeof blockData?.meta?.["file"] === "string" ? blockData.meta["file"] : "";
        const connection = useAtomValue(waveEnv.getBlockMetaKeyAtom(blockId, "connection"));
        const customTitle = layoutData.blockTabTitles?.[blockId];
        const [isEditing, setIsEditing] = useState(false);
        const [draftTitle, setDraftTitle] = useState(customTitle ?? "");
        const inputRef = useRef<HTMLInputElement>(null);
        const tabRef = useRef<HTMLDivElement>(null);
        // 当前打开 tab 的标题跑马灯容器: 内容超过 max-width 时自动水平滚动展示全名
        // (广告/跑马灯效果), 宽度上限由 --inline-tab-active-max-width (block 宽度百分比) 决定.
        const scrollWrapRef = useRef<HTMLDivElement>(null);
        const [isMarquee, setIsMarquee] = useState(false);
        // Note/Agent 悬浮卡交互状态（目标元素 ref 复用 tabRef，tabRef 同时供 DnD 使用）
        const cardHover = useInfoCardHover({ placement: "bottom", targetRef: tabRef });
        const isLocked = ((blockData?.meta ?? {}) as Record<string, unknown>)[BlockLockMetaKey] === true;
        const dirtyAtom = useMemo(() => getBlockDirtyAtom(blockId), [blockId]);
        const isDirty = useAtomValue(dirtyAtom);
        const toggleLock = useCallback(() => {
            void RpcApi.SetMetaCommand(TabRpcClient, {
                oref: makeORef("block", blockId),
                meta: { [BlockLockMetaKey]: isLocked ? null : true } as unknown as MetaType,
            }).catch((e) => console.warn("failed to toggle block lock", e));
        }, [blockId, isLocked]);

        const sessionMeta = (blockData?.meta ?? {}) as Record<string, unknown>;
        const isSessionBlock = isSessionDetailBlockMeta(sessionMeta) || isChatBlockMeta(sessionMeta);
        const tabSessionId =
            typeof sessionMeta["aisessions:sessionid"] === "string"
                ? (sessionMeta["aisessions:sessionid"] as string)
                : "";
        // 只有当前激活的会话类 tab 才拉 summary（可能触发一次 RPC）；背景 tab 只读缓存。
        // origin 必须从 meta 解析：外部 dump 会话不传 origin 时标题永远查不到。
        const blockOrigin = parseOriginMeta(sessionMeta[OriginMetaKey]);
        const summaryTitle = useBlockSessionTitle(
            tabSessionId,
            connection ?? "",
            isActive && isSessionBlock,
            blockOrigin ?? undefined
        );

        // agent 类 Block: 由 block meta 解析 agent 的 provider / session id。
        // 必须在 resolvedTabSessionId 之前定义（后者依赖它），否则 TDZ 崩溃。
        const bindingResolution = useMemo(
            () => resolveAgentSessionId((blockData?.meta ?? {}) as Record<string, unknown>),
            [blockData?.meta]
        );
        const personas = useAgentPersonas();
        const sessionEmojis = useSessionEmojis();
        const agentStatus = useInlineTabAgentStatus(blockId);
        const agentIcon = useMemo(() => {
            const meta = blockData?.meta;
            if (!isAgentTerminalMeta(meta) && agentStatus == null) return null;
            // Mirror block header (term-model viewIcon): provider AND session id come
            // from either the persisted `agent:provider` / `agent:sessionid` meta OR
            // from the resolved command/agent-status provider. Blocks that haven't
            // persisted those keys yet (just created / bound / autoresume) still get
            // their brand logo (or a generic robot fallback) instead of falling back
            // to the plain terminal icon (INBOX L85).
            const explicitProvider = normalizeAgentProvider(meta?.["agent:provider"]);
            const resolvedProvider =
                explicitProvider === "agent"
                    ? normalizeAgentProvider(bindingResolution.provider || agentStatus?.provider)
                    : explicitProvider;
            const sessionId = (
                typeof meta?.["agent:sessionid"] === "string" && meta["agent:sessionid"] !== ""
                    ? meta["agent:sessionid"]
                    : bindingResolution.sessionId || agentStatus?.sessionId || null
            ) as string | null;
            const resolved = getAgentIcon(resolvedProvider, { meta, personas, sessionEmojis, sessionId });
            if (resolved != null) {
                return resolved;
            }
            return {
                kind: "logo" as const,
                icon: <i className="fa-sharp fa-solid fa-robot" />,
                iconColor: undefined as string | undefined,
            };
        }, [blockData?.meta, personas, sessionEmojis, bindingResolution, agentStatus]);

        const resolvedTabSessionId =
            (typeof sessionMeta["agent:sessionid"] === "string" ? sessionMeta["agent:sessionid"] : "") ||
            bindingResolution.sessionId ||
            agentStatus?.sessionId ||
            tabSessionId ||
            "";
        const emojiOnlyMode = useSyncExternalStore(
            subscribeTabDisplayMode,
            () => {
                const key = resolvedTabSessionId.trim();
                if (key === "") {
                    return false;
                }
                return getTabDisplayMode(key) === "emoji-only";
            },
            () => false
        );

        const defaultTitle = useMemo(() => {
            // 会话类 Block（会话详情 / GUI Chat）分层标题：
            // 1) 会话标题（user/ai/provider，后端已定优先级）
            // 2) 项目文件夹 basename（远端拼 connection）
            // 3) frame:title 兜底（"Session Details" / "New Session"）
            if (isSessionBlock) {
                if (!isBlank(summaryTitle)) {
                    return summaryTitle;
                }
                const cwd = typeof sessionMeta["cmd:cwd"] === "string" ? sessionMeta["cmd:cwd"] : "";
                const folderName = basename(cwd);
                if (!isBlank(folderName)) {
                    return isBlank(connection) ? folderName : `${folderName} · ${connection}`;
                }
            }
            if (!isBlank(frameTitle)) {
                return frameTitle;
            }
            // agent 类 Block: 显示项目文件夹最后一段名(本地); 远端拼 connection
            const agentMeta = isAgentTerminalMeta(blockData?.meta) ? blockData?.meta : null;
            if (agentMeta != null) {
                // Hero 登场块优先显示身份（hero:name = emoji + name）：据点目录名是磁盘
                // 不变量（目录名 == id，中文名 Hero 必然 hero-<hash8>），basename 会显示
                // 哈希目录名。用户手动 frame:title 改名仍在本函数之前、最高优先。
                const heroName = heroHeaderName(agentMeta);
                if (!isBlank(heroName)) {
                    return isBlank(connection) ? heroName : `${heroName} · ${connection}`;
                }
                const cwd = typeof agentMeta?.["cmd:cwd"] === "string" ? agentMeta["cmd:cwd"] : "";
                const folderName = basename(cwd);
                if (!isBlank(folderName)) {
                    return isBlank(connection) ? folderName : `${folderName} · ${connection}`;
                }
            }
            if (blockView === "preview" && !isBlank(filePath)) {
                return basename(filePath);
            }
            if (blockView === "term") {
                if (!isBlank(connection)) {
                    return connection;
                }
                const cwd = typeof blockData?.meta?.["cmd:cwd"] === "string" ? blockData.meta["cmd:cwd"] : "";
                const folderName = basename(cwd);
                if (!isBlank(folderName)) {
                    return folderName;
                }
            }
            // VCS Block: 显示路径最后一段; 无路径时只显示图标不显示文字
            if (blockView === "vcs") {
                const vcsPath = typeof blockData?.meta?.["vcs:path"] === "string" ? blockData.meta["vcs:path"] : "";
                return isBlank(vcsPath) ? "" : basename(vcsPath);
            }
            // web 块：页面自身声明的标题（webview page-title-updated 写入的 web:pagetitle）；
            // 用户手改 frame:title 已在上方提前返回，无声明时回退视图名。
            if (blockView === "web") {
                const pageTitle = webPageTitleFromMeta(blockData?.meta);
                if (pageTitle !== "") {
                    return pageTitle;
                }
            }
            return blockViewToName(blockView) || blockId.slice(0, 8);
        }, [
            blockId,
            blockView,
            connection,
            filePath,
            frameTitle,
            blockData?.meta,
            isSessionBlock,
            summaryTitle,
            activeLocale,
        ]);
        // 完整路径(供 hover tooltip 用): 仅 preview 读 meta.file, agent/term 读 cmd:cwd, 远端附 connection
        const fullPath = useMemo(() => {
            // 会话类 Block: hover tooltip 显示完整 projectPath(+ connection)。
            const sessionMeta = (blockData?.meta ?? {}) as Record<string, unknown>;
            if (isSessionDetailBlockMeta(sessionMeta) || isChatBlockMeta(sessionMeta)) {
                const cwd = typeof sessionMeta["cmd:cwd"] === "string" ? sessionMeta["cmd:cwd"] : "";
                if (!isBlank(cwd)) {
                    return isBlank(connection) ? cwd : `${cwd} · ${connection}`;
                }
            }
            const agentMeta = isAgentTerminalMeta(blockData?.meta) ? blockData?.meta : null;
            if (agentMeta != null) {
                const cwd = typeof agentMeta?.["cmd:cwd"] === "string" ? agentMeta["cmd:cwd"] : "";
                // 本地块展示用平台化分隔符（消掉 E:\root/id 混合斜杠）；
                // 远端 cwd 是 posix 路径，不能转，保持原样拼 connection。
                if (isBlank(cwd)) return "";
                if (isBlank(connection)) return displayPath(cwd);
                return `${cwd} · ${connection}`;
            }
            if (blockView === "preview" && !isBlank(filePath)) {
                return isBlank(connection) ? filePath : `${filePath} · ${connection}`;
            }
            // VCS Block: hover tooltip 显示完整路径
            if (blockView === "vcs") {
                const vcsPath = typeof blockData?.meta?.["vcs:path"] === "string" ? blockData.meta["vcs:path"] : "";
                return isBlank(vcsPath) ? "" : isBlank(connection) ? vcsPath : `${vcsPath} · ${connection}`;
            }
            return "";
        }, [blockId, blockView, connection, filePath, blockData?.meta]);
        const title = customTitle || defaultTitle;
        // hover tooltip: 优先展示完整路径(包含远程 connection 后缀); 用户已重命名时附 defaultTitle 表明归属
        const tooltip = useMemo(() => {
            if (!isBlank(fullPath)) {
                return customTitle ? `${customTitle} (${fullPath})` : fullPath;
            }
            return customTitle ? `${customTitle} (${defaultTitle})` : defaultTitle;
        }, [customTitle, defaultTitle, fullPath]);
        const displayTitle =
            duplicateIndex != null && duplicateIndex > 1 && !customTitle ? `${title} ${duplicateIndex}` : title;
        const showTitle = !(emojiOnlyMode && agentIcon != null);
        const iconClass = makeIconClass(blockViewToIcon(blockView), true);
        // 远程 badge: connection 非本地 (ssh:host / wsl://) 时在图标右上角点亮小圆点.
        // 标题刻意不追加连接名 (实测会把 tab 撑宽 ~55px, 提前触发溢出折叠), 连接名只在
        // hover tooltip (fullPath 已带 connection) 和 badge 的 title 里出现.
        const locality = useMemo(() => blockPathLocality(connection), [connection]);
        // agent 类 Block: Tab 标签上显示对应 agent 的品牌 logo / emoji 人格而不是通用 terminal 图标
        // 读取该 agent block 的 canonical status (复用 TermViewModel 已经订阅好的 atom),
        // 用于在 Tab 标签右侧渲染状态点. R 类 (working/blocked) 显眼状态点亮; 22 号方案新增
        // D 类 (非 idle → idle 跳变后未阅) 同样点亮, 用绿色呼吸表达"刚跑完可来看结果".
        // idle/unknown 默认不点亮, 但 D 触发后会以 is-done-unread 视觉盖过 is-idle 的灰蓝.
        // 与 Session Overview chip / term header pill 共享同一份 fingerprint atom
        // (SessionOverviewModel 单例上的 agentStatusAckedFpAtom), 任一 surface 点击
        // markAgentStatusAcked 时所有 surface 同帧 re-derive, 三处已读状态天然联动.
        // idle/unknown 不算 unread (isAgentStatusUnread 已处理).
        const overviewModel = SessionOverviewModel.getInstance();
        const ackedFpMap = useAtomValueSafe(overviewModel.agentStatusAckedFpAtom) ?? {};
        // D 类 done ack 走 agent-status 自有通道 (决策 6B), 与 R ack map 平行, 仅由 A 头部点击写入
        // (决策 2A) — 这里只读不写, B 处点击只 ack R (19 号方案既有行为), D 必须切回 block 点 A.
        const doneAckedAtMap = useAtomValueSafe(agentStatusDoneAckStore.doneAckedAtAtom) ?? {};
        const statusDot = useMemo(
            () => buildAgentStatusDot(agentStatus, blockId, ackedFpMap, doneAckedAtMap),
            [agentStatus, ackedFpMap, doneAckedAtMap, blockId]
        );

        useEffect(() => {
            if (isEditing) {
                setDraftTitle(customTitle ?? "");
                inputRef.current?.select();
            }
        }, [customTitle, isEditing]);

        // 检测活动标签内容是否超出宽度上限: 超出则启动跑马灯自动滚动 (内容像广告一样水平往复),
        // 并记录滚动距离。容器尺寸变化 (block 宽度 / 内容变化) 时重新测量。
        useEffect(() => {
            const wrap = scrollWrapRef.current;
            const tabEl = tabRef.current;
            if (!isActive || !wrap || !tabEl) {
                setIsMarquee(false);
                return;
            }
            const measure = () => {
                const distance = wrap.scrollWidth - wrap.clientWidth;
                if (distance > 1) {
                    tabEl.style.setProperty("--marquee-distance", `${distance}px`);
                    setIsMarquee(true);
                } else {
                    setIsMarquee(false);
                }
            };
            measure();
            const ro = new ResizeObserver(measure);
            ro.observe(wrap);
            return () => ro.disconnect();
        }, [isActive, displayTitle]);

        const commitRename = useCallback(() => {
            setIsEditing(false);
            onRename(draftTitle);
        }, [draftTitle, onRename]);

        const [{ isDragging }, dragInlineTab] = useDrag<
            InlineTabDragItem,
            InlineTabDropResult,
            { isDragging: boolean }
        >(
            () => ({
                type: InlineTabDragItemType,
                item: () => ({
                    sourceNodeId: nodeId,
                    blockId,
                    sourceIndex: index,
                    origin: "tab-label",
                    sourceRect: getElementDimensions(sourceStripRef.current),
                }),
                collect: (monitor) => ({
                    isDragging: monitor.isDragging(),
                }),
                end: onDragEnd,
            }),
            [blockId, index, nodeId, onDragEnd, sourceStripRef]
        );

        const [{ isOver }, dropInlineTab] = useDrop<InlineTabDragItem, InlineTabDropResult, { isOver: boolean }>(
            () => ({
                accept: InlineTabDragItemType,
                canDrop: (dragItem) => dragItem.sourceNodeId === nodeId && dragItem.origin === "tab-label",
                drop: (dragItem) => {
                    onReorder(dragItem.blockId, index);
                    return { action: "reorder" };
                },
                collect: (monitor) => ({
                    isOver: monitor.isOver() && monitor.canDrop(),
                }),
            }),
            [index, nodeId, onReorder]
        );

        dragInlineTab(dropInlineTab(tabRef));

        if (isEditing) {
            return (
                <input
                    ref={inputRef}
                    className="inline-tab-block-tab-input"
                    value={draftTitle}
                    placeholder={defaultTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            commitRename();
                        } else if (e.key === "Escape") {
                            setIsEditing(false);
                            setDraftTitle(customTitle ?? "");
                        }
                    }}
                />
            );
        }

        const handleContextMenu = useCallback(
            (e: React.MouseEvent<HTMLDivElement>) => {
                e.preventDefault();
                e.stopPropagation();
                const menu = buildInlineTabContextMenu(
                    blockId,
                    allBlockIds,
                    lockedBlockIds,
                    onClose,
                    onCloseOthers,
                    onCloseOthersExceptLocked,
                    onCloseAll,
                    onCloseAllExceptLocked,
                    toggleLock,
                    onMinimizeGroup,
                    waveEnv
                );
                if (isAgentTerminalMeta(blockData?.meta)) {
                    const meta = (blockData?.meta ?? {}) as Record<string, unknown>;
                    const explicitProvider = normalizeAgentProvider(meta["agent:provider"]);
                    const provider =
                        explicitProvider === "agent"
                            ? normalizeAgentProvider(bindingResolution.provider || agentStatus?.provider)
                            : explicitProvider;
                    if (provider !== "agent") {
                        menu.push({ type: "separator" });
                        menu.push({
                            label: t("block:header.setEmojiPersona"),
                            click: () => {
                                const rect = tabRef.current?.getBoundingClientRect();
                                if (rect != null) {
                                    // 与 block header / 标签一致：sessionId 也要走命令兜底，
                                    // 否则 picker 拿不到会话 id 会退回 provider 级（改一个会话 = 改全部）。
                                    const explicitSessionId =
                                        typeof meta["agent:sessionid"] === "string"
                                            ? (meta["agent:sessionid"] as string)
                                            : "";
                                    const sessionId =
                                        explicitSessionId.trim() !== ""
                                            ? explicitSessionId
                                            : bindingResolution.sessionId || agentStatus?.sessionId || null;
                                    openAgentEmojiPicker(blockId, provider, rect, "session", sessionId);
                                }
                            },
                        });
                    }
                }
                waveEnv.showContextMenu(menu, e);
            },
            [
                blockId,
                allBlockIds,
                lockedBlockIds,
                onClose,
                onCloseOthers,
                onCloseOthersExceptLocked,
                onCloseAll,
                onCloseAllExceptLocked,
                toggleLock,
                onMinimizeGroup,
                waveEnv,
                blockData?.meta,
                bindingResolution,
                agentStatus,
            ]
        );

        const isGuiChat = blockData?.meta?.["aisessions:newchat"] === true;
        const hoverCardMode = isGuiChat ? "gui" : "tui";
        // Note/Agent Block 折叠为 tab 后，悬浮激活/非激活标签均显示对应卡片
        // BlockInfoCard 返回 null 时自动不渲染（原生 tooltip 继续生效）
        const cardContent = BlockInfoCard({
            blockId,
            blockData: blockData ?? null,
            mode: hoverCardMode,
            onOpen: onActivate,
        });

        return (
            <>
                <div
                    ref={tabRef}
                    data-blockid={blockId}
                    onContextMenu={handleContextMenu}
                    className={clsx("inline-tab-block-tab", {
                        active: isActive,
                        dragging: isDragging,
                        marquee: isMarquee,
                        "drop-target": isOver,
                        "emoji-only": emojiOnlyMode && agentIcon != null,
                    })}
                    {...cardHover.targetProps}
                >
                    <div className="inline-tab-block-tab-main-wrapper" ref={scrollWrapRef}>
                        <Tooltip
                            content={
                                <div className="max-w-[420px] whitespace-pre-wrap break-words text-[11px] leading-4 text-secondary">
                                    {tooltip}
                                </div>
                            }
                            placement="top"
                            openDelay={300}
                            disable={isBlank(tooltip)}
                            divClassName="inline-tab-block-tab-main"
                        >
                            <button
                                type="button"
                                className="inline-tab-block-tab-button"
                                onClick={onActivate}
                                onDoubleClick={() => setIsEditing(true)}
                                role="tab"
                                aria-selected={isActive}
                                aria-label={
                                    isActive
                                        ? i18n.t("block:header.tabLabelActive", { title: displayTitle })
                                        : i18n.t("block:header.tabLabel", { title: displayTitle })
                                }
                                tabIndex={isActive ? 0 : -1}
                            >
                                {/* 图标槽: 供远程 badge 绝对定位参考, 自身不占额外宽度 */}
                                <span className="inline-tab-block-tab-iconwrap">
                                    {agentIcon != null ? (
                                        agentIcon.kind === "emoji" ? (
                                            <span className="agent-emoji-icon inline-tab-block-tab-agentlogo">
                                                {agentIcon.emoji}
                                            </span>
                                        ) : (
                                            <span
                                                className="agent-brand-icon inline-tab-block-tab-agentlogo"
                                                style={
                                                    agentIcon.iconColor != null
                                                        ? { color: agentIcon.iconColor }
                                                        : undefined
                                                }
                                            >
                                                {agentIcon.icon}
                                            </span>
                                        )
                                    ) : (
                                        <i className={iconClass} />
                                    )}
                                    {locality.isRemote && (
                                        <span
                                            className="inline-tab-block-tab-remote-dot"
                                            title={i18n.t("block:header.remoteConnectionWith", {
                                                connection: locality.connection,
                                            })}
                                            aria-label={t("block:header.remoteConnection")}
                                        />
                                    )}
                                </span>
                                {showTitle ? <span>{displayTitle}</span> : null}
                                {isDirty ? (
                                    <span
                                        className="inline-tab-block-tab-dirty-dot"
                                        title={t("block:header.unsavedChanges")}
                                    />
                                ) : null}
                                {isLocked ? (
                                    <i
                                        className={makeIconClass("lock", true) + " inline-tab-block-tab-lockicon"}
                                        title={t("block:header.locked")}
                                    />
                                ) : null}
                                {statusDot != null ? (
                                    <span
                                        className={clsx("inline-tab-block-tab-statusdot", `is-${statusDot.state}`, {
                                            "is-inferred": statusDot.inferred,
                                            "is-acked": !statusDot.unread && !statusDot.doneUnread,
                                            "is-done-unread": statusDot.doneUnread,
                                        })}
                                        data-elapsed={statusDot.doneUnread ? statusDot.doneElapsedText : undefined}
                                        // [DIAG] D 复活排查: 把 blockId 标进 dataset, 让 inspect 可以直接
                                        // 通过 DOM 读出 D 圆点对应哪个 block, 不再需要猜对应. 排查完后删除.
                                        data-blockid={statusDot.doneUnread ? blockId : undefined}
                                        title={statusDot.title}
                                        onClick={
                                            statusDot.unread || statusDot.doneUnread
                                                ? (e) => {
                                                      e.stopPropagation();
                                                      // 收口：一次点击同时 ack R 指纹与 D 完成态，
                                                      // 不再由本面手写两份 map（写漏就会在另一面“复活”）。
                                                      ackAgentStatus(blockId, agentStatus, "block-header");
                                                  }
                                                : undefined
                                        }
                                    >
                                        {statusDot.state === "done" ? <i className="fa-solid fa-check" /> : null}
                                    </span>
                                ) : null}
                            </button>
                        </Tooltip>
                    </div>
                    <button
                        type="button"
                        className="inline-tab-block-tab-close"
                        title={t("block:header.closeBlock")}
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onClose();
                        }}
                    >
                        <i className={makeIconClass("xmark", true)} />
                    </button>
                </div>
                {/* Note/Agent hover card - Portal 到 body 避免被 tabs 容器 overflow 裁剪；激活/非激活标签均显示 */}
                {cardContent != null && <InfoCardPortal hover={cardHover}>{cardContent}</InfoCardPortal>}
            </>
        );
    }
);
InlineTabLabel.displayName = "InlineTabLabel";

const InlineTabBlockMissingGuard = memo(
    ({ blockId, onMissingBlock }: { blockId: string; onMissingBlock: (blockId: string) => void }) => {
        const waveEnv = useWaveEnv<BlockEnv>();
        const blockRef = makeORef("block", blockId);
        const blockIsLoading = useAtomValue(waveEnv.wos.getWaveObjectLoadingAtom(blockRef));
        const blockIsNull = useAtomValue(waveEnv.wos.isWaveObjectNullAtom(blockRef));

        useEffect(() => {
            if (isConfirmedMissingInlineTabBlock(blockIsLoading, blockIsNull)) {
                onMissingBlock(blockId);
            }
        }, [blockId, blockIsLoading, blockIsNull, onMissingBlock]);

        return null;
    }
);
InlineTabBlockMissingGuard.displayName = "InlineTabBlockMissingGuard";

const InlineTabBlockControllerWarmup = memo(
    ({ active, blockId, preview, tabId }: { active: boolean; blockId: string; preview: boolean; tabId: string }) => {
        const waveEnv = useWaveEnv<BlockEnv>();
        const [blockData, blockIsLoading] = waveEnv.wos.useWaveObjectValue<Block>(makeORef("block", blockId));
        const blockExists = blockData != null;
        const blockView = blockData?.meta?.view ?? "";
        const controller = blockData?.meta?.controller ?? "";
        const connection = blockData?.meta?.connection ?? "";
        const connStatus = useAtomValue(waveEnv.getConnStatusAtom(connection));
        const connStatusType = connStatus?.status;
        const termRows = blockData?.runtimeopts?.termsize?.rows;
        const termCols = blockData?.runtimeopts?.termsize?.cols;

        useEffect(() => {
            if (
                !shouldWarmupInlineTabController({
                    active,
                    preview,
                    blockIsLoading,
                    blockExists,
                    blockView,
                    controller,
                })
            ) {
                return;
            }
            const rtOpts = getInlineTabRuntimeOpts(termRows, termCols);
            void RpcApi.ControllerResyncCommand(TabRpcClient, {
                tabid: tabId,
                blockid: blockId,
                rtopts: rtOpts,
            }).catch((error) => console.log("error warming inline-tab controller", blockId, error));
        }, [
            active,
            blockExists,
            blockId,
            blockIsLoading,
            blockView,
            connection,
            connStatusType,
            controller,
            preview,
            tabId,
            termCols,
            termRows,
        ]);

        return null;
    }
);
InlineTabBlockControllerWarmup.displayName = "InlineTabBlockControllerWarmup";

function getDuplicateIndexes(blockIds: string[], titles: Record<string, string>): Map<string, number> {
    const counts = new Map<string, number>();
    const indexes = new Map<string, number>();
    for (const blockId of blockIds) {
        const title = titles[blockId] ?? blockId;
        const nextCount = (counts.get(title) ?? 0) + 1;
        counts.set(title, nextCount);
        indexes.set(blockId, nextCount);
    }
    return indexes;
}

const InlineTabBlock = memo(({ nodeModel, preview, layoutData }: BlockProps & { layoutData: TabLayoutData }) => {
    const { t } = useTranslation("block");
    const waveEnv = useWaveEnv<BlockEnv>();
    const tabModel = useTabModel();
    const layoutModel = getLayoutModelForTabById(tabModel.tabId);
    const blockIds = getLayoutDataBlockIds(layoutData);
    const blockIdsKey = blockIds.join("\n");
    const activeBlockId = getLayoutDataActiveBlockId(layoutData) ?? blockIds[0];
    const fallbackTabStripRef = useRef<HTMLDivElement>(null);
    const tabStripRef = nodeModel.dragHandleRef ?? fallbackTabStripRef;
    const activeBlockDragHandleRef = useRef<HTMLDivElement>(null);
    // tabs 行容器(折叠量测用) + 标签重命名 key (标题变长/变短时重新判定折叠)
    const tabsElRef = useRef<HTMLDivElement>(null);
    const morePillRef = useRef<HTMLDivElement>(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const [hiddenCount, setHiddenCount] = useState(0);
    const tabTitlesKey = useMemo(() => JSON.stringify(layoutData.blockTabTitles ?? {}), [layoutData.blockTabTitles]);
    const activeLayoutDataAtom = useMemo(() => atom<TabLayoutData>(layoutData), [layoutData]);
    const activeNodeModel = useMemo(
        () => ({
            ...nodeModel,
            blockId: activeBlockId,
            layoutData: activeLayoutDataAtom,
            dragHandleRef: blockIds.length > 1 ? activeBlockDragHandleRef : nodeModel.dragHandleRef,
        }),
        [activeBlockId, activeLayoutDataAtom, blockIds.length, nodeModel]
    );
    const titleMap = useMemo(() => {
        return Object.fromEntries(
            blockIds.map((blockId) => [blockId, layoutData.blockTabTitles?.[blockId] ?? blockId])
        );
    }, [blockIds, layoutData.blockTabTitles]);
    const duplicateIndexes = useMemo(() => getDuplicateIndexes(blockIds, titleMap), [blockIds, titleMap]);

    // 计算每个标签的信息，用于下拉菜单（通过 derived atom 避免在 useMemo 中使用 hook）
    const tabsInfoAtom = useMemo(() => {
        const statusStore = AgentStatusStore.getInstance();
        const overviewModel = SessionOverviewModel.getInstance();
        return atom((get) => {
            // 标题回退用了 blockViewToName()（本地化视图名），读一次 locale 建立依赖，
            // 否则切语言后下拉菜单里的视图名会停在旧语言。
            get(I18nModel.getInstance().activeLocaleAtom);
            const ackedFpMap = get(overviewModel.agentStatusAckedFpAtom);
            const doneAckedAtMap = get(agentStatusDoneAckStore.doneAckedAtAtom);
            return blockIds.map((blockId) => {
                const blockData = get(waveEnv.wos.getWaveObjectAtom<Block>(makeORef("block", blockId)));
                const blockView = (get(waveEnv.getBlockMetaKeyAtom(blockId, "view")) as string) ?? "";
                const customTitle = layoutData.blockTabTitles?.[blockId];
                // 提取路径信息（与 InlineTabLabel 逻辑对齐，只取 basename）
                const meta = (blockData?.meta ?? {}) as Record<string, unknown>;
                const cwd = typeof meta["cmd:cwd"] === "string" ? meta["cmd:cwd"] : "";
                const file = typeof meta["file"] === "string" ? meta["file"] : "";
                const vcsPath = typeof meta["vcs:path"] === "string" ? meta["vcs:path"] : "";
                const connection = typeof meta["connection"] === "string" ? meta["connection"] : "";
                let rawPath = "";
                if (blockView === "preview" && !isBlank(file)) {
                    rawPath = file;
                } else if (!isBlank(cwd)) {
                    rawPath = cwd;
                } else if (blockView === "vcs" && !isBlank(vcsPath)) {
                    rawPath = vcsPath;
                }
                const shortName = isBlank(rawPath)
                    ? blockViewToName(blockView) || blockId.slice(0, 8)
                    : basename(rawPath);
                // 远程: connection 非本地。菜单项 tooltip 用完整路径 + 连接名 (不占菜单宽度)。
                const locality = blockPathLocality(connection);
                const fullPath = isBlank(rawPath) ? "" : locality.isRemote ? `${rawPath} · ${connection}` : rawPath;
                // agent 行的 emoji 人格 / 品牌 logo 解析与标签 (InlineTabLabel) 同源:
                // provider / sessionId 既要读持久化 meta, 也要用启动命令兜底。
                let agentProvider: string | null = null;
                let agentSessionId: string | null = null;
                if (isAgentTerminalMeta(blockData?.meta)) {
                    const resolved = resolveAgentSessionId(meta);
                    const statusAtom = statusStore.peekStatusAtom(blockId);
                    const status = statusAtom != null ? get(statusAtom) : null;
                    const explicitProvider = normalizeAgentProvider(meta["agent:provider"]);
                    const provider =
                        explicitProvider === "agent"
                            ? normalizeAgentProvider(resolved.provider || status?.provider)
                            : explicitProvider;
                    if (provider !== "agent") {
                        agentProvider = provider;
                    }
                    const explicitSessionId =
                        typeof meta["agent:sessionid"] === "string" ? (meta["agent:sessionid"] as string) : "";
                    const sessionId =
                        explicitSessionId.trim() !== ""
                            ? explicitSessionId
                            : resolved.sessionId || status?.sessionId || "";
                    if (sessionId !== "") {
                        agentSessionId = sessionId;
                    }
                }

                return {
                    id: blockId,
                    title: customTitle || shortName,
                    tooltip: customTitle ? `${customTitle} (${fullPath || shortName})` : fullPath || shortName,
                    icon: blockViewToIcon(blockView),
                    agentProvider,
                    agentSessionId,
                    agentMeta: blockData?.meta ?? null,
                    isActive: blockId === activeBlockId,
                    connection,
                    isRemote: locality.isRemote,
                    // agent 状态点: 与标签共用同一份R/D 降噪规则. peekPresentedStatusAtom
                    // 只读已订阅状态 (组内每个 tab 的标签都持有 acquire), 不新建订阅.
                    statusDot: getAgentStatusDotInAtom(get, statusStore, blockId, ackedFpMap, doneAckedAtMap),
                };
            });
        });
        // 不要把 blockIds 数组本身加入 deps (每次渲染都是新引用) — 用 blockIdsKey 字符串,
        // 与下方 lockedBlockIds / 溢出量测 effect 保持同一约定.
    }, [blockIdsKey, activeBlockId, layoutData.blockTabTitles, waveEnv]);
    const tabsInfo = useAtomValue(tabsInfoAtom);
    // 下拉菜单里agent 状态点的 ack: 与标签上的点击行为一致 (R 清未读指纹 + D 清 done 未读).
    // 菜单项拿不到AgentStatus 对象, 点击时从 store 的 raw atom 现取 (peek: 不新建订阅).
    const handleDropdownStatusAck = useCallback((blockId: string) => {
        const rawAtom = AgentStatusStore.getInstance().peekStatusAtom(blockId);
        const status = rawAtom != null ? globalStore.get(rawAtom) : null;
        ackAgentStatus(blockId, status, "block-header");
    }, []);
    // 组内各 block 的锁定标记集合 (block:lock meta). 锁定不拦截正常关闭,
    // 仅用于「关闭其他/全部(锁定除外)」时保留对应标签。
    const lockedBlockIds = useAtomValue(
        useMemo(
            () =>
                atom((get) => {
                    const locked = new Set<string>();
                    for (const id of blockIds) {
                        const data = get(waveEnv.wos.getWaveObjectAtom<Block>(makeORef("block", id)));
                        if ((data?.meta as Record<string, unknown> | undefined)?.[BlockLockMetaKey] === true) {
                            locked.add(id);
                        }
                    }
                    return locked;
                }),
            [blockIdsKey, waveEnv]
        )
    );
    const isEphemeral = useAtomValue(nodeModel.isEphemeral);
    const isMagnified = useAtomValue(nodeModel.isMagnified);
    const isHidden = useAtomValue(nodeModel.isHidden);
    // 当前打开 tab 标签的最大宽度 (占 block 容器宽度百分比); 超长内容在标签内部滚动.
    const inlineTabActiveMaxPct = useAtomValue(waveEnv.getSettingsKeyAtom("block:inlinetabactivemaxwidthpct"));
    const inlineTabActiveMaxWidthPct = Math.min(100, Math.max(10, inlineTabActiveMaxPct ?? 60));

    // 空间不足时的渐进自动折叠 (能展示全则展示全, 放不下的进「更多」药丸):
    // - 无溢出时: 所有 Tab 按完整自然宽度展示, 药丸隐藏。
    // - 溢出时: 激活 Tab 永远完整可见; 从最右侧非激活 Tab 起逐条收起进药丸,
    //   直到全部放得下。非激活 Tab flex-shrink:0 不再被均分挤压成半截。
    // - 测量: 先显示全部隐藏药丸量自然溢出 → 溢出则显示药丸并逐条收。
    //   RO 只观察容器宽度变化, 不观察每个 Tab, 避免 show/hide 触发自激振荡。
    useEffect(() => {
        const el = tabsElRef.current;
        const pill = morePillRef.current;
        if (!el || blockIds.length <= 1) return;

        const recompute = () => {
            const allTabs = Array.from(el.querySelectorAll<HTMLElement>(".inline-tab-block-tab"));
            const nonActiveTabs = allTabs.filter((n) => {
                const id = n.getAttribute("data-blockid");
                return id != null && id !== activeBlockId;
            });

            // Phase 1: 显示所有 Tab, 隐藏药丸 → 测量自然溢出
            for (const t of nonActiveTabs) t.style.display = "";
            if (pill) pill.style.display = "none";

            if (el.scrollWidth <= el.clientWidth) {
                // 无溢出: 所有 Tab 可见, 药丸隐藏
                setHiddenCount(0);
                setMenuOpen(false); // 溢出消失时关闭已打开的下拉
                return;
            }

            // Phase 2: 渐进式溢出折叠 (能展示全的展示全, 放不下的进药丸):
            // - 激活 Tab 永远保留完整可见; 药丸显示吃进右侧预留空间.
            // - 从最右侧非激活 Tab 起逐条往左收: 只有整条放不下才隐藏进「更多」,
            //   放得下的保持完整自然宽度 (tab 已 flex-shrink:0 不再被挤压成半截).
            // - 药丸本身在 .tabs 容器内, 故「先显示药丸再逐条收」时直接比较
            //   scrollWidth/clientWidth 即可把药丸宽度自然计入, 测量稳定无振荡.
            let count = 0;
            if (pill) {
                pill.style.display = "";
                const countEl = pill.querySelector<HTMLElement>(".more-count");
                while (el.scrollWidth > el.clientWidth && count < nonActiveTabs.length) {
                    // 取当前仍可见的最右侧非激活 Tab
                    let target: HTMLElement | null = null;
                    for (let i = nonActiveTabs.length - 1; i >= 0; i--) {
                        if (nonActiveTabs[i].style.display !== "none") {
                            target = nonActiveTabs[i];
                            break;
                        }
                    }
                    if (!target) break;
                    target.style.display = "none";
                    count++;
                    if (countEl) countEl.textContent = String(count);
                }
            }
            setHiddenCount(count);
        };

        recompute();
        const ro = new ResizeObserver(recompute);
        ro.observe(el);
        return () => ro.disconnect();
        // 注意: 不要把 blockIds 数组本身加入 deps (每次渲染都是新引用); 用 blockIdsKey 字符串即可。
    }, [blockIdsKey, activeBlockId, tabTitlesKey]);

    const handleTabStripKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLDivElement>) => {
            const target = e.target as HTMLElement;
            const tabStrip = tabStripRef.current;
            if (!tabStrip) return;
            if (!target.classList.contains("inline-tab-block-tab-button")) return;
            if (blockIds.length <= 1) return;
            const buttons = Array.from(tabStrip.querySelectorAll<HTMLElement>(".inline-tab-block-tab-button"));
            const currentIndex = buttons.indexOf(target);
            if (currentIndex === -1) return;
            let targetIndex = currentIndex;
            if (e.key === "ArrowLeft") {
                targetIndex = (currentIndex - 1 + blockIds.length) % blockIds.length;
            } else if (e.key === "ArrowRight") {
                targetIndex = (currentIndex + 1) % blockIds.length;
            } else if (e.key === "Home") {
                targetIndex = 0;
            } else if (e.key === "End") {
                targetIndex = blockIds.length - 1;
            } else {
                return;
            }
            e.preventDefault();
            const targetBlockId = blockIds[targetIndex];
            layoutModel?.setActiveInlineTabBlock(nodeModel.nodeId, targetBlockId);
            buttons[targetIndex]?.focus({
                preventScroll: true,
            });
        },
        [blockIds, layoutModel, nodeModel.nodeId, tabStripRef]
    );

    const cleanupMissingBlock = useCallback(
        (missingBlockId: string) => {
            if (!layoutModel) {
                return;
            }
            const validBlockIds = getRemainingInlineTabBlockIds(blockIds, missingBlockId);
            layoutModel.cleanupInlineTabBlockIds(nodeModel.nodeId, validBlockIds);
        },
        [blockIdsKey, layoutModel, nodeModel.nodeId]
    );
    const [, dragActiveInlineTabBlock] = useDrag<InlineTabDragItem, InlineTabDropResult>(
        () => ({
            type: InlineTabDragItemType,
            canDrag: () => blockIds.length > 1 && !(isEphemeral || isMagnified || isHidden),
            item: () => ({
                sourceNodeId: nodeModel.nodeId,
                blockId: activeBlockId,
                sourceIndex: blockIds.indexOf(activeBlockId),
                origin: "block-header",
                sourceRect: getElementDimensions(tabStripRef.current),
            }),
            end: () => layoutModel?.clearPendingInlineTabDrop(),
        }),
        [activeBlockId, blockIdsKey, isEphemeral, isHidden, isMagnified, layoutModel, nodeModel.nodeId]
    );
    const [, dropInlineTabBlock] = useDrop<LayoutNode | InlineTabDragItem, unknown>(
        () => ({
            accept: [TileItemType, InlineTabDragItemType],
            canDrop: (dragItem, monitor) => {
                if (monitor.getItemType() === InlineTabDragItemType) {
                    return (dragItem as InlineTabDragItem).sourceNodeId === nodeModel.nodeId;
                }
                return (dragItem as LayoutNode).id !== nodeModel.nodeId;
            },
            hover: (dragItem, monitor) => {
                if (monitor.getItemType() !== TileItemType) {
                    return;
                }
                layoutModel?.setPendingInlineTabMerge(nodeModel.nodeId, (dragItem as LayoutNode).id);
            },
            drop: (dragItem, monitor) => {
                if (monitor.didDrop()) {
                    return;
                }
                if (monitor.getItemType() === InlineTabDragItemType) {
                    return { action: "reorder" } satisfies InlineTabDropResult;
                }
                if (layoutModel?.setPendingInlineTabMerge(nodeModel.nodeId, (dragItem as LayoutNode).id)) {
                    layoutModel.onDrop();
                }
            },
        }),
        [layoutModel, nodeModel.nodeId]
    );

    dragActiveInlineTabBlock(activeBlockDragHandleRef);
    dropInlineTabBlock(tabStripRef);

    if (blockIds.length <= 1 || !activeBlockId) {
        return <Block key={activeBlockId} nodeModel={activeNodeModel} preview={preview} />;
    }

    return (
        <div
            className="inline-tab-block"
            style={{ ["--inline-tab-active-max-width" as any]: `${inlineTabActiveMaxWidthPct}%` }}
        >
            {blockIds.map((blockId) => (
                <InlineTabBlockMissingGuard
                    key={`missing-guard-${blockId}`}
                    blockId={blockId}
                    onMissingBlock={cleanupMissingBlock}
                />
            ))}
            {blockIds.map((blockId) => (
                <InlineTabBlockControllerWarmup
                    key={`controller-warmup-${blockId}`}
                    active={blockId == activeBlockId}
                    blockId={blockId}
                    preview={preview}
                    tabId={tabModel.tabId}
                />
            ))}
            {!preview && (
                <div
                    ref={tabStripRef}
                    className="inline-tab-block-tabsrow"
                    role="tablist"
                    aria-orientation="horizontal"
                    onKeyDown={handleTabStripKeyDown}
                >
                    <div ref={tabsElRef} className="inline-tab-block-tabs">
                        <button
                            type="button"
                            className="inline-tab-block-group-handle"
                            title={t("block:header.moveTabGroup")}
                            aria-label={t("block:header.moveTabGroup")}
                        >
                            <i className={makeIconClass("grip-lines", true)} />
                        </button>
                        {blockIds.map((blockId, index) => (
                            <InlineTabLabel
                                key={blockId}
                                nodeId={nodeModel.nodeId}
                                blockId={blockId}
                                allBlockIds={blockIds}
                                layoutData={layoutData}
                                isActive={blockId === activeBlockId}
                                duplicateIndex={duplicateIndexes.get(blockId)}
                                lockedBlockIds={lockedBlockIds}
                                onActivate={() => layoutModel?.setActiveInlineTabBlock(nodeModel.nodeId, blockId)}
                                onClose={() => uxCloseBlock(blockId)}
                                onCloseOthers={() => layoutModel?.closeOtherInlineTabBlocks(nodeModel.nodeId, blockId)}
                                onCloseOthersExceptLocked={() =>
                                    layoutModel?.closeOtherInlineTabBlocks(nodeModel.nodeId, blockId, lockedBlockIds)
                                }
                                onCloseAll={() => layoutModel?.closeAllInlineTabBlocks(nodeModel.nodeId)}
                                onCloseAllExceptLocked={() =>
                                    layoutModel?.closeAllInlineTabBlocksExceptLocked(nodeModel.nodeId, lockedBlockIds)
                                }
                                onMinimizeGroup={() => minimizeGroupToFloat(tabModel.tabId, blockIds)}
                                index={index}
                                onReorder={(dragBlockId, hoverIndex) =>
                                    layoutModel?.reorderInlineTabBlock(nodeModel.nodeId, dragBlockId, hoverIndex)
                                }
                                onDragEnd={() => layoutModel?.clearPendingInlineTabDrop()}
                                sourceStripRef={tabStripRef}
                                onRename={(title) => layoutModel?.setInlineTabTitle(nodeModel.nodeId, blockId, title)}
                            />
                        ))}
                        {blockIds.length > 1 && (
                            <div
                                ref={morePillRef}
                                className="inline-tab-block-more-btn"
                                style={hiddenCount === 0 ? { display: "none" } : undefined}
                                title={
                                    hiddenCount > 0
                                        ? i18n.t("block:header.moreTabs", { count: hiddenCount })
                                        : t("block:header.allTabsVisible")
                                }
                                role="button"
                                tabIndex={0}
                                onClick={() => setMenuOpen((o) => !o)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        setMenuOpen((o) => !o);
                                    }
                                }}
                            >
                                <i className={makeIconClass("ellipsis", true)} />
                                <span className="more-count">{hiddenCount}</span>
                            </div>
                        )}
                    </div>
                    <div className="inline-tab-block-addzone">
                        <InlineTabGroupAddButton
                            nodeId={nodeModel.nodeId}
                            tabId={tabModel.tabId}
                            activeBlockId={activeBlockId}
                        />
                        {blockIds.length > 1 && (
                            <InlineTabDropdownMenu
                                tabs={tabsInfo}
                                activeTabId={activeBlockId}
                                anchorRef={morePillRef}
                                isOpen={menuOpen}
                                onOpenChange={setMenuOpen}
                                onSelect={(blockId) => layoutModel?.setActiveInlineTabBlock(nodeModel.nodeId, blockId)}
                                onClose={(blockId) => uxCloseBlock(blockId)}
                                onStatusAck={handleDropdownStatusAck}
                            />
                        )}
                    </div>
                </div>
            )}
            <div className="inline-tab-block-active">
                <SingleBlock
                    key={activeBlockId}
                    nodeModel={activeNodeModel}
                    preview={preview}
                    activeBlockId={activeBlockId}
                    layoutDataOverride={layoutData}
                />
            </div>
        </div>
    );
});
InlineTabBlock.displayName = "InlineTabBlock";

const BlockPreview = memo(({ nodeModel, viewModel }: FullBlockProps) => {
    const waveEnv = useWaveEnv<BlockEnv>();
    const blockIsNull = useAtomValue(waveEnv.wos.isWaveObjectNullAtom(makeORef("block", nodeModel.blockId)));
    if (blockIsNull) {
        return null;
    }
    return (
        <BlockFrame
            key={nodeModel.blockId}
            nodeModel={nodeModel}
            preview={true}
            blockModel={null}
            viewModel={viewModel}
        />
    );
});

const BlockSubBlock = memo(({ nodeModel, viewModel }: FullSubBlockProps) => {
    const { t } = useTranslation("block");
    const waveEnv = useWaveEnv<BlockEnv>();
    const blockIsNull = useAtomValue(waveEnv.wos.isWaveObjectNullAtom(makeORef("block", nodeModel.blockId)));
    const blockView = useAtomValue(waveEnv.getBlockMetaKeyAtom(nodeModel.blockId, "view")) ?? "";
    const blockRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const viewElem = useMemo(
        () => getViewElem(nodeModel.blockId, blockRef, contentRef, blockView, viewModel),
        [nodeModel.blockId, blockView, viewModel]
    );
    const noPadding = useAtomValueSafe(viewModel.noPadding);
    if (blockIsNull) {
        return null;
    }
    return (
        <div key="content" className={clsx("block-content", { "block-no-padding": noPadding })} ref={contentRef}>
            <ErrorBoundary>
                <Suspense fallback={<CenteredDiv>{t("block:view.loading")}</CenteredDiv>}>{viewElem}</Suspense>
            </ErrorBoundary>
        </div>
    );
});

const BlockFull = memo(({ nodeModel, viewModel }: FullBlockProps) => {
    counterInc("render-BlockFull");
    const { t } = useTranslation("block");
    const waveEnv = useWaveEnv<BlockEnv>();
    const focusElemRef = useRef<HTMLInputElement>(null);
    const blockRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const pendingFocusRafRef = useRef<number | null>(null);
    const [blockClicked, setBlockClicked] = useState(false);
    const blockView = useAtomValue(waveEnv.getBlockMetaKeyAtom(nodeModel.blockId, "view")) ?? "";
    const isFocused = useAtomValue(nodeModel.isFocused);
    const disablePointerEvents = useAtomValue(nodeModel.disablePointerEvents);
    const isResizing = useAtomValue(nodeModel.isResizing);
    const isMagnified = useAtomValue(nodeModel.isMagnified);
    const anyMagnified = useAtomValue(nodeModel.anyMagnified);
    const modalOpen = useAtomValue(waveEnv.atoms.modalOpen);
    const focusFollowsCursorMode = useAtomValue(waveEnv.getSettingsKeyAtom("app:focusfollowscursor")) ?? "off";
    const innerRect = useDebouncedNodeInnerRect(nodeModel);
    const noPadding = useAtomValueSafe(viewModel.noPadding);

    useEffect(() => {
        return () => {
            if (pendingFocusRafRef.current != null) {
                cancelAnimationFrame(pendingFocusRafRef.current);
            }
        };
    }, []);

    useLayoutEffect(() => {
        setBlockClicked(isFocused);
    }, [isFocused]);

    useLayoutEffect(() => {
        if (!blockClicked) {
            return;
        }
        setBlockClicked(false);
        const focusWithin = focusedBlockId() == nodeModel.blockId;
        if (!focusWithin) {
            setFocusTarget();
        }
        if (!isFocused) {
            nodeModel.focusNode();
        }
    }, [blockClicked, isFocused]);

    const setBlockClickedTrue = useCallback(() => {
        setBlockClicked(true);
    }, []);

    const [blockContentOffset, setBlockContentOffset] = useState<Dimensions>();

    useEffect(() => {
        if (blockRef.current && contentRef.current) {
            const blockRect = blockRef.current.getBoundingClientRect();
            const contentRect = contentRef.current.getBoundingClientRect();
            setBlockContentOffset({
                top: 0,
                left: 0,
                width: blockRect.width - contentRect.width,
                height: blockRect.height - contentRect.height,
            });
        }
    }, [blockRef, contentRef]);

    const blockContentStyle = useMemo<React.CSSProperties>(() => {
        const retVal: React.CSSProperties = {
            pointerEvents: disablePointerEvents ? "none" : undefined,
        };
        if (innerRect?.width && innerRect.height && blockContentOffset) {
            retVal.width = `calc(${innerRect?.width} - ${blockContentOffset.width}px)`;
            retVal.height = `calc(${innerRect?.height} - ${blockContentOffset.height}px)`;
        }
        return retVal;
    }, [innerRect, disablePointerEvents, blockContentOffset]);

    const viewElem = useMemo(
        () => getViewElem(nodeModel.blockId, blockRef, contentRef, blockView, viewModel),
        [nodeModel.blockId, blockView, viewModel, i18n.language]
    );

    const handleChildFocus = useCallback(
        (event: React.FocusEvent<HTMLDivElement, Element>) => {
            console.log("setFocusedChild", nodeModel.blockId, getElemAsStr(event.target));
            if (!isFocused) {
                console.log("focusedChild focus", nodeModel.blockId);
                nodeModel.focusNode();
            }
        },
        [isFocused]
    );

    const setFocusTarget = useCallback(() => {
        // 防御层：若当前焦点已落在 modal 内（in-block 弹窗通过 portal 渲染到 #main，
        // 不在 block 的 DOM 子树里），不要用 dummy-focus 把焦点抢走，否则弹窗里
        // 的 textarea / input 会在点击后被强制失焦，无法编辑。
        const activeElem = document.activeElement;
        if (activeElem instanceof HTMLElement && activeElem.closest(".modal-wrapper") != null) {
            return;
        }
        if (pendingFocusRafRef.current != null) {
            cancelAnimationFrame(pendingFocusRafRef.current);
            pendingFocusRafRef.current = null;
        }
        const ok = viewModel?.giveFocus?.();
        if (ok) {
            return;
        }
        focusElemRef.current?.focus({ preventScroll: true });
        pendingFocusRafRef.current = requestAnimationFrame(() => {
            pendingFocusRafRef.current = null;
            if (blockRef.current?.contains(document.activeElement)) {
                viewModel?.giveFocus?.();
            }
        });
    }, [viewModel]);

    const focusFromPointerEnter = useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            const focusFollowsCursorEnabled =
                focusFollowsCursorMode === "on" || (focusFollowsCursorMode === "term" && blockView === "term");
            if (!focusFollowsCursorEnabled || event.pointerType === "touch" || event.buttons > 0) {
                return;
            }
            if (modalOpen || disablePointerEvents || isResizing || (anyMagnified && !isMagnified)) {
                return;
            }
            if (isFocused && focusedBlockId() === nodeModel.blockId) {
                return;
            }
            setFocusTarget();
            if (!isFocused) {
                nodeModel.focusNode();
            }
        },
        [
            focusFollowsCursorMode,
            blockView,
            modalOpen,
            disablePointerEvents,
            isResizing,
            isMagnified,
            anyMagnified,
            isFocused,
            nodeModel,
            setFocusTarget,
        ]
    );

    const blockModel = useMemo<BlockComponentModel2>(
        () => ({
            onClick: setBlockClickedTrue,
            onPointerEnter: focusFromPointerEnter,
            onFocusCapture: handleChildFocus,
            blockRef: blockRef,
        }),
        [setBlockClickedTrue, focusFromPointerEnter, handleChildFocus, blockRef]
    );

    return (
        <BlockFrame
            key={nodeModel.blockId}
            nodeModel={nodeModel}
            preview={false}
            blockModel={blockModel}
            viewModel={viewModel}
        >
            <div key="focuselem" className="block-focuselem">
                <input
                    type="text"
                    value=""
                    ref={focusElemRef}
                    id={`${nodeModel.blockId}-dummy-focus`} // don't change this name (used in refocusNode)
                    className="dummy-focus"
                    onChange={() => {}}
                />
            </div>
            <div
                key="content"
                className={clsx("block-content", { "block-no-padding": noPadding })}
                ref={contentRef}
                style={blockContentStyle}
            >
                <ErrorBoundary>
                    <Suspense fallback={<CenteredDiv>{t("block:view.loading")}</CenteredDiv>}>{viewElem}</Suspense>
                </ErrorBoundary>
            </div>
        </BlockFrame>
    );
});

const BlockInner = memo((props: BlockProps & { viewType: string }) => {
    counterInc("render-Block");
    counterInc("render-Block-" + props.nodeModel?.blockId?.substring(0, 8));
    const tabModel = useTabModel();
    const waveEnv = useWaveEnv();
    const bcm = getBlockComponentModel(props.nodeModel.blockId);
    let viewModel = bcm?.viewModel;
    if (viewModel == null) {
        // viewModel gets the full waveEnv
        viewModel = makeViewModel(props.nodeModel.blockId, props.viewType, props.nodeModel, tabModel, waveEnv);
        registerBlockComponentModel(props.nodeModel.blockId, { viewModel });
    }
    useEffect(() => {
        console.log("[block-remount-debug] mount", {
            blockId: props.nodeModel.blockId,
            nodeId: props.nodeModel.nodeId,
            viewType: props.viewType,
        });
        return () => {
            console.log("[block-remount-debug] unmount", {
                blockId: props.nodeModel.blockId,
                nodeId: props.nodeModel.nodeId,
                viewType: props.viewType,
            });
            unregisterBlockComponentModel(props.nodeModel.blockId);
            viewModel?.dispose?.();
        };
    }, []);
    if (props.preview) {
        return <BlockPreview {...props} viewModel={viewModel} />;
    }
    return <BlockFull {...props} viewModel={viewModel} />;
});
BlockInner.displayName = "BlockInner";

const SingleBlock = memo((props: BlockProps & { activeBlockId: string; layoutDataOverride?: TabLayoutData }) => {
    const waveEnv = useWaveEnv<BlockEnv>();
    const { activeBlockId, layoutDataOverride } = props;
    const activeLayoutDataAtom = useMemo(
        () => atom<TabLayoutData>(layoutDataOverride ?? { blockId: activeBlockId }),
        [activeBlockId, layoutDataOverride]
    );
    const activeNodeModel = useMemo(
        () => ({
            ...props.nodeModel,
            blockId: activeBlockId,
            layoutData: activeLayoutDataAtom,
        }),
        [activeBlockId, activeLayoutDataAtom, props.nodeModel]
    );
    const isNull = useAtomValue(waveEnv.wos.isWaveObjectNullAtom(makeORef("block", activeBlockId)));
    const viewType = useAtomValue(waveEnv.getBlockMetaKeyAtom(activeBlockId, "view")) ?? "";
    if (isNull || isBlank(activeBlockId)) {
        return null;
    }
    return (
        <BlockInner key={activeBlockId + ":" + viewType} {...props} nodeModel={activeNodeModel} viewType={viewType} />
    );
});
SingleBlock.displayName = "SingleBlock";

const Block = memo((props: BlockProps) => {
    const layoutData = useAtomValue(props.nodeModel.layoutData);
    const blockIds = getLayoutDataBlockIds(layoutData);
    if (blockIds.length > 1) {
        return <InlineTabBlock {...props} layoutData={layoutData} />;
    }
    const activeBlockId = getLayoutDataActiveBlockId(layoutData) ?? props.nodeModel.blockId;
    return <SingleBlock {...props} activeBlockId={activeBlockId} />;
});

const SubBlockInner = memo((props: SubBlockProps & { viewType: string }) => {
    counterInc("render-Block");
    counterInc("render-Block-" + props.nodeModel.blockId?.substring(0, 8));
    const tabModel = useTabModel();
    const waveEnv = useWaveEnv();
    const bcm = getBlockComponentModel(props.nodeModel.blockId);
    let viewModel = bcm?.viewModel;
    if (viewModel == null) {
        // viewModel gets the full waveEnv
        viewModel = makeViewModel(props.nodeModel.blockId, props.viewType, props.nodeModel, tabModel, waveEnv);
        registerBlockComponentModel(props.nodeModel.blockId, { viewModel });
    }
    useEffect(() => {
        return () => {
            unregisterBlockComponentModel(props.nodeModel.blockId);
            viewModel?.dispose?.();
        };
    }, []);
    return <BlockSubBlock {...props} viewModel={viewModel} />;
});
SubBlockInner.displayName = "SubBlockInner";

const SubBlock = memo((props: SubBlockProps) => {
    const waveEnv = useWaveEnv<BlockEnv>();
    const isNull = useAtomValue(waveEnv.wos.isWaveObjectNullAtom(makeORef("block", props.nodeModel.blockId)));
    const viewType = useAtomValue(waveEnv.getBlockMetaKeyAtom(props.nodeModel.blockId, "view")) ?? "";
    if (isNull || isBlank(props.nodeModel.blockId)) {
        return null;
    }
    return <SubBlockInner key={props.nodeModel.blockId + ":" + viewType} {...props} viewType={viewType} />;
});

export { Block, SubBlock };
