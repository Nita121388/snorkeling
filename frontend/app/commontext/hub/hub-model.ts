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
import { i18n } from "@/i18n/config";

export type HubViewId =
    | "text"
    | "deck"
    | "approval"
    | "inbox"
    | "note"
    | "studio"
    | "sources"
    | "cockpit"
    | "capmap"
    | (string & {});

export type HubViewDef = {
    id: HubViewId;
    icon: string;
    labelKey:
        | "commontext:hub.viewText"
        | "commontext:hub.viewDeck"
        | "commontext:hub.viewApproval"
        | "commontext:hub.viewInbox"
        | "commontext:hub.viewNote"
        | "commontext:hub.viewStudio"
        | "commontext:hub.viewSources"
        | "commontext:hub.viewCockpit"
        | "commontext:hub.viewCapMap";
    descKey:
        | "commontext:hub.viewTextDesc"
        | "commontext:hub.viewDeckDesc"
        | "commontext:hub.viewApprovalDesc"
        | "commontext:hub.viewInboxDesc"
        | "commontext:hub.viewNoteDesc"
        | "commontext:hub.viewStudioDesc"
        | "commontext:hub.viewSourcesDesc"
        | "commontext:hub.viewCockpitDesc"
        | "commontext:hub.viewCapMapDesc";
};

export const HubViewDefs: HubViewDef[] = [
    { id: "text", icon: "📝", labelKey: "commontext:hub.viewText", descKey: "commontext:hub.viewTextDesc" },
    { id: "deck", icon: "🃏", labelKey: "commontext:hub.viewDeck", descKey: "commontext:hub.viewDeckDesc" },
    { id: "approval", icon: "⚖️", labelKey: "commontext:hub.viewApproval", descKey: "commontext:hub.viewApprovalDesc" },
    { id: "inbox", icon: "📥", labelKey: "commontext:hub.viewInbox", descKey: "commontext:hub.viewInboxDesc" },
    { id: "note", icon: "📒", labelKey: "commontext:hub.viewNote", descKey: "commontext:hub.viewNoteDesc" },
    { id: "studio", icon: "🦸", labelKey: "commontext:hub.viewStudio", descKey: "commontext:hub.viewStudioDesc" },
    { id: "sources", icon: "🔌", labelKey: "commontext:hub.viewSources", descKey: "commontext:hub.viewSourcesDesc" },
    { id: "cockpit", icon: "🎛️", labelKey: "commontext:hub.viewCockpit", descKey: "commontext:hub.viewCockpitDesc" },
    { id: "capmap", icon: "🗺️", labelKey: "commontext:hub.viewCapMap", descKey: "commontext:hub.viewCapMapDesc" },
];

export type HubClient = {
    listSources: () => Promise<HubSourceSpec[]>;
    listRecords: (req: HubListRequest) => Promise<HubRecord[]>;
    applyAction: (req: HubApplyRequest) => Promise<HubApplyResult>;
    proposeMount: (req: HubProposeMountRequest) => Promise<HubRecord>;
    approveCommonText: (id: string) => Promise<void>;
    rejectCommonText: (id: string) => Promise<void>;
    listHeroes: () => Promise<HeroOverviewEntry[]>;
    listViews?: () => Promise<HubViewSpec[]>;
    /** Dispatch a rendered CommonText prompt to a Hero bot (Pack A5). */
    sendHeroPrompt?: (heroId: string, message: string) => Promise<void>;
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
    listViews: () =>
        TabRpcClient != null
            ? RpcApi.HubViewsCommand(TabRpcClient).catch(() => [])
            : Promise.resolve([]),
    sendHeroPrompt: async (heroId, message) => {
        if (TabRpcClient == null) {
            throw new Error("RPC client unavailable");
        }
        await RpcApi.HeroChatSendCommand(TabRpcClient, { heroId, message });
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
    if (r.type === "gate") {
        return "authorize";
    }
    if (r.type === "approval") {
        return "accept_g7";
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

export async function executeHubRecordAction(
    client: HubClient,
    rec: HubRecord,
    actionKey: string,
    opts: { confirm: boolean; heroId?: string; editText?: string }
): Promise<{ message: string; diff?: HubWritebackDiff }> {
    if (rec.sourceId === "commontext" && rec.pendingReview) {
        if (!opts.confirm) {
            return {
                message: i18n.t("commontext:hub.previewCommonText"),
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
            return { message: i18n.t("commontext:hub.rejectedMsg", { title: rec.title }) };
        }
        await client.approveCommonText(rec.id);
        return { message: i18n.t("commontext:hub.approvedMsg", { title: rec.title }) };
    }

    const res = await client.applyAction({
        recordId: rec.id,
        actionKey,
        heroId: opts.heroId ?? "",
        editText: opts.editText,
        expectedHash: rec.lineHash ?? "",
        expectedRev: rec.rev ?? 0,
        actor: "human",
        confirm: opts.confirm,
    });
    if (res.dryRun) {
        return {
            message: i18n.t("commontext:hub.dryRunDone"),
            diff: res.diff,
        };
    }
    return {
        message: i18n.t("commontext:hub.writebackDone", { uri: rec.sourceUri }),
        diff: res.diff,
    };
}
