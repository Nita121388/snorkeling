// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Git/project status bar shown above the chat composer. Shows the project folder
// name (with full path on hover), the current branch (click to view & switch
// branches), and added/removed line counts + file count. Refreshes while the
// agent is running and right after a branch switch.

import { i18n } from "@/i18n/config";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { cn, makeConnRoute } from "@/util/util";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

type GitStat = {
    branch: string;
    added: number;
    removed: number;
    files: number;
};

type GitStatusBarProps = {
    projectPath?: string;
    connection?: string;
    canChangeDirectory?: boolean;
    onChangeDirectory?: () => Promise<void>;
    isRunning?: boolean;
    contextUsagePercent?: number;
    usage?: { input?: number; output?: number; cost?: number; cr?: number; cw?: number };
    className?: string;
};

const formatTokenCount = (value?: number) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
    if (value < 1000) return String(Math.round(value));
    if (value < 10000) return `${(value / 1000).toFixed(1)}k`;
    return `${Math.round(value / 1000)}k`;
};

// B5-A: 紧凑费用标签 —— < $0.01 用 4 位小数（微小计费仍可辨），
// < $1 用 3 位，其余 2 位（对齐 "$0.012" 形态）。
const formatCost = (cost?: number): string | null => {
    if (typeof cost !== "number" || !Number.isFinite(cost) || cost <= 0) return null;
    if (cost < 0.01) return `$${cost.toFixed(4)}`;
    if (cost < 1) return `$${cost.toFixed(3)}`;
    return `$${cost.toFixed(2)}`;
};

const REFRESH_INTERVAL_MS = 5000;

const projectNameOf = (projectPath?: string) => projectPath?.split(/[\\/]/).filter(Boolean).at(-1) || null;

