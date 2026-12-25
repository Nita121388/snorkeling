// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Sub view 2: 托管 Hook 足迹. Answers "what did Snorkeling change on this
 * machine, and how do I get it back" with three honest operations:
 *
 *  - 「预览变更」 HookDiffCommand: a read-only in-memory unified diff of what
 *    an install (or uninstall) would write. Nothing touches disk.
 *  - 「安装 / 升级」 HookInstallCommand: behind a confirm step — the handler
 *    itself additionally requires Confirm=true (CLI --yes).
 *  - 「干净卸载」 HookUninstallCommand: behind a confirm step with the
 *    --restore-backup option (byte-restore host configs from the backup
 *    snapshot instead of a precise marker strip).
 *
 * Version / backup columns come straight from HookFootprintCommand; the tab
 * never re-derives health on its own (design §3.2: settings and `wsh hook
 * status` must never disagree).
 */

import { Modal } from "@/app/modals/modal";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { i18n } from "@/i18n/config";
import { cn, fireAndForget } from "@/util/util";
import { memo, useCallback, useEffect, useState } from "react";
import { BuiltinHookProviders } from "./providers";

type DiffAction = "install" | "uninstall";

type ProviderRow = {
    provider: string;
    label: string;
    emoji: string;
    installed: boolean;
    current: boolean;
    installedVersion: number;
    requiredVersion: number;
    files: string[];
    hasBackup: boolean;
    backupPath: string;
};

type DiffState = {
    provider: string;
    label: string;
    action: DiffAction;
    lines: string[];
    changed: boolean;
};

type ConfirmState =
    | { kind: "install"; provider: string; label: string }
    | { kind: "uninstall"; provider: string; label: string; restoreBackup: boolean };

