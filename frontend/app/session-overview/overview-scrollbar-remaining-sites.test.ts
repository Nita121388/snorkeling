// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Compiled-SCSS contract test for "Overview 剩余两处滚动条收口"
// (task 12-16-overview-scrollbar-remaining-sites, loop N13-1216-overview-scrollbar-remaining-sites)。
// 同一用户需求（nita 2026-12-10「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」）
// 在 Overview 视图的收尾：`.session-overview-timeline`（甘特横滚）与
// `.session-overview-scheduled-tasks-strip`（定时任务横条）此前仍声明 `scrollbar-width: thin`，
// 在 Chromium ≥ 121 里该声明会禁用 ::-webkit-scrollbar 自绘（app.scss 全局 4px 细条失效），
// 回退成贯穿整边的原生滚条。修法同第 12 轮 board：删声明并并入统一自绘块。
// Run: npx vitest run frontend/app/session-overview/overview-scrollbar-remaining-sites.test.ts

import path from "node:path";
import * as sass from "sass";
import { beforeAll, describe, expect, test } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const FRONTEND_DIR = path.join(REPO_ROOT, "frontend");
const OVERVIEW_SCSS = path.join(REPO_ROOT, "frontend/app/session-overview/session-overview.scss");

/** 本轮收口的两处（Overview 视图内除 board/body 外的横向滚动容器）。 */
const SCOPES = [".session-overview-timeline", ".session-overview-scheduled-tasks-strip"];

/** Extract the CSS declaration body for a selector (matches inside comma lists). */
function getRuleBody(css: string, selector: string): string {
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const rules = noComments.match(/([^{}]*)\{([^{}]*)\}/g) ?? [];
    for (const rule of rules) {
        const m = rule.match(/^([^{]*)\{([\s\S]*)\}$/);
        if (!m) continue;
        const selectors = m[1]
            .trim()
            .split(",")
            .map((s) => s.trim());
        if (selectors.includes(selector)) return m[2];
    }
    throw new Error(`Selector ${selector} not found`);
}

function getDeclaration(ruleBody: string, prop: string): string | null {
    const match = ruleBody.match(new RegExp(`${prop}\\s*:\\s*([^;]+);`));
    return match ? match[1].trim() : null;
}

describe("overview remaining scrollbar sites contract (13)", () => {
    let css = "";

    beforeAll(() => {
        css = sass.compile(OVERVIEW_SCSS, { loadPaths: [FRONTEND_DIR] }).css;
    });

    test("两处容器不再声明 scrollbar-width（该属性在 Chromium≥121 禁用自绘滚条）", () => {
        for (const scope of SCOPES) {
            const body = getRuleBody(css, scope);
            expect(getDeclaration(body, "scrollbar-width")).toBeNull();
        }
    });

    test("两处容器横向滚动能力不变（overflow-x: auto）", () => {
        for (const scope of SCOPES) {
            const body = getRuleBody(css, scope);
            expect(getDeclaration(body, "overflow-x")).toBe("auto");
        }
    });

    test("两处容器并入统一自绘块：6px 细轨 + 3px 圆角 + 2px 内缩", () => {
        for (const scope of SCOPES) {
            const bar = getRuleBody(css, `${scope}::-webkit-scrollbar`);
            expect(getDeclaration(bar, "height")).toBe("6px");
            const thumb = getRuleBody(css, `${scope}::-webkit-scrollbar-thumb`);
            expect(getDeclaration(thumb, "border-radius")).toBe("3px");
            expect(getDeclaration(thumb, "margin")).toBe("2px");
        }
    });

    test("空闲透明 + 容器 hover 显形（低对比主题 token，四主题自动跟随）", () => {
        for (const scope of SCOPES) {
            const idleThumb = getRuleBody(css, `${scope}::-webkit-scrollbar-thumb`);
            expect(getDeclaration(idleThumb, "background-color")).toBe("transparent");
            const hoverThumb = getRuleBody(css, `${scope}:hover::-webkit-scrollbar-thumb`);
            expect(getDeclaration(hoverThumb, "background-color")).toBe("var(--scrollbar-thumb-color)");
            const thumbHover = getRuleBody(css, `${scope}::-webkit-scrollbar-thumb:hover`);
            expect(getDeclaration(thumbHover, "background-color")).toBe("var(--scrollbar-thumb-hover-color)");
        }
    });

    test("甘特轨道布局不被本包改动（min-width 560px 网格与行结构保留）", () => {
        const row = getRuleBody(css, ".session-overview-timeline-row");
        expect(getDeclaration(row, "min-width")).toBe("560px");
        expect(getDeclaration(row, "grid-template-columns")).toBe("210px minmax(0, 1fr)");
    });
});
