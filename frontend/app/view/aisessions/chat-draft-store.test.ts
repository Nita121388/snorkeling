// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    MAX_PROMPT_HISTORY,
    clearDraft,
    draftStorageKey,
    historyStorageKey,
    isCursorOnFirstLine,
    loadDraft,
    loadPromptHistory,
    migrateDraftOnPromote,
    pushPromptHistory,
    recallHistoryNext,
    recallHistoryPrev,
    saveDraft,
    type HistoryRecallState,
    type StorageLike,
} from "./chat-draft-store";

function makeStorage(): StorageLike & { map: Map<string, string> } {
    const map = new Map<string, string>();
    return {
        map,
        getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
        setItem: (key: string, value: string) => {
            map.set(key, value);
        },
        removeItem: (key: string) => {
            map.delete(key);
        },
    };
}

function makeThrowingStorage(): StorageLike {
    return {
        getItem: () => {
            throw new Error("storage unavailable");
        },
        setItem: () => {
            throw new Error("storage unavailable");
        },
        removeItem: () => {
            throw new Error("storage unavailable");
        },
    };
}

describe("storage keys", () => {
    it("draftStorageKey prefers sessionId and falls back to new.<source>", () => {
        expect(draftStorageKey("pi", "sess-1")).toBe("aisessions.draft.sess-1");
        expect(draftStorageKey("claude", "sess-1")).toBe("aisessions.draft.sess-1");
        expect(draftStorageKey("pi", "")).toBe("aisessions.draft.new.pi");
    });

    it("historyStorageKey prefers sessionId and falls back to global", () => {
        expect(historyStorageKey("sess-1")).toBe("aisessions.history.sess-1");
        expect(historyStorageKey("")).toBe("aisessions.history.global");
    });
});

describe("draft load/save/clear", () => {
    it("round-trips and clears blank drafts", () => {
        const storage = makeStorage();
        expect(loadDraft(storage, "pi", "s1")).toBe("");
        saveDraft(storage, "pi", "s1", "hello world");
        expect(loadDraft(storage, "pi", "s1")).toBe("hello world");
        expect(storage.map.get("aisessions.draft.s1")).toBe("hello world");

        saveDraft(storage, "pi", "s1", "   \n ");
        expect(storage.map.has("aisessions.draft.s1")).toBe(false);
        expect(loadDraft(storage, "pi", "s1")).toBe("");
    });

    it("isolates new-session drafts per source", () => {
        const storage = makeStorage();
        saveDraft(storage, "pi", "", "pi draft");
        saveDraft(storage, "claude", "", "claude draft");
        expect(loadDraft(storage, "pi", "")).toBe("pi draft");
        expect(loadDraft(storage, "claude", "")).toBe("claude draft");
        clearDraft(storage, "pi", "");
        expect(loadDraft(storage, "pi", "")).toBe("");
        expect(loadDraft(storage, "claude", "")).toBe("claude draft");
    });

    it("degrades safely when storage throws", () => {
        const bad = makeThrowingStorage();
        expect(loadDraft(bad, "pi", "s1")).toBe("");
        expect(() => saveDraft(bad, "pi", "s1", "x")).not.toThrow();
        expect(() => clearDraft(bad, "pi", "s1")).not.toThrow();
    });
});

describe("prompt history", () => {
    it("loads empty for missing, corrupt or non-array data", () => {
        const storage = makeStorage();
        expect(loadPromptHistory(storage, "")).toEqual([]);
        storage.map.set(historyStorageKey(""), "{not json");
        expect(loadPromptHistory(storage, "")).toEqual([]);
        storage.map.set(historyStorageKey(""), JSON.stringify({ a: 1 }));
        expect(loadPromptHistory(storage, "")).toEqual([]);
        storage.map.set(historyStorageKey(""), JSON.stringify(["ok", 5, "", null]));
        expect(loadPromptHistory(storage, "")).toEqual(["ok"]);
    });

    it("ignores blank pushes and dedupes toward the newest end", () => {
        const storage = makeStorage();
        expect(pushPromptHistory(storage, "s1", "   ")).toEqual([]);
        expect(storage.map.has(historyStorageKey("s1"))).toBe(false);

        pushPromptHistory(storage, "s1", "first");
        pushPromptHistory(storage, "s1", "second");
        const list = pushPromptHistory(storage, "s1", " first ");
        expect(list).toEqual(["second", "first"]);
        expect(loadPromptHistory(storage, "s1")).toEqual(["second", "first"]);
    });

    it("caps history at MAX_PROMPT_HISTORY keeping the newest", () => {
        const storage = makeStorage();
        for (let i = 0; i < MAX_PROMPT_HISTORY + 5; i++) {
            pushPromptHistory(storage, "", `prompt-${i}`);
        }
        const list = loadPromptHistory(storage, "");
        expect(list).toHaveLength(MAX_PROMPT_HISTORY);
        expect(list[0]).toBe("prompt-5");
        expect(list[list.length - 1]).toBe(`prompt-${MAX_PROMPT_HISTORY + 4}`);
    });
});

