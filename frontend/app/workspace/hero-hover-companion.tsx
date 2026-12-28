// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Hero Hover Companion Panel (hero-hover-ux Plan A, Pack P2.5):
// Renders the left-adjacent floating panel (`panel-a`) right beside
// HeroLaunchFloatingWindow (`picker-a`) so users can chat directly with a Hero
// Bot, approve/reject pending Hub proposals, read notifications, or upgrade
// straight to a TUI block without navigating into the Hero detail view.

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { HeroBotChatPanel, type HeroBotClient, type HeroBotSessionInfo } from "@/app/view/hero/hero-bot-chat";
import {
    buildHeroRunningIndex,
    clampHeroPanelSize,
    DefaultHeroPanelSize,
    isAgentRunActive,
    isLiveSessionWorking,
    loadHeroPanelSize,
    makeHeroHomeBase,
    saveHeroPanelSize,
    type HeroPanelSize,
    type HeroRosterEntry,
} from "@/app/workspace/hero-launch";
import { i18n } from "@/i18n/config";
import { fireAndForget, isBlank } from "@/util/util";
import clsx from "clsx";
import * as React from "react";
import { useTranslation } from "react-i18next";

export type HeroHoverTab = "chat" | "ask" | "note" | "sessions";

export type HeroHoverCompanionClient = {
    listRecords: (req: HubListRequest) => Promise<HubRecord[]>;
    applyAction: (req: HubApplyRequest) => Promise<HubApplyResult>;
    resumeTui: (req: AgentResumeRequest) => Promise<unknown>;
    listLiveSessions?: () => Promise<SessionLiveRecord[]>;
    listAgentRuns?: () => Promise<AgentRunSnapshot[]>;
    bot?: HeroBotClient;
};

const DefaultCompanionClient: HeroHoverCompanionClient = {
    listRecords: async (req) => {
        const res = await RpcApi.HubListCommand(TabRpcClient, req);
        return res ?? [];
    },
    applyAction: (req) => RpcApi.HubActCommand(TabRpcClient, req),
    resumeTui: (req) => RpcApi.AgentResumeCommand(TabRpcClient, req),
};

export type HeroHoverCompanionPanelProps = {
    hero: HeroRosterEntry;
    rosterRoot: string;
    activeProfileName?: string;
    modelOverride?: string;
    projectPathOverride?: string;
    /** Pending records for this hero (pre-loaded by parent for roster badges, or fetched here). */
    pendingRecords?: HubRecord[];
    /** Recent non-pending records / journal items for the notifications tab. */
    noticeRecords?: HubRecord[];
    /** Live TUI sessions across the app (filtered to this hero). */
    liveSessions?: SessionLiveRecord[];
    /** Headless agentruns across the app (filtered to this hero). */
    agentRuns?: AgentRunSnapshot[];
    pinned: boolean;
    autoPinned: boolean;
    onTogglePin: () => void;
    onAutoPinBusyChange: (busy: boolean) => void;
    onRecordsChanged?: () => void;
    onOpenDetail: (heroId: string) => void;
    onFallbackLaunchTui: () => void;
    onJumpToBlock?: (tabId: string, blockId: string) => void;
    onClosePanel: () => void;
    onCloseAll: () => void;
    client?: HeroHoverCompanionClient;
};

function readNoticeStorageKey(heroId: string): string {
    return `hero.hover.readNotices.${heroId}`;
}

function loadReadNoticeIds(heroId: string): Set<string> {
    try {
        const raw = window.localStorage.getItem(readNoticeStorageKey(heroId));
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === "string")) : new Set();
    } catch {
        return new Set();
    }
}

function saveReadNoticeIds(heroId: string, ids: Set<string>): void {
    try {
        window.localStorage.setItem(readNoticeStorageKey(heroId), JSON.stringify([...ids]));
    } catch {
        // Ignore storage quota / privacy mode errors.
    }
}

export function matchRecordToHero(rec: HubRecord, heroId: string): boolean {
    if (!heroId) return false;
    if (rec.heroId === heroId || rec.project === heroId) return true;
    if (rec.id && rec.id.startsWith(`hero-memory:${heroId}:`)) return true;
    if (rec.sourceUri && rec.sourceUri.toLowerCase().includes(`/${heroId.toLowerCase()}/`)) return true;
    return false;
}