export const GitStatusBar = memo(
    ({
        projectPath,
        connection,
        canChangeDirectory = false,
        onChangeDirectory,
        isRunning,
        contextUsagePercent,
        usage,
        className,
    }: GitStatusBarProps) => {
        const { t } = useTranslation("aisessions");
        // makeConnRoute("") == "conn:local"; the VCS panel uses the same value so local
        // repos reach the wshremote server that implements the VCS commands.
        const route = useMemo(() => makeConnRoute(connection ?? ""), [connection]);
        const [stat, setStat] = useState<GitStat | null>(null);
        const [branches, setBranches] = useState<RemoteVcsBranchListRtnData | null>(null);
        const [branchMenuOpen, setBranchMenuOpen] = useState(false);
        const [branchQuery, setBranchQuery] = useState("");
        const [switching, setSwitching] = useState<string | null>(null);
        const [switchError, setSwitchError] = useState<string | null>(null);
        const projectName = useMemo(() => projectNameOf(projectPath), [projectPath]);
        const menuRef = useRef<HTMLDivElement>(null);

        const fetchStat = useCallback(async () => {
            if (!projectPath) {
                setStat(null);
                return;
            }
            try {
                const result = await RpcApi.RemoteVcsStatCommand(
                    TabRpcClient,
                    { path: projectPath },
                    { route, timeout: 30000 }
                );
                if (result.error) {
                    setStat(null);
                    setSwitchError(i18n.t("aisessions:git.statFailed", { error: result.error }));
                    return;
                }
                setStat({
                    branch: result.branch ?? "",
                    added: result.added,
                    removed: result.removed,
                    files: result.files,
                });
                setSwitchError(null);
            } catch (error) {
                setStat(null);
                setSwitchError(i18n.t("aisessions:git.statFailed", { error: String(error) }));
            }
        }, [projectPath, route]);

        const fetchBranches = useCallback(async () => {
            if (!projectPath) {
                setBranches(null);
                return;
            }
            try {
                const result = await RpcApi.RemoteVcsBranchListCommand(
                    TabRpcClient,
                    {
                        repotype: "git",
                        repopath: projectPath,
                    },
                    { route, timeout: 30000 }
                );
                setBranches(result.error ? null : result);
            } catch {
                setBranches(null);
            }
        }, [TabRpcClient, projectPath, route]);

        const refreshAll = useCallback(async () => {
            await fetchStat();
            await fetchBranches();
        }, [fetchStat, fetchBranches]);

        // Initial fetch. The tab RPC can still be initializing when the composer mounts,
        // so retry once shortly afterward instead of permanently rendering an empty bar.
        useEffect(() => {
            void fetchStat();
            void fetchBranches();
            const retry = window.setTimeout(() => {
                void fetchStat();
                void fetchBranches();
            }, 800);
            return () => window.clearTimeout(retry);
        }, [fetchStat, fetchBranches]);

        // Periodic refresh while agent is running
        useEffect(() => {
            if (!isRunning) return;
            const timer = setInterval(() => {
                void fetchStat();
            }, REFRESH_INTERVAL_MS);
            return () => clearInterval(timer);
        }, [isRunning, fetchStat]);

        // Close the branch menu on outside click / Escape
        useEffect(() => {
            if (!branchMenuOpen) return;
            const onMouseDown = (event: MouseEvent) => {
                if (!menuRef.current?.contains(event.target as Node)) setBranchMenuOpen(false);
            };
            const onKeyDown = (event: KeyboardEvent) => {
                if (event.key === "Escape") {
                    setBranchMenuOpen(false);
                    setBranchQuery("");
                }
            };
            document.addEventListener("mousedown", onMouseDown);
            document.addEventListener("keydown", onKeyDown);
            return () => {
                document.removeEventListener("mousedown", onMouseDown);
                document.removeEventListener("keydown", onKeyDown);
            };
        }, [branchMenuOpen]);

        const switchTo = useCallback(
            async (branch: string) => {
                if (!projectPath || switching) return;
                setSwitching(branch);
                setSwitchError(null);
                try {
                    const result = await RpcApi.RemoteVcsSwitchBranchCommand(
                        TabRpcClient,
                        {
                            repotype: "git",
                            repopath: projectPath,
                            branch,
                        },
                        { route, timeout: 30000 }
                    );
                    if (result.error) {
                        setSwitchError(result.error);
                        return;
                    }
                    setBranchMenuOpen(false);
                    setBranchQuery("");
                    await refreshAll();
                } catch (error) {
                    setSwitchError(String(error));
                } finally {
                    setSwitching(null);
                }
            },
            [TabRpcClient, projectPath, route, switching, refreshAll]
        );

        const needle = branchQuery.trim().toLowerCase();
        const localBranches = (branches?.local ?? []).filter(
            (branch) => !needle || branch.name.toLowerCase().includes(needle)
        );
        const remoteBranches = (branches?.remote ?? []).filter(
            (branch) => !needle || branch.name.toLowerCase().includes(needle)
        );

        return (
            <div
                className={cn(
                    "relative flex min-h-7 items-center gap-2 border-b border-border bg-panel/40 px-3 py-1 text-xs",
                    className
                )}
            >
                <button
                    type="button"
                    disabled={!canChangeDirectory || !onChangeDirectory}
                    className={cn(
                        "flex min-w-0 items-center gap-1 rounded px-1 text-secondary",
                        canChangeDirectory && "cursor-pointer hover:bg-hover hover:text-primary"
                    )}
                    title={canChangeDirectory ? t("aisessions:git.changeDirTitle") : projectPath}
                    onClick={() => void onChangeDirectory?.()}
                >
                    <i className="fa-sharp fa-solid fa-folder text-[10px]" />
                    <span className="max-w-32 truncate font-mono">
                        {projectName ?? t("aisessions:git.selectDir")}
                    </span>
                    {canChangeDirectory && <i className="fa-sharp fa-solid fa-chevron-down text-[9px]" />}
                </button>
                {stat?.branch && (
                    <>
                        <span className="text-border">·</span>
                        <button
                            type="button"
                            className="flex max-w-52 items-center gap-1 rounded px-1.5 py-0.5 text-secondary hover:bg-hover hover:text-primary"
                            title={t("aisessions:git.branchTitle")}
                            onClick={() => setBranchMenuOpen((open) => !open)}
                        >
                            <i className="fa-sharp fa-solid fa-code-branch text-[10px]" />
                            <span className="truncate font-mono">{stat.branch}</span>
                            <i className="fa-sharp fa-solid fa-chevron-down text-[9px]" />
                        </button>
                    </>
                )}
                {stat && (
                    <>
                        <span className="text-border">·</span>
                        <span
                            className="flex items-center gap-1.5 font-mono text-[11px]"
                            title={t("aisessions:git.diffTitle")}
                        >
                            {stat.files > 0 ? (
                                <>
                                    {stat.added > 0 && (
                                        <span className="text-[var(--success-color,#22c55e)]">+{stat.added}</span>
                                    )}
                                    {stat.removed > 0 && (
                                        <span className="text-[var(--error-color,#ef4444)]">−{stat.removed}</span>
                                    )}
                                    <span className="text-secondary">
                                        · {i18n.t("aisessions:git.files", { count: stat.files })}
                                    </span>
                                </>
                            ) : (
                                <span className="text-secondary">{t("aisessions:git.clean")}</span>
                            )}
                        </span>
                    </>
                )}
                {projectPath && !stat && (
                    <span className="truncate text-secondary" title={switchError ?? undefined}>
                        {switchError ?? t("aisessions:git.unavailable")}
                    </span>
                )}
                {(typeof contextUsagePercent === "number" ||
                    usage?.input != null ||
                    usage?.output != null ||
                    (usage?.cost ?? 0) > 0 ||
                    (usage?.cr ?? 0) > 0 ||
                    (usage?.cw ?? 0) > 0) && (
                    <div
                        className="ml-auto flex shrink-0 items-center gap-2 font-mono text-[11px] text-secondary"
                        title={i18n.t("aisessions:git.contextUsage", {
                            percent:
                                typeof contextUsagePercent === "number"
                                    ? `${Math.round(contextUsagePercent)}%`
                                    : t("aisessions:git.unknown"),
                            input: formatTokenCount(usage?.input) ?? "-",
                            output: formatTokenCount(usage?.output) ?? "-",
                        })}
                    >
                        {typeof contextUsagePercent === "number" ? (
                            <span
                                className={cn(
                                    contextUsagePercent >= 85
                                        ? "text-error"
                                        : contextUsagePercent >= 70
                                          ? "text-warning"
                                          : "text-secondary"
                                )}
                            >
                                ◔ {Math.round(contextUsagePercent)}%
                            </span>
                        ) : null}
                        {usage?.input != null || usage?.output != null ? (
                            <span>
                                ↑{formatTokenCount(usage?.input) ?? "-"} ↓{formatTokenCount(usage?.output) ?? "-"}
                            </span>
                        ) : null}
                        {/* B5-A: 会话费用紧凑标签（cost > 0 才出） */}
                        {formatCost(usage?.cost) != null ? (
                            <span
                                className="text-accent"
                                title={i18n.t("aisessions:git.costTitle", { cost: formatCost(usage?.cost) })}
                            >
                                {formatCost(usage?.cost)}
                            </span>
                        ) : null}
                        {/* B5-A: 缓存命中（cache read/write tokens）紧凑标签 */}
                        {(usage?.cr ?? 0) > 0 ? (
                            <span
                                title={i18n.t("aisessions:git.cacheTitle", {
                                    read: formatTokenCount(usage?.cr) ?? "-",
                                    write: formatTokenCount(usage?.cw) ?? "-",
                                })}
                            >
                                <i className="fa-sharp fa-solid fa-bolt mr-0.5 text-[9px] text-accent" />
                                {formatTokenCount(usage?.cr) ?? "-"}
                            </span>
                        ) : null}
                    </div>
                )}
                {branchMenuOpen && (
                    <div
                        ref={menuRef}
                        className="absolute bottom-full left-3 z-30 mb-1 max-h-80 w-72 overflow-auto rounded-lg border border-border bg-modalbg p-1.5 shadow-2xl"
                    >
                        <input
                            autoFocus
                            value={branchQuery}
                            onChange={(event) => setBranchQuery(event.target.value)}
                            placeholder={t("aisessions:git.searchBranches")}
                            className="mb-1 h-7 w-full rounded border border-border bg-transparent px-2 text-xs outline-none focus:border-secondary/50"
                        />
                        {switchError && (
                            <div className="mb-1 rounded border border-error/40 bg-error/10 px-2 py-1.5 text-[11px] whitespace-pre-wrap text-error">
                                {switchError}
                            </div>
                        )}
                        {localBranches.map((branch) => (
                            <button
                                key={branch.name}
                                type="button"
                                disabled={switching !== null || branch.iscurrent}
                                onClick={() => void switchTo(branch.name)}
                                className={cn(
                                    "flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-hover disabled:cursor-default",
                                    branch.iscurrent ? "bg-hover text-accent" : "text-secondary"
                                )}
                            >
                                <i className="fa-sharp fa-solid fa-code-branch text-[10px]" />
                                <span className="min-w-0 flex-1 truncate font-mono">{branch.name}</span>
                                {branch.iscurrent && <i className="fa-sharp fa-solid fa-check text-[10px]" />}
                                {switching === branch.name && (
                                    <i className="fa-sharp fa-solid fa-spinner animate-spin text-[10px]" />
                                )}
                            </button>
                        ))}
                        {remoteBranches.length > 0 && (
                            <div className="px-2 pb-1 pt-2 text-[10px] text-secondary">
                                {t("aisessions:git.remoteBranches")}
                            </div>
                        )}
                        {remoteBranches.map((branch) => (
                            <button
                                key={branch.name}
                                type="button"
                                disabled={switching !== null || branch.name.startsWith(`${stat?.branch}/`)}
                                onClick={() => void switchTo(branch.name)}
                                className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-secondary hover:bg-hover disabled:cursor-default"
                            >
                                <i className="fa-sharp fa-solid fa-code-branch text-[10px]" />
                                <span className="min-w-0 flex-1 truncate font-mono">{branch.name}</span>
                                {switching === branch.name && (
                                    <i className="fa-sharp fa-solid fa-spinner animate-spin text-[10px]" />
                                )}
                            </button>
                        ))}
                        {localBranches.length === 0 && remoteBranches.length === 0 && (
                            <div className="px-2 py-3 text-center text-xs text-secondary">
                                {t("aisessions:git.noBranches")}
                            </div>
                        )}
                    </div>
                )}
            </div>
        );
    }
);

GitStatusBar.displayName = "GitStatusBar";
