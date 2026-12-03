// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// SessionDetailInfoCard — 会话详情 / GUI Chat Block 的 InfoCard。
//
// 2026-12-03：与 AgentHoverCard **同构**，不再另起一套视觉语言。
//   · 复用 `.info-card.agent-card` 的骨架与类名（同一段 CSS、同一个 SessionNoteSection
//     `variant="hover"`），所以圆角 / 定宽 / 行骨架 / footer / hover 反馈天然一致；
//   · 差别只有两处：头部副行放「会话身份」而不是模型 + 运行态（详情卡不表达 agent
//     运行状态，因此**没有状态 chip**）；主体后追加 Connection / Path 两行。
//
// 数据源不变：session-note-cache（note/tags 的单一真相源），全局 aisession 视图里的
// 编辑会通过 aisession-note-updated 事件同步到这里。

import { useAgentPersonas } from "@/app/agent-persona/use-agent-personas";
import { useSessionEmojis } from "@/app/agent-persona/use-session-personas";
import { resolveBlockSessionId } from "@/app/block/block-info-card-meta";
import { CopyButton } from "@/app/element/copybutton";
import { InfoCard, InfoCardSection } from "@/app/element/info-card";
import { SessionNoteSection } from "@/app/element/info-card/session-note-section";
import { modalsModel } from "@/app/store/modalmodel";
import { useSessionNoteState } from "@/app/store/session-note-hook";
import { OriginMetaKey, parseOriginMeta } from "@/app/view/aisessions/origin-state";
import { getChatSource } from "@/app/view/aisessions/sources";
import { formatSessionRelativeTime, shortSessionId, shortenPathForChip } from "@/app/view/aisessions/utils";
import { AgentCardTitleSourceMark } from "@/app/view/term/agent-card-title-source-mark";
import { getAgentIcon } from "@/app/view/term/agent-logo";
import { i18n } from "@/i18n/config";
import { copyText } from "@/util/clipboard";
import { cn } from "@/util/util";
import * as React from "react";
import { useTranslation } from "react-i18next";

/**
 * 来源色：与左侧 agent 卡的色条 / 点用同一组主题 token（tailwindsetup.css 已有），
 * 未知来源回退次要文字色 —— 不在这里硬编码第二份色板。
 */
const SourceAccentBySource: Record<string, string> = {
    pi: "var(--color-source-pi)",
    claude: "var(--color-source-claude)",
    codex: "var(--color-source-codex)",
    opencode: "var(--color-source-opencode)",
};

function sourceAccent(source: string): string {
    return SourceAccentBySource[source] ?? "var(--secondary-text-color)";
}

/** 追加行（Connection / Path）的截断长度：比 ActiveChip 的 44 宽一点，详情卡更宽。 */
const PathChipMaxLen = 52;

function trimmedMetaString(meta: Record<string, unknown> | undefined, key: string): string {
    const value = meta?.[key];
    return typeof value === "string" ? value.trim() : "";
}

