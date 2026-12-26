// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// CommonText Hub「⚙️ 后台运行」视图（N71 Pack HR-1）。
//
// 数据面：
//   - 列表/统计来自共享水合 Store（`@/app/store/headless-runs-store`）：
//     首次挂载触发单飞 AgentRunListCommand 全量水合 + wps `agentrun` 增量覆盖。
//   - 动作面（getLogs / abort / close / resumeTui）走可注入的 `client` prop，
//     默认 `DefaultHeadlessRunsClient`（TabRpcClient），不污染既有 HubClient mock。
//
// 硬约束：
//   - 单轴滚动：列表与详情容器都写 `overflow-y-auto overflow-x-hidden`，
//     内容 `min-w-0 break-words`。
//   - 列表行 React.memo + 父回调 useCallback；行内不嵌套按钮。
//   - 「接管为 TUI」失败必须在面板内显式报错，绝不静默新开空白 TUI。

import { i18n } from "@/i18n/config";
import { fireAndForget } from "@/util/util";
import { RpcApi } from "@/app/store/wshclientapi";
import type { WshClient } from "@/app/store/wshclient";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import {
    isHeadlessRunEnded,
    isHeadlessRunRunning,
    refreshHeadlessRuns,
    useHeadlessRunCounts,
    useHeadlessRuns,
} from "@/app/store/headless-runs-store";
import clsx from "clsx";
import * as React from "react";
import { useTranslation } from "react-i18next";

export type HeadlessRunsClient = {
    getLogs: (req: AgentRunLogsRequest) => Promise<AgentRunLogsResult>;
    abortRun: (req: AgentRunAbortRequest) => Promise<AgentRunSnapshot>;
    closeRun: (req: AgentRunCloseRequest) => Promise<AgentRunSnapshot>;
    resumeTui: (req: AgentResumeRequest) => Promise<AgentResumeResult>;
};

function requireRpcClient(): WshClient {
    if (TabRpcClient == null) {
        throw new Error("RPC client unavailable");
    }
    return TabRpcClient;
}

export const DefaultHeadlessRunsClient: HeadlessRunsClient = {
    getLogs: (req) => RpcApi.AgentRunLogsCommand(requireRpcClient(), req),
    abortRun: (req) => RpcApi.AgentRunAbortCommand(requireRpcClient(), req),
    closeRun: (req) => RpcApi.AgentRunCloseCommand(requireRpcClient(), req),
    resumeTui: (req) => RpcApi.AgentResumeCommand(requireRpcClient(), req),
};

type RunFilter = "all" | "running" | "idle" | "ended";

type RunFilterKey =
    | "commontext:hub.runsFilterAll"
    | "commontext:hub.runsFilterRunning"
    | "commontext:hub.runsFilterIdle"
    | "commontext:hub.runsFilterEnded";

type Banner = { text: string; kind: "ok" | "err" };

