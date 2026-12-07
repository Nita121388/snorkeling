// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Compiled-SCSS contract test for Tab-ized Block ("inline-tab") floating menus.
// Guards against the flex-column + max-height + overflow-y: auto compression trap:
// without `flex-shrink: 0` (or `flex: 0 0 ...` / `flex: none`), fixed-height items
// shrink down to single-line content height (~16px) once item count exceeds max-height.
// Run: npx vitest run frontend/app/block/inlinetab-menu-style.test.ts

import path from "node:path";
import * as sass from "sass";
import { beforeAll, describe, expect, test } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const BLOCK_SCSS = path.join(REPO_ROOT, "frontend/app/block/block.scss");
const FRONTEND_DIR = path.join(REPO_ROOT, "frontend");

/**
 * Extract the top-level CSS declaration body for an exact class selector from compiled CSS.
 * Throws if the selector is missing so regressions never pass silently.
 */
function getRuleBody(css: string, selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m");
    const match = css.match(re);
    if (!match) {
        throw new Error(`Selector ${selector} not found in compiled block.scss`);
    }
    return match[1];
}

function preventsFlexShrink(ruleBody: string): boolean {
    // Explicit flex-shrink: 0
    if (/(?:^|;)\s*flex-shrink\s*:\s*0(?:\s*;|\s*$)/m.test(ruleBody)) {
        return true;
    }
    // Shorthand flex: none
    if (/(?:^|;)\s*flex\s*:\s*none(?:\s*;|\s*$)/m.test(ruleBody)) {
        return true;
    }
    // Shorthand flex: <grow> 0 [<basis>]
    if (/(?:^|;)\s*flex\s*:\s*\S+\s+0(?:\s+\S+)?(?:\s*;|\s*$)/m.test(ruleBody)) {
        return true;
    }
    return false;
}

describe("inline-tab floating menu compiled SCSS contract", () => {
    let compiledCss = "";

    beforeAll(() => {
        const result = sass.compile(BLOCK_SCSS, { loadPaths: [FRONTEND_DIR] });
        compiledCss = result.css;
    });

    test(".inline-tab-block-dropdown-item keeps 30px height and cannot shrink under overflow", () => {
        const menuRule = getRuleBody(compiledCss, ".inline-tab-block-dropdown-menu");
        expect(menuRule).toMatch(/overflow-y\s*:\s*auto/);
        expect(menuRule).toMatch(/max-height\s*:/);

        const itemRule = getRuleBody(compiledCss, ".inline-tab-block-dropdown-item");
        expect(itemRule).toMatch(/(?:^|;)\s*height\s*:\s*30px\b/m);
        expect(preventsFlexShrink(itemRule)).toBe(true);
    });

    test(".inline-tab-block-addmenu-item keeps 30px height and cannot shrink under overflow", () => {
        const menuRule = getRuleBody(compiledCss, ".inline-tab-block-addmenu");
        expect(menuRule).toMatch(/overflow-y\s*:\s*auto/);
        expect(menuRule).toMatch(/max-height\s*:/);

        const itemRule = getRuleBody(compiledCss, ".inline-tab-block-addmenu-item");
        expect(itemRule).toMatch(/(?:^|;)\s*height\s*:\s*30px\b/m);
        expect(preventsFlexShrink(itemRule)).toBe(true);
    });
});
