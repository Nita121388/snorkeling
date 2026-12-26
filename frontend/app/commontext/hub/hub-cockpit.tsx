// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Engineering Cockpit (ADE Pack A4): five action pulses, a subsystem health
// rail, an IME-safe work-item list carrying the fixed 7-gate chain, and a
// fixed 4-tab inspector (Gates / Trellis / Prompt / Audit).

import { i18n } from "@/i18n/config";
import { fireAndForget } from "@/util/util";
import clsx from "clsx";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { primaryApproveActionKey, rejectActionKey } from "./hub-model";
import {
    classifyEngineeringPulses,
    filterEngineeringRecords,
    formatGateChain,
    groupBySubsystem,
    subsystemOf,
    type EngineeringStatusFilter,
    type GateChainState,
    type PulseKind,
    type SubsystemHealth,
} from "./hub-engineering-utils";

export type HubCockpitProps = {
    records: HubRecord[];
    onAct: (
        rec: HubRecord,
        actionKey: string,
        confirm: boolean,
        editText?: string
    ) => Promise<HubWritebackDiff | undefined>;
    onOpenHeroBot: (heroId: string) => void;
    initialSubsystem?: string;
    onRenderPromptTab?: (rec: HubRecord) => React.ReactNode;
};

type InspectorTab = "gates" | "trellis" | "prompt" | "audit";

const PULSE_BUTTONS = [
    { key: "human", labelKey: "commontext:hub.cockpit.pulseHuman" },
    { key: "g7", labelKey: "commontext:hub.cockpit.pulseG7" },
    { key: "running", labelKey: "commontext:hub.cockpit.pulseRunning" },
    { key: "blocker", labelKey: "commontext:hub.cockpit.pulseBlocker" },
    { key: "inbox", labelKey: "commontext:hub.cockpit.pulseInbox" },
] as const;

const STATUS_FILTERS = [
    { key: "actionable", labelKey: "commontext:hub.cockpit.filterActionable" },
    { key: "all", labelKey: "commontext:hub.cockpit.filterAll" },
    { key: "done", labelKey: "commontext:hub.cockpit.filterDone" },
] as const;

const INSPECTOR_TABS = [
    { key: "gates", labelKey: "commontext:hub.cockpit.tabGates" },
    { key: "trellis", labelKey: "commontext:hub.cockpit.tabTrellis" },
    { key: "prompt", labelKey: "commontext:hub.cockpit.tabPrompt" },
    { key: "audit", labelKey: "commontext:hub.cockpit.tabAudit" },
] as const;

const GATE_PILL_CLS: Record<GateChainState, string> = {
    pass: "bg-success/10 text-success",
    human: "bg-warning/15 text-warning",
    drift: "bg-error/10 text-error",
    auto: "bg-accentbg text-accent",
    na: "bg-surface-soft text-muted",
};

const HEALTH_DOT_CLS: Record<SubsystemHealth, string> = {
    error: "bg-error",
    warning: "bg-warning",
    accent: "bg-accent",
};

