// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Shared provider metadata for the Plugins & Hooks center (design §3.2).
//
// P4 scope: the plugin registry surface is the five built-in integrations
// that already exist end-to-end in the codebase (pkg/agenthook descriptors,
// agent profiles, aisessions providers, GUI chat adapters). External plugin
// discovery (AgentPluginManifest v1) is Pack P5 — the tab shows an honest
// empty state for that group instead of placeholder cards.
//
// All display strings are i18n keys; brand emojis are data, not copy.

export type BuiltinProviderId = "antigravity" | "codex" | "pi" | "claude" | "opencode";

/** i18n keys for provider labels/descriptions, narrow enough for typed t(). */
export type BuiltinProviderLabelKey = `waveconfig:agentPluginsHooks.providers.${BuiltinProviderId}`;
export type BuiltinProviderDescKey = `waveconfig:agentPluginsHooks.providers.${BuiltinProviderId}Desc`;

export type BuiltinHookProvider = {
    /** Matches pkg/agenthook provider ids and agent profile names. */
    id: BuiltinProviderId;
    emoji: string;
    labelKey: BuiltinProviderLabelKey;
    descKey: BuiltinProviderDescKey;
};

export const BuiltinHookProviders: readonly BuiltinHookProvider[] = [
    {
        id: "antigravity",
        emoji: "🌌",
        labelKey: "waveconfig:agentPluginsHooks.providers.antigravity",
        descKey: "waveconfig:agentPluginsHooks.providers.antigravityDesc",
    },
    {
        id: "codex",
        emoji: "🌀",
        labelKey: "waveconfig:agentPluginsHooks.providers.codex",
        descKey: "waveconfig:agentPluginsHooks.providers.codexDesc",
    },
    {
        id: "pi",
        emoji: "🥧",
        labelKey: "waveconfig:agentPluginsHooks.providers.pi",
        descKey: "waveconfig:agentPluginsHooks.providers.piDesc",
    },
    {
        id: "claude",
        emoji: "✴️",
        labelKey: "waveconfig:agentPluginsHooks.providers.claude",
        descKey: "waveconfig:agentPluginsHooks.providers.claudeDesc",
    },
    {
        id: "opencode",
        emoji: "🔓",
        labelKey: "waveconfig:agentPluginsHooks.providers.opencode",
        descKey: "waveconfig:agentPluginsHooks.providers.opencodeDesc",
    },
] as const satisfies readonly BuiltinHookProvider[];

export function findBuiltinProvider(provider: string): BuiltinHookProvider | undefined {
    return BuiltinHookProviders.find((p) => p.id === provider);
}

/**
 * Count the built-in providers that are currently enabled. A provider is
 * disabled only when its agent profile carries an explicit disabled flag —
 * missing profile entries default to enabled, which is the launch surface's
 * behavior too.
 */
export function countEnabledBuiltinProviders(settings: Record<string, any> | null | undefined): number {
    const profiles = settings?.["agent:profiles"];
    if (profiles == null || typeof profiles !== "object") return BuiltinHookProviders.length;
    let enabled = 0;
    for (const provider of BuiltinHookProviders) {
        if (profiles[provider.id]?.disabled !== true) enabled += 1;
    }
    return enabled;
}
