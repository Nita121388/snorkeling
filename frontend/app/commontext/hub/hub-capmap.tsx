// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Capability Map (ADE Pack A4): subsystem heatmap grid with a drilldown
// drawer plus the active evolution timeline — the anti-collapse map that
// keeps every subsystem visible instead of one red/green dot.

import { i18n } from "@/i18n/config";
import clsx from "clsx";
import * as React from "react";
import { useTranslation } from "react-i18next";
import {
    buildEvolutionTimeline,
    filterEngineeringRecords,
    groupBySubsystem,
    type SubsystemHealth,
} from "./hub-engineering-utils";

export type HubCapMapProps = {
    records: HubRecord[];
    onFocusInCockpit: (subsystemId: string) => void;
    onSelectRecord?: (rec: HubRecord) => void;
};

type CapMapMode = "grid" | "timeline";

const HEALTH_DOT_CLS: Record<SubsystemHealth, string> = {
    error: "bg-error",
    warning: "bg-warning",
    accent: "bg-accent",
};

const HEALTH_CHIP_CLS: Record<SubsystemHealth, string> = {
    error: "bg-error/10 text-error",
    warning: "bg-warning/15 text-warning",
    accent: "bg-accentbg text-accent",
};

export function HubCapMap({ records, onFocusInCockpit, onSelectRecord }: HubCapMapProps): React.JSX.Element {
    useTranslation("commontext");
    const [mode, setMode] = React.useState<CapMapMode>("grid");
    const [selectedSubsystem, setSelectedSubsystem] = React.useState("");

    const grouped = React.useMemo(() => groupBySubsystem(records), [records]);
    const timeline = React.useMemo(() => buildEvolutionTimeline(records), [records]);
    const drawerRecords = React.useMemo(
        () =>
            selectedSubsystem === ""
                ? []
                : filterEngineeringRecords(records, { subsystem: selectedSubsystem }),
        [records, selectedSubsystem]
    );

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="hub-capmap">
            <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-surface-soft px-3 py-2">
                <span className="text-xs font-semibold text-primary">
                    {i18n.t("commontext:hub.capmap.title")}
                </span>
                <span className="tabular-nums text-[11px] text-secondary">
                    {i18n.t("commontext:hub.capmap.subsystemsCount", { count: grouped.subsystems.length })}
                </span>
                <div className="ml-auto flex items-center gap-1">
                    <button
                        type="button"
                        data-testid="capmap-mode-grid"
                        onClick={() => setMode("grid")}
                        className={clsx(
                            "cursor-pointer rounded border px-2 py-0.5 text-[11px]",
                            mode === "grid"
                                ? "border-accent/40 bg-accentbg text-accent"
                                : "border-border/70 text-secondary hover:text-primary"
                        )}
                    >
                        {i18n.t("commontext:hub.capmap.modeGrid")}
                    </button>
                    <button
                        type="button"
                        data-testid="capmap-mode-timeline"
                        onClick={() => setMode("timeline")}
                        className={clsx(
                            "cursor-pointer rounded border px-2 py-0.5 text-[11px]",
                            mode === "timeline"
                                ? "border-accent/40 bg-accentbg text-accent"
                                : "border-border/70 text-secondary hover:text-primary"
                        )}
                    >
                        {i18n.t("commontext:hub.capmap.modeTimeline")}
                    </button>
                </div>
            </div>
            <div className="flex min-h-0 flex-1 overflow-hidden">
                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                    {mode === "grid" ? (
                        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                            {grouped.subsystems.map((s) => (
                                <button
                                    key={s.id}
                                    type="button"
                                    data-testid={`capmap-card-${s.id}`}
                                    onClick={() => setSelectedSubsystem(s.id)}
                                    className={clsx(
                                        "flex cursor-pointer flex-col gap-2 rounded-lg border bg-surface p-3 text-left transition-colors hover:border-accent/50",
                                        selectedSubsystem === s.id ? "border-accent" : "border-border"
                                    )}
                                >
                                    <div className="flex items-center gap-2">
                                        <span className={clsx("h-2.5 w-2.5 rounded-full", HEALTH_DOT_CLS[s.health])} />
                                        <span className="truncate font-mono text-xs font-semibold text-primary">
                                            {s.name}
                                        </span>
                                        <span
                                            className={clsx(
                                                "ml-auto rounded px-1.5 py-0.5 text-[9px]",
                                                HEALTH_CHIP_CLS[s.health]
                                            )}
                                        >
                                            {s.health}
                                        </span>
                                    </div>
                                    <div className="tabular-nums text-[11px] text-secondary">
                                        {i18n.t("commontext:hub.capmap.activeCount", {
                                            active: s.active,
                                            total: s.total,
                                        })}
                                    </div>
                                    <div className="tabular-nums text-[10px] text-muted">
                                        {i18n.t("commontext:hub.capmap.specsCount", { count: s.specs })}
                                    </div>
                                    <div className="h-1.5 overflow-hidden rounded bg-surface-soft">
                                        <div
                                            className={clsx(
                                                "h-full rounded",
                                                s.health === "error" ? "bg-error" : "bg-accent"
                                            )}
                                            style={{ width: `${s.total === 0 ? 0 : Math.round((s.done / s.total) * 100)}%` }}
                                        />
                                    </div>
                                </button>
                            ))}
                            {grouped.subsystems.length === 0 && (
                                <div className="p-6 text-center text-xs text-secondary">
                                    {i18n.t("commontext:hub.capmap.drilldownEmpty")}
                                </div>
                            )}
                        </div>
                    ) : timeline.length === 0 ? (
                        <div className="p-6 text-center text-xs text-secondary">
                            {i18n.t("commontext:hub.capmap.emptyTimeline")}
                        </div>
                    ) : (
                        <div className="flex flex-col gap-1.5">
                            {timeline.map((entry) => (
                                <div
                                    key={entry.record.id}
                                    data-testid="capmap-timeline-row"
                                    className="flex items-center gap-3 rounded border border-border bg-surface px-3 py-2"
                                >
                                    <span className="shrink-0 tabular-nums font-mono text-[10px] text-muted">
                                        {new Date(entry.atMs || Date.now()).toISOString().slice(0, 10)}
                                    </span>
                                    <span className="shrink-0 rounded bg-surface-soft px-1.5 py-0.5 font-mono text-[10px] text-secondary">
                                        {entry.subsystem}
                                    </span>
                                    <span className="truncate text-xs text-primary">{entry.record.title}</span>
                                    <span className="ml-auto shrink-0 rounded bg-surface-soft px-1.5 py-0.5 font-mono text-[9px] text-muted">
                                        {entry.record.engineering?.runState ?? entry.record.status}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
                <div
                    className="flex w-[320px] shrink-0 flex-col overflow-y-auto border-l border-border/60 bg-surface-soft p-3"
                    data-testid="capmap-drilldown"
                >
                    {selectedSubsystem === "" ? (
                        <div className="mt-6 text-center text-xs text-secondary">
                            {i18n.t("commontext:hub.capmap.drilldownEmpty")}
                        </div>
                    ) : (
                        <div className="flex flex-col gap-2">
                            <div className="flex items-center gap-2">
                                <span className="truncate font-mono text-xs font-semibold text-primary">
                                    {selectedSubsystem}
                                </span>
                                <button
                                    type="button"
                                    data-testid="capmap-focus-cockpit"
                                    onClick={() => onFocusInCockpit(selectedSubsystem)}
                                    className="ml-auto cursor-pointer rounded border border-accent/40 bg-accentbg px-2.5 py-1 text-[11px] text-accent hover:bg-hoverbg"
                                >
                                    {i18n.t("commontext:hub.capmap.focusInCockpit")}
                                </button>
                            </div>
                            {drawerRecords.length === 0 ? (
                                <div className="text-xs text-secondary">
                                    {i18n.t("commontext:hub.cockpit.emptyList")}
                                </div>
                            ) : (
                                drawerRecords.map((r) => (
                                    <button
                                        key={r.id}
                                        type="button"
                                        data-testid="capmap-drilldown-record"
                                        onClick={() => onSelectRecord?.(r)}
                                        className="cursor-pointer rounded border border-border bg-surface px-2.5 py-2 text-left transition-colors hover:border-accent/50"
                                    >
                                        <div className="truncate text-xs font-medium text-primary">{r.title}</div>
                                        <div className="mt-1 flex items-center gap-2 font-mono text-[9px] text-muted">
                                            <span>{r.engineering?.runState ?? r.status}</span>
                                            <span>{r.engineering?.severity ?? "—"}</span>
                                        </div>
                                    </button>
                                ))
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
