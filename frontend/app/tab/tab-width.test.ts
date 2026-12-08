// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    avatarBudgetForWidth,
    normalizeTabWidthMode,
    resolveTabCompactWidth,
    resolveTabFittedWidth,
    resolveTabMaxWidth,
    resolveTabMaxWidthForContent,
    TabMinContentWidth,
    type TabWidthMode,
} from "./tab-width";

describe("tab width modes", () => {
    it("normalizes valid modes and falls back to standard", () => {
        expect(normalizeTabWidthMode("narrow")).toBe("narrow");
        expect(normalizeTabWidthMode("standard")).toBe("standard");
        expect(normalizeTabWidthMode("wide")).toBe("wide");
        for (const bad of [undefined, null, "", "WIDE", 180, {}, []]) {
            expect(normalizeTabWidthMode(bad)).toBe("standard");
        }
    });

    it("maps modes to the documented widths", () => {
        expect(resolveTabMaxWidth("narrow")).toBe(100);
        expect(resolveTabMaxWidth("standard")).toBe(130);
        expect(resolveTabMaxWidth("wide")).toBe(180);
    });

    it("drops one tier for the compact width: narrow 100, standard 100, wide 130", () => {
        expect(resolveTabCompactWidth("narrow")).toBe(100);
        expect(resolveTabCompactWidth("standard")).toBe(100);
        expect(resolveTabCompactWidth("wide")).toBe(130);
    });

    it("keeps the tier width for avatar tabs and drops a tier for plain tabs", () => {
        const tiers: TabWidthMode[] = ["narrow", "standard", "wide"];
        for (const mode of tiers) {
            expect(resolveTabMaxWidthForContent(mode, true)).toBe(resolveTabMaxWidth(mode));
            expect(resolveTabMaxWidthForContent(mode, false)).toBe(resolveTabCompactWidth(mode));
        }
        // standard 档位下，无头像 Tab 必须真的变窄（这是本修复的核心断言）。
        expect(resolveTabMaxWidthForContent("standard", false)).toBeLessThan(resolveTabMaxWidth("standard"));
        expect(resolveTabMaxWidthForContent("wide", false)).toBeLessThan(resolveTabMaxWidth("wide"));
    });

    it("widens the avatar budget with the tab", () => {
        const budgets = (["narrow", "standard", "wide"] as TabWidthMode[]).map(avatarBudgetForWidth);
        expect(budgets).toEqual([1, 2, 4]);
        // 预算必须随宽度单调递增，否则宽 Tab 没有实际收益。
        expect(budgets[0]).toBeLessThan(budgets[1]);
        expect(budgets[1]).toBeLessThan(budgets[2]);
    });
});

describe("content-fitted tab width", () => {
    const plain = { hasAvatarContent: false, visibleAvatars: 0, hasOverflowChip: false, badgeCount: 0 };

    it("floors at 64px and rounds the measured text up", () => {
        expect(resolveTabFittedWidth({ ...plain, nameTextWidth: 0, mode: "standard" })).toBe(TabMinContentWidth);
        expect(resolveTabFittedWidth({ ...plain, nameTextWidth: 10, mode: "standard" })).toBe(TabMinContentWidth);
        // 30px 文本 + 43px 固定占位 = 73
        expect(resolveTabFittedWidth({ ...plain, nameTextWidth: 30, mode: "standard" })).toBe(73);
        expect(resolveTabFittedWidth({ ...plain, nameTextWidth: 30.4, mode: "standard" })).toBe(74);
    });

    it("never exceeds the content tier cap", () => {
        expect(resolveTabFittedWidth({ ...plain, nameTextWidth: 400, mode: "standard" })).toBe(100);
        expect(resolveTabFittedWidth({ ...plain, nameTextWidth: 400, mode: "wide" })).toBe(130);
        expect(
            resolveTabFittedWidth({
                hasAvatarContent: true,
                visibleAvatars: 2,
                hasOverflowChip: false,
                badgeCount: 0,
                nameTextWidth: 400,
                mode: "standard",
            })
        ).toBe(130);
    });

    it("adds avatar stack, overflow chip and legacy badge allowances", () => {
        const twoAvatars = resolveTabFittedWidth({
            hasAvatarContent: true,
            visibleAvatars: 2,
            hasOverflowChip: false,
            badgeCount: 0,
            nameTextWidth: 40,
            mode: "standard",
        });
        // 40 + 43 + 2*18 = 119
        expect(twoAvatars).toBe(119);
        expect(
            resolveTabFittedWidth({
                hasAvatarContent: true,
                visibleAvatars: 2,
                hasOverflowChip: true,
                badgeCount: 0,
                nameTextWidth: 40,
                mode: "standard",
            })
        ).toBe(130);
        expect(
            resolveTabFittedWidth({
                hasAvatarContent: true,
                visibleAvatars: 1,
                hasOverflowChip: false,
                badgeCount: 1,
                nameTextWidth: 40,
                mode: "standard",
            })
        ).toBe(119);
    });

    it("is monotonic in the measured text width", () => {
        const widths = [0, 20, 40, 60].map((nameTextWidth) =>
            resolveTabFittedWidth({ ...plain, nameTextWidth, mode: "wide" })
        );
        for (let i = 1; i < widths.length; i++) {
            expect(widths[i]).toBeGreaterThanOrEqual(widths[i - 1]);
        }
    });
});
