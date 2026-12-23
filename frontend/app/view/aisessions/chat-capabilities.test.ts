// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_SLASH_COMMANDS } from "./chat-slash";
import {
    LEGACY_CHAT_CAPABILITIES,
    availableSourcesFromProviders,
    builtinCommandsFor,
    capabilitiesFor,
    canChatWith,
    fetchChatProviders,
    isCommandAllowed,
    isLocalMirrorSession,
    modelChipInteractive,
    parseChatProviders,
    resetChatProvidersCacheForTest,
    showImageControl,
    showThinkingControl,
    startupModelOptions,
} from "./chat-capabilities";

// The real antigravity descriptor the Go side returns (P1 §2.2 matrix).
const antigravityBody = {
    sources: [
        {
            source: "antigravity",
            capabilities: {
                supportsStreaming: true,
                supportsAbort: true,
                supportsSetModel: false,
                supportsSetThinking: false,
                supportsAskUser: false,
                protocolStability: "beta",
                supportsStartupModel: true,
                supportsSlashCommands: false,
                supportsImages: false,
                supportsSteer: false,
                supportsResume: true,
                persistedTranscriptMode: "local-mirror",
                staticModels: [
                    { id: "gemini-3.1-pro", name: "Gemini 3.1 Pro" },
                    { id: "gemini-3.0-flash", name: "Gemini 3.0 Flash" },
                ],
                cliBinary: "agy",
                cliAvailable: false,
                unavailableHint: "Install Antigravity…",
            },
        },
        {
            source: "pi",
            capabilities: {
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
                cliBinary: "pi",
                cliAvailable: true,
            },
        },
    ],
};

const antigravityCaps = parseChatProviders(antigravityBody).antigravity;
const piCaps = parseChatProviders(antigravityBody).pi;

describe("parseChatProviders", () => {
    it("parses the full descriptor set keyed by source", () => {
        const map = parseChatProviders(antigravityBody);
        expect(Object.keys(map).sort()).toEqual(["antigravity", "pi"]);
        expect(map.antigravity.persistedTranscriptMode).toBe("local-mirror");
        expect(map.antigravity.staticModels?.map((m) => m.id)).toEqual([
            "gemini-3.1-pro",
            "gemini-3.0-flash",
        ]);
        expect(map.pi.supportsSlashCommands).toBe(true);
    });

    it("drops invalid entries and keeps optional fields undefined-safe", () => {
        const map = parseChatProviders({
            sources: [{ source: "pi" }, { source: 1 }, {}, { source: "", capabilities: {} }],
        });
        expect(Object.keys(map)).toEqual(["pi"]);
        // Absent capability bits fall back per-field (never crash).
        expect(map.pi.supportsSetModel).toBe(false);
        expect(map.pi.supportsImages).toBe(true); // absent → allowed (legacy)
        expect(map.pi.persistedTranscriptMode).toBe("native");
    });

    it("returns an empty map for malformed bodies", () => {
        expect(parseChatProviders(null)).toEqual({});
        expect(parseChatProviders({})).toEqual({});
        expect(parseChatProviders({ sources: "nope" })).toEqual({});
    });
});

describe("B3: capability-driven RPC gating", () => {
    it("antigravity never sends get_commands / dynamic model / thinking RPCs", () => {
        for (const command of [
            "get_commands",
            "get_available_models",
            "set_model",
            "get_available_thinking_levels",
            "set_thinking_level",
        ]) {
            expect(isCommandAllowed(antigravityCaps, command)).toBe(false);
        }
        expect(isCommandAllowed(antigravityCaps, "get_state")).toBe(true);
    });

    it("pi keeps the full control plane", () => {
        for (const command of [
            "get_commands",
            "get_available_models",
            "set_model",
            "get_available_thinking_levels",
            "set_thinking_level",
            "compact",
        ]) {
            expect(isCommandAllowed(piCaps, command)).toBe(true);
        }
    });

    it("legacy fallback (unknown source / pre-P1 backend) allows everything pi allowed", () => {
        expect(isCommandAllowed(LEGACY_CHAT_CAPABILITIES, "get_commands")).toBe(true);
        expect(isCommandAllowed(LEGACY_CHAT_CAPABILITIES, "set_model")).toBe(true);
        expect(showThinkingControl(LEGACY_CHAT_CAPABILITIES)).toBe(true);
        expect(showImageControl(LEGACY_CHAT_CAPABILITIES)).toBe(true);
        expect(canChatWith(LEGACY_CHAT_CAPABILITIES)).toBe(true);
    });
});