function riskBadgeClass(risk: string | undefined): string {
    switch (risk) {
        case "high":
            return "border-error/40 bg-error/10 text-error";
        case "medium":
            return "border-warning/40 bg-warning/10 text-warning";
        default:
            return "border-success/40 bg-success/10 text-success";
    }
}

function riskLabel(risk: string | undefined): string {
    switch (risk) {
        case "high":
            return i18n.t("workspace:heroLaunch.companion.riskHigh");
        case "medium":
            return i18n.t("workspace:heroLaunch.companion.riskMedium");
        default:
            return i18n.t("workspace:heroLaunch.companion.riskLow");
    }
}

export const HeroHoverCompanionPanel = React.memo(function HeroHoverCompanionPanel({
    hero,
    rosterRoot,
    activeProfileName,
    modelOverride,
    projectPathOverride,
    pendingRecords: externalPending,
    noticeRecords: externalNotices,
    liveSessions: externalLiveSessions,
    agentRuns: externalAgentRuns,
    pinned,
    autoPinned: _autoPinned,
    onTogglePin,
    onAutoPinBusyChange,
    onRecordsChanged,
    onOpenDetail,
    onFallbackLaunchTui,
    onJumpToBlock,
    onClosePanel,
    onCloseAll,
    client,
}: HeroHoverCompanionPanelProps): React.JSX.Element {
    const { t } = useTranslation("workspace");
    const activeClient = client ?? (TabRpcClient != null ? DefaultCompanionClient : null);
    const [activeTab, setActiveTab] = React.useState<HeroHoverTab>("chat");
    const [panelSize, setPanelSize] = React.useState<HeroPanelSize>(() => loadHeroPanelSize());
    const resizeDragRef = React.useRef<{
        startX: number;
        startY: number;
        startWidth: number;
        startHeight: number;
    } | null>(null);
    const [botSession, setBotSession] = React.useState<HeroBotSessionInfo | null>(null);
    const [resumingTui, setResumingTui] = React.useState(false);
    const [resumeError, setResumeError] = React.useState("");
    const [localPending, setLocalPending] = React.useState<HubRecord[]>([]);
    const [localNotices, setLocalNotices] = React.useState<HubRecord[]>([]);
    const [snoozedIds, setSnoozedIds] = React.useState<Set<string>>(() => new Set());
    const [confirmHighId, setConfirmHighId] = React.useState<string | null>(null);
    const [actingId, setActingId] = React.useState<string | null>(null);
    const [actionError, setActionError] = React.useState("");
    const [systemNotices, setSystemNotices] = React.useState<Array<{ id: string; text: string }>>([]);
    const [readNoticeIds, setReadNoticeIds] = React.useState<Set<string>>(() => loadReadNoticeIds(hero.id));

    React.useEffect(() => {
        setReadNoticeIds(loadReadNoticeIds(hero.id));
        setConfirmHighId(null);
        setActionError("");
        setResumeError("");
        setSystemNotices([]);
        setBotSession(null);
    }, [hero.id]);

    // Fetch hero records only if parent did not pre-supply them.
    const refreshLocalRecords = React.useCallback(async () => {
        if (activeClient == null || (externalPending != null && externalNotices != null)) {
            return;
        }
        try {
            const all = await activeClient.listRecords({ sourceId: "hero-memory", heroId: hero.id });
            const mine = all.filter((r) => matchRecordToHero(r, hero.id));
            setLocalPending(mine.filter((r) => r.status === "pending"));
            setLocalNotices(mine.filter((r) => r.status !== "pending"));
        } catch {
            // Silent degradation when Hub is unavailable.
        }
    }, [activeClient, externalNotices, externalPending, hero.id]);

    React.useEffect(() => {
        fireAndForget(refreshLocalRecords);
    }, [refreshLocalRecords]);

    const pendingList = externalPending ?? localPending;
    const noticeList = externalNotices ?? localNotices;
    const unreadNoticeCount = React.useMemo(
        () => noticeList.filter((n) => !readNoticeIds.has(n.id)).length,
        [noticeList, readNoticeIds]
    );

    const heroRunning = React.useMemo(() => {
        const idx = buildHeroRunningIndex([hero], externalLiveSessions ?? [], externalAgentRuns ?? []);
        return idx[hero.id] ?? { heroId: hero.id, workingCount: 0, idleCount: 0, totalCount: 0, liveSessions: [], agentRuns: [] };
    }, [externalAgentRuns, externalLiveSessions, hero]);
    const linkedSessionCount = heroRunning.liveSessions.length + heroRunning.agentRuns.length;

    const handleResizePointerDown = React.useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            resizeDragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                startWidth: panelSize.width,
                startHeight: panelSize.height,
            };
            const handleMove = (ev: PointerEvent) => {
                const drag = resizeDragRef.current;
                if (drag == null) return;
                // Panel sits to the LEFT of the picker card, so dragging left grows width.
                const next = clampHeroPanelSize({
                    width: drag.startWidth + (drag.startX - ev.clientX),
                    height: drag.startHeight + (ev.clientY - drag.startY),
                });
                setPanelSize(next);
            };
            const handleUp = () => {
                const drag = resizeDragRef.current;
                resizeDragRef.current = null;
                window.removeEventListener("pointermove", handleMove);
                window.removeEventListener("pointerup", handleUp);
                if (drag != null) {
                    setPanelSize((cur) => {
                        saveHeroPanelSize(cur);
                        return cur;
                    });
                }
            };
            window.addEventListener("pointermove", handleMove);
            window.addEventListener("pointerup", handleUp);
        },
        [panelSize.height, panelSize.width]
    );

    const handleResizeReset = React.useCallback(() => {
        const next = { ...DefaultHeroPanelSize };
        setPanelSize(next);
        saveHeroPanelSize(next);
    }, []);

    const handleUpgradeToTui = React.useCallback(() => {
        if (resumingTui) return;
        if (botSession == null || activeClient == null) {
            // No live Bot session: never silently fall back to a fresh TUI launch.
            setResumeError(t("workspace:heroLaunch.companion.resumeTuiNoSession"));
            return;
        }
        const homeBase = makeHeroHomeBase(rosterRoot, hero.id);
        setResumingTui(true);
        fireAndForget(async () => {
            try {
                await activeClient.resumeTui({
                    identifier: `${botSession.source}:${botSession.sessionId}`,
                    cwd: homeBase || undefined,
                });
                setResumeError("");
                onCloseAll();
            } catch (e) {
                // Never auto-launch a fresh TUI on resume failure; the error bar
                // offers explicit "Retry" / "Launch new TUI" choices instead.
                setResumeError(e instanceof Error ? e.message : String(e));
            } finally {
                setResumingTui(false);
            }
        });
    }, [activeClient, botSession, hero.id, onCloseAll, resumingTui, rosterRoot, t]);

    const handleFallbackLaunchTui = React.useCallback(() => {
        setResumeError("");
        onFallbackLaunchTui();
    }, [onFallbackLaunchTui]);

    const handleDecide = React.useCallback(
        async (rec: HubRecord, actionKey: "approve" | "reject") => {
            if (activeClient == null || actingId != null) return;
            if (actionKey === "approve" && rec.risk === "high" && confirmHighId !== rec.id) {
                setConfirmHighId(rec.id);
                return;
            }
            setActingId(rec.id);
            setActionError("");
            setConfirmHighId(null);
            try {
                await activeClient.applyAction({
                    recordId: rec.id,
                    actionKey,
                    confirm: true,
                    expectedRev: rec.rev,
                });
                const noticeText =
                    actionKey === "approve"
                        ? i18n.t("workspace:heroLaunch.companion.approvedNotice", { title: rec.title })
                        : i18n.t("workspace:heroLaunch.companion.rejectedNotice", { title: rec.title });
                setSystemNotices((prev) => [...prev, { id: `${rec.id}-${Date.now()}`, text: noticeText }]);
                setLocalPending((prev) => prev.filter((item) => item.id !== rec.id));
                onRecordsChanged?.();
                await refreshLocalRecords();
            } catch (e) {
                setActionError(e instanceof Error ? e.message : String(e));
            } finally {
                setActingId(null);
            }
        },
        [actingId, activeClient, confirmHighId, onRecordsChanged, refreshLocalRecords]
    );

    const handleMarkRead = React.useCallback(
        (id: string) => {
            setReadNoticeIds((prev) => {
                if (prev.has(id)) return prev;
                const next = new Set(prev);
                next.add(id);
                saveReadNoticeIds(hero.id, next);
                return next;
            });
        },
        [hero.id]
    );

    const handleMarkAllRead = React.useCallback(() => {
        const next = new Set(readNoticeIds);
        for (const n of noticeList) {
            next.add(n.id);
        }
        setReadNoticeIds(next);
        saveReadNoticeIds(hero.id, next);
    }, [hero.id, noticeList, readNoticeIds]);

    const displayName = isBlank(hero.name) ? hero.id : hero.name;
    const displayEmoji = isBlank(hero.emoji) ? "🦸" : hero.emoji;
    const effectiveModel = !isBlank(modelOverride) ? modelOverride : hero.model;
    // User decision A (INBOX L79): thumbtack reflects manual pin only.
    const isPinnedVisual = pinned;

    return (
        <aside
            data-testid="hero-hover-companion-panel"
            style={{
                width: `min(${panelSize.width}px, calc(100vw - 436px))`,
                height: `min(${panelSize.height}px, 78vh)`,
            }}
            className="relative flex min-w-[320px] flex-col overflow-hidden rounded-xl border border-border/70 bg-modalbg/85 shadow-2xl backdrop-blur-2xl"
        >
            {/* Left-bottom resize handle (L57) */}
            <div
                data-testid="hero-hover-resize-handle"
                role="separator"
                aria-orientation="vertical"
                title={t("workspace:heroLaunch.companion.resizeTitle")}
                onPointerDown={handleResizePointerDown}
                onDoubleClick={handleResizeReset}
                className="absolute bottom-0 left-0 z-10 h-4 w-4 cursor-nesw-resize rounded-bl-xl hover:bg-accent/25"
            />
            {/* Header */}
            <div className="flex shrink-0 items-start gap-2 border-b border-border/60 px-3 py-2">
                <span className="text-lg leading-tight">{displayEmoji}</span>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-foreground">{displayName}</span>
                        {activeProfileName && (
                            <span className="rounded bg-accent/12 px-1.5 py-0.5 font-mono text-[10px] text-accent">
                                {activeProfileName}
                            </span>
                        )}
                        {!isBlank(effectiveModel) && (
                            <span className="max-w-[120px] truncate font-mono text-[10px] text-muted">
                                {effectiveModel}
                            </span>
                        )}
                    </div>
                    <div className="truncate text-[11px] text-muted">{hero.role || hero.id}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <button
                        type="button"
                        data-testid="hero-hover-pin-btn"
                        aria-pressed={isPinnedVisual}
                        aria-label={
                            isPinnedVisual
                                ? t("workspace:heroLaunch.companion.unpinTitle")
                                : t("workspace:heroLaunch.companion.pinTitle")
                        }
                        onClick={onTogglePin}
                        title={
                            isPinnedVisual
                                ? t("workspace:heroLaunch.companion.unpinTitle")
                                : t("workspace:heroLaunch.companion.pinTitle")
                        }
                        className={clsx(
                            "flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm transition-colors hover:bg-hoverbg",
                            isPinnedVisual ? "text-accent" : "text-muted hover:text-foreground"
                        )}
                    >
                        <i
                            className={clsx(
                                "fa fa-solid fa-thumbtack text-[11px] transition-transform",
                                !isPinnedVisual && "-rotate-45"
                            )}
                            aria-hidden="true"
                        />
                    </button>
                    <button
                        type="button"
                        data-testid="hero-hover-upgrade-tui"
                        disabled={resumingTui || botSession == null}
                        onClick={handleUpgradeToTui}
                        title={
                            botSession == null
                                ? t("workspace:heroLaunch.companion.upgradeTuiNoSessionTitle")
                                : t("workspace:heroLaunch.companion.upgradeTuiTitle")
                        }
                        className="cursor-pointer rounded border border-border/70 bg-surface px-1.5 py-0.5 text-[10px] text-primary transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
                    >
                        🖥 {t("workspace:heroLaunch.companion.upgradeTui")}
                    </button>
                    <button
                        type="button"
                        data-testid="hero-hover-open-detail"
                        onClick={() => {
                            onOpenDetail(hero.id);
                            onCloseAll();
                        }}
                        title={t("workspace:heroLaunch.companion.openDetailTitle")}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm text-muted transition-colors hover:bg-hoverbg hover:text-foreground"
                    >
                        <i className="fa fa-solid fa-up-right-from-square text-[10px]" />
                    </button>
                    <button
                        type="button"
                        data-testid="hero-hover-close-panel"
                        onClick={onClosePanel}
                        aria-label={t("modals:modal.close")}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm text-muted transition-colors hover:bg-hoverbg hover:text-foreground"
                    >
                        <i className="fa fa-solid fa-xmark text-xs" />
                    </button>
                </div>
            </div>

            {/* Resume-to-TUI failure bar: explicit retry / launch-new choices only. */}
            {resumeError !== "" && (
                <div
                    data-testid="hero-hover-resume-error"
                    className="flex shrink-0 flex-wrap items-center gap-2 border-b border-error/40 bg-error/10 px-3 py-1.5 text-[11px] text-error"
                >
                    <span className="min-w-0 flex-1 break-words">
                        {t("workspace:heroLaunch.companion.resumeTuiFailed")}: {resumeError}
                    </span>
                    <button
                        type="button"
                        data-testid="hero-hover-resume-retry"
                        disabled={resumingTui || botSession == null}
                        onClick={handleUpgradeToTui}
                        className="cursor-pointer rounded border border-error/50 bg-error/10 px-2 py-0.5 text-[10px] text-error transition-colors hover:bg-error/20 disabled:opacity-50"
                    >
                        {t("workspace:heroLaunch.companion.retryResumeTui")}
                    </button>
                    <button
                        type="button"
                        data-testid="hero-hover-resume-launch-new"
                        onClick={handleFallbackLaunchTui}
                        className="cursor-pointer rounded border border-border/70 bg-surface px-2 py-0.5 text-[10px] text-primary transition-colors hover:border-accent hover:text-accent"
                    >
                        {t("workspace:heroLaunch.companion.fallbackLaunchTui")}
                    </button>
                </div>
            )}

            {/* Active TUI session strip (L60): jump straight to live blocks for this Hero */}
            {heroRunning.liveSessions.length > 0 && (
                <div
                    data-testid="hero-hover-active-tui-strip"
                    className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border/50 bg-success/5 px-3 py-1"
                >
                    <span className="shrink-0 text-[10px] font-medium text-success">
                        {t("workspace:heroLaunch.companion.activeBlocksLabel")}
                    </span>
                    {heroRunning.liveSessions.map((rec) => {
                        const working = isLiveSessionWorking(rec);
                        const label = rec.title || rec.provider || rec.blockid.slice(0, 8);
                        return (
                            <button
                                key={rec.blockid}
                                type="button"
                                data-testid={`hero-hover-jump-block-${rec.blockid}`}
                                disabled={!rec.tabid || !onJumpToBlock}
                                onClick={() => {
                                    if (rec.tabid && onJumpToBlock) {
                                        onJumpToBlock(rec.tabid, rec.blockid);
                                    }
                                }}
                                title={t("workspace:heroLaunch.companion.jumpToBlockTitle")}
                                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-border/70 bg-surface px-1.5 py-0.5 text-[10px] text-foreground transition-colors hover:border-accent hover:text-accent disabled:cursor-default disabled:opacity-60"
                            >
                                <span
                                    className={clsx(
                                        "h-1.5 w-1.5 rounded-full",
                                        working ? "animate-pulse bg-success" : "bg-muted/70"
                                    )}
                                    aria-hidden="true"
                                />
                                <span className="max-w-[120px] truncate">{label}</span>
                            </button>
                        );
                    })}
                </div>
            )}

            {/* 4 Tabs: Chat / Approvals / Notices / Sessions */}
            <div
                className="flex shrink-0 items-center gap-0.5 border-b border-border/60 bg-surface-soft/50 px-2"
                role="tablist"
            >
                <button
                    type="button"
                    role="tab"
                    data-testid="hero-hover-tab-chat"
                    aria-selected={activeTab === "chat"}
                    onClick={() => setActiveTab("chat")}
                    className={clsx(
                        "cursor-pointer border-b-2 px-2 py-1.5 text-xs transition-colors",
                        activeTab === "chat"
                            ? "border-accent font-medium text-accent"
                            : "border-transparent text-secondary hover:text-foreground"
                    )}
                >
                    {t("workspace:heroLaunch.companion.tabChat")}
                </button>
                <button
                    type="button"
                    role="tab"
                    data-testid="hero-hover-tab-ask"
                    aria-selected={activeTab === "ask"}
                    onClick={() => setActiveTab("ask")}
                    className={clsx(
                        "inline-flex cursor-pointer items-center gap-1 border-b-2 px-2 py-1.5 text-xs transition-colors",
                        activeTab === "ask"
                            ? "border-accent font-medium text-accent"
                            : "border-transparent text-secondary hover:text-foreground"
                    )}
                >
                    <span>{t("workspace:heroLaunch.companion.tabAsk")}</span>
                    {pendingList.length > 0 && (
                        <span className="rounded-full bg-warning/20 px-1.5 font-mono text-[10px] text-warning">
                            {pendingList.length}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    role="tab"
                    data-testid="hero-hover-tab-note"
                    aria-selected={activeTab === "note"}
                    onClick={() => setActiveTab("note")}
                    className={clsx(
                        "inline-flex cursor-pointer items-center gap-1 border-b-2 px-2 py-1.5 text-xs transition-colors",
                        activeTab === "note"
                            ? "border-accent font-medium text-accent"
                            : "border-transparent text-secondary hover:text-foreground"
                    )}
                >
                    <span>{t("workspace:heroLaunch.companion.tabNote")}</span>
                    {unreadNoticeCount > 0 && (
                        <span className="rounded-full bg-accent/20 px-1.5 font-mono text-[10px] text-accent">
                            {unreadNoticeCount}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    role="tab"
                    data-testid="hero-hover-tab-sessions"
                    aria-selected={activeTab === "sessions"}
                    onClick={() => setActiveTab("sessions")}
                    className={clsx(
                        "inline-flex cursor-pointer items-center gap-1 border-b-2 px-2 py-1.5 text-xs transition-colors",
                        activeTab === "sessions"
                            ? "border-accent font-medium text-accent"
                            : "border-transparent text-secondary hover:text-foreground"
                    )}
                >
                    <span>{t("workspace:heroLaunch.companion.tabSessions")}</span>
                    {linkedSessionCount > 0 && (
                        <span className="rounded-full bg-success/20 px-1.5 font-mono text-[10px] text-success">
                            {linkedSessionCount}
                        </span>
                    )}
                </button>
                <span
                    className={clsx(
                        "ml-auto rounded-full border px-2 py-0.5 text-[10px]",
                        pendingList.length > 0
                            ? "border-warning/40 bg-warning/10 text-warning"
                            : "border-accent/40 bg-accent/10 text-accent"
                    )}
                >
                    {pendingList.length > 0
                        ? t("workspace:heroLaunch.companion.statusPending")
                        : t("workspace:heroLaunch.companion.statusActive")}
                </span>
            </div>

            {/* Body */}
            {activeTab === "chat" ? (
                <div className="flex min-h-0 flex-1 flex-col">
                    <HeroBotChatPanel
                        variant="compact"
                        heroId={hero.id}
                        heroName={displayName}
                        heroEmoji={displayEmoji}
                        sourceOverride={activeProfileName}
                        modelOverride={modelOverride}
                        projectPathOverride={projectPathOverride}
                        pendingApprovalCount={pendingList.length}
                        onJumpToApprovals={() => setActiveTab("ask")}
                        systemNotices={systemNotices}
                        onSessionChange={setBotSession}
                        onBusyChange={onAutoPinBusyChange}
                        client={activeClient?.bot}
                    />
                </div>
            ) : activeTab === "ask" ? (
                <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
                    {actionError !== "" && (
                        <div className="rounded border border-error/40 bg-error/10 px-2.5 py-1.5 text-xs text-error">
                            {actionError}
                        </div>
                    )}
                    {pendingList.length === 0 ? (
                        <div className="my-auto text-center text-xs text-muted">
                            {i18n.t("workspace:heroLaunch.companion.noPending", { name: displayName })}
                        </div>
                    ) : (
                        pendingList.map((rec) => {
                            const isSnoozed = snoozedIds.has(rec.id);
                            const needsHighConfirm = confirmHighId === rec.id;
                            const isActing = actingId === rec.id;
                            return (
                                <div
                                    key={rec.id}
                                    data-testid={`hero-hover-ask-${rec.id}`}
                                    className={clsx(
                                        "flex flex-col gap-2 rounded-lg border p-2.5",
                                        isSnoozed ? "border-warning/40 bg-warning/5" : "border-border/70 bg-surface"
                                    )}
                                >
                                    <div className="flex items-center gap-1.5">
                                        <span className="rounded border border-border/70 px-1.5 py-0.5 text-[10px] text-secondary">
                                            {rec.type || "proposal"}
                                        </span>
                                        <span
                                            className={clsx(
                                                "rounded border px-1.5 py-0.5 text-[10px]",
                                                riskBadgeClass(rec.risk)
                                            )}
                                        >
                                            {riskLabel(rec.risk)}
                                        </span>
                                        {isSnoozed && (
                                            <span className="ml-auto text-[10px] text-warning">
                                                {t("workspace:heroLaunch.companion.snoozedTag")}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-xs font-medium text-foreground">{rec.title}</div>
                                    {rec.body && (
                                        <div className="line-clamp-3 whitespace-pre-wrap text-[11px] text-muted">
                                            {rec.body}
                                        </div>
                                    )}
                                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                        <button
                                            type="button"
                                            disabled={isActing}
                                            onClick={() => fireAndForget(() => handleDecide(rec, "approve"))}
                                            className={clsx(
                                                "cursor-pointer rounded px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50",
                                                needsHighConfirm
                                                    ? "bg-error text-white"
                                                    : "bg-action text-actiontext hover:bg-actionhover"
                                            )}
                                        >
                                            {needsHighConfirm
                                                ? t("workspace:heroLaunch.companion.confirmHighApprove")
                                                : t("workspace:heroLaunch.companion.approve")}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={isActing}
                                            onClick={() => fireAndForget(() => handleDecide(rec, "reject"))}
                                            className="cursor-pointer rounded border border-error/40 bg-error/10 px-2.5 py-1 text-[11px] text-error transition-colors hover:bg-error/20 disabled:opacity-50"
                                        >
                                            {t("workspace:heroLaunch.companion.reject")}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={isActing}
                                            onClick={() =>
                                                setSnoozedIds((prev) => {
                                                    const next = new Set(prev);
                                                    next.add(rec.id);
                                                    return next;
                                                })
                                            }
                                            className="cursor-pointer rounded border border-warning/40 bg-transparent px-2.5 py-1 text-[11px] text-warning transition-colors hover:bg-warning/10 disabled:opacity-50"
                                        >
                                            {t("workspace:heroLaunch.companion.snooze")}
                                        </button>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            ) : activeTab === "note" ? (
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
                    {noticeList.length === 0 ? (
                        <div className="my-auto text-center text-xs text-muted">
                            {t("workspace:heroLaunch.companion.noNotices")}
                        </div>
                    ) : (
                        <>
                            {noticeList.map((n) => {
                                const unread = !readNoticeIds.has(n.id);
                                return (
                                    <button
                                        key={n.id}
                                        type="button"
                                        onClick={() => handleMarkRead(n.id)}
                                        className={clsx(
                                            "w-full cursor-pointer rounded-lg border p-2.5 text-left transition-colors",
                                            unread
                                                ? "border-accent/40 bg-accent/10"
                                                : "border-border/70 bg-surface hover:bg-hoverbg"
                                        )}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="truncate text-xs font-medium text-foreground">
                                                {n.title}
                                            </span>
                                            {unread && (
                                                <span className="shrink-0 rounded bg-accent/20 px-1.5 py-0.5 text-[10px] text-accent">
                                                    {t("workspace:heroLaunch.companion.unread")}
                                                </span>
                                            )}
                                        </div>
                                        {n.body && (
                                            <div className="mt-1 line-clamp-2 text-[11px] text-muted">{n.body}</div>
                                        )}
                                    </button>
                                );
                            })}
                            {unreadNoticeCount > 0 ? (
                                <button
                                    type="button"
                                    onClick={handleMarkAllRead}
                                    className="mt-1 cursor-pointer self-center text-[11px] text-accent hover:underline"
                                >
                                    {i18n.t("workspace:heroLaunch.companion.markAllRead", { count: unreadNoticeCount })}
                                </button>
                            ) : (
                                <div className="mt-1 text-center text-[11px] text-muted">
                                    {t("workspace:heroLaunch.companion.allRead")}
                                </div>
                            )}
                        </>
                    )}
                </div>
            ) : (
                <div
                    data-testid="hero-hover-sessions-list"
                    className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3"
                >
                    {linkedSessionCount === 0 ? (
                        <div className="my-auto text-center text-xs text-muted">
                            {i18n.t("workspace:heroLaunch.companion.noSessions", { name: displayName })}
                        </div>
                    ) : (
                        <>
                            {heroRunning.liveSessions.map((rec) => {
                                const working = isLiveSessionWorking(rec);
                                const title = rec.title || rec.sessionid || rec.blockid.slice(0, 8);
                                const turns = rec.chat?.messagecount ?? 0;
                                return (
                                    <div
                                        key={`live-${rec.blockid}`}
                                        data-testid={`hero-session-card-${rec.blockid}`}
                                        className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-surface p-2.5"
                                    >
                                        <div className="flex items-center gap-1.5">
                                            <span
                                                className={clsx(
                                                    "h-1.5 w-1.5 shrink-0 rounded-full",
                                                    working ? "animate-pulse bg-success" : "bg-muted/70"
                                                )}
                                                aria-hidden="true"
                                            />
                                            <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                                                {title}
                                            </span>
                                            <span
                                                className={clsx(
                                                    "shrink-0 rounded border px-1.5 py-0.5 text-[10px]",
                                                    working
                                                        ? "border-success/40 bg-success/10 text-success"
                                                        : "border-border/70 text-muted"
                                                )}
                                            >
                                                {working
                                                    ? t("workspace:heroLaunch.companion.sessionStateWorking")
                                                    : t("workspace:heroLaunch.companion.sessionStateIdle")}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2 text-[10px] text-muted">
                                            {rec.provider && (
                                                <span className="rounded bg-surface-soft px-1 py-0.5 font-mono">
                                                    {rec.provider}
                                                </span>
                                            )}
                                            {turns > 0 && (
                                                <span>
                                                    {i18n.t("workspace:heroLaunch.companion.sessionTurns", {
                                                        count: turns,
                                                    })}
                                                </span>
                                            )}
                                            {rec.tabid && onJumpToBlock && (
                                                <button
                                                    type="button"
                                                    onClick={() => onJumpToBlock(rec.tabid!, rec.blockid)}
                                                    className="ml-auto cursor-pointer rounded border border-border/70 bg-surface-soft px-1.5 py-0.5 text-[10px] text-accent transition-colors hover:border-accent"
                                                >
                                                    {t("workspace:heroLaunch.companion.jumpToBlock")}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                            {heroRunning.agentRuns.map((run) => {
                                const active = isAgentRunActive(run);
                                const title = run.title || run.runId;
                                return (
                                    <div
                                        key={`run-${run.runId}`}
                                        data-testid={`hero-run-card-${run.runId}`}
                                        className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-surface p-2.5"
                                    >
                                        <div className="flex items-center gap-1.5">
                                            <span
                                                className={clsx(
                                                    "h-1.5 w-1.5 shrink-0 rounded-full",
                                                    active ? "animate-pulse bg-success" : "bg-muted/70"
                                                )}
                                                aria-hidden="true"
                                            />
                                            <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                                                {title}
                                            </span>
                                            <span
                                                className={clsx(
                                                    "shrink-0 rounded border px-1.5 py-0.5 text-[10px]",
                                                    active
                                                        ? "border-success/40 bg-success/10 text-success"
                                                        : "border-border/70 text-muted"
                                                )}
                                            >
                                                {active
                                                    ? t("workspace:heroLaunch.companion.sessionStateWorking")
                                                    : t("workspace:heroLaunch.companion.sessionStateDone")}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2 text-[10px] text-muted">
                                            <span className="rounded bg-surface-soft px-1 py-0.5 font-mono">
                                                {run.provider || run.source}
                                            </span>
                                            <span className="rounded border border-border/60 px-1 py-0.5 font-mono">
                                                {t("workspace:heroLaunch.companion.sessionHeadlessTag")}
                                            </span>
                                            {run.turnCount > 0 && (
                                                <span>
                                                    {i18n.t("workspace:heroLaunch.companion.sessionTurns", {
                                                        count: run.turnCount,
                                                    })}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </>
                    )}
                </div>
            )}
        </aside>
    );
});
