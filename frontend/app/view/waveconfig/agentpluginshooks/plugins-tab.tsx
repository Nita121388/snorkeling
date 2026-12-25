// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Sub view 1: Agent 插件. P4 shows the five built-in integrations that exist
 * end-to-end today (hook descriptors + profiles + sessions + GUI chat). The
 * external-plugin group (AgentPluginManifest v1, design §4) is P5 — this tab
 * renders an honest empty state for it, never placeholder cards.
 *
 * The five facet pills state a fact, not an aspiration: all five built-ins
 * carry identity/launch/hook/sessions/chat wiring after P1–P3. CLI version
 * detection is deliberately absent — fabricating probe results here would
 * be worse than showing none.
 */

import { i18n } from "@/i18n/config";
import { BuiltinHookProviders } from "./providers";

const FacetKeys = ["identity", "launch", "hook", "sessions", "chat"] as const;

function facetLabelKey(
    facet: (typeof FacetKeys)[number]
): `waveconfig:agentPluginsHooks.plugins.facet_${(typeof FacetKeys)[number]}` {
    return `waveconfig:agentPluginsHooks.plugins.facet_${facet}`;
}

export function PluginsTab() {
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
            <div
                className="aph-empty-state border border-dashed border-[var(--border-color)]"
                data-testid="aph-external-empty"
            >
                {i18n.t("waveconfig:agentPluginsHooks.plugins.externalEmpty")}
            </div>
        </div>
    );
}
