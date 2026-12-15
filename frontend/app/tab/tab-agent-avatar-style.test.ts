// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Compiled-SCSS contract test for "App Tab 栏 agent 头像去掉边框" (task 12-10-tab-agent-avatar-no-border,
// loop N9-1216-tab-agent-avatar-no-border)。用户 2026-12-10 原话需求：
// Tab 栏上的 agent 头像小方块不显示 border，纯 emoji/图标呈现（同时去掉 4% 底色，
// 否则残留浅底仍是一个"盒子"观感）。
// Run: npx vitest run frontend/app/tab/tab-agent-avatar-style.test.ts

import path from "node:path";
import * as sass from "sass";
import { beforeAll, describe, expect, test } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const FRONTEND_DIR = path.join(REPO_ROOT, "frontend");
const TAB_SCSS = path.join(REPO_ROOT, "frontend/app/tab/tab.scss");

/** Extract the CSS declaration body for an exact class selector from compiled CSS. */
function getRuleBody(css: string, selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m");
    const match = css.match(re);
    if (!match) {
        throw new Error(`Selector ${selector} not found`);
    }
    return match[1];
}

function getDeclaration(ruleBody: string, prop: string): string | null {
    const match = ruleBody.match(new RegExp(`${prop}\\s*:\\s*([^;]+);`));
    return match ? match[1].trim() : null;
}

describe("tab agent avatar borderless contract (12-10)", () => {
    let tabCss = "";

    beforeAll(() => {
        tabCss = sass.compile(TAB_SCSS, { loadPaths: [FRONTEND_DIR] }).css;
    });

    test("Tab 栏 agent 头像无 border（用户需求本体）", () => {
        const avatar = getRuleBody(tabCss, ".tab-agent-avatar");
        expect(getDeclaration(avatar, "border")).toBe("none");
    });

    test("头像不留底色（纯 emoji/图标呈现，不残留盒子观感）", () => {
        const avatar = getRuleBody(tabCss, ".tab-agent-avatar");
        expect(getDeclaration(avatar, "background")).toBeNull();
    });

    test("边界不变：状态圆点描边保留；+N 计数徽标本包不动", () => {
        // 状态圆点的 1px 描边保障它在任意底色上可辨，与头像边框是两回事，必须保留。
        const dot = getRuleBody(tabCss, ".tab-agent-avatar-dot");
        expect(getDeclaration(dot, "border")).toBe("1px solid var(--main-bg-color)");
        // +N 溢出徽标是计数 chip（语义≠头像），本包不动；锁死现状防误伤。
        const overflow = getRuleBody(tabCss, ".tab-agent-overflow");
        expect(getDeclaration(overflow, "border")).toBe("1px solid var(--border-color)");
    });
});
