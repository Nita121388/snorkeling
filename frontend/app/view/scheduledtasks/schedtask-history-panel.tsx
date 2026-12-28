// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 定时任务运行历史与过程详情共享面板（modal / Overview / 旧 Block 视图共用一份实现）。
//
// 契约：
//   · 列表数据走 ScheduledTaskHistoryCommand（服务端已持久化至 history.jsonl）；
//   · 详情日志走 ScheduledTaskRunLogCommand（仅允许读取 scheduledtask-runs / agent-runs 目录下文件）；
//   · .jsonl 结构化事件渲染时间线，.log 文本渲染等宽日志，无日志文件/读取失败则回落显示 record.output / record.error；
//   · 单轴滚动：列表与详情容器均使用 overflow-y-auto overflow-x-hidden，内容 min-w-0 break-words。

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { i18n } from "@/i18n/config";
import { cn } from "@/util/util";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { schedTaskStatusColorVar } from "./schedtask-shared";

export type SchedTaskHistoryClient = {
    getHistory: (taskId: string) => Promise<ScheduledTaskRunRecord[]>;
    getRunLog: (req: ScheduledTaskRunLogRequest) => Promise<ScheduledTaskRunLogResult>;
};

export const DefaultSchedTaskHistoryClient: SchedTaskHistoryClient = {
    getHistory: (taskId) => RpcApi.ScheduledTaskHistoryCommand(TabRpcClient, taskId),
    getRunLog: (req) => RpcApi.ScheduledTaskRunLogCommand(TabRpcClient, req),
};

export type SchedTaskHistoryPanelProps = {
    task: Pick<ScheduledTaskType, "id" | "name">;
    /** 提供时在顶部渲染「返回列表」按钮（如弹窗内切换视图）。 */
    onBack?: () => void;
    /** 初始数据（如旧 Block 视图已拉取过 history 时可直接透传）。 */
    initialRuns?: ScheduledTaskRunRecord[];
    /** 测试或自定义宿主可注入 RPC client。 */
    client?: SchedTaskHistoryClient;
    className?: string;
};

function formatDuration(ms?: number): string {
    if (ms == null || ms < 0) return "—";
    if (ms < 1000) return `${ms}ms`;
    const secs = ms / 1000;
    if (secs < 60) return `${secs.toFixed(1)}s`;
    const mins = Math.floor(secs / 60);
    const rem = Math.round(secs % 60);
    return `${mins}m ${rem}s`;
}

function formatRunTime(runAt?: string): string {
    if (!runAt) return "—";
    const d = new Date(runAt);
    if (Number.isNaN(d.getTime())) return runAt;
    return d.toLocaleString();
}

function triggerLabel(trigger?: string): string {
    switch (trigger) {
        case "schedule":
            return i18n.t("scheduledtasks:history.triggerSchedule");
        case "manual":
            return i18n.t("scheduledtasks:history.triggerManual");
        case "catchup":
            return i18n.t("scheduledtasks:history.triggerCatchup");
        default:
            return trigger || "—";
    }
}

function logEventSummary(evt: AgentRunLogEvent): string {
    if (evt.error) return evt.error;
    if (evt.toolName) return evt.detail || evt.toolName;
    if (evt.text) return evt.text;
    if (evt.notice) return evt.notice;
    return evt.type;
}

function copyText(text: string, onDone?: () => void): void {
    try {
        void navigator.clipboard?.writeText(text).then(() => onDone?.());
    } catch {
        /* ignore clipboard errors in headless environments */
    }
}

