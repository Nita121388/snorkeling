// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    __resetEmojiAliasesForTests,
    __setEmojiAliasBackendForTests,
    EMOJI_ALIAS_STORAGE_KEY,
    getEmojiAlias,
    getEmojiAliasMap,
    getEmojiAliasVersion,
    removeEmojiAliases,
    setEmojiAliases,
    type EmojiAliasBackend,
} from "./emoji-aliases";

// Backend-path behaviors of the emoji-aliases store: hydration, localStorage →
// backend migration, optimistic writes and rollback. The store is driven by an
// injected fake backend (the RPC surface is behind `__setEmojiAliasBackendForTests`),
// so these tests run in plain node without a renderer.

function makeLocalStorageMock() {
    const store = new Map<string, string>();
    const localStorage = {
        getItem: vi.fn((key: string) => store.get(key) ?? null),
        setItem: vi.fn((key: string, value: string) => {
            store.set(key, String(value));
        }),
        removeItem: vi.fn((key: string) => {
            store.delete(key);
        }),
        _store: store,
    };
    return localStorage;
}

function makeBackend(): EmojiAliasBackend & {
    listItems: { char: string; aliases: string[]; note?: string; updatedAt?: number }[];
    setCalls: { char: string; aliases: string[]; note: string }[];
    removeCalls: string[];
    failSet: boolean;
    failRemove: boolean;
} {
    const fake = {
        listItems: [] as { char: string; aliases: string[]; note?: string; updatedAt?: number }[],
        setCalls: [] as { char: string; aliases: string[]; note: string }[],
        removeCalls: [] as string[],
        failSet: false,
        failRemove: false,
        async list() {
            return {
                aliases: fake.listItems.map((item) => ({
                    char: item.char,
                    aliases: item.aliases,
                    note: item.note ?? "",
                    updatedAt: item.updatedAt ?? 123,
                })),
                count: fake.listItems.length,
            };
        },
        async set(req: { char: string; aliases: string[]; note?: string }) {
            if (fake.failSet) {
                throw new Error("backend down");
            }
            fake.setCalls.push({ char: req.char, aliases: [...req.aliases], note: req.note ?? "" });
            const aliases = req.aliases.length === 0 && (req.note ?? "") === "" ? [] : req.aliases;
            return {
                char: req.char,
                aliases,
                note: req.note ?? "",
                updatedAt: 456,
                removed: aliases.length === 0 && (req.note ?? "") === "",
                dryRun: false,
                truncated: false,
            };
        },
        async remove(req: { char: string }) {
            fake.removeCalls.push(req.char);
            if (fake.failRemove) {
                throw new Error("backend down");
            }
            return { char: req.char, removed: true, dryRun: false };
        },
    };
    return fake;
}

let localStorageMock: ReturnType<typeof makeLocalStorageMock>;

beforeEach(() => {
    localStorageMock = makeLocalStorageMock();
    vi.stubGlobal("window", {
        localStorage: localStorageMock,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    });
    __resetEmojiAliasesForTests();
});

afterEach(() => {
    __setEmojiAliasBackendForTests(null);
    vi.unstubAllGlobals();
});

const flush = () => vi.waitFor(() => expect(true).toBe(true), { timeout: 200, interval: 10 });

