// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { applyMentionReplacement, parseMentionQuery, rankMentionMatches } from "./chat-mention";

describe("parseMentionQuery", () => {
    it("triggers on @ at line start or after whitespace", () => {
        expect(parseMentionQuery("@", 1)).toEqual({ start: 0, end: 1, query: "" });
        expect(parseMentionQuery("hello @wor", 10)).toEqual({ start: 6, end: 10, query: "wor" });
        expect(parseMentionQuery("look\n@src/app", 13)).toEqual({ start: 5, end: 13, query: "src/app" });
    });

    it("allows empty query right after typing @", () => {
        expect(parseMentionQuery("ping @", 6)).toEqual({ start: 5, end: 6, query: "" });
    });

    it("never triggers inside an email address", () => {
        expect(parseMentionQuery("foo@bar.com", 11)).toBeNull();
        expect(parseMentionQuery("a@b", 3)).toBeNull();
    });

    it("returns null once the cursor leaves the token", () => {
        expect(parseMentionQuery("hello @wor ", 11)).toBeNull();
        expect(parseMentionQuery("hello world", 11)).toBeNull();
        expect(parseMentionQuery("", 0)).toBeNull();
    });

    it("ignores a second @ inside the token", () => {
        expect(parseMentionQuery("mail @@foo", 10)).toBeNull();
    });

    it("clamps out-of-range cursor safely", () => {
        expect(parseMentionQuery("hi @ab", 99)).toEqual({ start: 3, end: 6, query: "ab" });
        expect(parseMentionQuery("hi @ab", -5)).toBeNull();
    });
});

describe("applyMentionReplacement", () => {
    const mentionAt = (text: string, cursor: number) => {
        const mention = parseMentionQuery(text, cursor);
        if (mention == null) throw new Error("expected active mention");
        return mention;
    };

    it("normalizes backslashes and pads with a trailing space", () => {
        const text = "check @rea please";
        const mention = mentionAt(text, 10);
        const result = applyMentionReplacement(text, mention, "src\\readme.md");
        expect(result.nextText).toBe("check @src/readme.md please");
        expect(result.nextCursor).toBe("check @src/readme.md".length);
    });

    it("does not add an extra space when next char is already whitespace", () => {
        const text = "see @go\nnext";
        const mention = mentionAt(text, 7);
        const result = applyMentionReplacement(text, mention, "src\\go.ts");
        expect(result.nextText).toBe("see @src/go.ts\nnext");
        expect(result.nextCursor).toBe("see @src/go.ts".length);
    });

    it("adds trailing space when mention is at end of text", () => {
        const text = "look @rea";
        const mention = mentionAt(text, 9);
        const result = applyMentionReplacement(text, mention, "a/b.txt");
        expect(result.nextText).toBe("look @a/b.txt ");
        expect(result.nextCursor).toBe(14);
    });

    it("handles empty query replacement right after @", () => {
        const text = "@ ";
        const mention = mentionAt(text, 1);
        const result = applyMentionReplacement(text, mention, "x.ts");
        // 后面的空格已存在，不再补空格，光标停在 @x.ts 之后
        expect(result.nextText).toBe("@x.ts ");
        expect(result.nextCursor).toBe(5);
    });
});

describe("rankMentionMatches", () => {
    const items = [
        { path: "E:/repo/src/readme.md", relpath: "src/readme.md" },
        { path: "E:/repo/readme-extra.ts", relpath: "readme-extra.ts" },
        { path: "E:/repo/docs/oldreadme.txt", relpath: "docs/oldreadme.txt" },
        { path: "E:/repo/packages/readme/index.ts", relpath: "packages/readme/index.ts" },
        { path: "E:/repo/other/file.ts", relpath: "other/file.ts" },
    ];

    it("orders exact name > prefix > contains > path contains and drops non-matches", () => {
        const ranked = rankMentionMatches(items, "readme");
        expect(ranked.map((item) => item.relpath)).toEqual([
            "src/readme.md",
            "readme-extra.ts",
            "docs/oldreadme.txt",
            "packages/readme/index.ts",
        ]);
    });

    it("is case-insensitive and matches by filename first", () => {
        const ranked = rankMentionMatches(
            [
                { path: "a/File.ts", relpath: "a/File.ts" },
                { path: "b/file.ts", relpath: "b/file.ts" },
            ],
            "FILE.TS"
        );
        expect(ranked.map((item) => item.relpath)).toEqual(["a/File.ts", "b/file.ts"]);
    });

    it("returns all matches (stable copy) for empty query", () => {
        const ranked = rankMentionMatches(items, "  ");
        expect(ranked).toEqual(items);
        expect(ranked).not.toBe(items);
    });

    it("falls back to path when relpath is absent", () => {
        const ranked = rankMentionMatches([{ path: "E:/repo/lib/util.ts" }], "lib");
        expect(ranked).toHaveLength(1);
        const none = rankMentionMatches([{ path: "E:/repo/lib/util.ts" }], "zzz");
        expect(none).toEqual([]);
    });
});