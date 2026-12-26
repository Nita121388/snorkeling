// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Hero stage-entry floating window (A3, design §5): hover the 🎭 widget,
// pause >300ms, pick who steps on stage and (optionally) inject today's main
// work directory into the first prompt. The launch semantics live in
// hero-launch.ts (pure); this component only renders and routes.

import { useAgentPersonas } from "@/app/agent-persona/use-agent-personas";
import { broadcastBlockJumpSignal } from "@/app/block/block-jump-signal";
import { setActiveTab } from "@/app/store/global";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { openHeroCreateWizard } from "@/app/view/hero/hero-create-wizard";
import { getAgentIcon } from "@/app/view/term/agent-logo";
import type { AgentProfileOption } from "@/app/workspace/agent-launch";
import {
    HeroHoverCompanionPanel,
    matchRecordToHero,
    type HeroHoverCompanionClient,
} from "@/app/workspace/hero-hover-companion";
import {
    buildHeroLaunchBlockDef,
    buildHeroRunningIndex,
    bumpHeroUsageCount,
    loadHeroSortByUsage,
    loadHeroUsageCounts,
    resolveHeroProfileName,
    saveHeroSortByUsage,
    sortHeroesByUsage,
    type HeroRoster,
    type HeroUsageCounts,
} from "@/app/workspace/hero-launch";
import { i18n } from "@/i18n/config";
import { fireAndForget, isBlank } from "@/util/util";
import {
    autoUpdate,
    flip,
    FloatingPortal,
    offset,
    shift,
    size,
    useDismiss,
    useFloating,
    useInteractions,
} from "@floating-ui/react";
import clsx from "clsx";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

const ProfileLabels: Record<string, string> = {
    antigravity: "Antigravity",
    codex: "Codex",
    claude: "Claude",
    gemini: "Gemini",
    opencode: "OpenCode",
    pi: "Pi",
};

// Hover-close twin of the hook in widgets.tsx (not exported there to avoid an
// import cycle widgets.tsx ↔ hero-launch-window.tsx). If a third consumer
// appears, lift both into a shared module.
function useOutsideHoverClose(isOpen: boolean, onClose: () => void, pinned: boolean, delayMs = 1000) {
    const closeTimerRef = useRef<number | null>(null);
    const clearCloseTimer = useCallback(() => {
        if (closeTimerRef.current != null) {
            window.clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    }, []);
    useEffect(() => {
        if (!isOpen || pinned) {
            clearCloseTimer();
        }
        return clearCloseTimer;
    }, [isOpen, pinned, clearCloseTimer]);
    const onPointerEnter = useCallback(() => {
        clearCloseTimer();
    }, [clearCloseTimer]);
    const onPointerLeave = useCallback(() => {
        clearCloseTimer();
        if (pinned) {
            return;
        }
        closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = null;
            onClose();
        }, delayMs);
    }, [clearCloseTimer, onClose, pinned, delayMs]);
    return { onPointerEnter, onPointerLeave };
}

/** Default work directory offered to the injection toggle (today's main cwd). */
export type HeroMainWorkdirSource = () => string | null;

export type HeroLaunchFloatingWindowProps = {
    isOpen: boolean;
    onClose: () => void;
    referenceElement: HTMLElement | null;
    settings?: SettingsType;
    profileOptions: AgentProfileOption[];
    /** Loads the hero roster (backend RPC, TTL-cached). */
    fetchRoster: () => Promise<HeroRoster>;
    /** Resolves the current main work directory for the injection toggle. */
    getMainWorkdir?: HeroMainWorkdirSource;
    /** Launch callback: builds the block in the current tab; errors reported by the host. */
    onLaunch: (blockDef: BlockDef) => void;
    /** Optional client override for Plan A companion panel (tests / storybook). */
    companionClient?: HeroHoverCompanionClient;
};