export function SchedTaskHistoryPanel({
    task,
    onBack,
    initialRuns,
    client = DefaultSchedTaskHistoryClient,
    className,
}: SchedTaskHistoryPanelProps): React.JSX.Element {
    const { t } = useTranslation("scheduledtasks");
    const [runs, setRuns] = useState<ScheduledTaskRunRecord[]>(initialRuns ?? []);
    const [loading, setLoading] = useState(initialRuns == null);
    const [error, setError] = useState<string | null>(null);
    const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
    const [logResult, setLogResult] = useState<ScheduledTaskRunLogResult | null>(null);
    const [logLoading, setLogLoading] = useState(false);
    const [logError, setLogError] = useState<string | null>(null);
    const [copiedKey, setCopiedKey] = useState<string | null>(null);

    const loadHistory = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const list = await client.getHistory(task.id);
            setRuns(list ?? []);
        } catch (err) {
            setError(String(err));
        } finally {
            setLoading(false);
        }
    }, [client, task.id]);

    useEffect(() => {
        void loadHistory();
    }, [loadHistory]);

    useEffect(() => {
        if (copiedKey == null) return;
        const timer = setTimeout(() => setCopiedKey(null), 1500);
        return () => clearTimeout(timer);
    }, [copiedKey]);

    const selectedRun = selectedIdx != null ? runs[selectedIdx] ?? null : null;

    useEffect(() => {
        if (selectedRun == null || !selectedRun.outputPath) {
            setLogResult(null);
            setLogError(null);
            setLogLoading(false);
            return;
        }
        let cancelled = false;
        setLogLoading(true);
        setLogError(null);
        setLogResult(null);
        client
            .getRunLog({ outputPath: selectedRun.outputPath, limit: 200, maxBytes: 128 * 1024 })
            .then((res) => {
                if (!cancelled) setLogResult(res);
            })
            .catch((err) => {
                if (!cancelled) setLogError(String(err));
            })
            .finally(() => {
                if (!cancelled) setLogLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [client, selectedRun]);

    return (
        <div
            data-schedtask-history-panel=""
            className={cn("flex flex-col gap-2 min-h-0 flex-1 overflow-hidden", className)}
        >
            {/* Header bar */}
            <div className="flex items-center gap-2 shrink-0 pb-2 border-b border-border min-w-0">
                {onBack != null && (
                    <button
                        type="button"
                        data-schedtask-history-back=""
                        className="px-2 py-1 text-xs rounded bg-actionsoft text-actionsofttext border border-actionsoftborder hover:bg-hoverbg cursor-pointer shrink-0"
                        onClick={onBack}
                    >
                        <i className="fa-solid fa-arrow-left mr-1" />
                        {t("scheduledtasks:history.back")}
                    </button>
                )}
                {selectedRun != null && (
                    <button
                        type="button"
                        data-schedtask-history-back-detail=""
                        className="px-2 py-1 text-xs rounded bg-actionsoft text-actionsofttext border border-actionsoftborder hover:bg-hoverbg cursor-pointer shrink-0"
                        onClick={() => setSelectedIdx(null)}
                    >
                        <i className="fa-solid fa-list mr-1" />
                        {t("scheduledtasks:history.backToList")}
                    </button>
                )}
                <span className="text-xs font-semibold text-primary truncate min-w-0 flex-1">
                    {i18n.t("scheduledtasks:history.title", { name: task.name })}
                </span>
                <button
                    type="button"
                    data-schedtask-history-refresh=""
                    disabled={loading}
                    className="px-2 py-1 text-xs rounded border border-border text-secondary hover:bg-hoverbg cursor-pointer shrink-0 disabled:opacity-50"
                    onClick={() => void loadHistory()}
                >
                    <i className="fa-solid fa-arrows-rotate mr-1" />
                    {t("scheduledtasks:history.refresh")}
                </button>
            </div>

            {error != null && (
                <div className="px-2 py-1.5 text-xs text-error bg-error/10 rounded shrink-0 break-words">{error}</div>
            )}

            {selectedRun != null ? (
                <RunDetailView
                    record={selectedRun}
                    logResult={logResult}
                    logLoading={logLoading}
                    logError={logError}
                    copiedKey={copiedKey}
                    onCopy={(key, val) => copyText(val, () => setCopiedKey(key))}
                />
            ) : loading ? (
                <div className="flex-1 flex items-center justify-center text-sm text-secondary">
                    {t("scheduledtasks:loading")}
                </div>
            ) : runs.length === 0 ? (
                <div
                    data-schedtask-history-empty=""
                    className="flex-1 flex items-center justify-center p-6 text-sm text-secondary"
                >
                    {t("scheduledtasks:history.empty")}
                </div>
            ) : (
                <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden wide-scrollbar">
                    {runs.map((rec, idx) => {
                        const summary = rec.error || rec.output || "";
                        return (
                            <button
                                key={`${rec.runAt || "na"}-${idx}`}
                                type="button"
                                data-schedtask-history-row={idx}
                                onClick={() => setSelectedIdx(idx)}
                                className="w-full min-w-0 text-left flex flex-col gap-1 px-3 py-2 border-b border-border/60 hover:bg-hoverbg cursor-pointer transition-colors"
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <span
                                        className="text-xs font-semibold shrink-0"
                                        style={{ color: schedTaskStatusColorVar(rec.status) }}
                                    >
                                        {rec.status}
                                    </span>
                                    <span className="text-[11px] font-mono text-muted shrink-0">
                                        {formatRunTime(rec.runAt)}
                                    </span>
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-actionsoft text-secondary shrink-0">
                                        {triggerLabel(rec.trigger)}
                                    </span>
                                    {rec.mode && (
                                        <span className="text-[10px] px-1.5 py-0.5 rounded border border-border text-muted font-mono shrink-0">
                                            {rec.mode}
                                        </span>
                                    )}
                                    <span className="text-[11px] font-mono text-muted ml-auto shrink-0">
                                        {formatDuration(rec.durationMs)}
                                    </span>
                                    <i className="fa-solid fa-chevron-right text-[10px] text-muted shrink-0" />
                                </div>
                                {summary !== "" && (
                                    <div
                                        className={cn(
                                            "text-[11px] truncate min-w-0",
                                            rec.error ? "text-error" : "text-secondary"
                                        )}
                                    >
                                        {summary}
                                    </div>
                                )}
                                <div className="flex items-center gap-2 text-[10px] text-muted font-mono min-w-0">
                                    {rec.exitCode != null && <span>{`exit=${rec.exitCode}`}</span>}
                                    {rec.runId && <span className="truncate">{`run=${rec.runId}`}</span>}
                                    {rec.blockId && <span className="truncate">{`block=${rec.blockId}`}</span>}
                                    {rec.outputPath && (
                                        <span className="truncate text-accent">{t("scheduledtasks:history.hasLog")}</span>
                                    )}
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

function RunDetailView({
    record,
    logResult,
    logLoading,
    logError,
    copiedKey,
    onCopy,
}: {
    record: ScheduledTaskRunRecord;
    logResult: ScheduledTaskRunLogResult | null;
    logLoading: boolean;
    logError: string | null;
    copiedKey: string | null;
    onCopy: (key: string, value: string) => void;
}): React.JSX.Element {
    const { t } = useTranslation("scheduledtasks");
    const events = logResult?.events ?? [];

    return (
        <div
            data-schedtask-history-detail=""
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden wide-scrollbar flex flex-col gap-3 pr-1"
        >
            {/* Meta summary */}
            <dl className="grid grid-cols-1 gap-1 rounded border border-border bg-panel p-2.5 text-[11px] min-w-0">
                <MetaRow label={t("scheduledtasks:history.status")}>
                    <span className="font-semibold" style={{ color: schedTaskStatusColorVar(record.status) }}>
                        {record.status}
                    </span>
                </MetaRow>
                <MetaRow label={t("scheduledtasks:history.runAt")}>
                    <span className="font-mono">{formatRunTime(record.runAt)}</span>
                </MetaRow>
                <MetaRow label={t("scheduledtasks:history.trigger")}>
                    <span>{triggerLabel(record.trigger)}</span>
                </MetaRow>
                {record.mode && (
                    <MetaRow label={t("scheduledtasks:history.mode")}>
                        <span className="font-mono">{record.mode}</span>
                    </MetaRow>
                )}
                <MetaRow label={t("scheduledtasks:history.duration")}>
                    <span className="font-mono">{formatDuration(record.durationMs)}</span>
                </MetaRow>
                {record.exitCode != null && (
                    <MetaRow label={t("scheduledtasks:history.exitCode")}>
                        <span className="font-mono">{record.exitCode}</span>
                    </MetaRow>
                )}
                {record.runId && (
                    <MetaRow label={t("scheduledtasks:history.runId")}>
                        <CopyableValue
                            value={record.runId}
                            copied={copiedKey === "runId"}
                            onCopy={() => onCopy("runId", record.runId)}
                        />
                    </MetaRow>
                )}
                {record.blockId && (
                    <MetaRow label={t("scheduledtasks:history.blockId")}>
                        <CopyableValue
                            value={record.blockId}
                            copied={copiedKey === "blockId"}
                            onCopy={() => onCopy("blockId", record.blockId)}
                        />
                    </MetaRow>
                )}
                {record.outputPath && (
                    <MetaRow label={t("scheduledtasks:history.logPath")}>
                        <CopyableValue
                            value={record.outputPath}
                            copied={copiedKey === "logPath"}
                            onCopy={() => onCopy("logPath", record.outputPath)}
                        />
                    </MetaRow>
                )}
            </dl>

            {record.error && (
                <div className="min-w-0">
                    <div className="text-[11px] font-medium text-error mb-1">{t("scheduledtasks:history.error")}</div>
                    <pre className="m-0 min-w-0 whitespace-pre-wrap break-words rounded border border-error/40 bg-error/10 p-2 font-mono text-[11px] text-error">
                        {record.error}
                    </pre>
                </div>
            )}

            {/* Process log / event timeline */}
            <div className="flex flex-col gap-1.5 min-w-0">
                <div className="flex items-center gap-2 text-[11px] font-medium text-secondary">
                    <span>{t("scheduledtasks:history.processDetail")}</span>
                    {logResult?.truncated && (
                        <span className="text-[10px] text-warning">{t("scheduledtasks:history.truncated")}</span>
                    )}
                </div>

                {logLoading ? (
                    <div className="text-xs text-muted p-2">{t("scheduledtasks:loading")}</div>
                ) : logResult?.kind === "jsonl" ? (
                    events.length === 0 ? (
                        <div className="text-xs text-muted p-2">{t("scheduledtasks:history.noLogContent")}</div>
                    ) : (
                        <div
                            data-schedtask-history-events=""
                            className="rounded border border-border bg-panel p-2 font-mono text-[11px] leading-relaxed flex flex-col gap-1 min-w-0"
                        >
                            {events.map((evt, idx) => (
                                <div
                                    key={`${evt.seq ?? idx}-${evt.type}`}
                                    className="min-w-0 whitespace-pre-wrap break-words border-b border-border/30 last:border-b-0 pb-1 last:pb-0"
                                >
                                    <span className="text-muted">{evt.type}</span>
                                    {" · "}
                                    <span className={evt.error ? "text-error" : "text-primary"}>
                                        {logEventSummary(evt)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )
                ) : logResult?.kind === "text" ? (
                    <pre
                        data-schedtask-history-logtext=""
                        className="m-0 min-w-0 whitespace-pre-wrap break-words rounded border border-border bg-panel p-2 font-mono text-[11px] leading-relaxed text-primary"
                    >
                        {logResult.content || t("scheduledtasks:history.noLogContent")}
                    </pre>
                ) : (
                    <>
                        {logError != null && (
                            <div className="text-[11px] text-muted break-words">
                                {i18n.t("scheduledtasks:history.logUnavailable", { error: logError })}
                            </div>
                        )}
                        {record.output ? (
                            <pre className="m-0 min-w-0 whitespace-pre-wrap break-words rounded border border-border bg-panel p-2 font-mono text-[11px] leading-relaxed text-primary">
                                {record.output}
                            </pre>
                        ) : (
                            <div className="text-xs text-muted p-2">{t("scheduledtasks:history.noLogContent")}</div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}

function MetaRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
    return (
        <div className="flex min-w-0 gap-2 items-baseline">
            <dt className="shrink-0 w-20 text-muted">{label}</dt>
            <dd className="min-w-0 flex-1 break-all text-secondary m-0">{children}</dd>
        </div>
    );
}

function CopyableValue({
    value,
    copied,
    onCopy,
}: {
    value: string;
    copied: boolean;
    onCopy: () => void;
}): React.JSX.Element {
    const { t } = useTranslation("scheduledtasks");
    return (
        <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
            <span className="font-mono break-all min-w-0">{value}</span>
            <button
                type="button"
                onClick={onCopy}
                className="shrink-0 px-1.5 py-0.5 text-[10px] rounded border border-border hover:bg-hoverbg cursor-pointer text-muted hover:text-primary"
            >
                {copied ? t("scheduledtasks:history.copied") : t("scheduledtasks:history.copy")}
            </button>
        </span>
    );
}
