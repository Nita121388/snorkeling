// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Compiled-SCSS contract test for "看板滚动条美化" (task 12-10-overview-scrollbar-aesthetics,
// loop N12-1216-overview-scrollbar-aesthetics)。用户 2026-12-10 原话：
// 「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」。
// 根因：Chromium ≥ 121 里 `scrollbar-width: thin`（.session-overview-board）会禁用
// ::-webkit-scrollbar 自绘样式（app.scss 的 4px 细条），回退到贯穿整边的原生滚条；
// body 虽走自绘但无空闲弱化。修法：board 去掉 scrollbar-width，两容器统一
// 6px 细轨 + 圆角 + 低对比 + 空闲隐藏、容器 hover 显形。
// Run: npx vitest run frontend/app/session-overview/overview-scrollbar-style.test.ts

import path from "node:path";
import * as sass from "sass";
import { beforeAll, describe, expect, test } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const FRONTEND_DIR = path.join(REPO_ROOT, "frontend");
const OVERVIEW_SCSS = path.join(REPO_ROOT, "frontend/app/session-overview/session-overview.scss");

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

describe("overview board scrollbar aesthetics contract (12-10)", () => {
    let css = "";

    beforeAll(() => {
        css = sass.compile(OVERVIEW_SCSS, { loadPaths: [FRONTEND_DIR] }).css;
    });

    test("board 不再声明 scrollbar-width（该属性在 Chromium≥121 禁用自绘滚条，是粗长原生条的根因）", () => {
        const board = getRuleBody(css, ".session-overview-board");
        expect(getDeclaration(board, "scrollbar-width")).toBeNull();
    });

    test("横/纵两容器滚条统一 6px 细轨 + 圆角", () => {
        for (const scope of [".session-overview-board", ".session-overview-body"]) {
            const bar = getRuleBody(css, `${scope}::-webkit-scrollbar`);
            expect(getDeclaration(bar, "width")).toBe("6px");
            expect(getDeclaration(bar, "height")).toBe("6px");
            const thumb = getRuleBody(css, `${scope}::-webkit-scrollbar-thumb`);
            expect(getDeclaration(thumb, "border-radius")).toBe("3px");
            expect(getDeclaration(thumb, "margin")).toBe("2px");
        }
    });

    test("空闲隐藏（thumb 透明）+ 容器 hover 显形（低对比主题变量）", () => {
        for (const scope of [".session-overview-board", ".session-overview-body"]) {
            const idleThumb = getRuleBody(css, `${scope}::-webkit-scrollbar-thumb`);
            expect(getDeclaration(idleThumb, "background-color")).toBe("transparent");
            const hoverThumb = getRuleBody(css, `${scope}:hover::-webkit-scrollbar-thumb`);
            expect(getDeclaration(hoverThumb, "background-color")).toBe("var(--scrollbar-thumb-color)");
        }
    });

    test("board 的 snap 与 overscroll 行为不被本包改动", () => {
        const board = getRuleBody(css, ".session-overview-board");
        expect(getDeclaration(board, "scroll-snap-type")).toBe("x proximity");
        expect(getDeclaration(board, "overscroll-behavior-x")).toBe("contain");
        expect(getDeclaration(board, "overflow-x")).toBe("auto");
    });
});