export const HooksFootprintTab = memo(function HooksFootprintTab() {
    const [rows, setRows] = useState<ProviderRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [busyProvider, setBusyProvider] = useState("");
    const [diff, setDiff] = useState<DiffState | null>(null);
    const [diffLoading, setDiffLoading] = useState(false);
    const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

    const refresh = useCallback(() => {
        setLoading(true);
        setError("");
        fireAndForget(async () => {
            try {
                const result = await RpcApi.HookFootprintCommand(TabRpcClient, {});
                const byId = new Map((result?.providers ?? []).map((p) => [p.provider, p]));
                setRows(
                    BuiltinHookProviders.map((meta) => {
                        const p = byId.get(meta.id);
                        return {
                            provider: meta.id,
                            label: i18n.t(meta.labelKey),
                            emoji: meta.emoji,
                            installed: p?.installed ?? false,
                            current: p?.current ?? false,
                            installedVersion: p?.installedVersion ?? 0,
                            requiredVersion: p?.requiredVersion ?? 0,
                            files: (p?.files ?? []).map((f) => f.path),
                            hasBackup: (p?.files ?? []).some((f) => !!f.backupPath),
                            backupPath: (p?.files ?? []).find((f) => !!f.backupPath)?.backupPath ?? "",
                        };
                    })
                );
            } catch (err) {
                setRows([]);
                setError(err instanceof Error ? err.message : String(err));
            } finally {
                setLoading(false);
            }
        });
    }, []);

    useEffect(() => {
        refresh();
    }, [refresh]);

    const previewDiff = useCallback((row: ProviderRow, action: DiffAction) => {
        setDiffLoading(true);
        setDiff(null);
        fireAndForget(async () => {
            try {
                const results = await RpcApi.HookDiffCommand(TabRpcClient, { provider: row.provider, action });
                const lines: string[] = [];
                let changed = false;
                for (const result of results ?? []) {
                    for (const file of result.files ?? []) {
                        if (file.unifiedDiff && file.unifiedDiff !== "") {
                            lines.push(`@@ ${file.path} @@`);
                            lines.push(...file.unifiedDiff.split("\n"));
                            changed = true;
                        }
                    }
                }
                setDiff({ provider: row.provider, label: row.label, action, lines, changed });
            } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
            } finally {
                setDiffLoading(false);
            }
        });
    }, []);

    const runInstall = useCallback(
        (provider: string) => {
            setBusyProvider(provider);
            setError("");
            setNotice("");
            fireAndForget(async () => {
                try {
                    await RpcApi.HookInstallCommand(TabRpcClient, { provider, confirm: true });
                    setNotice(i18n.t("waveconfig:agentPluginsHooks.hooks.installDone", { provider }));
                    refresh();
                } catch (err) {
                    setError(err instanceof Error ? err.message : String(err));
                } finally {
                    setBusyProvider("");
                }
            });
        },
        [refresh]
    );

    const runUninstall = useCallback(
        (provider: string, restoreBackup: boolean) => {
            setBusyProvider(provider);
            setError("");
            setNotice("");
            fireAndForget(async () => {
                try {
                    await RpcApi.HookUninstallCommand(TabRpcClient, { provider, restoreBackup, confirm: true });
                    setNotice(
                        i18n.t("waveconfig:agentPluginsHooks.hooks.uninstallDone", {
                            provider,
                            mode: restoreBackup
                                ? i18n.t("waveconfig:agentPluginsHooks.hooks.uninstallModeRestore")
                                : i18n.t("waveconfig:agentPluginsHooks.hooks.uninstallModeStrip"),
                        })
                    );
                    refresh();
                } catch (err) {
                    setError(err instanceof Error ? err.message : String(err));
                } finally {
                    setBusyProvider("");
                }
            });
        },
        [refresh]
    );

    if (loading && rows.length === 0) {
        return <div className="aph-empty-state">{i18n.t("waveconfig:agentPluginsHooks.hooks.loading")}</div>;
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="text-[12px] leading-5 text-[var(--secondary-text-color)]">
                {i18n.t("waveconfig:agentPluginsHooks.hooks.intro")}
            </div>
            {error !== "" && (
                <div
                    className="border border-[var(--error-color)] px-3 py-2 text-[12px] text-[var(--error-text-color)]"
                    data-testid="aph-hooks-error"
                >
                    {error}
                </div>
            )}
            {notice !== "" && (
                <div className="text-[12px] text-[var(--success-text-color)]" data-testid="aph-hooks-notice">
                    {notice}
                </div>
            )}

            <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-[12px]" data-testid="aph-hooks-table">
                    <thead>
                        <tr className="border-b border-[var(--border-color)] text-left text-[10px] uppercase text-[var(--secondary-text-color)]">
                            <th className="py-2 pr-3 font-medium">
                                {i18n.t("waveconfig:agentPluginsHooks.hooks.colAgent")}
                            </th>
                            <th className="py-2 pr-3 font-medium">
                                {i18n.t("waveconfig:agentPluginsHooks.hooks.colFiles")}
                            </th>
                            <th className="py-2 pr-3 font-medium">
                                {i18n.t("waveconfig:agentPluginsHooks.hooks.colVersion")}
                            </th>
                            <th className="py-2 pr-3 text-right font-medium">
                                {i18n.t("waveconfig:agentPluginsHooks.hooks.colActions")}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row) => (
                            <tr
                                key={row.provider}
                                className="border-b border-[var(--border-color)]/60 align-top"
                                data-hook-row={row.provider}
                            >
                                <td className="py-3 pr-3">
                                    <div className="flex items-center gap-2 font-medium">
                                        <span aria-hidden>{row.emoji}</span>
                                        {row.label}
                                    </div>
                                </td>
                                <td className="py-3 pr-3">
                                    <div className="flex max-w-[320px] flex-col gap-0.5">
                                        {row.files.length === 0 ? (
                                            <span className="text-[var(--secondary-text-color)]">—</span>
                                        ) : (
                                            row.files.map((file) => (
                                                <span
                                                    key={file}
                                                    className="truncate font-mono text-[10px] text-[var(--secondary-text-color)]"
                                                    title={file}
                                                >
                                                    {file}
                                                </span>
                                            ))
                                        )}
                                    </div>
                                </td>
                                <td className="py-3 pr-3">
                                    <div className="flex flex-col gap-0.5">
                                        {!row.installed ? (
                                            <span className="text-[var(--secondary-text-color)]">
                                                {i18n.t("waveconfig:agentPluginsHooks.hooks.notInstalled")}
                                            </span>
                                        ) : row.current ? (
                                            <span
                                                className="text-[var(--success-text-color)]"
                                                data-hook-status="current"
                                            >
                                                {i18n.t("waveconfig:agentPluginsHooks.hooks.versionCurrent", {
                                                    version: row.installedVersion,
                                                })}
                                            </span>
                                        ) : (
                                            <span
                                                className="text-[var(--warning-text-color)]"
                                                data-hook-status="upgrade"
                                            >
                                                {i18n.t("waveconfig:agentPluginsHooks.hooks.versionUpgrade", {
                                                    current: row.installedVersion,
                                                    required: row.requiredVersion,
                                                })}
                                            </span>
                                        )}
                                        <span className="text-[10px] text-[var(--secondary-text-color)]">
                                            {row.hasBackup
                                                ? i18n.t("waveconfig:agentPluginsHooks.hooks.backupYes")
                                                : i18n.t("waveconfig:agentPluginsHooks.hooks.backupNo")}
                                        </span>
                                    </div>
                                </td>
                                <td className="py-3 text-right">
                                    <div className="flex items-center justify-end gap-1.5">
                                        <button
                                            type="button"
                                            className="cursor-pointer rounded border border-[var(--border-color)] px-2 py-1 text-[11px] hover:bg-[var(--hover-bg-color)] disabled:opacity-50"
                                            onClick={() => previewDiff(row, "install")}
                                            disabled={busyProvider === row.provider}
                                            data-hook-diff={row.provider}
                                        >
                                            {i18n.t("waveconfig:agentPluginsHooks.hooks.previewDiff")}
                                        </button>
                                        <button
                                            type="button"
                                            className="cursor-pointer rounded bg-[var(--action-bg-color)] px-2 py-1 text-[11px] text-[var(--action-text-color)] disabled:opacity-50"
                                            onClick={() =>
                                                setConfirmState({
                                                    kind: "install",
                                                    provider: row.provider,
                                                    label: row.label,
                                                })
                                            }
                                            disabled={busyProvider === row.provider}
                                            data-hook-install={row.provider}
                                        >
                                            {row.installed
                                                ? i18n.t("waveconfig:agentPluginsHooks.hooks.upgrade")
                                                : i18n.t("waveconfig:agentPluginsHooks.hooks.install")}
                                        </button>
                                        {row.installed && (
                                            <button
                                                type="button"
                                                className="cursor-pointer rounded border border-[var(--error-color)] px-2 py-1 text-[11px] text-[var(--error-text-color)] disabled:opacity-50"
                                                onClick={() =>
                                                    setConfirmState({
                                                        kind: "uninstall",
                                                        provider: row.provider,
                                                        label: row.label,
                                                        restoreBackup: false,
                                                    })
                                                }
                                                disabled={busyProvider === row.provider}
                                                data-hook-uninstall={row.provider}
                                            >
                                                {i18n.t("waveconfig:agentPluginsHooks.hooks.uninstall")}
                                            </button>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {(diffLoading || diff != null) && (
                <Modal
                    className="w-[min(720px,calc(100vw-32px))]"
                    onClose={() => setDiff(null)}
                    title={i18n.t("waveconfig:agentPluginsHooks.hooks.diffTitle", { provider: diff?.label ?? "" })}
                    headerExtra={
                        <span className="text-[10px] text-[var(--secondary-text-color)]">
                            {diff?.action === "uninstall"
                                ? i18n.t("waveconfig:agentPluginsHooks.hooks.diffModeUninstall")
                                : i18n.t("waveconfig:agentPluginsHooks.hooks.diffModeInstall")}
                        </span>
                    }
                >
                    {diffLoading ? (
                        <div className="aph-empty-state">
                            {i18n.t("waveconfig:agentPluginsHooks.hooks.diffLoading")}
                        </div>
                    ) : diff == null ? null : !diff.changed ? (
                        <div className="aph-empty-state" data-testid="aph-diff-empty">
                            {i18n.t("waveconfig:agentPluginsHooks.hooks.diffEmpty")}
                        </div>
                    ) : (
                        <div className="aph-diff-lines" data-testid="aph-diff-panel">
                            {diff.lines.map((line, idx) => (
                                <div
                                    key={idx}
                                    className={cn(
                                        "aph-diff-line",
                                        line.startsWith("+") && "aph-diff-add",
                                        line.startsWith("-") && "aph-diff-del",
                                        line.startsWith("@@") && "aph-diff-hunk"
                                    )}
                                    data-testid="aph-diff-line"
                                >
                                    {line}
                                </div>
                            ))}
                        </div>
                    )}
                </Modal>
            )}

            {confirmState != null && (
                <Modal
                    className="w-[min(480px,calc(100vw-32px))]"
                    onClose={() => setConfirmState(null)}
                    title={
                        confirmState == null
                            ? ""
                            : confirmState.kind === "install"
                              ? i18n.t("waveconfig:agentPluginsHooks.hooks.installConfirmTitle", {
                                    provider: confirmState.label,
                                })
                              : i18n.t("waveconfig:agentPluginsHooks.hooks.uninstallConfirmTitle", {
                                    provider: confirmState.label,
                                })
                    }
                    footer={
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                className="cursor-pointer rounded border border-[var(--border-color)] px-3 py-1.5 text-[12px]"
                                onClick={() => setConfirmState(null)}
                            >
                                {i18n.t("waveconfig:agentPluginsHooks.hooks.confirmCancel")}
                            </button>
                            <button
                                type="button"
                                className={cn(
                                    "cursor-pointer rounded px-3 py-1.5 text-[12px] text-white",
                                    confirmState?.kind === "uninstall"
                                        ? "bg-[var(--error-color)]"
                                        : "bg-[var(--action-bg-color)] text-[var(--action-text-color)]"
                                )}
                                onClick={() => {
                                    if (confirmState == null) return;
                                    if (confirmState.kind === "install") {
                                        runInstall(confirmState.provider);
                                    } else {
                                        runUninstall(confirmState.provider, confirmState.restoreBackup);
                                    }
                                    setConfirmState(null);
                                }}
                                data-testid="aph-confirm-go"
                            >
                                {confirmState?.kind === "uninstall"
                                    ? i18n.t("waveconfig:agentPluginsHooks.hooks.uninstallConfirmGo")
                                    : i18n.t("waveconfig:agentPluginsHooks.hooks.installConfirmGo")}
                            </button>
                        </div>
                    }
                >
                    {confirmState == null ? null : (
                        <div className="flex flex-col gap-3 text-[12px]">
                            <div>
                                {confirmState.kind === "install"
                                    ? i18n.t("waveconfig:agentPluginsHooks.hooks.installConfirmBody")
                                    : i18n.t("waveconfig:agentPluginsHooks.hooks.uninstallConfirmBody")}
                            </div>
                            {confirmState.kind === "uninstall" && (
                                <label className="flex cursor-pointer items-center gap-2 text-[12px]">
                                    <input
                                        type="checkbox"
                                        checked={confirmState.restoreBackup}
                                        onChange={(event) =>
                                            setConfirmState({ ...confirmState, restoreBackup: event.target.checked })
                                        }
                                        data-testid="aph-confirm-restore"
                                    />
                                    {i18n.t("waveconfig:agentPluginsHooks.hooks.restoreBackupLabel")}
                                </label>
                            )}
                        </div>
                    )}
                </Modal>
            )}
        </div>
    );
});
