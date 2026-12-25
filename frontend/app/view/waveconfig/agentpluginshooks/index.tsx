// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * 🔌 插件与 Hook 中心 — the settings' full Plugins & Hooks page
 * (design/plans/agent-plugins-hooks-multichat-2026-12-21.md §3.2).
 *
 * Structure: one health strip on top (plugin enablement, hook freshness,
 * last-hour trigger volume — all from HookFootprint + HookEvents, no full
 * doctor), then four sub views routed by local tab state:
 *   1. Agent 插件 (built-in registry; external plugins land in P5),
 *   2. 托管 Hook 足迹 (footprint table + read-only diff + guarded install/uninstall),
 *   3. 实时探针与日志 (real HookPing probes + the bounded event ring),
 *   4. 工作流钩子 (declarative automation rules, dry-run, save).
 *
 * The page deliberately does NOT duplicate wsh agent doctor: it surfaces the
 * three numbers the doctor would compute from the same RPC payloads, and
 * every deeper action lives behind its explicit sub view.
 */

import { atoms } from "@/app/store/global-atoms";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { WaveConfigViewModel } from "@/app/view/waveconfig/waveconfig-model";
import { i18n } from "@/i18n/config";
import { fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { memo, useCallback, useEffect, useState } from "react";
import "./agentpluginshooks.scss";
import { HooksFootprintTab } from "./hooks-footprint-tab";
import { InspectorTab } from "./inspector-tab";
import { PluginsTab } from "./plugins-tab";
import { BuiltinHookProviders, countEnabledBuiltinProviders } from "./providers";
import { WorkflowHooksTab } from "./workflow-hooks-tab";

export type AgentPluginsHooksSubTab = "plugins" | "hooks" | "inspector" | "workflow";

const SubTabOrder: AgentPluginsHooksSubTab[] = ["plugins", "hooks", "inspector", "workflow"];

function subTabKey(tab: AgentPluginsHooksSubTab): `waveconfig:agentPluginsHooks.tabs.${AgentPluginsHooksSubTab}` {
    return `waveconfig:agentPluginsHooks.tabs.${tab}`;
}

type HealthState = {
    healthyHooks: number;
    totalHooks: number;
    pendingUpgrades: number;
    lastHourTriggers: number;
    lastHourErrors: number;
};

const EmptyHealth: HealthState = {
    healthyHooks: 0,
    totalHooks: BuiltinHookProviders.length,
    pendingUpgrades: 0,
    lastHourTriggers: 0,
    lastHourErrors: 0,
};

export const AgentPluginsHooksContent = memo(function AgentPluginsHooksContent({
    model,
}: {
    model: WaveConfigViewModel | null;
}) {
    void model; // settings flows through atoms, not the view model
    const settings = useAtomValue(atoms.settingsAtom);
    const [subTab, setSubTab] = useState<AgentPluginsHooksSubTab>("plugins");
    const [health, setHealth] = useState<HealthState>(EmptyHealth);
    const [healthError, setHealthError] = useState("");
    const [healthLoading, setHealthLoading] = useState(true);

    const refreshHealth = useCallback(() => {
        setHealthLoading(true);
        setHealthError("");
        fireAndForget(async () => {
            try {
                const [footprint, events] = await Promise.all([
                    RpcApi.HookFootprintCommand(TabRpcClient, {}),
                    RpcApi.HookEventsCommand(TabRpcClient, { limit: 200 }),
                ]);
                const supported = (footprint?.providers ?? []).filter((p) => p.supported);
                const healthy = supported.filter((p) => p.installed && p.current).length;
                const pending = supported.filter((p) => p.installed && !p.current).length;
                const oneHourAgo = Date.now() - 60 * 60 * 1000;
                const recent = (events?.events ?? []).filter((evt) => (evt.at ?? 0) >= oneHourAgo);
                const errors = recent.filter((evt) => !!evt.error || evt.exitCode !== 0).length;
                setHealth({
                    healthyHooks: healthy,
                    totalHooks: supported.length,
                    pendingUpgrades: pending,
                    lastHourTriggers: recent.length,
                    lastHourErrors: errors,
                });
            } catch (err) {
                setHealthError(err instanceof Error ? err.message : String(err));
            } finally {
                setHealthLoading(false);
            }
        });
    }, []);

    useEffect(() => {
        refreshHealth();
    }, [refreshHealth]);

    const enabledPlugins = countEnabledBuiltinProviders(settings);

    return (
        <div className="h-full overflow-auto p-6" data-agent-plugins-hooks="">
            <div className="mx-auto flex h-full max-w-[980px] flex-col gap-4">
                <div className="aph-health-strip" data-testid="aph-health-strip">
                    <div className="aph-health-metric">
                        <span className="aph-metric-val aph-val-ok">
                            {enabledPlugins}/{BuiltinHookProviders.length}
                        </span>
                        <span className="aph-metric-lbl">
                            {i18n.t("waveconfig:agentPluginsHooks.health.pluginsEnabled")}
                        </span>
                    </div>
                    <div className="aph-health-metric">
                        <span
                            className={`aph-metric-val ${health.pendingUpgrades > 0 ? "aph-val-warn" : "aph-val-ok"}`}
                            data-testid="aph-health-hooks"
                        >
                            {health.healthyHooks}/{health.totalHooks}
                        </span>
                        <span className="aph-metric-lbl">
                            {health.pendingUpgrades > 0
                                ? i18n.t("waveconfig:agentPluginsHooks.health.hookPending", {
                                      count: health.pendingUpgrades,
                                  })
                                : i18n.t("waveconfig:agentPluginsHooks.health.hookHealth")}
                        </span>
                    </div>
                    <div className="aph-health-metric">
                        <span
                            className={`aph-metric-val ${health.lastHourErrors > 0 ? "aph-val-err" : "aph-val-ok"}`}
                            data-testid="aph-health-triggers"
                        >
                            {i18n.t("waveconfig:agentPluginsHooks.health.triggerValue", {
                                count: health.lastHourTriggers,
                                errors: health.lastHourErrors,
                            })}
                        </span>
                        <span className="aph-metric-lbl">{i18n.t("waveconfig:agentPluginsHooks.health.triggers")}</span>
                    </div>
                    <div className="ml-auto flex items-center gap-3 text-[11px] text-[var(--secondary-text-color)]">
                        {healthError !== "" && (
                            <span className="text-[var(--error-text-color)]" data-testid="aph-health-error">
                                {i18n.t("waveconfig:agentPluginsHooks.health.loadFailed")}
                            </span>
                        )}
                        <button
                            type="button"
                            className="cursor-pointer rounded border border-[var(--border-color)] px-2 py-1 text-[11px] hover:bg-[var(--hover-bg-color)]"
                            onClick={refreshHealth}
                            disabled={healthLoading}
                            data-testid="aph-health-refresh"
                        >
                            {healthLoading
                                ? i18n.t("waveconfig:agentPluginsHooks.health.refreshing")
                                : i18n.t("waveconfig:agentPluginsHooks.health.refresh")}
                        </button>
                    </div>
                </div>

                <div
                    className="aph-subtabs"
                    role="tablist"
                    aria-label={i18n.t("waveconfig:agentPluginsHooks.tabsAria")}
                >
                    {SubTabOrder.map((tab) => (
                        <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={subTab === tab}
                            className={`aph-subtab ${subTab === tab ? "aph-subtab-active" : ""}`}
                            data-subtab={tab}
                            onClick={() => setSubTab(tab)}
                        >
                            {i18n.t(subTabKey(tab))}
                        </button>
                    ))}
                </div>

                <div className="min-h-0 flex-1 overflow-auto pb-6" data-testid={`aph-subpanel-${subTab}`}>
                    {subTab === "plugins" && <PluginsTab />}
                    {subTab === "hooks" && <HooksFootprintTab />}
                    {subTab === "inspector" && <InspectorTab />}
                    {subTab === "workflow" && <WorkflowHooksTab />}
                </div>
            </div>
        </div>
    );
});
