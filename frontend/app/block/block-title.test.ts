// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Hero 身份在 Block 头部的接线判据。
//
// 背景：Hero 据点目录名是磁盘不变量（pkg/hero ValidateID: 目录名 == id），
// 中文名 Hero 的 id 必然是 `hero-<hash8>`；`block.tsx` 的 agent 分支原先
// 直接用 `basename(cmd:cwd)` 当标题，于是 Tab / Block 头部显示
// `E:\primary\heros/hero-feaa3f86` 这类既哈希又混合分隔符的目录名。
//
// 锁三件事：
//   1. `heroHeaderName` 只认启动时写下的 `hero:name`，空白一律回空串（回退现状）；
//   2. 老块 `hero:name` 带重复 emoji 时，按 `agent:emoji` 剥掉前缀；
//   3. `block.tsx` 的 defaultTitle 在 cwd basename 之前真的用了它（源码锚点）。

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { heroHeaderName, webPageTitleFromMeta } from "./block-title";

describe("heroHeaderName", () => {
    it("returns the stamped hero identity", () => {
        expect(heroHeaderName({ "hero:name": "🦸 状态维护Hero" })).toBe("🦸 状态维护Hero");
    });

    it("strips the duplicated hero emoji from legacy stamps", () => {
        expect(heroHeaderName({ "agent:emoji": "🦸", "hero:name": "🦸 状态维护Hero" })).toBe("状态维护Hero");
    });

    it("keeps a leading emoji when it differs from the block emoji", () => {
        expect(heroHeaderName({ "agent:emoji": "🤖", "hero:name": "🦸 状态维护Hero" })).toBe("🦸 状态维护Hero");
    });

    it("returns empty for blocks without hero identity", () => {
        expect(heroHeaderName({})).toBe("");
        expect(heroHeaderName(null)).toBe("");
        expect(heroHeaderName(undefined)).toBe("");
        expect(heroHeaderName({ "hero:name": "   " })).toBe("");
        expect(heroHeaderName({ "hero:name": 42 })).toBe("");
    });
});

describe("block.tsx defaultTitle wiring", () => {
    it("prefers the hero identity over the cwd basename", () => {
        const source = readFileSync(path.resolve(__dirname, "block.tsx"), "utf8");
        expect(source).toContain("heroHeaderName(agentMeta)");
    });
});

describe("webPageTitleFromMeta（web 块页面声明标题）", () => {
    it("returns the page-declared title for web blocks", () => {
        expect(webPageTitleFromMeta({ "web:pagetitle": "测试页 - X" })).toBe("测试页 - X");
        expect(webPageTitleFromMeta({ "web:pagetitle": "  Padded  " })).toBe("Padded");
    });

    it("returns empty for missing/blank/non-string values (fall back to the original chain)", () => {
        expect(webPageTitleFromMeta({})).toBe("");
        expect(webPageTitleFromMeta({ "web:pagetitle": "   " })).toBe("");
        expect(webPageTitleFromMeta({ "web:pagetitle": 42 })).toBe("");
        expect(webPageTitleFromMeta(null)).toBe("");
        expect(webPageTitleFromMeta(undefined)).toBe("");
    });
});

describe("web block 标题链接线（源码锚点）", () => {
    // 优先级链：用户手改 frame:title > web:pagetitle > url > 视图名。
    // 四处消费面均在 url / 视图名之前插入 webPageTitleFromMeta，且 frame:title 仍排在前。
    const srcOf = (rel: string) => readFileSync(path.resolve(__dirname, rel), "utf8");
    const sliceBetween = (source: string, startAnchor: string, endAnchor: string) => {
        const start = source.indexOf(startAnchor);
        expect(start).toBeGreaterThanOrEqual(0);
        const end = source.indexOf(endAnchor, start);
        expect(end).toBeGreaterThan(start);
        return source.slice(start, end);
    };

    it("block.tsx defaultTitle: web:pagetitle before the view-name fallback, frame:title first", () => {
        const chain = sliceBetween(
            srcOf("block.tsx"),
            "const defaultTitle = useMemo",
            "const fullPath = useMemo"
        );
        const frameIdx = chain.indexOf("isBlank(frameTitle)");
        const pageIdx = chain.indexOf("webPageTitleFromMeta(blockData?.meta)");
        const viewNameIdx = chain.indexOf("blockViewToName(blockView)");
        expect(frameIdx).toBeGreaterThanOrEqual(0);
        expect(pageIdx).toBeGreaterThan(frameIdx);
        expect(viewNameIdx).toBeGreaterThan(pageIdx);
    });

    it("session-overview blockTitle: web:pagetitle inserted before meta.url", () => {
        const chain = sliceBetween(
            srcOf("../session-overview/session-overview.tsx"),
            "function blockTitle(block: Block, view: string): string {",
            'function isAgentMeta'
        );
        expect(chain).toContain('meta["frame:title"]');
        expect(chain.indexOf("webPageTitleFromMeta(meta)")).toBeGreaterThan(chain.indexOf('meta["frame:title"]'));
        expect(chain.indexOf("webPageTitleFromMeta(meta)")).toBeLessThan(chain.indexOf("meta.url"));
    });

    it("block-sidebar getBlockTitle: web:pagetitle inserted before m.url", () => {
        const chain = sliceBetween(
            srcOf("./block-sidebar.tsx"),
            "function getBlockTitle(block: Block | null | undefined): string {",
            "// ── sanitize icon name"
        );
        expect(chain).toContain('m["frame:title"]');
        expect(chain.indexOf("webPageTitleFromMeta(m)")).toBeGreaterThan(chain.indexOf('m["frame:title"]'));
        expect(chain.indexOf("webPageTitleFromMeta(m)")).toBeLessThan(chain.indexOf("m.url"));
    });

    it("minimized-blocks-float getBlockTitle: web:pagetitle inserted before meta.url", () => {
        const chain = sliceBetween(
            srcOf("./minimized-blocks-float.tsx"),
            "function getBlockTitle(block: Block | null | undefined): string {",
            "function getBlockSubtitle"
        );
        expect(chain).toContain('meta["frame:title"]');
        expect(chain.indexOf("webPageTitleFromMeta(meta)")).toBeGreaterThan(
            chain.indexOf('meta["frame:title"]')
        );
        expect(chain.indexOf("webPageTitleFromMeta(meta)")).toBeLessThan(chain.indexOf("meta.url"));
    });
});
