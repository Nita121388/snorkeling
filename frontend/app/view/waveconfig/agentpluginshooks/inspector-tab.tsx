// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Sub view 3: 实时探针与日志.
 *
 *  - Probe bar: one 「Ping」 button per built-in provider → HookPingCommand
 *    (a real subprocess run of the installed hook script, 5s timeout). Each
 *    result appends one row to the local probe log — time / provider / ok /
 *    exit code / rtt. Failed pings append too; a missing result would lie
 *    about the state of the world.
 *  - Event stream: HookEventsCommand over the bounded 200-entry ring, with a
 *    manual refresh (no polling storm from a settings page) and an
 *    errors-only filter.
 */

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { i18n } from "@/i18n/config";
import { cn, fireAndForget } from "@/util/util";
import { memo, useCallback, useEffect, useState } from "react";
import { BuiltinHookProviders } from "./providers";

type ProbeLogEntry = {
    at: number;
    provider: string;
    ok: boolean;
    exitCode: number;
    rttMs: number;
    error: string;
};

function formatTime(at: number): string {
    if (!at) return "";
    return new Date(at).toLocaleTimeString();
}

export const InspectorTab = memo(function InspectorTab() {
    const [probeLog, setProbeLog] = useState<ProbeLogEntry[]>([]);
    const [pingingProvider, setPingingProvider] = useState("");
    const [events, setEvents] = useState<
        { at: number; provider: string; event: string; durationMs: number; exitCode: number; error: string }[]
    >([]);
    const [eventsLoading, setEventsLoading] = useState(false);
    const [errorsOnly, setErrorsOnly] = useState(false);
    const [eventsError, setEventsError] = useState("");

    const refreshEvents = useCallback(() => {
        setEventsLoading(true);
        setEventsError("");
        fireAndForget(async () => {
            try {
                const result = await RpcApi.HookEventsCommand(TabRpcClient, { limit: 200 });
                setEvents(
                    (result?.events ?? []).map((evt) => ({
                        at: evt.at ?? 0,
                        provider: evt.provider ?? "",
                        event: evt.event ?? "",
                        durationMs: evt.durationMs ?? 0,
                        exitCode: evt.exitCode ?? 0,
                        error: evt.error ?? "",
                    }))
                );
            } catch (err) {
                setEventsError(err instanceof Error ? err.message : String(err));
            } finally {
                setEventsLoading(false);
            }
        });
    }, []);

    useEffect(() => {
        refreshEvents();
    }, [refreshEvents]);

    const runPing = useCallback((provider: string) => {
        setPingingProvider(provider);
        fireAndForget(async () => {
            let entry: ProbeLogEntry = {
                at: Date.now(),
                provider,
                ok: false,
                exitCode: -1,
                rttMs: 0,
                error: "",
            };
            try {
                const result = await RpcApi.HookPingCommand(TabRpcClient, { provider });
                if (result != null) {
                    entry = {
                        at: result.at || entry.at,
                        provider: result.provider || provider,
                        ok: result.ok,
                        exitCode: result.exitCode ?? 0,
                        rttMs: result.rttMs ?? 0,
                        error: result.error ?? (result.ok ? "" : (result.stderr ?? "")),
                    };
                }
            } catch (err) {
                entry = { ...entry, error: err instanceof Error ? err.message : String(err) };
            } finally {
                setProbeLog((log) => [entry, ...log]);
                setPingingProvider("");
            }
        });
    }, []);

    const visibleEvents = events.filter((evt) => !errorsOnly || evt.error !== "" || evt.exitCode !== 0);

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-medium">
                    {i18n.t("waveconfig:agentPluginsHooks.inspector.probeTitle")}
                </span>
                {BuiltinHookProviders.map((provider) => (
                    <button
                        key={provider.id}
                        type="button"
                        className="cursor-pointer rounded border border-[var(--border-color)] px-2 py-1 text-[11px] hover:bg-[var(--hover-bg-color)] disabled:opacity-50"
                        onClick={() => runPing(provider.id)}
                        disabled={pingingProvider !== ""}
                        data-hook-ping={provider.id}
                    >
                        {provider.emoji}{" "}
                        {i18n.t("waveconfig:agentPluginsHooks.inspector.ping", { provider: i18n.t(provider.labelKey) })}
                    </button>
                ))}
            </div>

            <div>
                <div className="mb-2 text-[12px] font-medium">
                    {i18n.t("waveconfig:agentPluginsHooks.inspector.probeLogTitle")}
                </div>
                {probeLog.length === 0 ? (
                    <div className="aph-probe-log-empty" data-testid="aph-probe-empty">
                        {i18n.t("waveconfig:agentPluginsHooks.inspector.probeLogEmpty")}
                    </div>
                ) : (
                    <table className="w-full border-collapse text-[11px]" data-testid="aph-probe-log">
                        <tbody>
                            {probeLog.map((entry, idx) => (
                                <tr
                                    key={`${entry.at}-${idx}`}
                                    className="border-b border-[var(--border-color)]/60"
                                    data-testid="aph-probe-log-row"
                                >
                                    <td className="py-1.5 pr-3 font-mono">{formatTime(entry.at)}</td>
                                    <td className="py-1.5 pr-3">{entry.provider}</td>
                                    <td
                                        className={cn(
                                            "py-1.5 pr-3",
                                            entry.ok
                                                ? "text-[var(--success-text-color)]"
                                                : "text-[var(--error-text-color)]"
                                        )}
                                    >
                                        {entry.ok ? "ok" : "fail"}
                                    </td>
                                    <td className="py-1.5 pr-3 font-mono">
                                        {i18n.t("waveconfig:agentPluginsHooks.inspector.probeExit", {
                                            code: entry.exitCode,
                                        })}
                                    </td>
                                    <td className="py-1.5 pr-3 font-mono">{entry.rttMs} ms</td>
                                    <td
                                        className="max-w-[320px] truncate py-1.5 text-[var(--error-text-color)]"
                                        title={entry.error}
                                    >
                                        {entry.error}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-medium">
                        {i18n.t("waveconfig:agentPluginsHooks.inspector.eventsTitle")}
                    </span>
                    <span className="flex items-center gap-3">
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                            <input
                                type="checkbox"
                                checked={errorsOnly}
                                onChange={(event) => setErrorsOnly(event.target.checked)}
                                data-testid="aph-events-errors-only"
                            />
                            {i18n.t("waveconfig:agentPluginsHooks.inspector.errorsOnly")}
                        </label>
                        <button
                            type="button"
                            className="cursor-pointer rounded border border-[var(--border-color)] px-2 py-1 text-[11px] hover:bg-[var(--hover-bg-color)] disabled:opacity-50"
                            onClick={refreshEvents}
                            disabled={eventsLoading}
                            data-testid="aph-events-refresh"
                        >
                            {eventsLoading
                                ? i18n.t("waveconfig:agentPluginsHooks.inspector.refreshing")
                                : i18n.t("waveconfig:agentPluginsHooks.inspector.refresh")}
                        </button>
                    </span>
                </div>
                {eventsError !== "" && (
                    <div className="border border-[var(--error-color)] px-3 py-2 text-[11px] text-[var(--error-text-color)]">
                        {eventsError}
                    </div>
                )}
                {visibleEvents.length === 0 ? (
                    <div className="aph-empty-state">
                        {i18n.t("waveconfig:agentPluginsHooks.inspector.eventsEmpty")}
                    </div>
                ) : (
                    <table className="w-full border-collapse text-[11px]" data-testid="aph-events-table">
                        <thead>
                            <tr className="border-b border-[var(--border-color)] text-left text-[10px] uppercase text-[var(--secondary-text-color)]">
                                <th className="py-1.5 pr-3 font-medium">
                                    {i18n.t("waveconfig:agentPluginsHooks.inspector.colTime")}
                                </th>
                                <th className="py-1.5 pr-3 font-medium">
                                    {i18n.t("waveconfig:agentPluginsHooks.inspector.colAgent")}
                                </th>
                                <th className="py-1.5 pr-3 font-medium">
                                    {i18n.t("waveconfig:agentPluginsHooks.inspector.colEvent")}
                                </th>
                                <th className="py-1.5 pr-3 font-medium">
                                    {i18n.t("waveconfig:agentPluginsHooks.inspector.colDuration")}
                                </th>
                                <th className="py-1.5 font-medium">
                                    {i18n.t("waveconfig:agentPluginsHooks.inspector.colStatus")}
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {visibleEvents.map((evt, idx) => {
                                const failed = evt.error !== "" || evt.exitCode !== 0;
                                return (
                                    <tr
                                        key={`${evt.at}-${idx}`}
                                        className="border-b border-[var(--border-color)]/60"
                                        data-testid="aph-event-row"
                                    >
                                        <td className="py-1.5 pr-3 font-mono">{formatTime(evt.at)}</td>
                                        <td className="py-1.5 pr-3">{evt.provider}</td>
                                        <td className="py-1.5 pr-3 font-mono">{evt.event}</td>
                                        <td className="py-1.5 pr-3 font-mono">{evt.durationMs} ms</td>
                                        <td
                                            className={cn(
                                                "py-1.5",
                                                failed
                                                    ? "text-[var(--error-text-color)]"
                                                    : "text-[var(--success-text-color)]"
                                            )}
                                        >
                                            {failed
                                                ? i18n.t("waveconfig:agentPluginsHooks.inspector.eventFail", {
                                                      code: evt.exitCode,
                                                  })
                                                : i18n.t("waveconfig:agentPluginsHooks.inspector.eventOk")}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
});