describe("capability-driven controls", () => {
    it("hides thinking + image controls for antigravity, shows them for pi", () => {
        expect(showThinkingControl(antigravityCaps)).toBe(false);
        expect(showImageControl(antigravityCaps)).toBe(false);
        expect(showThinkingControl(piCaps)).toBe(true);
        expect(showImageControl(piCaps)).toBe(true);
    });

    it("model chip: interactive pre-session only for startup-model agents", () => {
        // Antigravity: interactive while the session hasn't started…
        expect(modelChipInteractive(antigravityCaps, false)).toBe(true);
        // …read-only once the conversation is live (no runtime switch).
        expect(modelChipInteractive(antigravityCaps, true)).toBe(false);
        // pi: hot switch, interactive any time.
        expect(modelChipInteractive(piCaps, true)).toBe(true);
    });

    it("startup model presets are offered from staticModels", () => {
        expect(startupModelOptions(antigravityCaps).map((m) => m.id)).toEqual([
            "gemini-3.1-pro",
            "gemini-3.0-flash",
        ]);
        // pi has no static presets (dynamic registry instead).
        expect(startupModelOptions(piCaps)).toEqual([]);
    });

    it("cliAvailable=false disables chat and surfaces the hint", () => {
        expect(canChatWith(antigravityCaps)).toBe(false);
        expect(antigravityCaps.unavailableHint).toContain("Antigravity");
        expect(canChatWith(piCaps)).toBe(true);
    });

    it("builtin slash commands are filtered by capability", () => {
        expect(builtinCommandsFor(antigravityCaps, BUILTIN_SLASH_COMMANDS).map((c) => c.name)).toEqual(
            ["model"]
        );
        expect(builtinCommandsFor(piCaps, BUILTIN_SLASH_COMMANDS).map((c) => c.name)).toEqual([
            "model",
            "think",
            "compact",
        ]);
    });

    it("local-mirror sessions are identified by transcriptSource or capability", () => {
        expect(isLocalMirrorSession(antigravityCaps)).toBe(true);
        expect(isLocalMirrorSession(piCaps)).toBe(false);
        expect(isLocalMirrorSession(piCaps, "local-mirror")).toBe(true);
        expect(isLocalMirrorSession(piCaps, "native")).toBe(false);
    });
});

describe("fetchChatProviders", () => {
    beforeEach(() => {
        resetChatProvidersCacheForTest();
        vi.unstubAllGlobals();
    });
    afterEach(() => {
        resetChatProvidersCacheForTest();
        vi.unstubAllGlobals();
    });

    it("fetches once and caches the parsed map", async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => antigravityBody,
        });
        vi.stubGlobal("fetch", fetchMock);
        const first = await fetchChatProviders("/api/aisessions-chat");
        const second = await fetchChatProviders("/api/aisessions-chat");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(Object.keys(first).sort()).toEqual(["antigravity", "pi"]);
        expect(second).toBe(first);
        expect(availableSourcesFromProviders(first)).toEqual(new Set(["antigravity", "pi"]));
    });

    it("a failed fetch degrades to the empty map (legacy fallback), never throws", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue({ ok: false, status: 503, statusText: "Unavailable" })
        );
        const map = await fetchChatProviders("/api/aisessions-chat");
        expect(map).toEqual({});
        expect(capabilitiesFor(map, "pi")).toBe(LEGACY_CHAT_CAPABILITIES);
    });
});
