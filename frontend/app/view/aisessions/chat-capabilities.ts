// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat provider capabilities (agent-plugins P1, design §2.6).
//
// GET /api/aisessions-chat returns one ProviderDescriptor per source:
// { source, capabilities }. Pre-P1 the frontend threw the capabilities away
// and fired get_commands / get_available_models / set_model at every agent
// (B3), which surfaced unsupported-RPC errors and dead controls on
// antigravity/codex/claude. This module parses the descriptors into a
// source-keyed map, keeps a process-level cache shared by every mount point,
// and exposes the pure decision helpers the composer renders from.

import { getWebServerEndpoint } from "@/util/endpoints";
import { useEffect, useMemo, useState } from "react";
import type { SlashItem } from "./chat-slash";

/** One model preset from a provider without a dynamic model registry. */
export type ChatModelPreset = {
    provider?: string;
    id: string;
    name?: string;
};

/** Capability descriptor for one chat source (mirrors chat.Capabilities Go). */
export type ChatCapabilities = {
    source: string;
    supportsStreaming: boolean;
    supportsAbort: boolean;
    supportsSetModel: boolean;
    supportsSetThinking: boolean;
    supportsAskUser: boolean;
    protocolStability?: string;
    supportsStartupModel?: boolean;
    supportsSlashCommands?: boolean;
    supportsImages?: boolean;
    supportsSteer?: boolean;
    supportsResume?: boolean;
    persistedTranscriptMode?: "native" | "local-mirror" | "memory-only" | string;
    staticModels?: ChatModelPreset[];
    cliBinary?: string;
    cliAvailable?: boolean;
    unavailableHint?: string;
};

/**
 * LEGACY_CHAT_CAPABILITIES is the fallback for unknown sources and pre-P1
 * backends (fields absent): exactly the pre-P1 behavior where the composer
 * offered every control and fired every RPC. It must stay shaped like pi.
 */
export const LEGACY_CHAT_CAPABILITIES: ChatCapabilities = {
    source: "",
    supportsStreaming: true,
    supportsAbort: true,
    supportsSetModel: true,
    supportsSetThinking: true,
    supportsAskUser: true,
    protocolStability: "stable",
    supportsStartupModel: true,
    supportsSlashCommands: true,
    supportsImages: true,
    supportsSteer: true,
    supportsResume: true,
    persistedTranscriptMode: "native",
    cliAvailable: true,
};

/** Parse the GET /api/aisessions-chat body into a source-keyed map. */
export function parseChatProviders(body: unknown): Record<string, ChatCapabilities> {
    const out: Record<string, ChatCapabilities> = {};
    const sources = (body as { sources?: unknown } | null)?.sources;
    if (!Array.isArray(sources)) return out;
    for (const item of sources as unknown[]) {
        const rawSource = (item as { source?: unknown })?.source;
        if (typeof rawSource !== "string" || rawSource === "") continue;
        const source = rawSource;
        const caps = (item as { capabilities?: Record<string, unknown> }).capabilities;
        out[source] = {
            source,
            supportsStreaming: caps?.supportsStreaming === true,
            supportsAbort: caps?.supportsAbort === true,
            supportsSetModel: caps?.supportsSetModel === true,
            supportsSetThinking: caps?.supportsSetThinking === true,
            supportsAskUser: caps?.supportsAskUser === true,
            protocolStability: typeof caps?.protocolStability === "string" ? caps.protocolStability : undefined,
            supportsStartupModel: caps?.supportsStartupModel === true,
            supportsSlashCommands: caps?.supportsSlashCommands === true,
            supportsImages: caps?.supportsImages !== false,
            supportsSteer: caps?.supportsSteer === true,
            supportsResume: caps?.supportsResume !== false,
            persistedTranscriptMode:
                typeof caps?.persistedTranscriptMode === "string" && caps.persistedTranscriptMode !== ""
                    ? caps.persistedTranscriptMode
                    : "native",
            staticModels: Array.isArray(caps?.staticModels)
                ? (caps.staticModels as ChatModelPreset[]).filter(
                      (m) => m != null && typeof m?.id === "string" && m.id !== ""
                  )
                : undefined,
            cliBinary: typeof caps?.cliBinary === "string" ? caps.cliBinary : undefined,
            cliAvailable: caps?.cliAvailable !== false,
            unavailableHint: typeof caps?.unavailableHint === "string" ? caps.unavailableHint : undefined,
        };
    }
    return out;
}

// Module-level single-flight cache shared by every mount point (composer,
// detail view, availability set), mirroring sources.tsx's rpcSourceEntries
// pattern. resetChatProvidersCacheForTest() restores a pristine state.
let providersCache: Promise<Record<string, ChatCapabilities>> | null = null;

export function resetChatProvidersCacheForTest(): void {
    providersCache = null;
}

