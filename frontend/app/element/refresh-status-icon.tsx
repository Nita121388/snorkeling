// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Tooltip } from "@/app/element/tooltip";
import { i18n } from "@/i18n/config";
import { cn, makeIconClass } from "@/util/util";
import { useEffect, useState } from "react";

/**
 * Refresh status for the icon button.
 * - idle: no active refresh, data is fresh (<30s)
 * - syncing: a refresh is in progress
 * - stale: data exists but hasn't been refreshed for a while (>=30s)
 * - autoEnabled: auto-refresh is on (shows interval badge)
 * - error: last refresh failed
 */
export type RefreshStatus = "idle" | "syncing" | "stale" | "autoEnabled" | "error";

interface RefreshStatusIconProps {
    status: RefreshStatus;
    /** Timestamp (ms) of the last successful refresh */
    lastRefreshAt?: number;
    /** Auto-refresh interval in ms, or 0 if disabled */
    autoRefreshIntervalMs?: number;
    /** Tooltip override */
    tooltip?: string;
    className?: string;
}

function formatElapsed(ms: number): string {
    if (ms < 10_000) return i18n.t("element:refreshStatus.timeJustNow");
    if (ms < 60_000) return i18n.t("element:refreshStatus.timeSecondsAgo", { n: Math.floor(ms / 1000) });
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 60) return i18n.t("element:refreshStatus.timeMinutesAgo", { n: minutes });
    return i18n.t("element:refreshStatus.timeHoursAgo", { n: Math.floor(minutes / 60) });
}

function formatCountdown(ms: number): string {
    const seconds = Math.ceil(ms / 1000);
    if (seconds <= 0) return i18n.t("element:refreshStatus.countdownNow");
    if (seconds < 60) return i18n.t("element:refreshStatus.countdownSeconds", { n: seconds });
    return i18n.t("element:refreshStatus.countdownMinutes", { n: Math.ceil(seconds / 60) });
}

type StatusAriaLabelKey =
    | "element:refreshStatus.ariaIdle"
    | "element:refreshStatus.ariaSyncing"
    | "element:refreshStatus.ariaStale"
    | "element:refreshStatus.ariaAutoEnabled"
    | "element:refreshStatus.ariaError";

const STATUS_CONFIG: Record<RefreshStatus, { icon: string; className: string; ariaLabelKey: StatusAriaLabelKey }> = {
    idle: { icon: "fa-circle-check", className: "text-secondary", ariaLabelKey: "element:refreshStatus.ariaIdle" },
    syncing: { icon: "fa-arrows-rotate", className: "text-accent", ariaLabelKey: "element:refreshStatus.ariaSyncing" },
    stale: { icon: "fa-clock-rotate-left", className: "text-secondary", ariaLabelKey: "element:refreshStatus.ariaStale" },
    autoEnabled: { icon: "fa-rotate", className: "text-accent", ariaLabelKey: "element:refreshStatus.ariaAutoEnabled" },
    error: { icon: "fa-plug-circle-xmark", className: "text-error", ariaLabelKey: "element:refreshStatus.ariaError" },
};

/**
 * Renders a small status icon that communicates refresh state.
 *
 * Usage in endIconButtons:
 * ```ts
 * icon: <RefreshStatusIcon status="syncing" lastRefreshAt={Date.now()} />
 * ```
 */
export function RefreshStatusIcon({
    status,
    lastRefreshAt,
    autoRefreshIntervalMs,
    tooltip: tooltipOverride,
    className,
}: RefreshStatusIconProps) {
    const [now, setNow] = useState(Date.now());

    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 5_000);
        return () => window.clearInterval(timer);
    }, []);

    const cfg = STATUS_CONFIG[status];
    const elapsed = lastRefreshAt && lastRefreshAt > 0 ? now - lastRefreshAt : 0;
    const nextAuto = autoRefreshIntervalMs && autoRefreshIntervalMs > 0 && lastRefreshAt
        ? Math.max(0, autoRefreshIntervalMs - elapsed)
        : 0;

    let tooltip = tooltipOverride;
    if (!tooltip) {
        if (status === "syncing") {
            tooltip = i18n.t("element:refreshStatus.tooltipSyncingSessions");
        } else if (status === "error") {
            tooltip = i18n.t("element:refreshStatus.tooltipRefreshFailed");
        } else if (status === "autoEnabled" && nextAuto > 0) {
            tooltip = i18n.t("element:refreshStatus.tooltipAutoRefreshIn", {
                time: formatCountdown(nextAuto),
                last: formatElapsed(elapsed),
            });
        } else if (elapsed > 0) {
            tooltip = i18n.t("element:refreshStatus.tooltipLastSynced", { time: formatElapsed(elapsed) });
        } else {
            tooltip = i18n.t("element:refreshStatus.tooltipUpToDate");
        }
    }

    return (
        <Tooltip content={tooltip} placement="bottom" hideOnClick divClassName="inline-flex">
            <span className={cn("inline-flex items-center gap-1 text-[11px]", cfg.className, className)}>
                <i
                    className={cn(
                        "fa-sharp fa-solid text-[11px]",
                        cfg.icon,
                        status === "syncing" && "animate-spin"
                    )}
                    aria-label={i18n.t(cfg.ariaLabelKey)}
                />

            </span>
        </Tooltip>
    );
}

/**
 * Derives a RefreshStatus from the current ViewModel state.
 */
export function deriveRefreshStatus(opts: {
    loading: boolean;
    autoRefreshEnabled: boolean;
    autoRefreshIntervalMs: number;
    lastRefreshAt: number;
    error: string;
    now: number;
}): RefreshStatus {
    const { loading, autoRefreshEnabled, autoRefreshIntervalMs, lastRefreshAt, error, now } = opts;

    if (loading) return "syncing";
    if (error) return "error";
    if (autoRefreshEnabled && autoRefreshIntervalMs > 0) return "autoEnabled";
    if (lastRefreshAt > 0 && now - lastRefreshAt >= 30_000) return "stale";
    return "idle";
}
