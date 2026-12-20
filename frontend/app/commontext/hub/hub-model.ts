// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Federated Data Hub UI state, filtering helpers, and writeback bridge
// (Phase 3): queries CommonText, Hero Memory, and external project Markdown
// sources without taking over ownership of external files.

import { approveCommonTextItem, rejectPendingCommonTextItem } from "@/app/commontext/commontext-model";
import { modalsModel } from "@/app/store/modalmodel";
import { AISessionsService } from "@/app/store/services";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";

export type HubViewId = "text" | "deck" | "approval" | "inbox" | "note" | "studio" | "sources";

export type HubViewDef = {
    id: HubViewId;
    icon: string;
    label: string;
    description: string;
};

export const HubViewDefs: HubViewDef[] = [
    { id: "text", icon: "📝", label: "常用文本", description: "快捷文本与剪贴板复用" },
    { id: "deck", icon: "🃏", label: "审批牌桌", description: "围桌推牌划卡审批" },
    { id: "approval", icon: "⚖️", label: "审批列表", description: "待批门禁、Diff 与低风险批处理" },
    { id: "inbox", icon: "📥", label: "跨项目 Inbox", description: "各仓库 INBOX.md 联邦直查与原地回写" },
    { id: "note", icon: "📒", label: "Note", description: "Hero 记忆与工作日志聚合" },
    { id: "studio", icon: "🦸", label: "角色总览", description: "Hero 工作室 · 随时进 Bot 对话" },
    { id: "sources", icon: "🔌", label: "数据源", description: "已挂载只接查询、不迁文件的联邦源" },
];

export type HubClient = {
    listSources: () => Promise<HubSourceSpec[]>;
    listRecords: (req: HubListRequest) => Promise<HubRecord[]>;
    applyAction: (req: HubApplyRequest) => Promise<HubApplyResult>;
    proposeMount: (req: HubProposeMountRequest) => Promise<HubRecord>;
    approveCommonText: (id: string) => Promise<void>;
    rejectCommonText: (id: string) => Promise<void>;
    listHeroes: () => Promise<HeroOverviewEntry[]>;
    openHeroBot: (heroId: string) => void;
};

export const DefaultHubClient: HubClient = {
    listSources: () =>
        TabRpcClient != null ? RpcApi.HubSourcesCommand(TabRpcClient) : Promise.resolve([]),
    listRecords: (req) =>
        TabRpcClient != null ? RpcApi.HubListCommand(TabRpcClient, req) : Promise.resolve([]),
    applyAction: (req) =>
        TabRpcClient != null
            ? RpcApi.HubActCommand(TabRpcClient, req)
            : Promise.reject(new Error("RPC client unavailable")),
    proposeMount: (req) =>
        TabRpcClient != null
            ? RpcApi.HubProposeMountCommand(TabRpcClient, req)
            : Promise.reject(new Error("RPC client unavailable")),
    approveCommonText: async (id) => {
        await approveCommonTextItem(id);
    },
    rejectCommonText: async (id) => {
        await rejectPendingCommonTextItem(id);
    },
    listHeroes: async () => {
        try {
            const res = await AISessionsService.HeroOverview({});
            return res?.heroes ?? [];
        } catch {
            return [];
        }
    },
    openHeroBot: (heroId) => {
        modalsModel.popModal();
        modalsModel.pushModal("HeroRosterModal", { initialHeroId: heroId });
    },
};

export function isPendingApprovalRecord(r: HubRecord): boolean {
    if (r.pendingReview) {
        return true;
    }
    return (
        r.status === "pending" &&
        (r.type === "gate" || r.type === "approval" || r.type === "proposal" || r.type === "schema_mount")
    );
}

export function isInboxRecord(r: HubRecord): boolean {
    return r.sourceId !== "commontext" && (r.type === "inbox" || r.type === "gate" || r.type === "proposal");
}

export function isNoteRecord(r: HubRecord): boolean {
    return r.type === "note" || r.type === "journal" || r.type === "memory" || r.sourceId === "commontext";
}

export function primaryApproveActionKey(r: HubRecord): string {
    if (r.sourceId === "commontext") {
        return "approve";
    }
    const primary = r.actions?.find((a) => a.primary && !a.danger);
    if (primary != null) {
        return primary.key;
    }
    if (r.type === "schema_mount") {
        return "approve";
    }
    if (r.type === "gate" || r.type === "approval") {
        return "authorize";
    }
    if (r.type === "proposal" || r.sourceId === "hero-memory") {
        return "approve";
    }
    return "mark_done";
}

export function rejectActionKey(r: HubRecord): string {
    if (r.sourceId === "commontext") {
        return "reject";
    }
    const danger = r.actions?.find((a) => a.danger);
    if (danger != null) {
        return danger.key;
    }
    if (r.type === "proposal" || r.sourceId === "hero-memory") {
        return "dismiss";
    }
    return "reject";
}

/**
 * Execute an approval or writeback action against the right authority:
 * - Native CommonText pending cards MUST clear PendingReview through the
 *   existing UI whole-array save path (Round 65 invariant).
 * - External project Markdown / Hero memory go through HubActCommand with
 *   hash/rev optimistic locking.
 */
export async function executeHubRecordAction(
    client: HubClient,
    rec: HubRecord,
    actionKey: string,
    opts: { confirm: boolean; heroId?: string }
): Promise<{ message: string; diff?: HubWritebackDiff }> {
    if (rec.sourceId === "commontext" && rec.pendingReview) {
        if (!opts.confirm) {
            return {
                message: "预览：将正式录入 CommonText 并移除待批标记",
                diff: {
                    file: "db_common_text",
                    before: `${rec.title} [pendingReview=true]`,
                    after:
                        actionKey === "reject"
                            ? `${rec.title} [deleted tombstone]`
                            : `${rec.title} [active]`,
                },
            };
        }
        if (actionKey === "reject" || actionKey === "dismiss") {
            await client.rejectCommonText(rec.id);
            return { message: `已驳回：${rec.title}` };
        }
        await client.approveCommonText(rec.id);
        return { message: `已批准录入 CommonText：${rec.title}` };
    }

    const res = await client.applyAction({
        recordId: rec.id,
        actionKey,
        heroId: opts.heroId ?? "",
        expectedHash: rec.lineHash ?? "",
        expectedRev: rec.rev ?? 0,
        actor: "human",
        confirm: opts.confirm,
    });
    if (res.dryRun) {
        return {
            message: `Dry-Run 预览完成（源文件未改动）`,
            diff: res.diff,
        };
    }
    return {
        message: `已原地写回 ${rec.sourceUri}`,
        diff: res.diff,
    };
}
