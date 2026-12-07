// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// fontutil 重复加载标志位笔误的回归（design/plans/new-tab-black-screen-fix-2026-12-07.md §4.5）。
//
// 现状 bug：loadHackNerdFont() 里写的是 `isHackFontLoaded = true`，而守卫读的是
// `isHackNerdFontLoaded` —— 后者永远是 false，于是每次进入 loadFonts() 都会重新构造
// 并加载 4 个 hacknerdmono-*.ttf（合计 9.47MB）。多出来的这 4 份字体请求正是新 Tab
// 首屏 / 热备预热被拖长的放大器之一。

// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

type Created = { family: string; source: string };

const created = vi.hoisted(() => [] as Created[]);

class FakeFontFace {
    family: string;
    source: string;
    constructor(family: string, source: string) {
        this.family = family;
        this.source = source;
        created.push({ family, source });
    }
    load() {
        return Promise.resolve(this);
    }
}

beforeEach(() => {
    created.length = 0;
    (globalThis as unknown as { FontFace: unknown }).FontFace = FakeFontFace;
    // jsdom 的 document.fonts 是只读的 FontFaceSet，没有可用的 add 实现
    Object.defineProperty(document, "fonts", {
        configurable: true,
        value: { add: vi.fn(), ready: Promise.resolve() },
    });
});

async function freshFontutil() {
    vi.resetModules();
    return import("./fontutil");
}

function hackLoads(): Created[] {
    return created.filter((c) => c.source.includes("hacknerdmono"));
}

describe("loadFonts 重复调用幂等", () => {
    it("第二次 loadFonts() 不再重新构造/加载 4 个 hacknerdmono TTF", async () => {
        const { loadFonts } = await freshFontutil();

        loadFonts();
        expect(hackLoads()).toHaveLength(4);

        loadFonts();
        loadFonts();
        // 现状（笔误未修）：第二次起每次再 +4，实测会到 12/16
        expect(hackLoads()).toHaveLength(4);
    });

    it("Inter / JetBrains Mono 也只在首次加载", async () => {
        const { loadFonts } = await freshFontutil();
        loadFonts();
        loadFonts();
        expect(created.filter((c) => c.family === "Inter")).toHaveLength(1);
        expect(created.filter((c) => c.family === "JetBrains Mono")).toHaveLength(3);
    });
});