export async function fetchChatProviders(
    endpoint = `${getWebServerEndpoint()}/api/aisessions-chat`
): Promise<Record<string, ChatCapabilities>> {
    if (providersCache == null) {
        providersCache = fetch(endpoint)
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`chat source list ${response.status}: ${response.statusText}`);
                }
                return response.json();
            })
            .then((body) => parseChatProviders(body))
            .catch((err) => {
                // A failed probe must not wedge the cache forever: fall back
                // to the legacy (pre-P1) capability set for every source.
                console.warn("[chat-capabilities] provider fetch failed", err);
                return {} as Record<string, ChatCapabilities>;
            });
    }
    return providersCache;
}

/** Resolve capabilities for one source; unknown → legacy fallback. */
export function capabilitiesFor(
    providers: Record<string, ChatCapabilities> | null | undefined,
    source: string
): ChatCapabilities {
    return providers?.[source] ?? LEGACY_CHAT_CAPABILITIES;
}

/** The subset of sources that actually advertise GUI chat. */
export function availableSourcesFromProviders(
    providers: Record<string, ChatCapabilities> | null | undefined
): ReadonlySet<string> {
    const providerIds = Object.keys(providers ?? {});
    if (providerIds.length === 0) {
        return new Set();
    }
    return new Set(providerIds);
}

/**
 * useChatProviderCapabilities: one shared fetch for every consumer.
 * `loaded` distinguishes "not fetched yet" (composer must not fire
 * capability-gated RPCs) from "fetched, source unknown" (legacy fallback).
 */
export function useChatProviderCapabilities(): {
    providers: Record<string, ChatCapabilities>;
    loaded: boolean;
} {
    const [providers, setProviders] = useState<Record<string, ChatCapabilities>>({});
    const [loaded, setLoaded] = useState(false);
    useEffect(() => {
        let cancelled = false;
        void fetchChatProviders()
            .then((map) => {
                if (!cancelled) {
                    setProviders(map);
                    setLoaded(true);
                }
            })
            .catch(() => {
                if (!cancelled) setLoaded(true);
            });
        return () => {
            cancelled = true;
        };
    }, []);
    return useMemo(() => ({ providers, loaded }), [providers, loaded]);
}

// ---------------------------------------------------------------------------
// Pure decision helpers (unit-tested): the composer renders strictly from
// these so a capability bit can never be "forgotten" in one code path.
// ---------------------------------------------------------------------------

/** May the GUI send this control command to the agent? (mirrors Go CommandSupported) */
export function isCommandAllowed(caps: ChatCapabilities, command: string): boolean {
    switch (command) {
        case "get_commands":
        case "compact":
            return caps.supportsSlashCommands !== false;
        case "get_available_models":
        case "set_model":
            return caps.supportsSetModel === true;
        case "get_available_thinking_levels":
        case "set_thinking_level":
            return caps.supportsSetThinking === true;
        default:
            return true;
    }
}

/** Show the thinking-level chip (and its RPCs)? */
export function showThinkingControl(caps: ChatCapabilities): boolean {
    return caps.supportsSetThinking === true;
}

/** Show the image attach button / accept image input? */
export function showImageControl(caps: ChatCapabilities): boolean {
    return caps.supportsImages !== false;
}

/** Is the model chip interactive? Runtime switching OR pre-session preset. */
export function modelChipInteractive(caps: ChatCapabilities, sessionStarted: boolean): boolean {
    if (caps.supportsSetModel === true) return true;
    return caps.supportsStartupModel === true && !sessionStarted;
}

/** Pre-session model options: static presets for non-dynamic agents. */
export function startupModelOptions(caps: ChatCapabilities): ChatModelPreset[] {
    return caps.supportsStartupModel === true ? (caps.staticModels ?? []) : [];
}

/** Can the user type and send at all (CLI present)? */
export function canChatWith(caps: ChatCapabilities): boolean {
    return caps.cliAvailable !== false;
}

/** Filter BUILTIN_SLASH_COMMANDS down to what this agent supports. */
export function builtinCommandsFor(
    caps: ChatCapabilities,
    builtins: readonly SlashItem[]
): SlashItem[] {
    return builtins.filter((item) => {
        switch (item.name) {
            case "model":
                return caps.supportsSetModel === true || caps.supportsStartupModel === true;
            case "think":
                return caps.supportsSetThinking === true;
            case "compact":
                return caps.supportsSlashCommands !== false;
            default:
                return true;
        }
    });
}

/** Does this session's body come from the local mirror (opaque agent store)? */
export function isLocalMirrorSession(caps: ChatCapabilities, transcriptSource?: string): boolean {
    return transcriptSource === "local-mirror" || caps.persistedTranscriptMode === "local-mirror";
}
