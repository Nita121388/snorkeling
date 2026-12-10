// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";

import { blockMaskClassName, resolveBlockMaskMode } from "@/app/block/block-mask-plan";

describe("resolveBlockMaskMode", () => {
    it("prefers layout mode when block numbers are shown", () => {
        expect(resolveBlockMaskMode(true, true, false)).toBe("layout");
        expect(resolveBlockMaskMode(true, true, true)).toBe("layout");
    });

    it("falls back to highlight when layout mode is off or numbers hidden", () => {
        expect(resolveBlockMaskMode(false, true, true)).toBe("highlight");
        expect(resolveBlockMaskMode(true, false, true)).toBe("highlight");
    });

    it("returns none without layout mode or highlight", () => {
        expect(resolveBlockMaskMode(false, true, false)).toBe("none");
    });
});

describe("blockMaskClassName", () => {
    // 回归：定位到块的高亮遮罩不能带 show-block-mask（该类带 pointer-events: auto，
    // 高亮 1.2~2.6s 内会挡住用户对目标块的点击）。
    it("never applies the interactive layout class to highlight masks", () => {
        const cls = blockMaskClassName("highlight", true);
        expect(cls).toContain("show-block-highlight");
        expect(cls).not.toContain("show-block-mask");
    });

    it("keeps the interactive class for layout masks", () => {
        const cls = blockMaskClassName("layout", false);
        expect(cls).toContain("show-block-mask");
        expect(cls).not.toContain("show-block-highlight");
    });

    it("adds the highlight background tint whenever a highlight exists", () => {
        expect(blockMaskClassName("layout", true)).toContain("bg-blue-500/10");
        expect(blockMaskClassName("none", false)).toBe("block-mask");
    });
});