export function SessionDetailInfoCard({
    blockId,
    blockData,
    onOpen,
}: {
    /**
     * Block id（可选）。只有提供时头部才出现「放大」按钮 —— 它打开 AgentCardModal，
     * 那个弹窗需要 blockId 才能拿到整块数据；没有就退回纯悬浮卡，不留一个点不动的图标。
     */
    blockId?: string;
    blockData: Block | null;
    onOpen?: () => void;
}) {
    const { t } = useTranslation("block");
    const meta = (blockData?.meta ?? {}) as Record<string, unknown>;
    const sessionId = resolveBlockSessionId(meta);
    const connection = trimmedMetaString(meta, "connection");
    // 外部 dump 会话的 origin 存在 meta 里（详情块创建时写入）；不传就会查本机 manager。
    const origin = parseOriginMeta(meta[OriginMetaKey]) ?? "";
    const state = useSessionNoteState(sessionId, connection, origin);
    const summary = state.summary;

    const source = summary?.source ?? "";
    const sourceLabel = source !== "" ? getChatSource(source).label : "";
    const isNewChat = meta["aisessions:newchat"] === true;
    // 头部名称：摘要就绪用来源名（与 agent 卡同名槽位语义一致），否则用兜底身份。
    const fallbackName =
        trimmedMetaString(meta, "frame:title") ||
        (isNewChat ? t("block:infoCard.newSession") : t("block:infoCard.sessionDetails"));
    const cardName = sourceLabel !== "" ? sourceLabel : fallbackName;

    const titleSource = summary?.titleSource ?? "";
    const messageCount = typeof summary?.messageCount === "number" ? summary.messageCount : null;
    const updatedAt = typeof summary?.updatedAt === "number" ? summary.updatedAt : null;
    const projectPath = summary?.projectPath || summary?.filePath || "";

    // 副行：身份信息并入这一行（旧实现是一条无样式的裸 div，且正文里标题出现两遍）。
    // sessionId 为空（未绑定会话的 newchat 块）时只留提示，不编造消息数 / 时间；
    // sessionId 有值但 summary 未到时补加载文案，避免副行只剩一个 titleSource 标记。
    const subParts =
        sessionId === ""
            ? [t("block:infoCard.noSession")]
            : [
                  messageCount != null ? i18n.t("block:infoCard.messageCount", { count: messageCount }) : "",
                  updatedAt != null ? formatSessionRelativeTime(updatedAt) : "",
              ].filter((part) => part !== "");
    if (sessionId !== "" && subParts.length === 0) {
        subParts.push(i18n.t("element:sessionNote.loading"));
    }

    const personas = useAgentPersonas();
    const sessionEmojis = useSessionEmojis();
    const agentIcon = getAgentIcon(source === "" ? "agent" : source, {
        meta: blockData?.meta,
        personas,
        sessionEmojis,
        sessionId: sessionId !== "" ? sessionId : null,
    });

    const [copyFailed, setCopyFailed] = React.useState(false);
    // 失败提示 2.5s 后自清：hover 卡移开就消失，留一个常驻红色 id 没有意义。
    React.useEffect(() => {
        if (!copyFailed) {
            return;
        }
        const handle = setTimeout(() => setCopyFailed(false), 2500);
        return () => clearTimeout(handle);
    }, [copyFailed]);

    const handleCopySessionId = React.useCallback(
        async (event: React.MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            setCopyFailed(false);
            await copyText(sessionId);
        },
        [sessionId]
    );

    const starred = summary?.marked === true;
    // 放大：与 AgentHoverCard 同一条路径（App 级弹窗，卡内不嵌卡）。
    const openCardDialog = React.useCallback(() => {
        if (blockId == null) {
            return;
        }
        modalsModel.pushModal("AgentCardModal", { blockId, blockData });
    }, [blockId, blockData]);

    // session id 只留头尾，全文进 title：340px 宽的 hover 卡放不下完整 uuid。
    // 复用 utils 的 shortSessionId（与全局列表 / 详情面板同一套省略规则）。
    const sidText = shortSessionId(sessionId);
    // 追加行：Connection 来自 block meta（不依赖 summary）；Path 来自 summary，未就绪时没有。
    // 旧实现把两者都挂在「summary 就绪」上，RPC 失败时连远程连接都看不到。
    const showExtraRows = connection !== "" || projectPath !== "";

    return (
        <InfoCard
            className={cn("agent-card", "session-detail-card")}
            style={{ "--info-card-accent": sourceAccent(source) } as React.CSSProperties}
        >
            {/* 头部：与 agent 卡同槽位，但右上角没有状态 chip（会话详情不表达运行态）。 */}
            <InfoCardSection className="agent-card-head-section">
                <div className="agent-card-head">
                    {agentIcon != null ? (
                        <span
                            className={cn("agent-card-avatar", agentIcon.kind === "emoji" && "is-emoji")}
                            // logo 是 currentColor 图形：不注入厂牌色就一律落主文字灰，
                            // 来源色只剩标题引用线一条 —— 注入方式与 agent 卡保持一致。
                            style={
                                agentIcon.kind === "logo" && agentIcon.iconColor != null
                                    ? { color: agentIcon.iconColor }
                                    : undefined
                            }
                        >
                            {agentIcon.kind === "emoji" ? (
                                <span className="agent-emoji-icon">{agentIcon.emoji}</span>
                            ) : (
                                agentIcon.icon
                            )}
                        </span>
                    ) : (
                        <span className="agent-card-avatar">
                            <i className="fa-sharp fa-solid fa-comments" />
                        </span>
                    )}
                    <div className="agent-card-id">
                        <span className="agent-card-name" title={cardName}>
                            {cardName}
                        </span>
                        <span
                            className="agent-card-sub"
                            title={
                                titleSource !== ""
                                    ? i18n.t("term:hoverCard.titleSource", { source: titleSource })
                                    : subParts.join(" · ")
                            }
                        >
                            {subParts.join(" · ")}
                            <AgentCardTitleSourceMark titleSource={titleSource} className="ml-1 align-baseline" />
                        </span>
                    </div>
                    <div className="agent-card-actions">
                        {summary != null ? (
                            <button
                                type="button"
                                className={cn("agent-card-icon-btn", "is-star", starred && "is-on")}
                                aria-pressed={starred}
                                aria-busy={state.starPending}
                                aria-label={starred ? t("term:hoverCard.starRemove") : t("term:hoverCard.starAdd")}
                                title={starred ? t("term:hoverCard.starRemove") : t("term:hoverCard.starAdd")}
                                disabled={state.starPending}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    void state.toggleStarred();
                                }}
                            >
                                <i className="fa-sharp fa-solid fa-star" />
                            </button>
                        ) : null}
                        {blockId != null ? (
                            <button
                                type="button"
                                className="agent-card-icon-btn agent-card-expand-btn"
                                title={t("term:hoverCard.openInDialog")}
                                aria-label={t("term:hoverCard.openInDialog")}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    openCardDialog();
                                }}
                            >
                                <i className="fa-sharp fa-solid fa-up-right-and-down-left-from-center" />
                            </button>
                        ) : null}
                    </div>
                </div>
            </InfoCardSection>
            {/* 主体：hover 变体（标题引用块 + agent 行骨架 + 单行 footer）。
                `onRenameTitle` 传裸 renameTitle：会话详情没有 agent 运行态，不需要
                AgentHoverCard 那层「改名会不会点亮 Done」的 ack 包装。
                session id + 复制走 footerExtra，落在「+ Add property」同一行右组。
                summary 未就绪时由 SessionNoteSection 自己渲染 is-loading 占位，卡片不塌。 */}
            <SessionNoteSection
                state={state}
                canEditProperties
                variant="hover"
                onRenameTitle={state.renameTitle}
                footerExtra={
                    sessionId !== "" ? (
                        <span className="agent-card-session">
                            <span className={cn("agent-card-sid", { "is-error": copyFailed })} title={sessionId}>
                                {sidText}
                            </span>
                            <CopyButton
                                className="agent-card-copy-btn"
                                title={
                                    copyFailed
                                        ? i18n.t("term:agentCard.copySessionIdFailed")
                                        : i18n.t("term:agentCard.copySessionId")
                                }
                                onClick={handleCopySessionId}
                                onError={() => setCopyFailed(true)}
                            />
                        </span>
                    ) : null
                }
            />
            {/* 追加行：复用 .property-row 骨架（同一套 26px 行 / 右对齐值 / 18px 操作栏），
                只是不参与 PropertyList 的编辑语义 —— 这两行是只读的会话元信息。 */}
            {showExtraRows ? (
                <InfoCardSection className="session-detail-card-extra">
                    <div className="property-list property-list--agent">
                        {connection !== "" ? (
                            <div className="property-row" data-detail-row="connection">
                                <span className="property-row__icon" aria-hidden="true">
                                    <i className="fa-sharp fa-solid fa-server" />
                                </span>
                                <span className="property-row__name">{t("block:header.remoteConnection")}</span>
                                <span className="property-row__value">
                                    <span className="property-text property-list__mono" title={connection}>
                                        {connection}
                                    </span>
                                </span>
                            </div>
                        ) : null}
                        {projectPath !== "" ? (
                            <div className={cn("property-row", "is-path")} data-detail-row="path">
                                <span className="property-row__icon" aria-hidden="true">
                                    <i className="fa-sharp fa-solid fa-folder" />
                                </span>
                                <span className="property-row__name">{t("block:infoCard.path")}</span>
                                <span className="property-row__value">
                                    {onOpen != null ? (
                                        <button
                                            type="button"
                                            className="property-row__button"
                                            title={projectPath}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                onOpen();
                                            }}
                                        >
                                            <span className="property-text property-list__mono" title={projectPath}>
                                                {shortenPathForChip(projectPath, PathChipMaxLen)}
                                            </span>
                                        </button>
                                    ) : (
                                        <span className="property-text property-list__mono" title={projectPath}>
                                            {shortenPathForChip(projectPath, PathChipMaxLen)}
                                        </span>
                                    )}
                                    {/* hover 才出现的「打开」提示：与 note 行同一个 18px 操作栏。 */}
                                    {onOpen != null ? (
                                        <span className="property-row__dialog-btn" aria-hidden="true">
                                            <i className="fa-sharp fa-solid fa-arrow-up-right-from-square" />
                                        </span>
                                    ) : null}
                                </span>
                            </div>
                        ) : null}
                    </div>
                </InfoCardSection>
            ) : null}
        </InfoCard>
    );
}