describe("emoji-aliases backend path", () => {
    it("hydrates from the backend on first read", async () => {
        const backend = makeBackend();
        backend.listItems = [{ char: "🐛", aliases: ["bug", "在修"], note: "修 bug" }];
        __setEmojiAliasBackendForTests(backend);
        await vi.waitFor(() => expect(getEmojiAlias("🐛")).not.toBeNull());
        expect(getEmojiAlias("🐛")).toMatchObject({ aliases: ["bug", "在修"], note: "修 bug" });
    });

    it("migrates localStorage entries the backend lacks, then clears the key", async () => {
        localStorageMock._store.set(
            EMOJI_ALIAS_STORAGE_KEY,
            JSON.stringify({ version: 1, byChar: { ["✅"]: { aliases: ["已解决"], note: "", updatedAt: 1 } } })
        );
        const backend = makeBackend();
        backend.listItems = [{ char: "🐛", aliases: ["bug"], note: "", updatedAt: 9 }];
        __setEmojiAliasBackendForTests(backend);
        expect(getEmojiAliasMap()["✅"]).toBeDefined();
        await vi.waitFor(() => expect(backend.setCalls.length).toBe(1));
        await vi.waitFor(() => expect(localStorageMock._store.has(EMOJI_ALIAS_STORAGE_KEY)).toBe(false));
        // Both the migrated and the backend-native entry are visible.
        expect(getEmojiAlias("✅")?.aliases).toEqual(["已解决"]);
        expect(getEmojiAlias("🐛")?.aliases).toEqual(["bug"]);
        // Migration runs once: a second read does not replay.
        expect(backend.setCalls.length).toBe(1);
    });

    it("keeps the localStorage key when migration fails, and retries next boot", async () => {
        localStorageMock._store.set(
            EMOJI_ALIAS_STORAGE_KEY,
            JSON.stringify({ version: 1, byChar: { ["✅"]: { aliases: ["已解决"], note: "", updatedAt: 1 } } })
        );
        const failing = makeBackend();
        failing.failSet = true;
        __setEmojiAliasBackendForTests(failing);
        expect(getEmojiAliasMap()["✅"]).toBeDefined();
        await flush();
        expect(localStorageMock._store.has(EMOJI_ALIAS_STORAGE_KEY)).toBe(true);
    });

    it("does not migrate a foreign-version envelope", async () => {
        localStorageMock._store.set(
            EMOJI_ALIAS_STORAGE_KEY,
            JSON.stringify({ version: 99, byChar: { ["✅"]: { aliases: ["已解决"], note: "", updatedAt: 1 } } })
        );
        const backend = makeBackend();
        __setEmojiAliasBackendForTests(backend);
        expect(getEmojiAliasMap()).toEqual({});
        await flush();
        expect(backend.setCalls.length).toBe(0);
    });

    it("pushes writes to the backend and adopts the stored result", async () => {
        const backend = makeBackend();
        __setEmojiAliasBackendForTests(backend);
        const before = getEmojiAliasVersion();
        setEmojiAliases("✅", { aliases: ["已解决", "done"], note: "回归通过" });
        // Optimistic: visible immediately.
        expect(getEmojiAlias("✅")).toMatchObject({ aliases: ["已解决", "done"], note: "回归通过" });
        expect(getEmojiAliasVersion()).toBe(before + 1);
        await vi.waitFor(() => expect(backend.setCalls.length).toBe(1));
        expect(backend.setCalls[0]).toEqual({ char: "✅", aliases: ["已解决", "done"], note: "回归通过" });
        // Server values win (here: the server's updatedAt).
        await vi.waitFor(() => expect(getEmojiAlias("✅")?.updatedAt).toBe(456));
    });

    it("rolls back the optimistic write when the backend rejects it", async () => {
        const backend = makeBackend();
        backend.failSet = true;
        __setEmojiAliasBackendForTests(backend);
        setEmojiAliases("✅", { aliases: ["已解决"] });
        expect(getEmojiAlias("✅")?.aliases).toEqual(["已解决"]);
        await vi.waitFor(() => expect(getEmojiAlias("✅")).toBeNull());
        const stored = JSON.parse(localStorageMock._store.get(EMOJI_ALIAS_STORAGE_KEY) ?? "{}");
        expect(stored.byChar?.["✅"]).toBeUndefined();
    });

    it("rolls back to the previous value, not to empty, on a failed overwrite", async () => {
        localStorageMock._store.set(
            EMOJI_ALIAS_STORAGE_KEY,
            JSON.stringify({ version: 1, byChar: { ["✅"]: { aliases: ["旧词"], note: "", updatedAt: 1 } } })
        );
        const backend = makeBackend();
        backend.listItems = [{ char: "✅", aliases: ["旧词"], note: "", updatedAt: 1 }];
        __setEmojiAliasBackendForTests(backend);
        await vi.waitFor(() => expect(getEmojiAlias("✅")?.aliases).toEqual(["旧词"]));
        backend.failSet = true;
        setEmojiAliases("✅", { aliases: ["新词"] });
        expect(getEmojiAlias("✅")?.aliases).toEqual(["新词"]);
        await vi.waitFor(() => expect(getEmojiAlias("✅")?.aliases).toEqual(["旧词"]));
    });

    it("pushes removals and restores on failure", async () => {
        const backend = makeBackend();
        backend.listItems = [{ char: "✅", aliases: ["done"], note: "", updatedAt: 1 }];
        __setEmojiAliasBackendForTests(backend);
        await vi.waitFor(() => expect(getEmojiAlias("✅")).not.toBeNull());
        backend.failRemove = true;
        removeEmojiAliases("✅");
        expect(getEmojiAlias("✅")).toBeNull();
        await vi.waitFor(() => expect(getEmojiAlias("✅")?.aliases).toEqual(["done"]));
        expect(backend.removeCalls).toEqual(["✅"]);
    });

    it("treats an empty write as removal and lets the backend confirm it", async () => {
        const backend = makeBackend();
        backend.listItems = [{ char: "✅", aliases: ["done"], note: "", updatedAt: 1 }];
        __setEmojiAliasBackendForTests(backend);
        await vi.waitFor(() => expect(getEmojiAlias("✅")).not.toBeNull());
        setEmojiAliases("✅", { aliases: [], note: "   " });
        expect(getEmojiAlias("✅")).toBeNull();
        await vi.waitFor(() => expect(backend.setCalls.length).toBe(1));
        expect(backend.setCalls[0]).toEqual({ char: "✅", aliases: [], note: "" });
    });
});