describe("migrateDraftOnPromote", () => {
    it("moves new.<source> draft into an empty new session and clears source", () => {
        const storage = makeStorage();
        saveDraft(storage, "pi", "", "unsent text");
        migrateDraftOnPromote(storage, "pi", "newSess");
        expect(loadDraft(storage, "pi", "newSess")).toBe("unsent text");
        expect(storage.map.has("aisessions.draft.new.pi")).toBe(false);
    });

    it("never overwrites an existing session draft but still clears source", () => {
        const storage = makeStorage();
        saveDraft(storage, "pi", "", "from new");
        saveDraft(storage, "pi", "newSess", "already there");
        migrateDraftOnPromote(storage, "pi", "newSess");
        expect(loadDraft(storage, "pi", "newSess")).toBe("already there");
        expect(storage.map.has("aisessions.draft.new.pi")).toBe(false);
    });

    it("clears source even when it is blank and writes nothing", () => {
        const storage = makeStorage();
        storage.map.set("aisessions.draft.new.pi", "   ");
        migrateDraftOnPromote(storage, "pi", "newSess");
        expect(storage.map.has("aisessions.draft.new.pi")).toBe(false);
        expect(storage.map.has("aisessions.draft.newSess")).toBe(false);
    });

    it("does not throw when storage fails", () => {
        expect(() => migrateDraftOnPromote(makeThrowingStorage(), "pi", "s1")).not.toThrow();
    });
});

describe("isCursorOnFirstLine", () => {
    it("is true only when no newline precedes the cursor", () => {
        expect(isCursorOnFirstLine("hello", 0)).toBe(true);
        expect(isCursorOnFirstLine("hello", 5)).toBe(true);
        expect(isCursorOnFirstLine("ab\ncd", 2)).toBe(true);
        expect(isCursorOnFirstLine("ab\ncd", 3)).toBe(false);
        expect(isCursorOnFirstLine("ab\ncd", 99)).toBe(false);
        expect(isCursorOnFirstLine("", 0)).toBe(true);
    });
});

describe("recallHistoryPrev / recallHistoryNext", () => {
    const fresh: HistoryRecallState = { index: -1, stashedDraft: "" };
    const history = ["oldest", "middle", "newest"];

    it("walks backward stashing the draft, then stops at the oldest entry", () => {
        const first = recallHistoryPrev(history, fresh, "my draft");
        expect(first).toEqual({ state: { index: 2, stashedDraft: "my draft" }, text: "newest" });

        const second = recallHistoryPrev(history, first!.state, "my draft");
        expect(second).toEqual({ state: { index: 1, stashedDraft: "my draft" }, text: "middle" });

        const third = recallHistoryPrev(history, second!.state, "ignored input");
        expect(third).toEqual({ state: { index: 0, stashedDraft: "my draft" }, text: "oldest" });

        expect(recallHistoryPrev(history, third!.state, "ignored input")).toBeNull();
    });

    it("walks forward and restores the stashed draft past the newest entry", () => {
        const state0: HistoryRecallState = { index: 0, stashedDraft: "my draft" };
        const next1 = recallHistoryNext(history, state0);
        expect(next1).toEqual({ state: { index: 1, stashedDraft: "my draft" }, text: "middle" });

        const next2 = recallHistoryNext(history, next1!.state);
        expect(next2).toEqual({ state: { index: 2, stashedDraft: "my draft" }, text: "newest" });

        const restored = recallHistoryNext(history, next2!.state);
        expect(restored).toEqual({ state: { index: -1, stashedDraft: "" }, text: "my draft" });
    });

    it("returns null for empty history or when not browsing", () => {
        expect(recallHistoryPrev([], fresh, "x")).toBeNull();
        expect(recallHistoryNext(history, fresh)).toBeNull();
        expect(recallHistoryNext([], fresh)).toBeNull();
    });

    it("works with a single-entry history", () => {
        const one = ["only"];
        const first = recallHistoryPrev(one, fresh, "draft");
        expect(first).toEqual({ state: { index: 0, stashedDraft: "draft" }, text: "only" });
        expect(recallHistoryPrev(one, first!.state, "draft")).toBeNull();
        const restored = recallHistoryNext(one, first!.state);
        expect(restored).toEqual({ state: { index: -1, stashedDraft: "" }, text: "draft" });
    });
});