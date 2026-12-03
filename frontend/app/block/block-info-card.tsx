// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// BlockInfoCard — Block → InfoCard 的适配层（唯一分派点）。
//
// 设计原则：
//  - 新增某类 Block 的悬浮卡：在这里加一个 if 分支即可，不动任何壳子代码。
//  - 不再展示某一类卡片：删掉分支即可，不影响其它 surface。
//  - 返回 ReactNode：调用方只需判断 null / 非 null 来决定是否渲染 portal。
//
// 目前支持：
//  - Note Block        → NoteInfoCard（极简：图标 + 文件路径）
//  - Preview Block     → PreviewInfoCard（目录 → 文件夹图标；文件 → 文件图标，均带路径
//                          + Git 分区：当前分支 / 未提交变更，见 repo-line.tsx）
//  - Session Detail    ～ SessionDetailInfoCard（agent card 同构：来源身份 / note+tags / Connection / 路径）
//  - GUI Chat Block    ～ SessionDetailInfoCard（同一份会话身份 + note/tags）
//  - Agent Block       ～ AgentHoverCard（完整：provider / model / status / note）
//  - 其它 Block        ～ null（由调用方 fallback 到原生 title tooltip）

import { isChatBlockMeta, isSessionDetailBlockMeta } from "@/app/block/block-info-card-meta";
import { RepoLine } from "@/app/block/repo-line";
import { SessionDetailInfoCard } from "@/app/block/session-detail-info-card";
import {
    InfoCard,
    InfoCardHead,
    InfoCardIcon,
    InfoCardPreview,
    InfoCardSection,
    InfoCardText,
    InfoCardTitle,
} from "@/app/element/info-card";
import { PreviewPathIsDirMetaKey } from "@/app/view/preview/preview-navigation";
import { AgentHoverCard } from "@/app/view/term/agent-hover-card";
import { isAgentTerminalMeta } from "@/app/view/term/agent-meta";
import { SnorkelingBlockKindMetaKey, SnorkelingBlockKindNote } from "@/app/workspace/toggle-block";
import type * as React from "react";
import { useTranslation } from "react-i18next";

export type BlockInfoCardMode = "gui" | "tui";

// ── NoteInfoCard ──

/**
 * Note 类型 Block 的信息卡。
 *
 * 极简风格：Note 图标 + 文件路径（或 block OID 兜底）。
 * `onOpen` 可选：有则渲染成可点击按钮（激活 tab / 恢复布局等）；无则只展示文本。
 */
export function NoteInfoCard({ blockData, onOpen }: { blockData: Block | null; onOpen?: () => void }) {
    const { t } = useTranslation("block");
    const meta = blockData?.meta as Record<string, unknown> | undefined;
    const path = (meta?.file as string) || blockData?.oid || "";

    return (
        <InfoCard>
            <InfoCardSection>
                <InfoCardHead>
                    <InfoCardIcon icon="fa-solid fa-note-sticky" />
                    <InfoCardTitle>{t("block:infoCard.note")}</InfoCardTitle>
                </InfoCardHead>
                {onOpen ? (
                    <InfoCardPreview onClick={onOpen} title={t("block:infoCard.open")}>
                        <InfoCardText>{path}</InfoCardText>
                    </InfoCardPreview>
                ) : (
                    <InfoCardText>{path}</InfoCardText>
                )}
            </InfoCardSection>
        </InfoCard>
    );
}

// ── PreviewInfoCard ──

/**
 * Preview 类型 Block 的信息卡（Files 目录预览 + 文件预览如 Markdown）。
 *
 * 目录（preview:pathisdir=true）→ 文件夹图标；文件 → 文件图标。
 * 正文展示完整路径（或 block OID 兜底）；onOpen 可选（激活 tab / 恢复布局）。
 * 路径下方挂 <RepoLine> 展示 Git 分支与未提交变更；非仓库路径下它返回 null，
 * 卡片与加 Git 分区之前完全一致。
 */
export function PreviewInfoCard({ blockData, onOpen }: { blockData: Block | null; onOpen?: () => void }) {
    const { t } = useTranslation("block");
    const meta = blockData?.meta as Record<string, unknown> | undefined;
    const isDir = meta?.[PreviewPathIsDirMetaKey] === true;
    const path = (meta?.file as string) || (meta?.url as string) || blockData?.oid || "";
    const connection = typeof meta?.connection === "string" ? meta.connection.trim() : "";

    return (
        <InfoCard>
            <InfoCardSection>
                <InfoCardHead>
                    <InfoCardIcon icon={isDir ? "fa-solid fa-folder" : "fa-solid fa-file-lines"} />
                    <InfoCardTitle>{isDir ? t("block:infoCard.folder") : t("block:infoCard.file")}</InfoCardTitle>
                </InfoCardHead>
                {onOpen ? (
                    <InfoCardPreview onClick={onOpen} title={t("block:infoCard.open")}>
                        <InfoCardText>{path}</InfoCardText>
                    </InfoCardPreview>
                ) : (
                    <InfoCardText>{path}</InfoCardText>
                )}
                {/* Git 分区：RepoLine 自带 150ms 停留阈值 + 缓存，快速划过不产生 RPC。
                    非仓库路径下渲染 null，卡片与改动前一致。 */}
                <RepoLine path={path} connection={connection} />
            </InfoCardSection>
        </InfoCard>
    );
}

// ── BlockInfoCard ──

/**
 * Block → 信息卡 分派器。
 *
 * 检测顺序：Note → Preview → SessionDetail → Chat → Agent → null。
 * Note 与 Agent 互斥（note 有 SnorkelingBlockKindMetaKey，agent 有 agent:autoresume / agent:provider），
 * 万一同时命中 Note 优先（与旧 InlineTabLabel 一致）。
 * SessionDetail 必须先于 Chat：详情块同样带 aisessions:sessionid，但它是单会话视图。
 * Chat 先于 Agent：从列表 resume 出来的 chat 块可能同时带 agent:*，应走会话卡片。
 *
 * @param onOpen  卡片点击回调（Inline Tab 传 onActivate，Sidebar 传 restore 等）。
 */
export function BlockInfoCard({
    blockId,
    blockData,
    mode = "gui",
    onOpen,
}: {
    blockId: string;
    blockData: Block | null;
    mode?: BlockInfoCardMode;
    onOpen?: () => void;
}): React.ReactNode {
    const meta = blockData?.meta as Record<string, unknown> | undefined;

    if (meta?.[SnorkelingBlockKindMetaKey] === SnorkelingBlockKindNote) {
        return <NoteInfoCard blockData={blockData} onOpen={onOpen} />;
    }
    if (meta?.view === "preview") {
        return <PreviewInfoCard blockData={blockData} onOpen={onOpen} />;
    }
    if (isSessionDetailBlockMeta(meta)) {
        return <SessionDetailInfoCard blockId={blockId} blockData={blockData} onOpen={onOpen} />;
    }
    if (isChatBlockMeta(meta)) {
        return <SessionDetailInfoCard blockId={blockId} blockData={blockData} onOpen={onOpen} />;
    }
    if (isAgentTerminalMeta(blockData?.meta)) {
        return <AgentHoverCard blockId={blockId} blockData={blockData} mode={mode} />;
    }
    return null;
}
