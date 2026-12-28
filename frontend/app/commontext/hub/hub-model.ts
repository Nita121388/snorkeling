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
    | "runs"
    | "inbox"
    | "note"
    | "views"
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
        | "commontext:hub.viewRuns"
        | "commontext:hub.viewInbox"
        | "commontext:hub.viewNote"
        | "commontext:hub.viewViews"
        | "commontext:hub.viewStudio"
        | "commontext:hub.viewSources"
        | "commontext:hub.viewCockpit"
        | "commontext:hub.viewCapMap";
    descKey:
        | "commontext:hub.viewTextDesc"
        | "commontext:hub.viewDeckDesc"
        | "commontext:hub.viewApprovalDesc"
        | "commontext:hub.viewRunsDesc"
        | "commontext:hub.viewInboxDesc"
        | "commontext:hub.viewNoteDesc"
        | "commontext:hub.viewViewsDesc"
        | "commontext:hub.viewStudioDesc"
        | "commontext:hub.viewSourcesDesc"
        | "commontext:hub.viewCockpitDesc"
        | "commontext:hub.viewCapMapDesc";
};

export const HubViewDefs: HubViewDef[] = [
    { id: "text", icon: "📝", labelKey: "commontext:hub.viewText", descKey: "commontext:hub.viewTextDesc" },
    { id: "deck", icon: "🃏", labelKey: "commontext:hub.viewDeck", descKey: "commontext:hub.viewDeckDesc" },
    { id: "approval", icon: "⚖️", labelKey: "commontext:hub.viewApproval", descKey: "commontext:hub.viewApprovalDesc" },
    { id: "runs", icon: "⚙️", labelKey: "commontext:hub.viewRuns", descKey: "commontext:hub.viewRunsDesc" },
    { id: "inbox", icon: "📥", labelKey: "commontext:hub.viewInbox", descKey: "commontext:hub.viewInboxDesc" },
    { id: "note", icon: "📒", labelKey: "commontext:hub.viewNote", descKey: "commontext:hub.viewNoteDesc" },
    { id: "views", icon: "📊", labelKey: "commontext:hub.viewViews", descKey: "commontext:hub.viewViewsDesc" },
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
    // Pack P6b hub:views render + review surface. Optional so existing stub
    // clients in tests keep compiling; HubWorkspace guards the call.
    listViews?: () => Promise<HubViewSpec[]>;
    reviewView?: (viewId: string, approve: boolean) => Promise<void>;
    listHeroes: () => Promise<HeroOverviewEntry[]>;
    /** Pack A3 declarative layout views (settings hub:views). */
    listLayoutViews?: () => Promise<HubLayoutViewSpec[]>;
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
            ? RpcApi.HubViewListCommand(TabRpcClient, {})
            : Promise.resolve([] as HubViewSpec[]),
    reviewView: async (viewId: string, approve: boolean) => {
        if (TabRpcClient == null) {
            throw new Error("RPC client unavailable");
        }
        await RpcApi.HubViewReviewCommand(TabRpcClient, { viewId, approve });
    },
    listLayoutViews: () =>
        TabRpcClient != null
            ? RpcApi.HubViewsCommand(TabRpcClient).catch(() => [])
            : Promise.resolve([] as HubLayoutViewSpec[]),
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
        (r.type === "gate" ||
            r.type === "approval" ||
            r.type === "proposal" ||
            r.type === "schema_mount" ||
            r.type === "ask_user" ||
            r.type === "hub_view" ||
            r.type === "view_mount" ||
            r.type === "sediment_dual")
    );
}

export function isInboxRecord(r: HubRecord): boolean {
    return !isCommonTextSource(r) && (r.type === "inbox" || r.type === "gate" || r.type === "proposal");
}

/**
 * The backend CommonText bridge (pkg/hub/adapter_commontext.go) emits records
 * with sourceId "src-commontext"; "commontext" is the legacy/mock value still
 * used by older stub clients in tests. Both route through the desktop-UI
 * commontext-model write path, never the generic HubActCommand path (the
 * backend bridge is patch-locked and errors on pending-card approvals).
 */
