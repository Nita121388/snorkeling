// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure helpers for `@hero` mention autocomplete inside Wave AI input (L67).

import type { HeroRosterEntry } from "@/app/workspace/hero-launch";

export type ActiveMention = {
    query: string;
    start: number;
    end: number;
};

/**
 * Find the active `@query` token ending at `cursorPos`. Matches `@` at the
 * start of input or immediately preceded by whitespace so emails (`a@b`) do
 * not pop up the Hero menu.
 */
export function getActiveMentionQuery(text: string, cursorPos: number): ActiveMention | null {
    const safeCursor = Math.max(0, Math.min(text.length, cursorPos));
    const before = text.slice(0, safeCursor);
    const match = before.match(/(^|\s)@([^\s@]*)$/);
    if (!match) {
        return null;
    }
    const leadLen = match[1].length;
    const start = before.length - match[0].length + leadLen;
    return {
        query: match[2],
        start,
        end: safeCursor,
    };
}

export function filterMentionHeroes(heroes: HeroRosterEntry[], query: string): HeroRosterEntry[] {
    const q = query.trim().toLowerCase();
    if (q === "") {
        return heroes;
    }
    return heroes.filter((h) => {
        return (
            h.id.toLowerCase().includes(q) ||
            (h.name ?? "").toLowerCase().includes(q) ||
            (h.role ?? "").toLowerCase().includes(q)
        );
    });
}

export function applyMentionReplacement(text: string, mention: ActiveMention, heroId: string): {
    nextText: string;
    nextCursor: number;
} {
    const inserted = `@${heroId} `;
    const nextText = text.slice(0, mention.start) + inserted + text.slice(mention.end);
    return {
        nextText,
        nextCursor: mention.start + inserted.length,
    };
}
