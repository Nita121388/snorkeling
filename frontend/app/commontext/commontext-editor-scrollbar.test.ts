// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Compiled-SCSS / source contract test for CommonText compose editor scrollbar
// (INBOX 2026-12-15 #32):
//  1) 展开态编辑器必须显式声明 overflow-y（原来只设 inline maxHeight，滚动完全依赖默认值）；
//  2) 编辑器作用域滚动条必须比全局 4px / thumb alpha 0.15 更醒目（≥6px，三主题 thumb alpha ≥0.3）；
//  3) 收起态溢出时有右侧渐隐提示（isCollapsedEditorOverflowing 判据）。
// Run: npx vitest run frontend/app/commontext/commontext-editor-scrollbar.test.ts

import { readFileSync } from "node:fs";
import path from "node:path";
import * as sass from "sass";
import { describe, expect, it } from "vitest";
import { isCollapsedEditorOverflowing } from "./commontext-editor-size";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const MODAL_SCSS = path.join(REPO_ROOT, "frontend/app/modals/modal.scss");
const THEME_SCSS = path.join(REPO_ROOT, "frontend/app/theme.scss");
const COMPOSE_TSX = path.join(REPO_ROOT, "frontend/app/commontext/commontext-compose-modal.tsx");

function compileScss(file: string): string {
    return sass.compile(file, { loadPaths: [path.join(REPO_ROOT, "frontend")] }).css;
}

function alphaOf(rgba: string): number {
    const m = rgba.match(/rgba\([^)]*,\s*([\d.]+)\s*\)/);
    return m ? Number(m[1]) : 1;
}

describe("CommonText compose editor 滚动条（#32）", () => {
    const modalCss = compileScss(MODAL_SCSS);
    const themeCss = compileScss(THEME_SCSS);

    it("编辑器作用域声明 8px 滚动条 + 主题 thumb token", () => {
        expect(modalCss).toContain("textarea[data-commontext-composer]::-webkit-scrollbar");
        const block = modalCss.slice(
            modalCss.indexOf("textarea[data-commontext-composer]::-webkit-scrollbar {")
        );
        expect(block).toMatch(/width:\s*8px/);
        expect(modalCss).toContain("var(--commontext-editor-scrollbar-thumb)");
    });

    it("三套主题的 thumb alpha 均 ≥ 0.3（深色底可辨识）", () => {
        const thumbs = [...themeCss.matchAll(/--commontext-editor-scrollbar-thumb:\s*([^;]+);/g)].map((m) =>
            m[1].trim()
        );
        expect(thumbs.length).toBeGreaterThanOrEqual(3);
        for (const t of thumbs) {
            expect(alphaOf(t)).toBeGreaterThanOrEqual(0.3);
        }
    });

    it("展开态显式 overflow-y-auto；收起态溢出有渐隐提示", () => {
        const src = readFileSync(COMPOSE_TSX, "utf8");
        expect(src).toContain("overflow-y-auto overflow-x-hidden");
        expect(src).toContain("data-commontext-editor-overflow");
        expect(src).toContain("isCollapsedEditorOverflowing");
    });

    it("isCollapsedEditorOverflowing 判据", () => {
        expect(isCollapsedEditorOverflowing(400, 200)).toBe(true);
        expect(isCollapsedEditorOverflowing(200, 200)).toBe(false);
        expect(isCollapsedEditorOverflowing(201, 200)).toBe(false);
    });
});
