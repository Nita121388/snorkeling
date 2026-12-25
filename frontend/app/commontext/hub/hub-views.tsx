// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Federated Hub Workspace Views (Phase 3): Deck, Approval List, Cross-Project Inbox,
// Note/Journal projection, Hero Studio, and Federated Sources inspector.

import { i18n } from "@/i18n/config";
import { fireAndForget } from "@/util/util";
import clsx from "clsx";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { HubCapMap } from "./hub-capmap";
import { HubCockpit } from "./hub-cockpit";
import { HubDeck } from "./hub-deck";
import { isCockpitRecord } from "./hub-engineering-utils";
import { HubPromptDispatch } from "./hub-prompt-dispatch";
import {
    DefaultHubClient,
    HubViewDefs,
    executeHubRecordAction,
    isInboxRecord,
    isNoteRecord,
    isPendingApprovalRecord,
    primaryApproveActionKey,
    rejectActionKey,
    type HubClient,
    type HubViewId,
} from "./hub-model";

export type HubViewSwitcherBarProps = {
    activeView: HubViewId;
    pendingCount: number;
    onSelectView: (view: HubViewId) => void;
    dynamicViews?: HubViewSpec[];
};

export function HubViewSwitcherBar({
    activeView,
    pendingCount,
    onSelectView,
    dynamicViews,
}: HubViewSwitcherBarProps): React.JSX.Element {
    useTranslation("commontext");
    const defs: { id: HubViewId; icon: string; label: string; hint: string }[] = HubViewDefs.map((d) => ({
        id: d.id,
        icon: d.icon,
        label: i18n.t(d.labelKey),
        hint: i18n.t(d.descKey),
    }));
    for (const spec of dynamicViews ?? []) {
        if (!defs.some((d) => d.id === spec.id)) {
            defs.push({ id: spec.id, icon: spec.icon || "🧩", label: spec.title, hint: spec.title });
        }
    }
    return (
        <div className="flex flex-wrap items-center gap-1" data-testid="hub-view-switcher">
            {defs.map((def) => {
                const active = activeView === def.id;
                const showBadge = (def.id === "deck" || def.id === "approval") && pendingCount > 0;
                return (
                    <button
                        key={def.id}
                        type="button"
                        title={def.hint}
                        onClick={() => onSelectView(def.id)}
                        className={clsx(
                            "flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors",
                            active
                                ? "border border-accent/40 bg-accentbg text-accent font-medium"
                                : "border border-transparent text-secondary hover:bg-hoverbg hover:text-primary"
                        )}
                    >
                        <span>{def.icon}</span>
                        <span>{def.label}</span>
                        {showBadge && (
                            <span className="rounded-full bg-warning/20 px-1.5 text-[10px] text-warning">
                                {pendingCount}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

export type HubWorkspaceProps = {
    view: Exclude<HubViewId, "text">;
    client?: HubClient;
    onPendingCountChange?: (count: number) => void;
};

export function HubWorkspace({
    view,
    client = DefaultHubClient,
    onPendingCountChange,
}: HubWorkspaceProps): React.JSX.Element {
    useTranslation("commontext");
    const [sources, setSources] = React.useState<HubSourceSpec[]>([]);
    const [records, setRecords] = React.useState<HubRecord[]>([]);
    const [heroes, setHeroes] = React.useState<HeroOverviewEntry[]>([]);
    const [loading, setLoading] = React.useState(true);
    const [query, setQuery] = React.useState("");
    const [selectedHeroId, setSelectedHeroId] = React.useState("");
    const [selectedProject, setSelectedProject] = React.useState("");
    const [selectedRecordId, setSelectedRecordId] = React.useState("");
    const [statusBanner, setStatusBanner] = React.useState<{ text: string; kind: "ok" | "err" } | null>(null);
    const [diffPreview, setDiffPreview] = React.useState<HubWritebackDiff | null>(null);
    const [mountOpen, setMountOpen] = React.useState(false);
    const [mountId, setMountId] = React.useState("");
    const [mountName, setMountName] = React.useState("");
    const [mountProject, setMountProject] = React.useState("");
    const [mountPath, setMountPath] = React.useState("");
    const [mountReason, setMountReason] = React.useState("");
    const [mountSubmitting, setMountSubmitting] = React.useState(false);
    const [viewSpecs, setViewSpecs] = React.useState<HubViewSpec[]>([]);
    const [cockpitFocus, setCockpitFocus] = React.useState<string | null>(null);

    const refresh = React.useCallback(async () => {
        setLoading(true);
        try {
            const [srcs, recs, heroEntries, specs] = await Promise.all([
                client.listSources(),
                client.listRecords({}),
                client.listHeroes(),
                client.listViews != null ? client.listViews() : Promise.resolve([]),
            ]);
            setSources(srcs ?? []);
            setRecords(recs ?? []);
            setHeroes(heroEntries ?? []);
            setViewSpecs(specs ?? []);
            onPendingCountChange?.((recs ?? []).filter(isPendingApprovalRecord).length);
        } catch (e) {
            setStatusBanner({ text: e instanceof Error ? e.message : String(e), kind: "err" });
        } finally {
            setLoading(false);
        }
    }, [client, onPendingCountChange]);

    React.useEffect(() => {
        fireAndForget(refresh);
    }, [refresh]);

    const handleAct = React.useCallback(
        async (
            rec: HubRecord,
            actionKey: string,
            confirm: boolean,
            editText?: string
        ): Promise<HubWritebackDiff | undefined> => {
            try {
                const res = await executeHubRecordAction(client, rec, actionKey, { confirm, editText });
                setStatusBanner({ text: res.message, kind: "ok" });
                if (res.diff != null) {
                    setDiffPreview(res.diff);
                }
                if (confirm) {
                    await refresh();
                }
                return res.diff;
            } catch (e) {
                setStatusBanner({ text: e instanceof Error ? e.message : String(e), kind: "err" });
                return undefined;
            }
        },
        [client, refresh]
    );

    const matchesFilters = React.useCallback(
        (r: HubRecord) => {
            if (selectedHeroId !== "" && r.heroId !== selectedHeroId) {
                return false;
            }
            if (selectedProject !== "" && (r.project || r.sourceId) !== selectedProject) {
                return false;
            }
            if (query.trim() !== "") {
                const q = query.trim().toLowerCase();
                const hay = `${r.title} ${r.summary ?? ""} ${r.body ?? ""} ${r.sourceUri} ${(r.tags ?? []).join(" ")}`.toLowerCase();
                if (!hay.includes(q)) {
                    return false;
                }
            }
            return true;
        },
        [query, selectedHeroId, selectedProject]
    );

    const pendingCards = React.useMemo(
        () => records.filter(isPendingApprovalRecord).filter(matchesFilters),
        [matchesFilters, records]
    );
    const inboxCards = React.useMemo(
        () => records.filter(isInboxRecord).filter(matchesFilters),
        [matchesFilters, records]
    );
    const noteCards = React.useMemo(
        () => records.filter(isNoteRecord).filter(matchesFilters),
        [matchesFilters, records]
    );

    const projects = React.useMemo(() => {
        const set = new Set<string>();
        for (const r of records) {
            if (r.project || r.sourceId) {
                set.add(r.project || r.sourceId);
            }
        }
        return Array.from(set);
    }, [records]);

    const handleBatchLowRiskApprove = React.useCallback(async () => {
        const lowRisk = pendingCards.filter((c) => c.risk !== "high");
        for (const c of lowRisk) {
            await handleAct(c, primaryApproveActionKey(c), true);
        }
    }, [handleAct, pendingCards]);

    const handleSubmitMountProposal = React.useCallback(
        async (e: React.FormEvent) => {
            e.preventDefault();
            const id = mountId.trim();
            const path = mountPath.trim();
            if (!id || !path || mountSubmitting) {
                return;
            }
            setMountSubmitting(true);
            try {
                await client.proposeMount({
                    id,
                    name: mountName.trim() || id,
                    kind: "project-inbox",
                    project: mountProject.trim() || id,
                    path,
                    reason: mountReason.trim() || i18n.t("commontext:hub.mountDefaultReason"),
                    actor: "human",
                });
                setStatusBanner({
                    text: i18n.t("commontext:hub.mountProposedMsg", { id }),
                    kind: "ok",
                });
                setMountId("");
                setMountName("");
                setMountProject("");
                setMountPath("");
                setMountReason("");
                setMountOpen(false);
                await refresh();
            } catch (err) {
                setStatusBanner({
                    text: err instanceof Error ? err.message : String(err),
                    kind: "err",
                });
            } finally {
                setMountSubmitting(false);
            }
        },
        [client, mountId, mountName, mountPath, mountProject, mountReason, mountSubmitting, refresh]
    );

    // Pack A5: the cockpit prompt tab interpolates a recommended CommonText
    // template against the inspected work item and dispatches it to a Hero.
    const handleDispatchHeroPrompt = React.useCallback(
        async (heroId: string, message: string): Promise<void> => {
            if (client.sendHeroPrompt == null) {
                throw new Error(i18n.t("commontext:hub.prompt.dispatchUnavailable"));
            }
            await client.sendHeroPrompt(heroId, message);
        },
        [client]
    );

    // "Focus in Cockpit" from the Capability Map locally overrides the active
    // view until the parent switches to another hub view.
    const activeView: HubViewId = cockpitFocus != null ? "cockpit" : view;
    const dynSpec = viewSpecs.find((v) => v.id === activeView);

    React.useEffect(() => {
        setCockpitFocus(null);
    }, [view]);

    if (view === "deck" || activeView === "deck") {
        return (
            <div className="flex min-h-0 flex-1 flex-col">
                {statusBanner != null && (
                    <div
                        className={clsx(
                            "border-b px-3 py-1 text-[11px]",
                            statusBanner.kind === "err"
                                ? "border-error/40 bg-error/10 text-error"
                                : "border-success/40 bg-success/10 text-success"
                        )}
                    >
                        {statusBanner.text}
                    </div>
                )}
                <HubDeck
                    cards={pendingCards}
                    heroes={heroes}
                    selectedHeroId={selectedHeroId}
                    onSelectHero={setSelectedHeroId}
                    onAct={handleAct}
                    onOpenHeroBot={client.openHeroBot}
                />
            </div>
        );
    }

    const renderBanner = () =>
        statusBanner != null ? (
            <div
                className={clsx(
                    "border-b px-3 py-1 text-[11px]",
                    statusBanner.kind === "err"
                        ? "border-error/40 bg-error/10 text-error"
                        : "border-success/40 bg-success/10 text-success"
                )}
            >
                {statusBanner.text}
            </div>
        ) : null;

    if (activeView === "cockpit" || dynSpec?.layout === "cockpit") {
        return (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="hub-view-cockpit">
                {renderBanner()}
                <HubCockpit
                    key={cockpitFocus ?? dynSpec?.id ?? "cockpit"}
                    records={records.filter(isCockpitRecord)}
                    onAct={handleAct}
                    onOpenHeroBot={client.openHeroBot}
                    initialSubsystem={cockpitFocus ?? dynSpec?.filter?.subsystem}
                    onRenderPromptTab={(rec) => (
                        <HubPromptDispatch
                            rec={rec}
                            records={records}
                            heroes={heroes}
                            onDispatchToHero={handleDispatchHeroPrompt}
                        />
                    )}
                />
            </div>
        );
    }

    if (activeView === "capmap" || dynSpec?.layout === "capmap") {
        return (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="hub-view-capmap">
                {renderBanner()}
                <HubCapMap
                    records={records}
                    onFocusInCockpit={(subsystemId) => setCockpitFocus(subsystemId)}
                    onSelectRecord={(r) => setSelectedRecordId(r.id)}
                />
            </div>
        );
    }

    const activeList = view === "approval" ? pendingCards : view === "inbox" ? inboxCards : noteCards;
    const selectedRec = activeList.find((r) => r.id === selectedRecordId) ?? activeList[0] ?? null;

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid={`hub-view-${view}`}>
            <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-surface-soft px-3 py-2">
                <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={i18n.t("commontext:hub.filterPlaceholder")}
                    className="min-w-[180px] flex-1 rounded border border-border bg-surface px-2 py-1 text-xs text-primary outline-none focus:border-accent"
                />
                {projects.length > 0 && view !== "sources" && view !== "studio" && (
                    <select
                        value={selectedProject}
                        onChange={(e) => setSelectedProject(e.target.value)}
                        className="rounded border border-border bg-surface px-2 py-1 text-xs text-primary"
                    >
                        <option value="">{i18n.t("commontext:hub.allProjects", { count: projects.length })}</option>
                        {projects.map((p) => (
                            <option key={p} value={p}>
                                {p}
                            </option>
                        ))}
                    </select>
                )}
                {view === "approval" && pendingCards.some((c) => c.risk !== "high") && (
                    <button
                        type="button"
                        onClick={() => fireAndForget(handleBatchLowRiskApprove)}
                        className="cursor-pointer rounded border border-success/40 bg-success/10 px-2.5 py-1 text-[11px] text-success hover:bg-success/20"
                    >
                        {i18n.t("commontext:hub.batchApproveLowRisk", {
                            count: pendingCards.filter((c) => c.risk !== "high").length,
                        })}
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => fireAndForget(refresh)}
                    disabled={loading}
                    className="cursor-pointer rounded border border-border/70 px-2 py-1 text-[11px] text-secondary hover:text-primary disabled:opacity-50"
                >
                    {loading ? i18n.t("commontext:hub.refreshing") : i18n.t("commontext:hub.refresh")}
                </button>
            </div>

            {statusBanner != null && (
                <div
                    className={clsx(
                        "border-b px-3 py-1 text-[11px]",
                        statusBanner.kind === "err"
                            ? "border-error/40 bg-error/10 text-error"
                            : "border-success/40 bg-success/10 text-success"
                    )}
                >
                    {statusBanner.text}
                </div>
            )}

            {view === "sources" ? (
                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] text-secondary">{i18n.t("commontext:hub.sourcesIntro")}</div>
                        <button
                            type="button"
                            onClick={() => setMountOpen((v) => !v)}
                            className="cursor-pointer rounded border border-accent/40 bg-accentbg px-2.5 py-1 text-[11px] text-accent hover:bg-hoverbg"
                        >
                            {mountOpen
                                ? i18n.t("commontext:hub.closeMountForm")
                                : i18n.t("commontext:hub.openMountForm")}
                        </button>
                    </div>
                    {mountOpen && (
                        <form
                            onSubmit={(e) => fireAndForget(() => handleSubmitMountProposal(e))}
                            data-testid="hub-propose-mount-form"
                            className="mb-3 grid grid-cols-1 gap-2 rounded-lg border border-accent/30 bg-surface-soft p-3 md:grid-cols-2"
                        >
                            <input
                                type="text"
                                required
                                placeholder={i18n.t("commontext:hub.mountIdPlaceholder")}
                                value={mountId}
                                onChange={(e) => setMountId(e.target.value)}
                                className="rounded border border-border bg-surface px-2 py-1 text-xs text-primary outline-none focus:border-accent"
                            />
                            <input
                                type="text"
                                placeholder={i18n.t("commontext:hub.mountProjectPlaceholder")}
                                value={mountProject}
                                onChange={(e) => setMountProject(e.target.value)}
                                className="rounded border border-border bg-surface px-2 py-1 text-xs text-primary outline-none focus:border-accent"
                            />
                            <input
                                type="text"
                                required
                                placeholder={i18n.t("commontext:hub.mountPathPlaceholder")}
                                value={mountPath}
                                onChange={(e) => setMountPath(e.target.value)}
                                className="rounded border border-border bg-surface px-2 py-1 text-xs text-primary outline-none focus:border-accent md:col-span-2"
                            />
                            <input
                                type="text"
                                placeholder={i18n.t("commontext:hub.mountNamePlaceholder")}
                                value={mountName}
                                onChange={(e) => setMountName(e.target.value)}
                                className="rounded border border-border bg-surface px-2 py-1 text-xs text-primary outline-none focus:border-accent"
                            />
                            <input
                                type="text"
                                placeholder={i18n.t("commontext:hub.mountReasonPlaceholder")}
                                value={mountReason}
                                onChange={(e) => setMountReason(e.target.value)}
                                className="rounded border border-border bg-surface px-2 py-1 text-xs text-primary outline-none focus:border-accent"
                            />
                            <div className="flex items-center justify-end gap-2 md:col-span-2">
                                <span className="mr-auto text-[10px] text-muted">
                                    {i18n.t("commontext:hub.mountGateHint")}
                                </span>
                                <button
                                    type="submit"
                                    disabled={mountSubmitting || !mountId.trim() || !mountPath.trim()}
                                    className="cursor-pointer rounded bg-action px-3 py-1 text-xs text-actiontext hover:bg-actionhover disabled:opacity-40"
                                >
                                    {mountSubmitting
                                        ? i18n.t("commontext:hub.mountSubmitting")
                                        : i18n.t("commontext:hub.mountSubmit")}
                                </button>
                            </div>
                        </form>
                    )}
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        {sources.map((src) => (
                            <div
                                key={src.id}
                                className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface p-3"
                            >
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-semibold text-primary">{src.name}</span>
                                    <span
                                        className={clsx(
                                            "rounded px-1.5 py-0.5 text-[10px]",
                                            src.ownership === "external"
                                                ? "bg-warning/15 text-warning"
                                                : "bg-accentbg text-accent"
                                        )}
                                    >
                                        {src.ownership === "external"
                                            ? i18n.t("commontext:hub.ownershipExternal")
                                            : i18n.t("commontext:hub.ownershipManaged")}
                                    </span>
                                    <span className="ml-auto font-mono text-[10px] text-secondary">
                                        {i18n.t("commontext:hub.countRecords", { count: src.count ?? 0 })}
                                    </span>
                                </div>
                                <div className="truncate font-mono text-[10px] text-muted" title={src.path}>
                                    {src.path}
                                </div>
                                <div className="text-[10px] text-secondary">
                                    {i18n.t("commontext:hub.sourceMeta", {
                                        parser: src.parser,
                                        writeback: src.writeback,
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            ) : view === "studio" ? (
                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        {heroes.map((entry) => {
                            const h = entry.hero;
                            const boundCount = records.filter((r) => r.heroId === h.id).length;
                            return (
                                <div
                                    key={h.id}
                                    className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-surface p-3"
                                >
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-lg">{h.emoji || "🦸"}</span>
                                            <span className="text-xs font-semibold text-primary">{h.name}</span>
                                            <span className="font-mono text-[10px] text-muted">{h.id}</span>
                                            <span className="ml-auto rounded bg-surface-soft px-1.5 py-0.5 text-[10px] text-secondary">
                                                {i18n.t("commontext:hub.boundRecords", { count: boundCount })}
                                            </span>
                                        </div>
                                        <div className="mt-1 text-[11px] text-secondary">{h.role || h.provider || "—"}</div>
                                        {entry.lastJournalLine && (
                                            <div className="mt-1 truncate text-[10px] text-muted">
                                                {entry.lastJournalLine}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex justify-end">
                                        <button
                                            type="button"
                                            onClick={() => client.openHeroBot(h.id)}
                                            className="cursor-pointer rounded border border-accent/40 bg-accentbg px-2.5 py-1 text-[11px] text-accent hover:bg-hoverbg"
                                        >
                                            {i18n.t("commontext:hub.openBotChat")}
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            ) : (
                <div className="flex min-h-0 flex-1 overflow-hidden">
                    <div className="flex w-[44%] min-w-[240px] flex-col overflow-y-auto border-r border-border/60 bg-surface-soft">
                        {activeList.length === 0 ? (
                            <div className="p-6 text-center text-xs text-secondary">
                                {i18n.t("commontext:hub.emptyView")}
                            </div>
                        ) : (
                            activeList.map((r) => {
                                const isSel = selectedRec?.id === r.id;
                                return (
                                    <button
                                        key={r.id}
                                        type="button"
                                        onClick={() => {
                                            setSelectedRecordId(r.id);
                                            setDiffPreview(r.diff ?? null);
                                        }}
                                        className={clsx(
                                            "w-full cursor-pointer border-b border-border/50 px-3 py-2 text-left transition-colors",
                                            isSel ? "bg-hoverbg" : "hover:bg-hoverbg/60"
                                        )}
                                    >
                                        <div className="flex items-center gap-1.5">
                                            <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[9px] text-secondary">
                                                {r.project || r.sourceId}
                                            </span>
                                            <span className="truncate text-xs font-medium text-primary">
                                                {r.title}
                                            </span>
                                            {r.risk === "high" && (
                                                <span className="ml-auto shrink-0 text-[10px] text-error">🔒</span>
                                            )}
                                        </div>
                                        <div className="mt-1 flex items-center gap-2 text-[10px] text-muted">
                                            <span>{r.type}</span>
                                            <span>·</span>
                                            <span>{r.status}</span>
                                            {r.heroId && (
                                                <>
                                                    <span>·</span>
                                                    <span className="text-accent">@{r.heroId}</span>
                                                </>
                                            )}
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>

                    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
                        {selectedRec == null ? (
                            <div className="my-auto text-center text-xs text-secondary">
                                {i18n.t("commontext:hub.selectHint")}
                            </div>
                        ) : (
                            <div className="flex flex-col gap-3">
                                <div>
                                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                        <span className="rounded bg-accentbg px-1.5 py-0.5 text-accent">
                                            {selectedRec.type === "schema_mount"
                                                ? i18n.t("commontext:hub.badgeSchemaMount")
                                                : selectedRec.type}
                                        </span>
                                        <span className="rounded border border-border px-1.5 py-0.5 text-secondary">
                                            {selectedRec.status}
                                        </span>
                                        {selectedRec.project && (
                                            <span className="rounded bg-surface-soft px-1.5 py-0.5 font-mono text-secondary">
                                                {i18n.t("commontext:hub.projectTag", { project: selectedRec.project })}
                                            </span>
                                        )}
                                        {selectedRec.heroId && (
                                            <button
                                                type="button"
                                                onClick={() => client.openHeroBot(selectedRec.heroId)}
                                                className="cursor-pointer rounded border border-accent/40 bg-accentbg px-1.5 py-0.5 text-accent hover:bg-hoverbg"
                                            >
                                                {i18n.t("commontext:hub.openHeroBot", { hero: selectedRec.heroId })}
                                            </button>
                                        )}
                                    </div>
                                    <div className="mt-2 text-sm font-semibold text-primary">{selectedRec.title}</div>
                                    <div className="mt-1 truncate font-mono text-[10px] text-muted" title={selectedRec.sourceUri}>
                                        📄 {selectedRec.sourceUri}
                                    </div>
                                </div>

                                {(selectedRec.body || selectedRec.summary) && (
                                    <pre className="whitespace-pre-wrap break-words rounded border border-border bg-surface p-2.5 font-mono text-[11px] leading-relaxed text-primary">
                                        {selectedRec.body || selectedRec.summary}
                                    </pre>
                                )}

                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            fireAndForget(() =>
                                                handleAct(selectedRec, primaryApproveActionKey(selectedRec), false)
                                            )
                                        }
                                        className="cursor-pointer rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-secondary hover:text-primary"
                                    >
                                        {i18n.t("commontext:hub.previewDiffDryRun")}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            fireAndForget(() =>
                                                handleAct(selectedRec, primaryApproveActionKey(selectedRec), true)
                                            )
                                        }
                                        className="cursor-pointer rounded border border-success/50 bg-success/15 px-2.5 py-1 text-[11px] font-medium text-success hover:bg-success/25"
                                    >
                                        {i18n.t("commontext:hub.confirmApprove")}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            fireAndForget(() =>
                                                handleAct(selectedRec, rejectActionKey(selectedRec), true)
                                            )
                                        }
                                        className="cursor-pointer rounded border border-error/50 bg-error/10 px-2.5 py-1 text-[11px] text-error hover:bg-error/20"
                                    >
                                        {i18n.t("commontext:hub.confirmReject")}
                                    </button>
                                </div>

                                {(diffPreview ?? selectedRec.diff) != null && (
                                    <div className="rounded border border-border bg-surface p-2 font-mono text-[10px]">
                                        <div className="mb-1 text-secondary">
                                            {(diffPreview ?? selectedRec.diff).file}
                                        </div>
                                        <div className="text-error">- {(diffPreview ?? selectedRec.diff).before}</div>
                                        <div className="text-success">+ {(diffPreview ?? selectedRec.diff).after}</div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
