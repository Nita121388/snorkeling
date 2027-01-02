// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1102-term-settings-menu-i18n（2027-01-02 第 114 轮）：term 设置工具栏菜单文案 i18n 契约。
//
// 回归背景：term-model.ts 的设置工具栏菜单（主题/字号/字体默认项、透明度、光标样式、
// 菜单组标题）是对象字面量硬编码英文，逃过 scan-hardcoded 闸门（只扫 JSX text/attr，
// 对象字面量属性不进任何分支——i18n 盲区根因）。同文件 109 轮已迁 contextMenu/sessionMenu；
// 本契约锁两件事：
//   1. 源码不再含这些带引号的硬编码英文串，且 18 处走 term:termMenu.*；
//   2. en/zh locale 两键组齐、en 与原文逐字一致、zh 为中文且与 en 不同、插值占位符不丢。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/term.json";
import zh from "@/i18n/locales/zh/term.json";

const termModelSource = readFileSync(join(import.meta.dirname, "term-model.ts"), "utf8");

// 改前 18 处硬编码原文（1815-2030 区间，两处 "Default" 复用同键）。
const HARD_CODED_LITERALS = [
    "Default",
    "Transparent Background",
    "No Transparency",
    "Block",
    "Block (Blinking)",
    "Bar",
    "Bar (Blinking)",
    "Underline",
    "Underline (Blinking)",
    "Themes",
    "Font Size",
    "Font Family",
    "Cursor",
    "Transparency",
];

// 拼接形态的默认项（"Default (" 在 2041+ 区间还有一处分片 3 残留，锁完整表达式形态）。
const HARD_CODED_CONCATS = [
    '"Default (" + (termThemes[defaultThemeName]',
    '"Default (" + defaultFontSize',
    '"Default (" + defaultFontFamily',
];

const TERM_MENU_KEYS = [
    "defaultWithName",
    "default",
    "transparentBackground",
    "noTransparency",
    "defaultWithSize",
    "defaultWithFamily",
    "cursorBlock",
    "cursorBlockBlink",
    "cursorBar",
    "cursorBarBlink",
    "cursorUnderline",
    "cursorUnderlineBlink",
    "themes",
    "fontSize",
    "fontFamily",
    "cursor",
    "transparency",
] as const;

describe("term 设置工具栏菜单 i18n 契约", () => {
    it("源码契约：18 处设置菜单串不走硬编码英文，改走 term:termMenu.*", () => {
        for (const literal of HARD_CODED_LITERALS) {
            // 带引号形态逐条不回归。
            expect(termModelSource, literal).not.toContain(`"${literal}"`);
        }
        for (const concat of HARD_CODED_CONCATS) {
            expect(termModelSource, concat).not.toContain(concat);
        }
        // 17 键全部在源码被引用（default ×2 处复用，总数 ≥ 18 处调用）。
        let calls = 0;
        for (const key of TERM_MENU_KEYS) {
            const ref = `i18n.t("term:termMenu.${key}"`;
            expect(termModelSource, ref).toContain(ref);
            calls += termModelSource.split(ref).length - 1;
        }
        expect(calls).toBeGreaterThanOrEqual(18);
    });

    it("locale 契约：en/zh termMenu 键组齐、en 逐字一致、zh 为中文且与 en 不同、插值占位符不丢", () => {
        const enExpected: Record<string, string> = {
            defaultWithName: "Default ({{name}})",
            default: "Default",
            transparentBackground: "Transparent Background",
            noTransparency: "No Transparency",
            defaultWithSize: "Default ({{size}}px)",
            defaultWithFamily: "Default ({{family}})",
            cursorBlock: "Block",
            cursorBlockBlink: "Block (Blinking)",
            cursorBar: "Bar",
            cursorBarBlink: "Bar (Blinking)",
            cursorUnderline: "Underline",
            cursorUnderlineBlink: "Underline (Blinking)",
            themes: "Themes",
            fontSize: "Font Size",
            fontFamily: "Font Family",
            cursor: "Cursor",
            transparency: "Transparency",
        };
        expect(Object.keys(en.termMenu).sort()).toEqual([...TERM_MENU_KEYS].sort());
        expect(Object.keys(zh.termMenu).sort()).toEqual([...TERM_MENU_KEYS].sort());
        for (const [key, value] of Object.entries(enExpected)) {
            const enValue = en.termMenu[key];
            const zhValue = zh.termMenu[key];
            expect(enValue, `en.${key}`).toBe(value);
            expect(zhValue, `zh.${key} 与 en 不同且含中文`).not.toBe(enValue);
            expect(zhValue).toMatch(/[\u4e00-\u9fff]/);
        }
        const placeholders: Record<string, string> = {
            defaultWithName: "{{name}}",
            defaultWithSize: "{{size}}",
            defaultWithFamily: "{{family}}",
        };
        for (const [key, ph] of Object.entries(placeholders)) {
            expect(en.termMenu[key]).toContain(ph);
            expect(zh.termMenu[key]).toContain(ph);
        }
    });
});
