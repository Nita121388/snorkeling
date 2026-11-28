// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { avatarBudgetForWidth, normalizeTabWidthMode, resolveTabMaxWidth, type TabWidthMode } from "./tab-width";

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

    it("widens the avatar budget with the tab", () => {
        const budgets = (["narrow", "standard", "wide"] as TabWidthMode[]).map(avatarBudgetForWidth);
        expect(budgets).toEqual([1, 2, 4]);
        // 预算必须随宽度单调递增，否则宽 Tab 没有实际收益。
        expect(budgets[0]).toBeLessThan(budgets[1]);
        expect(budgets[1]).toBeLessThan(budgets[2]);
    });
});
