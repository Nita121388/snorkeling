// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Compiled-SCSS contract test for the unified 24px tab bar (task 12-07-tab-content-width).
// Tab 药丸、左侧/右侧图标按钮必须同一视觉档（24px 高、距底 4px），
// 否则重演「Tab 32px vs 图标 22px」的高低不齐（用户 2026-12-08 报障）。
// Run: npx vitest run frontend/app/tab/tabbar-height-style.test.ts

import path from "node:path";
import * as sass from "sass";
import { beforeAll, describe, expect, test } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const FRONTEND_DIR = path.join(REPO_ROOT, "frontend");
const TAB_SCSS = path.join(REPO_ROOT, "frontend/app/tab/tab.scss");
const TABBAR_SCSS = path.join(REPO_ROOT, "frontend/app/tab/tabbar.scss");
const SESSION_OVERVIEW_SCSS = path.join(REPO_ROOT, "frontend/app/session-overview/session-overview.scss");
const WORKSPACE_SWITCHER_SCSS = path.join(REPO_ROOT, "frontend/app/tab/workspaceswitcher.scss");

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

describe("unified 24px tab bar height contract", () => {
    let tabCss = "";
    let tabbarCss = "";
    let sessionOverviewCss = "";
    let workspaceSwitcherCss = "";

    beforeAll(() => {
        tabCss = sass.compile(TAB_SCSS, { loadPaths: [FRONTEND_DIR] }).css;
        tabbarCss = sass.compile(TABBAR_SCSS, { loadPaths: [FRONTEND_DIR] }).css;
        sessionOverviewCss = sass.compile(SESSION_OVERVIEW_SCSS, { loadPaths: [FRONTEND_DIR] }).css;
        workspaceSwitcherCss = sass.compile(WORKSPACE_SWITCHER_SCSS, { loadPaths: [FRONTEND_DIR] }).css;
    });

    test("tab bar container shrinks to 36px and tabs sit 4px above the bottom edge", () => {
        const wrapper = getRuleBody(tabbarCss, ".tab-bar-wrapper");
        expect(getDeclaration(wrapper, "height")).toBe("max(36px, 36px * var(--zoomfactor-inv))");
        const bar = getRuleBody(tabbarCss, ".tab-bar-wrapper .tab-bar");
        expect(getDeclaration(bar, "height")).toBe("24px");
        expect(getDeclaration(bar, "margin-bottom")).toBe("4px");
        const tabsWrapper = getRuleBody(tabbarCss, ".tab-bar-wrapper .tabs-wrapper");
        expect(getDeclaration(tabsWrapper, "height")).toBe("24px");
    });

    test("tab pill fills the 24px bar", () => {
        const tab = getRuleBody(tabCss, ".tab");
        expect(getDeclaration(tab, "height")).toBe("100%");
    });

    test("left/right icon buttons match the 24px tier", () => {
        const overviewButton = getRuleBody(sessionOverviewCss, ".session-overview-tabbutton");
        expect(getDeclaration(overviewButton, "height")).toBe("24px");
        const switcher = getRuleBody(workspaceSwitcherCss, ".workspace-switcher-button");
        expect(getDeclaration(switcher, "height")).toBe("24px");
    });
});
