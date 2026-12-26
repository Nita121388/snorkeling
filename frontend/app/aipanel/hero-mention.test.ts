// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { HeroRosterEntry } from "@/app/workspace/hero-launch";
import { describe, expect, it } from "vitest";
import { applyMentionReplacement, filterMentionHeroes, getActiveMentionQuery } from "./hero-mention";

describe("Wave AI @hero mention helpers (L67)", () => {
    const heroes: HeroRosterEntry[] = [
        { id: "steward", name: "Release Steward", emoji: "🌸", role: "Release gate" },
        { id: "tabshelf-curator", name: "TabShelf Curator", emoji: "🔖", role: "Bookmark organizer" },
    ];

    it("detects @query at start or after whitespace, ignoring emails", () => {
        expect(getActiveMentionQuery("@st", 3)).toEqual({ query: "st", start: 0, end: 3 });
        expect(getActiveMentionQuery("hi @tab", 7)).toEqual({ query: "tab", start: 3, end: 7 });
        expect(getActiveMentionQuery("user@example.com", 16)).toBeNull();
        expect(getActiveMentionQuery("hello world", 11)).toBeNull();
    });

    it("filters heroes by id, name, or role", () => {
        expect(filterMentionHeroes(heroes, "").map((h) => h.id)).toEqual(["steward", "tabshelf-curator"]);
        expect(filterMentionHeroes(heroes, "bookmark").map((h) => h.id)).toEqual(["tabshelf-curator"]);
        expect(filterMentionHeroes(heroes, "release").map((h) => h.id)).toEqual(["steward"]);
    });

    it("replaces @query with @heroId and trailing space", () => {
        const mention = getActiveMentionQuery("ask @st about CI", 7)!;
        expect(applyMentionReplacement("ask @st about CI", mention, "steward")).toEqual({
            nextText: "ask @steward  about CI",
            nextCursor: 13,
        });
    });
});