function errorMessage(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

function stateDotClass(state: string): string {
    if (isHeadlessRunRunning(state)) return "bg-accent";
    if (state === "error") return "bg-error";
    if (state === "idle") return "bg-success";
    return "bg-muted";
}

function phaseLabel(run: AgentRunSnapshot): string {
    if (run.phase && run.phase !== "none") {
        if (run.phase === "tool" && run.toolName) {
            return `${run.phase} · ${run.toolName}`;
        }
        return run.phase;
    }
    return run.state;
}

function logEventSummary(evt: AgentRunLogEvent): string {
    if (evt.error) return evt.error;
    if (evt.toolName) return evt.detail || evt.toolName;
    if (evt.text) return evt.text;
    if (evt.notice) return evt.notice;
    return evt.type;
}

type RunRowProps = {
    run: AgentRunSnapshot;
    selected: boolean;
    onSelect: (runId: string) => void;
};

const RunRow = React.memo(function RunRow({ run, selected, onSelect }: RunRowProps): React.JSX.Element {
    const click = React.useCallback(() => {
        onSelect(run.runId);
    }, [onSelect, run.runId]);
    const subtitle = [run.source, run.model].filter((s) => s != null && s !== "").join(" · ");
    return (
        <button
            type="button"
            onClick={click}
            data-testid={`hub-run-row-${run.runId}`}
            className={clsx(
                "block w-full min-w-0 cursor-pointer border-b border-border/50 px-3 py-2 text-left transition-colors",
                selected ? "bg-hoverbg" : "hover:bg-hoverbg/60"
            )}
        >
            <div className="flex min-w-0 items-center gap-1.5">
                <span className={clsx("h-2 w-2 shrink-0 rounded-full", stateDotClass(run.state))} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate break-words text-xs font-medium text-primary">
                    {run.title || run.runId}
                </span>
            </div>
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 text-[10px] text-muted">
                <span className="truncate font-mono">{subtitle || "—"}</span>
                <span>·</span>
                <span>{phaseLabel(run)}</span>
                <span>·</span>
                <span>{i18n.t("commontext:hub.runsTurnsShort", { count: run.turnCount ?? 0 })}</span>
            </div>
        </button>
    );
});

export type HubRunsViewProps = {
    client?: HeadlessRunsClient;
};

export function HubRunsView({ client = DefaultHeadlessRunsClient }: HubRunsViewProps): React.JSX.Element {
    useTranslation("commontext");
    const runs = useHeadlessRuns();
    const counts = useHeadlessRunCounts();
    const [filter, setFilter] = React.useState<RunFilter>("all");
    const [selectedRunId, setSelectedRunId] = React.useState("");
    const [statusBanner, setStatusBanner] = React.useState<Banner | null>(null);
    const [refreshing, setRefreshing] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [logEvents, setLogEvents] = React.useState<AgentRunLogEvent[]>([]);
    const [logsLoading, setLogsLoading] = React.useState(false);

    const filteredRuns = React.useMemo(() => {
        if (filter === "all") return runs;
        if (filter === "running") return runs.filter((r) => isHeadlessRunRunning(r.state));
        if (filter === "idle") return runs.filter((r) => r.state === "idle");
        return runs.filter((r) => isHeadlessRunEnded(r.state));
    }, [filter, runs]);

    const selectedRun = React.useMemo(
        () => filteredRuns.find((r) => r.runId === selectedRunId) ?? filteredRuns[0] ?? null,
        [filteredRuns, selectedRunId]
    );

    const selectedRunIdSafe = selectedRun?.runId ?? "";
    const selectedLastSeq = selectedRun?.lastSeq ?? 0;

    React.useEffect(() => {
        if (selectedRunIdSafe === "") {
            setLogEvents([]);
            return;
        }
        let cancelled = false;
        setLogsLoading(true);
        client
            .getLogs({ runId: selectedRunIdSafe, limit: 80 })
            .then((res) => {
                if (!cancelled) setLogEvents(res?.events ?? []);
            })
            .catch(() => {
                if (!cancelled) setLogEvents([]);
            })
            .finally(() => {
                if (!cancelled) setLogsLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [client, selectedRunIdSafe, selectedLastSeq]);

    const handleSelectRun = React.useCallback((runId: string) => {
        setSelectedRunId(runId);
    }, []);

    const handleRefresh = React.useCallback(() => {
        setRefreshing(true);
        fireAndForget(async () => {
            try {
                await refreshHeadlessRuns();
            } catch (e) {
                setStatusBanner({ text: errorMessage(e), kind: "err" });
            } finally {
                setRefreshing(false);
            }
        });
    }, []);

    const handleAbort = React.useCallback(
        (runId: string) => {
            if (runId === "" || busy) return;
            setBusy(true);
            fireAndForget(async () => {
                try {
                    await client.abortRun({ runId });
                    setStatusBanner({ text: i18n.t("commontext:hub.runsAborted", { runId }), kind: "ok" });
                    await refreshHeadlessRuns();
                } catch (e) {
                    setStatusBanner({
                        text: i18n.t("commontext:hub.runsAbortFailed", { error: errorMessage(e) }),
                        kind: "err",
                    });
                } finally {
                    setBusy(false);
                }
            });
        },
        [busy, client]
    );

    const handleClose = React.useCallback(
        (runId: string) => {
            if (runId === "" || busy) return;
            setBusy(true);
            fireAndForget(async () => {
                try {
                    await client.closeRun({ runId });
                    setStatusBanner({ text: i18n.t("commontext:hub.runsClosed", { runId }), kind: "ok" });
                    await refreshHeadlessRuns();
                } catch (e) {
                    setStatusBanner({
                        text: i18n.t("commontext:hub.runsCloseFailed", { error: errorMessage(e) }),
                        kind: "err",
                    });
                } finally {
                    setBusy(false);
                }
            });
        },
        [busy, client]
    );

    const handleResumeTui = React.useCallback(
        (run: AgentRunSnapshot | null) => {
            if (run == null || busy) return;
            const sessionId = run.sessionId ?? "";
            if (sessionId === "") {
                setStatusBanner({ text: i18n.t("commontext:hub.runsResumeNoSession"), kind: "err" });
                return;
            }
            setBusy(true);
            fireAndForget(async () => {
                try {
                    await client.resumeTui({
                        identifier: `${run.source}:${sessionId}`,
                        cwd: run.projectPath,
                    });
                    setStatusBanner({
                        text: i18n.t("commontext:hub.runsResumeOk", { sessionId }),
                        kind: "ok",
                    });
                } catch (e) {
                    // 禁静默回退：接管失败就在面板内显式报错，绝不悄悄新开空白 TUI。
                    setStatusBanner({
                        text: i18n.t("commontext:hub.runsResumeFailed", { error: errorMessage(e) }),
                        kind: "err",
                    });
                } finally {
                    setBusy(false);
                }
            });
        },
        [busy, client]
    );

    const handleCopyRunId = React.useCallback((runId: string) => {
        if (runId === "") return;
        fireAndForget(async () => {
            try {
                if (typeof navigator === "undefined" || navigator.clipboard?.writeText == null) {
                    throw new Error("clipboard unavailable");
                }
                await navigator.clipboard.writeText(runId);
                setStatusBanner({ text: i18n.t("commontext:hub.runsCopied", { runId }), kind: "ok" });
            } catch (e) {
                setStatusBanner({
                    text: i18n.t("commontext:hub.runsCopyFailed", { error: errorMessage(e) }),
                    kind: "err",
                });
            }
        });
    }, []);

    const idleRuns = React.useMemo(() => runs.filter((r) => r.state === "idle"), [runs]);

    const handleClearIdle = React.useCallback(() => {
        if (idleRuns.length === 0 || busy) return;
        setBusy(true);
        fireAndForget(async () => {
            let closedCount = 0;
            try {
                for (const run of idleRuns) {
                    await client.closeRun({ runId: run.runId });
                    closedCount++;
                }
                setStatusBanner({
                    text: i18n.t("commontext:hub.runsClearedIdle", { count: closedCount }),
                    kind: "ok",
                });
            } catch (e) {
                setStatusBanner({
                    text: i18n.t("commontext:hub.runsClearIdleFailed", { error: errorMessage(e) }),
                    kind: "err",
                });
            } finally {
                await refreshHeadlessRuns();
                setBusy(false);
            }
        });
    }, [busy, client, idleRuns]);

    const filterButtons: { id: RunFilter; labelKey: RunFilterKey }[] = [
        { id: "all", labelKey: "commontext:hub.runsFilterAll" },
        { id: "running", labelKey: "commontext:hub.runsFilterRunning" },
        { id: "idle", labelKey: "commontext:hub.runsFilterIdle" },
        { id: "ended", labelKey: "commontext:hub.runsFilterEnded" },
    ];

    const recentEvents = logEvents.slice(-30);

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="hub-view-runs">
            <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-surface-soft px-3 py-2">
                <span className="rounded-full bg-accentbg px-2 py-0.5 text-[10px] text-accent" data-testid="hub-runs-stat-running">
                    {i18n.t("commontext:hub.runsStatRunning", { count: counts.running })}
                </span>
                <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] text-success" data-testid="hub-runs-stat-idle">
                    {i18n.t("commontext:hub.runsStatIdle", { count: counts.idle })}
                </span>
                <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] text-error" data-testid="hub-runs-stat-error">
                    {i18n.t("commontext:hub.runsStatError", { count: counts.error })}
                </span>
                <div className="flex items-center gap-1">
                    {filterButtons.map((f) => (
                        <button
                            key={f.id}
                            type="button"
                            data-testid={`hub-runs-filter-${f.id}`}
                            onClick={() => setFilter(f.id)}
                            className={clsx(
                                "cursor-pointer rounded border px-2 py-0.5 text-[10px] transition-colors",
                                filter === f.id
                                    ? "border-accent/40 bg-accentbg text-accent"
                                    : "border-transparent text-secondary hover:bg-hoverbg hover:text-primary"
                            )}
                        >
                            {i18n.t(f.labelKey)}
                        </button>
                    ))}
                </div>
                <div className="ml-auto flex items-center gap-2">
                    <button
                        type="button"
                        data-testid="hub-runs-clear-idle"
                        disabled={idleRuns.length === 0 || busy}
                        onClick={handleClearIdle}
                        className="cursor-pointer rounded border border-error/40 bg-error/10 px-2 py-0.5 text-[10px] text-error hover:bg-error/20 disabled:opacity-40"
                    >
                        {i18n.t("commontext:hub.runsClearIdle", { count: idleRuns.length })}
                    </button>
                    <button
                        type="button"
                        data-testid="hub-runs-refresh"
                        disabled={refreshing}
                        onClick={handleRefresh}
                        className="cursor-pointer rounded border border-border/70 px-2 py-0.5 text-[10px] text-secondary hover:text-primary disabled:opacity-50"
                    >
                        {refreshing
                            ? i18n.t("commontext:hub.refreshing")
                            : i18n.t("commontext:hub.refresh")}
                    </button>
                </div>
            </div>

            {statusBanner != null && (
                <div
                    data-testid="hub-runs-banner"
                    className={clsx(
                        "min-w-0 break-words border-b px-3 py-1 text-[11px]",
                        statusBanner.kind === "err"
                            ? "border-error/40 bg-error/10 text-error"
                            : "border-success/40 bg-success/10 text-success"
                    )}
                >
                    {statusBanner.text}
                </div>
            )}

            <div className="flex min-h-0 flex-1 overflow-hidden">
                <div className="flex w-[44%] min-w-[240px] flex-col overflow-y-auto overflow-x-hidden border-r border-border/60 bg-surface-soft">
                    {filteredRuns.length === 0 ? (
                        <div className="p-6 text-center text-xs text-secondary">
                            {i18n.t("commontext:hub.runsEmpty")}
                        </div>
                    ) : (
                        filteredRuns.map((run) => (
                            <RunRow
                                key={run.runId}
                                run={run}
                                selected={selectedRun?.runId === run.runId}
                                onSelect={handleSelectRun}
                            />
                        ))
                    )}
                </div>

                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden p-3">
                    {selectedRun == null ? (
                        <div className="my-auto text-center text-xs text-secondary">
                            {i18n.t("commontext:hub.runsSelectHint")}
                        </div>
                    ) : (
                        <div className="flex min-w-0 flex-col gap-3" data-testid="hub-runs-detail">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <span
                                    className={clsx(
                                        "h-2 w-2 shrink-0 rounded-full",
                                        stateDotClass(selectedRun.state)
                                    )}
                                    aria-hidden="true"
                                />
                                <span className="min-w-0 break-words text-sm font-semibold text-primary">
                                    {selectedRun.title || selectedRun.runId}
                                </span>
                                <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-secondary">
                                    {selectedRun.state}
                                </span>
                                <span className="rounded bg-accentbg px-1.5 py-0.5 text-[10px] text-accent">
                                    {phaseLabel(selectedRun)}
                                </span>
                            </div>

                            <dl className="grid min-w-0 grid-cols-1 gap-1 rounded border border-border bg-surface-soft p-2 text-[10px]">
                                <div className="flex min-w-0 gap-2">
                                    <dt className="shrink-0 text-muted">{i18n.t("commontext:hub.runsFieldRunId")}</dt>
                                    <dd className="min-w-0 break-all font-mono text-secondary">
                                        {selectedRun.runId}
                                    </dd>
                                </div>
                                <div className="flex min-w-0 gap-2">
                                    <dt className="shrink-0 text-muted">
                                        {i18n.t("commontext:hub.runsFieldSessionId")}
                                    </dt>
                                    <dd className="min-w-0 break-all font-mono text-secondary">
                                        {selectedRun.sessionId || "—"}
                                    </dd>
                                </div>
                                <div className="flex min-w-0 gap-2">
                                    <dt className="shrink-0 text-muted">{i18n.t("commontext:hub.runsFieldCwd")}</dt>
                                    <dd className="min-w-0 break-all font-mono text-secondary">
                                        {selectedRun.projectPath || "—"}
                                    </dd>
                                </div>
                                <div className="flex min-w-0 gap-2">
                                    <dt className="shrink-0 text-muted">
                                        {i18n.t("commontext:hub.runsFieldLogPath")}
                                    </dt>
                                    <dd className="min-w-0 break-all font-mono text-secondary">
                                        {selectedRun.logPath || "—"}
                                    </dd>
                                </div>
                                <div className="flex min-w-0 gap-2">
                                    <dt className="shrink-0 text-muted">{i18n.t("commontext:hub.runsFieldTurns")}</dt>
                                    <dd className="min-w-0 break-all font-mono text-secondary">
                                        {selectedRun.turnCount ?? 0}
                                    </dd>
                                </div>
                            </dl>

                            <div className="flex min-w-0 flex-col gap-1.5">
                                <div className="text-[11px] font-medium text-secondary">
                                    {i18n.t("commontext:hub.runsLastOutput")}
                                </div>
                                {selectedRun.lastAssistantText && (
                                    <pre className="m-0 min-w-0 whitespace-pre-wrap break-words rounded border border-border bg-surface p-2 font-mono text-[11px] leading-relaxed text-primary">
                                        {selectedRun.lastAssistantText}
                                    </pre>
                                )}
                                {selectedRun.error && (
                                    <pre className="m-0 min-w-0 whitespace-pre-wrap break-words rounded border border-error/40 bg-error/10 p-2 font-mono text-[11px] leading-relaxed text-error">
                                        {selectedRun.error}
                                    </pre>
                                )}
                                <div
                                    data-testid="hub-runs-output"
                                    className="min-w-0 overflow-y-auto overflow-x-hidden rounded border border-border bg-surface p-2 font-mono text-[10px] leading-relaxed text-secondary"
                                    style={{ maxHeight: "220px" }}
                                >
                                    {logsLoading && recentEvents.length === 0 ? (
                                        <span className="text-muted">
                                            {i18n.t("commontext:hub.refreshing")}
                                        </span>
                                    ) : recentEvents.length === 0 ? (
                                        <span className="text-muted">{i18n.t("commontext:hub.runsNoOutput")}</span>
                                    ) : (
                                        recentEvents.map((evt, idx) => (
                                            <div
                                                key={`${evt.seq ?? idx}-${evt.type}`}
                                                className="min-w-0 whitespace-pre-wrap break-words"
                                            >
                                                <span className="text-muted">{evt.type}</span>
                                                {" · "}
                                                <span>{logEventSummary(evt)}</span>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    data-testid="hub-run-abort"
                                    disabled={busy}
                                    onClick={() => handleAbort(selectedRun.runId)}
                                    className="cursor-pointer rounded border border-warning/50 bg-warning/10 px-2.5 py-1 text-[11px] text-warning hover:bg-warning/20 disabled:opacity-40"
                                >
                                    {i18n.t("commontext:hub.runsAbort")}
                                </button>
                                <button
                                    type="button"
                                    data-testid="hub-run-close"
                                    disabled={busy}
                                    onClick={() => handleClose(selectedRun.runId)}
                                    className="cursor-pointer rounded border border-error/50 bg-error/10 px-2.5 py-1 text-[11px] text-error hover:bg-error/20 disabled:opacity-40"
                                >
                                    {i18n.t("commontext:hub.runsCloseRun")}
                                </button>
                                <button
                                    type="button"
                                    data-testid="hub-run-resume-tui"
                                    disabled={busy}
                                    onClick={() => handleResumeTui(selectedRun)}
                                    className="cursor-pointer rounded border border-success/50 bg-success/15 px-2.5 py-1 text-[11px] font-medium text-success hover:bg-success/25 disabled:opacity-40"
                                >
                                    {i18n.t("commontext:hub.runsResumeTui")}
                                </button>
                                <button
                                    type="button"
                                    data-testid="hub-run-copy-id"
                                    onClick={() => handleCopyRunId(selectedRun.runId)}
                                    className="cursor-pointer rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-secondary hover:text-primary"
                                >
                                    {i18n.t("commontext:hub.runsCopyRunId")}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}