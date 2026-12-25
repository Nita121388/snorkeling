// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Sub view 1: Agent 插件. Two groups with different data sources:
 *
 *  - Built-in group: stays STATIC (P4's five compiled-in integrations). The
 *    backend catalog mirrors them, but the static cards carry the i18n'd
 *    descriptions and facet pills that describe what actually ships.
 *  - External group (P5): AgentPluginListCommand rows from
 *    <WaveConfigDir>/plugins/agents/ — every row is listed here regardless of
 *    trust state (untrusted / trust_stale externals are settings-only and
 *    must stay visible for review), with trust badges, the chat-facet
 *    availability, the pinned manifest SHA-256 and the「审查并信任」action
 *    (AgentPluginTrustCommand, Confirm path — the digest proves the exact
 *    bytes that were reviewed).
 *
 * CLI version detection stays absent on the built-in group (fabricating probe
 * results would be worse than showing none); external rows show the chat
 * facet's server-side CLI availability only.
 */

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { i18n } from "@/i18n/config";
import { cn, fireAndForget } from "@/util/util";
import { memo, useCallback, useEffect, useState } from "react";
import { fetchAgentPluginCatalog } from "@/app/workspace/agent-launch";
import { BuiltinHookProviders } from "./providers";

const FacetKeys = ["identity", "launch", "hook", "sessions", "chat"] as const;

function facetLabelKey(
    facet: (typeof FacetKeys)[number]
): `waveconfig:agentPluginsHooks.plugins.facet_${(typeof FacetKeys)[number]}` {
    return `waveconfig:agentPluginsHooks.plugins.facet_${facet}`;
}

type ExternalTrustState = "trusted" | "trust_stale" | "untrusted";
type ChatFacetState = "available" | "unavailable" | "absent";

type TrustBadgeKey = `waveconfig:agentPluginsHooks.plugins.trust${"Trusted" | "Stale" | "Untrusted"}`;
type ChatFacetKey = `waveconfig:agentPluginsHooks.plugins.chat${"Available" | "Unavailable" | "Absent"}`;

/** 目录里的信任态归一到三档（未知值按未信任展示）。 */
function normalizeTrustState(trustState: string): ExternalTrustState {
    if (trustState === "trusted" || trustState === "trust_stale") return trustState;
    return "untrusted";
}

function trustBadgeKey(state: ExternalTrustState): TrustBadgeKey {
    if (state === "trusted") return "waveconfig:agentPluginsHooks.plugins.trustTrusted";
    if (state === "trust_stale") return "waveconfig:agentPluginsHooks.plugins.trustStale";
    return "waveconfig:agentPluginsHooks.plugins.trustUntrusted";
}

function trustBadgeClass(state: ExternalTrustState): string {
    if (state === "trusted") return "text-[var(--success-text-color)]";
    if (state === "trust_stale") return "text-[var(--warning-text-color)]";
    return "text-[var(--secondary-text-color)]";
}

/** Chat facet availability for one external row (design §4.3: chat facet = GUI 对话). */
function chatFacetOf(plugin: AgentPluginInfo): ChatFacetState {
    if (plugin.chat == null) return "absent";
    return plugin.chat.cliAvailable !== false ? "available" : "unavailable";
}

function chatFacetKey(state: ChatFacetState): ChatFacetKey {
    if (state === "available") return "waveconfig:agentPluginsHooks.plugins.chatAvailable";
    if (state === "unavailable") return "waveconfig:agentPluginsHooks.plugins.chatUnavailable";
    return "waveconfig:agentPluginsHooks.plugins.chatAbsent";
}

function chatFacetClass(state: ChatFacetState): string {
    if (state === "available") return "text-[var(--success-text-color)]";
    if (state === "unavailable") return "text-[var(--warning-text-color)]";
    return "text-[var(--secondary-text-color)]";
}

export const PluginsTab = memo(function PluginsTab() {
    const [externalRows, setExternalRows] = useState<AgentPluginInfo[] | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [busyPluginId, setBusyPluginId] = useState("");

    const load = useCallback(() => {
        setLoading(true);
        setError("");
        fireAndForget(async () => {
            try {
                // fetchAgentPluginCatalog 也刷新启动器共享快照（agent-launch.ts），
                // 设置页看到的目录与启动器永不脱节。
                const plugins = await fetchAgentPluginCatalog();
                setExternalRows(plugins.filter((plugin) => plugin.origin !== "builtin"));
            } catch (err) {
                setExternalRows([]);
                setError(err instanceof Error ? err.message : String(err));
            } finally {
                setLoading(false);
            }
        });
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const trustPlugin = useCallback((plugin: AgentPluginInfo) => {
        setBusyPluginId(plugin.id);
        setError("");
        setNotice("");
        fireAndForget(async () => {
            try {
                // Confirm 路径（CLI 的 --yes）：digest 锁定当前盘上 manifest 字节，
                // 期间文件被改即 E_USAGE，绝不盲信未审内容。
                await RpcApi.AgentPluginTrustCommand(TabRpcClient, {
                    pluginId: plugin.id,
                    confirm: true,
                    digest: plugin.manifestSha256,
                });
                setNotice(i18n.t("waveconfig:agentPluginsHooks.plugins.trustDone", { plugin: plugin.label || plugin.id }));
                load();
            } catch (err) {
                setError(
                    i18n.t("waveconfig:agentPluginsHooks.plugins.trustFailed", {
                        error: err instanceof Error ? err.message : String(err),
                    })
                );
            } finally {
                setBusyPluginId("");
            }
        });
    }, [load]);

    return (
        <div className="flex flex-col gap-5">
            <div className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] font-medium">
                    {i18n.t("waveconfig:agentPluginsHooks.plugins.builtInGroup", {
                        count: BuiltinHookProviders.length,
                    })}
                </span>
            </div>
            <div className="grid grid-cols-1 gap-2">
                {BuiltinHookProviders.map((provider) => (
                    <div
                        key={provider.id}
                        className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-color)] px-4 py-3"
                        data-plugin-card={provider.id}
                    >
                        <span className="text-lg" aria-hidden>
                            {provider.emoji}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <div className="flex items-center gap-2">
                                <span className="text-[13px] font-medium">{i18n.t(provider.labelKey)}</span>
                                <span className="aph-facet-pill">
                                    {i18n.t("waveconfig:agentPluginsHooks.plugins.builtInBadge")}
                                </span>
                            </div>
                            <span className="text-[11px] text-[var(--secondary-text-color)]">
                                {i18n.t(provider.descKey)}
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                            {FacetKeys.map((facet) => (
                                <span key={facet} className="aph-facet-pill aph-facet-on">
                                    {i18n.t(facetLabelKey(facet))}
                                </span>
                            ))}
                        </div>
                    </div>
                ))}
            </div>

            <div className="mt-2 flex items-baseline justify-between gap-3">
                <span className="text-[13px] font-medium">
                    {i18n.t("waveconfig:agentPluginsHooks.plugins.externalGroup")}
                </span>
                <span className="font-mono text-[10px] text-[var(--secondary-text-color)]">
                    {i18n.t("waveconfig:agentPluginsHooks.plugins.externalDir")}
                </span>
            </div>

            {error !== "" && (
                <div
                    className="flex items-center gap-3 border border-[var(--error-color)] px-3 py-2 text-[12px] text-[var(--error-text-color)]"
                    data-testid="aph-external-error"
                >
                    <span className="min-w-0 flex-1 break-words">{error}</span>
                    <button
                        type="button"
                        className="cursor-pointer rounded border border-[var(--border-color)] px-2 py-1 text-[11px]"
                        onClick={load}
                        data-testid="aph-external-retry"
                    >
                        {i18n.t("waveconfig:agentPluginsHooks.plugins.retry")}
                    </button>
                </div>
            )}
            {notice !== "" && (
                <div className="text-[12px] text-[var(--success-text-color)]" data-testid="aph-external-notice">
                    {notice}
                </div>
            )}

            {loading && externalRows == null ? (
                <div className="aph-empty-state border border-dashed border-[var(--border-color)]">
                    {i18n.t("waveconfig:agentPluginsHooks.plugins.loading")}
                </div>
            ) : externalRows == null || externalRows.length === 0 ? (
                <div
                    className="aph-empty-state border border-dashed border-[var(--border-color)]"
                    data-testid="aph-external-empty"
                >
                    {i18n.t("waveconfig:agentPluginsHooks.plugins.externalEmpty")}
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-2">
                    {externalRows.map((plugin) => {
                        const quarantined = plugin.parseError != null && plugin.parseError !== "";
                        const chatFacet = chatFacetOf(plugin);
                        const trustState = normalizeTrustState(plugin.trustState);
                        const canTrust = !quarantined && (trustState === "untrusted" || trustState === "trust_stale");
                        return (
                            <div
                                key={plugin.id}
                                className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-color)] px-4 py-3"
                                data-plugin-external={plugin.id}
                                data-trust-state={trustState}
                            >
                                <span className="text-lg" aria-hidden>
                                    {plugin.emoji || "🧩"}
                                </span>
                                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-[13px] font-medium">{plugin.label || plugin.id}</span>
                                        <span className="aph-facet-pill">
                                            {i18n.t("waveconfig:agentPluginsHooks.plugins.externalBadge")}
                                        </span>
                                        {plugin.version ? (
                                            <span className="text-[10px] text-[var(--secondary-text-color)]">
                                                v{plugin.version}
                                            </span>
                                        ) : null}
                                    </div>
                                    <span
                                        className="truncate font-mono text-[10px] text-[var(--secondary-text-color)]"
                                        title={plugin.manifestSha256 ?? ""}
                                    >
                                        {i18n.t("waveconfig:agentPluginsHooks.plugins.digestLabel")}:{" "}
                                        {plugin.manifestSha256 ?? "—"}
                                    </span>
                                    {quarantined && (
                                        <span className="text-[11px] text-[var(--error-text-color)]">
                                            {i18n.t("waveconfig:agentPluginsHooks.plugins.quarantineBadge")}:{" "}
                                            {plugin.parseError}
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className={cn("aph-facet-pill", trustBadgeClass(trustState))}>
                                        {i18n.t(trustBadgeKey(trustState))}
                                    </span>
                                    <span className={cn("aph-facet-pill", chatFacetClass(chatFacet))} data-chat-facet={chatFacet}>
                                        {i18n.t(chatFacetKey(chatFacet))}
                                    </span>
                                    {canTrust && (
                                        <button
                                            type="button"
                                            className="cursor-pointer rounded bg-[var(--action-bg-color)] px-2 py-1 text-[11px] text-[var(--action-text-color)] disabled:opacity-50"
                                            onClick={() => trustPlugin(plugin)}
                                            disabled={busyPluginId === plugin.id}
                                            data-plugin-trust={plugin.id}
                                        >
                                            {trustState === "trust_stale"
                                                ? i18n.t("waveconfig:agentPluginsHooks.plugins.reReviewAndTrust")
                                                : i18n.t("waveconfig:agentPluginsHooks.plugins.reviewAndTrust")}
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
});