export const HeroLaunchFloatingWindow = memo(function HeroLaunchFloatingWindow({
    isOpen,
    onClose,
    referenceElement,
    settings,
    profileOptions,
    fetchRoster,
    getMainWorkdir,
    onLaunch,
    companionClient,
}: HeroLaunchFloatingWindowProps) {
    const { t } = useTranslation("workspace");
    const agentPersonas = useAgentPersonas();
    const [roster, setRoster] = useState<HeroRoster>({ root: "", heroes: [] });
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [selectedIdx, setSelectedIdx] = useState(0);
    // Explicit popup picks. undefined = follow the hero card.
    const [selectedProfileName, setSelectedProfileName] = useState<string | undefined>(undefined);
    const [modelInput, setModelInput] = useState("");
    const [injectWorkdir, setInjectWorkdir] = useState(false);
    const [mainWorkdir, setMainWorkdir] = useState<string | null>(null);
    // Plan A companion state: direct Bot chat + approvals + notices beside picker.
    const [companionOpen, setCompanionOpen] = useState(true);
    const [manualPinned, setManualPinned] = useState(false);
    const [autoPinned, setAutoPinned] = useState(false);
    const [hubRecords, setHubRecords] = useState<HubRecord[]>([]);
    const [liveSessions, setLiveSessions] = useState<SessionLiveRecord[]>([]);
    const [agentRuns, setAgentRuns] = useState<AgentRunSnapshot[]>([]);
    const [usageCounts, setUsageCounts] = useState<HeroUsageCounts>(() => loadHeroUsageCounts());
    const [sortByUsage, setSortByUsage] = useState<boolean>(() => loadHeroSortByUsage());
    const listRef = useRef<HTMLDivElement>(null);
    const companionClientRef = useRef(companionClient);
    companionClientRef.current = companionClient;
    // 父组件（widgets.tsx）每次渲染都会新建内联回调。若把它们放进 effect 的依赖，
    // 状态原子一变动就会重拉名册并把用户刚选好的人设/注入开关清零。用 ref 固定住
    // 最新实现，effect 只认「是否打开」这一个意图。
    const fetchRosterRef = useRef(fetchRoster);
    fetchRosterRef.current = fetchRoster;
    const getMainWorkdirRef = useRef(getMainWorkdir);
    getMainWorkdirRef.current = getMainWorkdir;

    const isPinned = manualPinned || autoPinned;

    const refreshHubRecords = useCallback(async () => {
        try {
            if (companionClientRef.current != null) {
                const list = await companionClientRef.current.listRecords({ sourceId: "hero-memory" });
                setHubRecords(list ?? []);
                return;
            }
            if (TabRpcClient == null) {
                return;
            }
            const res = await RpcApi.HubListCommand(TabRpcClient, { sourceId: "hero-memory" });
            setHubRecords(res ?? []);
        } catch {
            // Non-blocking: hero launch still works if Hub is unavailable.
        }
    }, []);

    const refreshRuntimeStatus = useCallback(async () => {
        try {
            if (companionClientRef.current?.listLiveSessions != null) {
                setLiveSessions((await companionClientRef.current.listLiveSessions()) ?? []);
            } else if (companionClientRef.current == null && TabRpcClient != null) {
                const liveRes = await RpcApi.SessionLiveCommand(TabRpcClient, { includeidle: true });
                setLiveSessions(liveRes?.records ?? []);
            }
        } catch {
            // Non-blocking: running indicators degrade silently.
        }
        try {
            if (companionClientRef.current?.listAgentRuns != null) {
                setAgentRuns((await companionClientRef.current.listAgentRuns()) ?? []);
            } else if (companionClientRef.current == null && TabRpcClient != null) {
                const runsRes = await RpcApi.AgentRunListCommand(TabRpcClient, {});
                setAgentRuns(runsRes ?? []);
            }
        } catch {
            // Non-blocking: running indicators degrade silently.
        }
    }, []);

    const { refs, floatingStyles, context } = useFloating({
        open: isOpen,
        onOpenChange: onClose,
        placement: "left-start",
        middleware: [
            offset(8),
            flip(),
            shift({ padding: 12 }),
            size({
                padding: 12,
                apply({ availableHeight, elements }) {
                    elements.floating.style.maxHeight = `${Math.max(Math.min(availableHeight, 620), 160)}px`;
                },
            }),
        ],
        whileElementsMounted: autoUpdate,
        elements: {
            reference: referenceElement ?? undefined,
        },
    });
    const dismiss = useDismiss(context, { outsidePress: !isPinned, escapeKey: true });
    const { getFloatingProps } = useInteractions([dismiss]);
    const { onPointerEnter, onPointerLeave } = useOutsideHoverClose(isOpen, onClose, isPinned);

    // Reload the roster on every open and reset the picks: a stage entry is a
    // fresh shift, so yesterday's popup picks must not leak into it.
    useEffect(() => {
        if (!isOpen) {
            return;
        }
        setSelectedIdx(0);
        setSelectedProfileName(undefined);
        setModelInput("");
        setInjectWorkdir(false);
        setCompanionOpen(true);
        setManualPinned(false);
        setAutoPinned(false);
        setMainWorkdir(getMainWorkdirRef.current?.() ?? null);
        setUsageCounts(loadHeroUsageCounts());
        setSortByUsage(loadHeroSortByUsage());
        setLoadError(null);
        setLoading(true);
        fireAndForget(refreshHubRecords);
        fireAndForget(refreshRuntimeStatus);
        let cancelled = false;
        fetchRosterRef
            .current()
            .then((result) => {
                if (!cancelled) {
                    setRoster({ root: result?.root ?? "", heroes: result?.heroes ?? [] });
                    setSelectedIdx(0);
                }
            })
            .catch((error) => {
                if (!cancelled) {
                    setRoster({ root: "", heroes: [] });
                    setLoadError(String(error?.message ?? error));
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setLoading(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [isOpen]);

    const heroes = useMemo(
        () => (sortByUsage ? sortHeroesByUsage(roster.heroes, usageCounts) : roster.heroes),
        [roster.heroes, sortByUsage, usageCounts]
    );
    const runningIndex = useMemo(
        () => buildHeroRunningIndex(roster.heroes, liveSessions, agentRuns),
        [agentRuns, liveSessions, roster.heroes]
    );
    const runningHeroes = useMemo(
        () => heroes.filter((h) => (runningIndex[h.id]?.totalCount ?? 0) > 0),
        [heroes, runningIndex]
    );
    const selectedHero = heroes[selectedIdx] ?? null;
    const cardDefaultProfileName = resolveHeroProfileName(selectedHero, profileOptions);
    // The chip row shows: every detected profile, with the hero card's pick
    // (or explicit popup pick) highlighted first.
    const effectiveProfileName =
        selectedProfileName ?? cardDefaultProfileName ?? profileOptions.find((p) => p.isDefault)?.name;

    const launch = useCallback(() => {
        if (selectedHero == null) {
            return;
        }
        setUsageCounts(bumpHeroUsageCount(selectedHero.id));
        const { blockDef } = buildHeroLaunchBlockDef({
            settings,
            hero: selectedHero,
            root: roster.root,
            profileName: selectedProfileName ?? cardDefaultProfileName,
            model: isBlank(modelInput) ? undefined : modelInput,
            injectMainWorkdir: injectWorkdir,
            mainWorkdir,
        });
        onLaunch(blockDef);
        onClose();
    }, [
        selectedHero,
        settings,
        roster.root,
        selectedProfileName,
        cardDefaultProfileName,
        modelInput,
        injectWorkdir,
        mainWorkdir,
        onLaunch,
        onClose,
    ]);

    const onKeyDown = useCallback(
        (e: React.KeyboardEvent) => {
            if (heroes.length === 0) {
                return;
            }
            if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((idx) => Math.min(idx + 1, heroes.length - 1));
            } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((idx) => Math.max(idx - 1, 0));
            } else if (e.key === "Enter") {
                e.preventDefault();
                launch();
            }
        },
        [heroes.length, launch]
    );

    if (!isOpen || referenceElement == null) {
        return null;
    }

    const selectedHeroPending =
        selectedHero != null
            ? hubRecords.filter((r) => r.status === "pending" && matchRecordToHero(r, selectedHero.id))
            : [];
    const selectedHeroNotices =
        selectedHero != null
            ? hubRecords.filter((r) => r.status !== "pending" && matchRecordToHero(r, selectedHero.id))
            : [];

    return (
        <FloatingPortal>
            <div
                ref={refs.setFloating}
                style={floatingStyles}
                {...getFloatingProps()}
                onPointerEnter={onPointerEnter}
                onPointerLeave={onPointerLeave}
                data-testid="hero-launch-floating-shell"
                className="z-50 flex items-start"
            >
                {selectedHero != null && companionOpen && (
                    <>
                        <HeroHoverCompanionPanel
                            hero={selectedHero}
                            rosterRoot={roster.root}
                            activeProfileName={selectedProfileName ?? cardDefaultProfileName}
                            modelOverride={isBlank(modelInput) ? undefined : modelInput}
                            projectPathOverride={injectWorkdir ? (mainWorkdir ?? undefined) : undefined}
                            pendingRecords={selectedHeroPending}
                            noticeRecords={selectedHeroNotices}
                            liveSessions={liveSessions}
                            agentRuns={agentRuns}
                            pinned={manualPinned}
                            autoPinned={autoPinned}
                            onTogglePin={() => {
                                if (manualPinned || autoPinned) {
                                    setManualPinned(false);
                                    setAutoPinned(false);
                                } else {
                                    setManualPinned(true);
                                }
                            }}
                            onAutoPinBusyChange={setAutoPinned}
                            onRecordsChanged={() => fireAndForget(refreshHubRecords)}
                            onOpenDetail={(heroId) => modalsModel.pushModal("HeroRosterModal", { initialHeroId: heroId })}
                            onFallbackLaunchTui={launch}
                            onJumpToBlock={(tabId, blockId) => {
                                broadcastBlockJumpSignal(tabId, blockId);
                                setActiveTab(tabId);
                                onClose();
                            }}
                            onClosePanel={() => {
                                setCompanionOpen(false);
                                setManualPinned(false);
                                setAutoPinned(false);
                            }}
                            onCloseAll={onClose}
                            client={companionClient}
                        />
                        {/* 8px 透明安全走廊（与 picker/panel 同属外层 hover 容器，鼠标横移绝不触发关闭） */}
                        <div className="w-2 shrink-0 self-stretch" aria-hidden="true" />
                    </>
                )}
                <div
                    data-testid="hero-launch-picker-card"
                    className="flex max-h-[min(78vh,560px)] w-[min(92vw,400px)] flex-col overflow-hidden rounded-xl border border-border/70 bg-modalbg/80 shadow-2xl backdrop-blur-2xl"
                >
                {/* header：与 New Agent 弹窗同一套 chrome（标题 + 右侧关闭 ×） */}
                <div className="flex shrink-0 items-center justify-between border-b border-border/60 px-3 py-2 text-sm font-medium text-foreground">
                    <span>{t("workspace:heroLaunch.title")}</span>
                    <button
                        type="button"
                        className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted transition-colors hover:bg-hoverbg hover:text-foreground"
                        aria-label={t("modals:modal.close")}
                        title={t("workspace:heroLaunch.closeEsc")}
                        onClick={onClose}
                    >
                        <i className="fa fa-solid fa-xmark" />
                    </button>
                </div>

                {/* ① 选 Agent（与 New Agent 弹窗同款 chip 行：左侧 accent 条 + 图标 + 名字） */}
                <div className="shrink-0 border-b border-border/60 px-3 pb-1.5 pt-2">
                    <div className="mb-1.5 text-xxs text-muted">{t("workspace:agentLaunch.selectAgentType")}</div>
                    {profileOptions.length === 0 ? (
                        <div className="px-2 py-1.5 text-xs text-muted">
                            {t("workspace:agentLaunch.noDetectedAgents")}
                        </div>
                    ) : (
                        <div className="flex flex-wrap gap-0.5">
                            {profileOptions.map((profile) => {
                                const isSelected = profile.name === effectiveProfileName;
                                return (
                                    <div
                                        key={profile.name}
                                        className={clsx(
                                            "group inline-flex h-[30px] cursor-pointer items-center rounded-md transition-colors",
                                            isSelected ? "relative bg-accent/12" : "hover:bg-surface-soft"
                                        )}
                                    >
                                        {isSelected && (
                                            <span className="absolute bottom-1 left-0 top-1 w-[2px] rounded-full bg-accent" />
                                        )}
                                        <button
                                            type="button"
                                            className="inline-flex h-full cursor-pointer items-center gap-1.5 rounded-l-md border-none bg-transparent pl-2.5 pr-2 text-xs font-medium"
                                            onClick={() => setSelectedProfileName(profile.name)}
                                            title={profile.cmd}
                                        >
                                            {(() => {
                                                const spec = getAgentIcon(profile.name, { personas: agentPersonas });
                                                if (spec == null) {
                                                    return null;
                                                }
                                                return spec.kind === "emoji" ? (
                                                    <span className="agent-emoji-icon">{spec.emoji}</span>
                                                ) : (
                                                    <span className="text-secondary">{spec.icon}</span>
                                                );
                                            })()}
                                            {ProfileLabels[profile.name] ?? profile.name}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    <input
                        type="text"
                        value={modelInput}
                        onChange={(e) => setModelInput(e.target.value)}
                        placeholder={
                            isBlank(selectedHero?.model)
                                ? t("workspace:heroLaunch.modelPlaceholder")
                                : selectedHero.model
                        }
                        className="mt-2 h-[28px] w-full rounded border border-border/70 bg-surface px-2 text-xs outline-none focus:border-accent"
                    />
                </div>

                {/* ② 选 hero（谁登场） */}
                <div className="shrink-0 px-3 pb-1.5 pt-2">
                    {/* 运行中 Hero Emoji 方块条（L57） */}
                    {runningHeroes.length > 0 && (
                        <div data-testid="hero-running-tiles" className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                            <span className="shrink-0 text-xxs text-muted">
                                {t("workspace:heroLaunch.runningHeroesLabel")}
                            </span>
                            {runningHeroes.map((hero) => {
                                const summary = runningIndex[hero.id];
                                const heroIdx = heroes.findIndex((h) => h.id === hero.id);
                                const isActiveTile = heroIdx === selectedIdx;
                                const isWorking = (summary?.workingCount ?? 0) > 0;
                                return (
                                    <button
                                        key={`tile-${hero.id}`}
                                        type="button"
                                        data-testid={`hero-running-tile-${hero.id}`}
                                        title={i18n.t("workspace:heroLaunch.runningTileTitle", {
                                            name: isBlank(hero.name) ? hero.id : hero.name,
                                            working: summary?.workingCount ?? 0,
                                            idle: summary?.idleCount ?? 0,
                                        })}
                                        onClick={() => {
                                            if (heroIdx >= 0) {
                                                setSelectedIdx(heroIdx);
                                                setCompanionOpen(true);
                                            }
                                        }}
                                        className={clsx(
                                            "relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border text-sm transition-colors",
                                            isActiveTile
                                                ? "border-accent bg-accent/15"
                                                : "border-border/70 bg-surface hover:border-accent/60"
                                        )}
                                    >
                                        <span>{isBlank(hero.emoji) ? "🦸" : hero.emoji}</span>
                                        <span
                                            className={clsx(
                                                "absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-modalbg",
                                                isWorking ? "animate-pulse bg-success" : "bg-muted/80"
                                            )}
                                            aria-hidden="true"
                                        />
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    <div className="mb-1.5 flex items-center gap-2 text-xxs text-muted">
                        <span>{t("workspace:heroLaunch.selectHero")}</span>
                        {roster.root && heroes.length > 0 ? (
                            <span className="text-muted/60">({heroes.length})</span>
                        ) : null}
                        <button
                            type="button"
                            data-testid="hero-sort-toggle"
                            onClick={() => {
                                setSortByUsage((prev) => {
                                    const next = !prev;
                                    saveHeroSortByUsage(next);
                                    return next;
                                });
                            }}
                            title={t("workspace:heroLaunch.sortToggleTitle")}
                            className={clsx(
                                "ml-auto cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition-colors",
                                sortByUsage
                                    ? "border-accent/50 bg-accent/10 text-accent"
                                    : "border-border/60 bg-transparent text-muted hover:text-foreground"
                            )}
                        >
                            {sortByUsage ? t("workspace:heroLaunch.sortByUsage") : t("workspace:heroLaunch.sortDefault")}
                        </button>
                    </div>
                    <div
                        ref={listRef}
                        tabIndex={0}
                        className="max-h-[min(40vh,280px)] overflow-y-auto overscroll-contain rounded-md border border-border/70 outline-none"
                        onKeyDown={onKeyDown}
                    >
                        {loading ? (
                            <div className="flex items-center justify-center py-6 text-muted">
                                <i className="fa fa-solid fa-spinner fa-spin mr-2"></i>
                                <span className="text-xs">{t("workspace:heroLaunch.loading")}</span>
                            </div>
                        ) : loadError != null ? (
                            <div className="px-3 py-6 text-center text-xs text-error">
                                {i18n.t("workspace:heroLaunch.loadFailed", { error: loadError })}
                            </div>
                        ) : heroes.length === 0 ? (
                            <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
                                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-soft text-lg text-muted/80">
                                    🦸
                                </div>
                                <div className="text-xs font-medium text-secondary">
                                    {t("workspace:heroLaunch.emptyTitle")}
                                </div>
                                <div className="max-w-[280px] text-[11px] leading-relaxed text-muted">
                                    {t("workspace:heroLaunch.emptyBody")}
                                </div>
                                <code
                                    className="cursor-pointer select-all rounded border border-border/70 bg-surface px-2 py-1 font-mono text-[11px] text-accent transition-colors hover:border-accent"
                                    onClick={() =>
                                        void navigator.clipboard
                                            .writeText("wsh hero create --name <name> --yes")
                                            .catch(() => undefined)
                                    }
                                    title={t("workspace:heroLaunch.clickToCopy")}
                                >
                                    wsh hero create --name &lt;name&gt; --yes
                                </code>
                                <button
                                    type="button"
                                    className="cursor-pointer rounded border border-border/70 bg-surface px-3 py-1 text-xs text-secondary transition-colors hover:border-accent hover:text-accent"
                                    onClick={() => openHeroCreateWizard({ source: "hero-picker" })}
                                >
                                    {t("workspace:heroLaunch.createWizard")}
                                </button>
                            </div>
                        ) : (
                            heroes.map((hero, idx) => {
                                const isSelected = idx === selectedIdx;
                                const pendingCount = hubRecords.filter(
                                    (r) => r.status === "pending" && matchRecordToHero(r, hero.id)
                                ).length;
                                const runSummary = runningIndex[hero.id];
                                const isWorking = (runSummary?.workingCount ?? 0) > 0;
                                const isIdleLive = !isWorking && (runSummary?.idleCount ?? 0) > 0;
                                return (
                                    <div
                                        key={hero.id}
                                        data-testid={`hero-picker-row-${hero.id}`}
                                        className={clsx(
                                            "flex cursor-pointer items-center gap-2 px-3 py-2 text-secondary transition-colors hover:bg-hoverbg hover:text-foreground",
                                            isSelected && "bg-accent/10 text-foreground",
                                            idx > 0 && "border-t border-border/40"
                                        )}
                                        // 选中只由点击/键盘提交：悬浮划过绝不改选中。
                                        // 否则鼠标移向下方「确定」按钮时必然扫过其他行，
                                        // 选中被一路改成最后一行，导致无法确定所选 hero。
                                        onClick={() => {
                                            setSelectedIdx(idx);
                                            setCompanionOpen(true);
                                        }}
                                        onDoubleClick={launch}
                                        title={hero.role || hero.id}
                                    >
                                        <span className="w-5 text-center">
                                            {isBlank(hero.emoji) ? "🦸" : hero.emoji}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate text-sm">
                                            {isBlank(hero.name) ? hero.id : hero.name}
                                        </span>
                                        {(isWorking || isIdleLive) && (
                                            <span
                                                data-testid={`hero-row-running-${hero.id}`}
                                                className={clsx(
                                                    "inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 font-mono text-[10px]",
                                                    isWorking
                                                        ? "bg-success/15 text-success"
                                                        : "bg-surface-soft text-muted"
                                                )}
                                            >
                                                <span
                                                    className={clsx(
                                                        "h-1.5 w-1.5 rounded-full",
                                                        isWorking ? "animate-pulse bg-success" : "bg-muted/70"
                                                    )}
                                                    aria-hidden="true"
                                                />
                                                {isWorking
                                                    ? i18n.t("workspace:heroLaunch.rowWorkingBadge", {
                                                          count: runSummary.workingCount,
                                                      })
                                                    : i18n.t("workspace:heroLaunch.rowIdleBadge", {
                                                          count: runSummary.idleCount,
                                                      })}
                                            </span>
                                        )}
                                        {pendingCount > 0 && (
                                            <span
                                                data-testid={`hero-row-pending-${hero.id}`}
                                                className="shrink-0 rounded-full bg-warning/20 px-1.5 font-mono text-[10px] text-warning"
                                            >
                                                ⚡{pendingCount}
                                            </span>
                                        )}
                                        <span className="min-w-0 max-w-[40%] truncate text-xs text-muted/80">
                                            {hero.role ?? hero.id}
                                        </span>
                                    </div>
                                );
                            })
                        )}
                        <button
                            type="button"
                            className="w-full cursor-pointer border-t border-border/40 px-3 py-2 text-left text-xs text-secondary transition-colors hover:bg-hoverbg hover:text-foreground"
                            onClick={() => openHeroCreateWizard({ source: "hero-picker" })}
                        >
                            {t("workspace:heroLaunch.newHero")}
                        </button>
                    </div>
                </div>

                {/* ③ 注入开关 */}
                <div className="shrink-0 border-t border-border/60 px-3 py-2.5">
                    <label
                        className={clsx(
                            "flex items-start gap-2",
                            mainWorkdir == null ? "cursor-not-allowed text-muted/60" : "cursor-pointer"
                        )}
                        title={
                            mainWorkdir == null
                                ? t("workspace:heroLaunch.injectWorkdirDisabledTitle")
                                : t("workspace:heroLaunch.injectWorkdirTitle")
                        }
                    >
                        <input
                            type="checkbox"
                            checked={injectWorkdir}
                            disabled={mainWorkdir == null}
                            onChange={(e) => setInjectWorkdir(e.target.checked)}
                            className="mt-0.5"
                        />
                        <span className="min-w-0 flex-1 text-xs">
                            {t("workspace:heroLaunch.injectWorkdir")}
                            <span className="ml-1 break-all text-muted/80">
                                {mainWorkdir ?? t("workspace:heroLaunch.noneDetected")}
                            </span>
                        </span>
                    </label>
                    <div className="mt-3 flex justify-end gap-2">
                        {!companionOpen && (
                            <button
                                type="button"
                                disabled={selectedHero == null}
                                className={clsx(
                                    "mr-auto rounded border border-border/70 bg-surface px-2.5 py-1 text-xs transition-colors",
                                    selectedHero == null
                                        ? "cursor-not-allowed text-muted/50"
                                        : "cursor-pointer text-primary hover:border-accent hover:text-accent"
                                )}
                                onClick={() => setCompanionOpen(true)}
                            >
                                💬 {t("workspace:heroLaunch.openCompanion")}
                            </button>
                        )}
                        <button
                            type="button"
                            className="cursor-pointer rounded border border-border/70 bg-surface px-3 py-1 text-xs text-secondary transition-colors hover:border-accent hover:text-accent"
                            onClick={onClose}
                        >
                            {t("workspace:heroLaunch.cancel")}
                        </button>
                        <button
                            type="button"
                            disabled={selectedHero == null}
                            className={clsx(
                                "rounded px-3 py-1 text-xs text-actiontext transition-opacity",
                                selectedHero == null
                                    ? "cursor-not-allowed bg-action/40"
                                    : "cursor-pointer bg-action hover:bg-actionhover"
                            )}
                            onClick={launch}
                        >
                            {t("workspace:heroLaunch.confirm")}
                        </button>
                    </div>
                </div>
                </div>
            </div>
        </FloatingPortal>
    );
});