export function isCommonTextSource(r: Pick<HubRecord, "sourceId">): boolean {
    return r.sourceId === "commontext" || r.sourceId === "src-commontext";
}

/**
 * Hub commontext record ids are "ct:<cardId>" (see CommonTextBridge.List);
 * commontext-model approve/reject expects the raw card id without the prefix.
 */
export function commontextCardIdFromRecord(r: Pick<HubRecord, "id">): string {
    return r.id.startsWith("ct:") ? r.id.slice("ct:".length) : r.id;
}

/** Localized type-chip label for the board cards (ask_user/schema_mount get a
 * human label instead of the raw record type). */
export function hubTypeBadgeLabel(type: string): string {
    if (type === "schema_mount") {
        return i18n.t("commontext:hub.badgeSchemaMount");
    }
    if (type === "ask_user") {
        return i18n.t("commontext:hub.badgeAskUser");
    }
    if (type === "hub_view") {
        return i18n.t("commontext:hub.badgeHubView");
    }
    return type;
}

/** ask_user cards carry "session:<id>" in tags; extract it for the session badge. */
export function askUserSessionFromTags(r: HubRecord): string {
    return (r.tags ?? []).find((tag) => tag.startsWith("session:"))?.slice("session:".length) ?? "";
}

/** hub_view record ids are "hub-views:view:<viewId>"; extract the raw view id. */
export function hubViewIdFromRecord(r: HubRecord): string {
    return r.id.startsWith("hub-views:view:") ? r.id.slice("hub-views:view:".length) : r.id;
}

export function isNoteRecord(r: HubRecord): boolean {
    return r.type === "note" || r.type === "journal" || r.type === "memory" || isCommonTextSource(r);
}

export function primaryApproveActionKey(r: HubRecord): string {
    if (isCommonTextSource(r)) {
        return "approve";
    }
    const primary = r.actions?.find((a) => a.primary && !a.danger);
    if (primary != null) {
        return primary.key;
    }
    if (r.type === "schema_mount") {
        return "approve";
    }
    if (r.type === "ask_user") {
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
    if (isCommonTextSource(r)) {
        return "reject";
    }
    const danger = r.actions?.find((a) => a.danger);
    if (danger != null) {
        return danger.key;
    }
    if (r.type === "ask_user") {
        return "reject";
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
    // Pack P6b hub:views: pending view cards review through the human-only
    // hubviewreview RPC (the generic hubact apply path is patch-locked
    // server-side, mirroring the CommonText pendingReview gate).
    if (rec.sourceId === "hub-views" && rec.pendingReview) {
        if (!opts.confirm) {
            return {
                message: i18n.t("commontext:hub.previewView"),
                diff: {
                    file: "hub-views.json",
                    before: `${rec.title} [status=pending — hidden from render surface]`,
                    after:
                        actionKey === "reject" || actionKey === "dismiss"
                            ? `${rec.title} [status=rejected — invisible]`
                            : `${rec.title} [status=approved — rendered as a table]`,
                },
            };
        }
        if (client.reviewView == null) {
            throw new Error("RPC client unavailable");
        }
        const approve = actionKey !== "reject" && actionKey !== "dismiss";
        await client.reviewView(hubViewIdFromRecord(rec), approve);
        return {
            message: approve
                ? i18n.t("commontext:hub.viewApprovedMsg", { title: rec.title })
                : i18n.t("commontext:hub.viewRejectedMsg", { title: rec.title }),
        };
    }
    if (isCommonTextSource(rec) && rec.pendingReview) {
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
            await client.rejectCommonText(commontextCardIdFromRecord(rec));
            return { message: i18n.t("commontext:hub.rejectedMsg", { title: rec.title }) };
        }
        await client.approveCommonText(commontextCardIdFromRecord(rec));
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