export function HubCockpit({
    records,
    onAct,
    onOpenHeroBot,
    initialSubsystem,
    onRenderPromptTab,
}: HubCockpitProps): React.JSX.Element {
    useTranslation("commontext");
    const [pulse, setPulse] = React.useState<PulseKind>("all");
    const [subsystem, setSubsystem] = React.useState(initialSubsystem ?? "");
    const [statusFilter, setStatusFilter] = React.useState<EngineeringStatusFilter>("actionable");
    const [draftQuery, setDraftQuery] = React.useState("");
    const [appliedQuery, setAppliedQuery] = React.useState("");
    const [selectedId, setSelectedId] = React.useState("");
    const [tab, setTab] = React.useState<InspectorTab>("gates");
    const [diffPreview, setDiffPreview] = React.useState<HubWritebackDiff | null>(null);
    const [g7Score, setG7Score] = React.useState<number>(5);
    const [g7Solution, setG7Solution] = React.useState<string>("");

    const pulseCounts = React.useMemo(() => classifyEngineeringPulses(records), [records]);
    const grouped = React.useMemo(() => groupBySubsystem(records), [records]);
    const visible = React.useMemo(
        () => filterEngineeringRecords(records, { subsystem, pulse, statusFilter, query: appliedQuery }),
        [records, subsystem, pulse, statusFilter, appliedQuery]
    );
    const selectedRec = visible.find((r) => r.id === selectedId) ?? visible[0] ?? null;

    const act = React.useCallback(
        (rec: HubRecord, actionKey: string, confirm: boolean, editText?: string) =>
            fireAndForget(async () => {
                const diff = await onAct(rec, actionKey, confirm, editText);
                if (diff != null) {
                    setDiffPreview(diff);
                }
            }),
        [onAct]
    );

    // IME-safe search: only commit on Enter outside a composition session so
    // pressing Enter to confirm a pinyin candidate never applies the filter.
    const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") {
            setAppliedQuery(e.currentTarget.value);
        }
    };

    const e = selectedRec?.engineering;
    const decideKey =
        e?.options != null && e.options.length > 0 ? "decide" : selectedRec != null ? primaryApproveActionKey(selectedRec) : "";

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="hub-cockpit">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 bg-surface-soft px-3 py-2">
                {PULSE_BUTTONS.map(({ key, labelKey }) => {
                    const active = pulse === key;
                    return (
                        <button
                            key={key}
                            type="button"
                            data-testid={`cockpit-pulse-${key}`}
                            onClick={() => {
                                setPulse((cur) => (cur === key ? "all" : key));
                                setSelectedId("");
                            }}
                            className={clsx(
                                "flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] transition-colors",
                                active
                                    ? "border-accent bg-accentbg text-accent font-medium"
                                    : "border-border/70 bg-surface text-secondary hover:text-primary"
                            )}
                        >
                            <span>{i18n.t(labelKey, { count: pulseCounts[key] })}</span>
                        </button>
                    );
                })}
                {pulse !== "all" && (
                    <button
                        type="button"
                        onClick={() => {
                            setPulse("all");
                            setSelectedId("");
                        }}
                        className="cursor-pointer rounded border border-border/70 px-2 py-0.5 text-[10px] text-muted hover:text-primary"
                    >
                        {i18n.t("commontext:hub.cockpit.clearPulse")}
                    </button>
                )}
            </div>
            <div className="flex min-h-0 flex-1 overflow-hidden">
                <div className="flex w-[220px] shrink-0 flex-col overflow-y-auto border-r border-border/60 bg-surface-soft">
                    <div className="px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-muted">
                        {i18n.t("commontext:hub.cockpit.subsystemsTitle")}
                    </div>
                    <button
                        type="button"
                        data-testid="cockpit-subsystem-all"
                        onClick={() => {
                            setSubsystem("");
                            setSelectedId("");
                        }}
                        className={clsx(
                            "cursor-pointer px-3 py-1.5 text-left text-[11px]",
                            subsystem === "" ? "bg-hoverbg text-primary font-medium" : "text-secondary hover:text-primary"
                        )}
                    >
                        {i18n.t("commontext:hub.cockpit.allSubsystems")}
                    </button>
                    {grouped.subsystems.map((s) => (
                        <button
                            key={s.id}
                            type="button"
                            data-testid={`cockpit-subsystem-${s.id}`}
                            onClick={() => {
                                setSubsystem(s.id);
                                setSelectedId("");
                            }}
                            className={clsx(
                                "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[11px]",
                                subsystem === s.id ? "bg-hoverbg text-primary font-medium" : "text-secondary hover:text-primary"
                            )}
                        >
                            <span className={clsx("h-2 w-2 shrink-0 rounded-full", HEALTH_DOT_CLS[s.health])} />
                            <span className="truncate font-mono">{s.name}</span>
                            <span className="ml-auto tabular-nums text-[10px] text-muted">{s.active}</span>
                        </button>
                    ))}
                    <div className="mt-auto border-t border-border/60 px-3 py-2">
                        <div className="text-[10px] text-secondary">
                            {i18n.t("commontext:hub.cockpit.autoMappedLabel", { pct: grouped.autoMappedPct })}
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded bg-surface-soft">
                            <div
                                className="h-full rounded bg-accent"
                                style={{ width: `${grouped.autoMappedPct}%` }}
                            />
                        </div>
                    </div>
                </div>
                <div className="flex min-h-0 flex-1 flex-col">
                    <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 px-3 py-2">
                        <input
                            type="text"
                            data-testid="cockpit-search"
                            value={draftQuery}
                            onChange={(ev) => setDraftQuery(ev.target.value)}
                            onKeyDown={onSearchKeyDown}
                            placeholder={i18n.t("commontext:hub.cockpit.searchPlaceholder")}
                            className="min-w-[160px] flex-1 rounded border border-border bg-surface px-2 py-1 text-xs text-primary outline-none focus:border-accent"
                        />
                        {STATUS_FILTERS.map(({ key, labelKey }) => (
                            <button
                                key={key}
                                type="button"
                                onClick={() => setStatusFilter(key)}
                                className={clsx(
                                    "cursor-pointer rounded border px-2 py-0.5 text-[10px]",
                                    statusFilter === key
                                        ? "border-accent/40 bg-accentbg text-accent"
                                        : "border-border/70 text-secondary hover:text-primary"
                                )}
                            >
                                {i18n.t(labelKey)}
                            </button>
                        ))}
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto">
                        {visible.length === 0 ? (
                            <div className="p-6 text-center text-xs text-secondary">
                                {i18n.t("commontext:hub.cockpit.emptyList")}
                            </div>
                        ) : (
                            visible.map((r) => {
                                const isSel = selectedRec?.id === r.id;
                                const eng = r.engineering;
                                return (
                                    <div
                                        key={r.id}
                                        data-testid="cockpit-card"
                                        onClick={() => setSelectedId(r.id)}
                                        className={clsx(
                                            "cursor-pointer border-b border-border/50 px-3 py-2",
                                            isSel ? "bg-hoverbg" : "hover:bg-hoverbg/60"
                                        )}
                                    >
                                        <div className="flex items-center gap-1.5">
                                            {(eng?.priority || eng?.severity) && (
                                                <span className="shrink-0 rounded bg-warning/15 px-1.5 py-0.5 font-mono text-[9px] text-warning">
                                                    {[eng?.priority, eng?.severity].filter(Boolean).join("/")}
                                                </span>
                                            )}
                                            <span className="truncate text-xs font-medium text-primary">{r.title}</span>
                                        </div>
                                        <div className="mt-1 flex flex-wrap items-center gap-1">
                                            {formatGateChain(eng?.gates).map((g) => (
                                                <span
                                                    key={g.key}
                                                    data-testid="cockpit-gate"
                                                    data-state={g.state}
                                                    className={clsx(
                                                        "rounded px-1 py-0.5 font-mono text-[9px]",
                                                        GATE_PILL_CLS[g.state]
                                                    )}
                                                >
                                                    {g.label}
                                                </span>
                                            ))}
                                            {eng?.runState && (
                                                <span className="rounded bg-surface px-1 py-0.5 font-mono text-[9px] text-secondary">
                                                    {eng.runState}
                                                </span>
                                            )}
                                            <span className="font-mono text-[9px] text-muted">{subsystemOf(r)}</span>
                                            {r.heroId && <span className="text-[9px] text-accent">@{r.heroId}</span>}
                                        </div>
                                        {r.type === "inbox" && (
                                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                                <span className="text-[10px] font-medium text-secondary">
                                                    {i18n.t("commontext:hub.cockpit.inboxTriageTitle")}
                                                </span>
                                                <button
                                                    type="button"
                                                    data-testid="inbox-dispatch-hero"
                                                    onClick={(ev) => {
                                                        ev.stopPropagation();
                                                        act(r, "dispatch_hero", true);
                                                    }}
                                                    className="cursor-pointer rounded border border-accent/40 bg-accentbg px-2 py-0.5 text-[10px] text-accent hover:bg-hoverbg"
                                                >
                                                    {i18n.t("commontext:hub.cockpit.dispatchHero")}
                                                </button>
                                                <button
                                                    type="button"
                                                    data-testid="inbox-mark-done"
                                                    onClick={(ev) => {
                                                        ev.stopPropagation();
                                                        act(r, "mark_done", true);
                                                    }}
                                                    className="cursor-pointer rounded border border-success/40 bg-success/10 px-2 py-0.5 text-[10px] text-success hover:bg-success/20"
                                                >
                                                    {i18n.t("commontext:hub.cockpit.markDone")}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={(ev) => {
                                                        ev.stopPropagation();
                                                        act(r, primaryApproveActionKey(r), false);
                                                    }}
                                                    className="cursor-pointer rounded border border-border bg-surface px-2 py-0.5 text-[10px] text-secondary hover:text-primary"
                                                >
                                                    {i18n.t("commontext:hub.previewDiff")}
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
                <div className="flex w-[340px] shrink-0 flex-col border-l border-border/60">
                    <div className="flex border-b border-border/60">
                        {INSPECTOR_TABS.map(({ key, labelKey }) => (
                            <button
                                key={key}
                                type="button"
                                onClick={() => setTab(key)}
                                className={clsx(
                                    "flex-1 cursor-pointer px-2 py-1.5 text-[11px]",
                                    tab === key
                                        ? "border-b-2 border-accent text-primary font-medium"
                                        : "text-secondary hover:text-primary"
                                )}
                            >
                                {i18n.t(labelKey)}
                            </button>
                        ))}
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto p-3">
                        {selectedRec == null ? (
                            <div className="mt-6 text-center text-xs text-secondary">
                                {i18n.t("commontext:hub.cockpit.emptyList")}
                            </div>
                        ) : tab === "gates" ? (
                            <div className="flex flex-col gap-3">
                                <div>
                                    <div className="text-[10px] font-medium uppercase tracking-wide text-muted">
                                        {i18n.t("commontext:hub.cockpit.gateChainTitle")}
                                    </div>
                                    <div className="mt-1.5 flex flex-wrap gap-1">
                                        {formatGateChain(e?.gates).map((g) => (
                                            <span
                                                key={g.key}
                                                data-testid="cockpit-gate"
                                                data-state={g.state}
                                                className={clsx(
                                                    "rounded px-1.5 py-0.5 font-mono text-[10px]",
                                                    GATE_PILL_CLS[g.state]
                                                )}
                                            >
                                                {g.label}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                                {e?.ask != null && (
                                    <div className="rounded border border-warning/40 bg-warning/15 p-2">
                                        <div className="text-[10px] font-medium text-warning">
                                            {i18n.t("commontext:hub.cockpit.humanWallTitle")}
                                        </div>
                                        <div className="mt-1 text-xs text-primary">{e.ask}</div>
                                        <div className="mt-1 text-[10px] text-secondary">
                                            {i18n.t("commontext:hub.cockpit.selectOptionHint")}
                                        </div>
                                        <div className="mt-1.5 flex flex-col gap-1">
                                            {(e.options ?? []).map((opt, idx) => (
                                                <button
                                                    key={idx}
                                                    type="button"
                                                    data-testid={`cockpit-option-${idx + 1}`}
                                                    onClick={() => act(selectedRec, "decide", true, String(idx + 1))}
                                                    className="cursor-pointer rounded border border-border bg-surface px-2 py-1 text-left text-[11px] text-primary hover:border-accent hover:text-accent"
                                                >
                                                    {idx + 1}. {opt}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {decideKey === "accept_g7" && (
                                    <div
                                        className="flex flex-col gap-1.5 rounded border border-border bg-surface-soft p-2"
                                        data-testid="cockpit-g7-rating"
                                    >
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[10px] font-medium text-secondary">
                                                {i18n.t("commontext:hub.cockpit.g7ScoreLabel")}
                                            </span>
                                            {[1, 2, 3, 4, 5].map((s) => (
                                                <button
                                                    key={s}
                                                    type="button"
                                                    data-testid={`cockpit-g7-score-${s}`}
                                                    onClick={() => setG7Score(s)}
                                                    className={clsx(
                                                        "h-5 w-6 cursor-pointer rounded border font-mono text-[10px]",
                                                        g7Score === s
                                                            ? "border-accent bg-accentbg text-accent font-medium"
                                                            : "border-border bg-surface text-secondary hover:text-primary"
                                                    )}
                                                >
                                                    {s}
                                                </button>
                                            ))}
                                        </div>
                                        <input
                                            type="text"
                                            value={g7Solution}
                                            onChange={(ev) => setG7Solution(ev.target.value)}
                                            placeholder={i18n.t("commontext:hub.cockpit.g7SolutionPlaceholder")}
                                            className="rounded border border-border bg-surface px-2 py-1 text-[11px] text-primary outline-none focus:border-accent"
                                        />
                                    </div>
                                )}
                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const payload =
                                                decideKey === "accept_g7"
                                                    ? g7Solution.trim()
                                                        ? `score=${g7Score} solution=${g7Solution.trim()}`
                                                        : String(g7Score)
                                                    : undefined;
                                            act(selectedRec, decideKey, false, payload);
                                        }}
                                        className="cursor-pointer rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-secondary hover:text-primary"
                                    >
                                        {i18n.t("commontext:hub.previewDiffDryRun")}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const payload =
                                                decideKey === "accept_g7"
                                                    ? g7Solution.trim()
                                                        ? `score=${g7Score} solution=${g7Solution.trim()}`
                                                        : String(g7Score)
                                                    : undefined;
                                            act(selectedRec, decideKey, true, payload);
                                        }}
                                        className="cursor-pointer rounded border border-success/50 bg-success/15 px-2.5 py-1 text-[11px] font-medium text-success hover:bg-success/25"
                                    >
                                        {i18n.t("commontext:hub.confirmApprove")}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => act(selectedRec, rejectActionKey(selectedRec), true)}
                                        className="cursor-pointer rounded border border-error/50 bg-error/10 px-2.5 py-1 text-[11px] text-error hover:bg-error/20"
                                    >
                                        {i18n.t("commontext:hub.confirmReject")}
                                    </button>
                                </div>
                                {diffPreview != null && (
                                    <div className="rounded border border-border bg-surface p-2 font-mono text-[10px]">
                                        <div className="mb-1 text-secondary">{diffPreview.file}</div>
                                        <div className="text-error">- {diffPreview.before}</div>
                                        <div className="text-success">+ {diffPreview.after}</div>
                                    </div>
                                )}
                            </div>
                        ) : tab === "trellis" ? (
                            <div className="flex flex-col gap-3 text-[11px]">
                                <div>
                                    <div className="text-[10px] font-medium uppercase tracking-wide text-muted">
                                        {i18n.t("commontext:hub.cockpit.trellisTask")}
                                    </div>
                                    <div className="mt-1 break-all font-mono text-primary">{e?.trellisTask ?? "—"}</div>
                                </div>
                                <div>
                                    <div className="text-[10px] font-medium uppercase tracking-wide text-muted">
                                        {i18n.t("commontext:hub.cockpit.touchWhitelist")}
                                    </div>
                                    {(e?.touch ?? []).length === 0 ? (
                                        <div className="mt-1 text-secondary">—</div>
                                    ) : (
                                        (e?.touch ?? []).map((p) => (
                                            <div key={p} className="mt-1 break-all font-mono text-primary">
                                                {p}
                                            </div>
                                        ))
                                    )}
                                </div>
                                <div>
                                    <div className="text-[10px] font-medium uppercase tracking-wide text-muted">
                                        {i18n.t("commontext:hub.cockpit.matchedSpecs")}
                                    </div>
                                    {(e?.matchedSpecs ?? []).length === 0 ? (
                                        <div className="mt-1 text-secondary">
                                            {i18n.t("commontext:hub.cockpit.noSpecs")}
                                        </div>
                                    ) : (
                                        (e?.matchedSpecs ?? []).map((s) => (
                                            <div key={s} className="mt-1 break-all font-mono text-primary">
                                                {s}
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        ) : tab === "prompt" ? (
                            <div className="flex flex-col gap-3">
                                {onRenderPromptTab != null ? (
                                    onRenderPromptTab(selectedRec)
                                ) : (
                                    <>
                                        <div className="text-[11px] text-secondary">
                                            {i18n.t("commontext:hub.cockpit.promptPlaceholder")}
                                        </div>
                                        {selectedRec.heroId != null && (
                                            <button
                                                type="button"
                                                onClick={() => onOpenHeroBot(selectedRec.heroId)}
                                                className="cursor-pointer rounded border border-accent/40 bg-accentbg px-2.5 py-1 text-[11px] text-accent hover:bg-hoverbg"
                                            >
                                                {i18n.t("commontext:hub.openBotChat")}
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                        ) : (
                            <div className="flex flex-col gap-2 text-[11px]">
                                <div className="text-[10px] font-medium uppercase tracking-wide text-muted">
                                    {i18n.t("commontext:hub.cockpit.auditMeta")}
                                </div>
                                <div className="break-all font-mono text-primary">{selectedRec.sourceUri}</div>
                                <div className="text-secondary">
                                    {i18n.t("commontext:hub.cockpit.auditMappedBy", { value: e?.mappedBy ?? "—" })}
                                </div>
                                <div className="tabular-nums text-secondary">
                                    {i18n.t("commontext:hub.cockpit.auditRev", { rev: selectedRec.rev })}
                                </div>
                                <div className="truncate font-mono text-secondary" title={selectedRec.lineHash ?? ""}>
                                    {i18n.t("commontext:hub.cockpit.auditHash", { value: selectedRec.lineHash ?? "—" })}
                                </div>
                                {e?.proveEvidence && (
                                    <div className="break-all font-mono text-secondary">{e.proveEvidence}</div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
