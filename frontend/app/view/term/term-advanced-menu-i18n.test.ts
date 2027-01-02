// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1102-term-advanced-menu-i18n（2027-01-02 第 115 轮）：term Advanced 子菜单文案 i18n 契约。
//
// 回归背景：term-model.ts 的 Advanced 子菜单（Allow Bracketed Paste Mode / On-Off 三组 /
// Debug Connection 三档 / Session Durability 两分支 / Advanced / Close Toolbar）是对象字面量
// 硬编码英文，逃过 scan-hardcoded 闸门（只扫 JSX text/attr，对象字面量属性不进任何分支——
// i18n 盲区根因）。同文件 109 轮已迁 contextMenu/sessionMenu、114 轮已迁 termMenu；
// 本契约锁两件事：
//   1. 源码不再含这些带引号的硬编码英文串（含 2044 ternary 拼接形态），且改走 term:advMenu.*；
//   2. en/zh locale 两键组齐、en 与原文逐字一致、zh 为中文且与 en 不同、插值占位符不丢。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/term.json";
import zh from "@/i18n/locales/zh/term.json";

const termModelSource = readFileSync(join(import.meta.dirname, "term-model.ts"), "utf8");

// 改前 20 处硬编码原文（2031-2215 区间；On/Off/Session Durability 各复用同键）。
const HARD_CODED_LITERALS = [
    "Allow Bracketed Paste Mode",
    "On",
    "Off",
    "Clear Output On Restart",
    "Run On Startup",
    "Debug Connection",
    "Info",
    "Verbose",
    "Session Durability",
    "Restart Session in Standard Mode",
    "Restart Session in Durable Mode",
    "Advanced",
    "Close Toolbar",
];

// 2044 的 ternary 拼接形态（"Default (" + (defaultAllowBracketedPaste ? ... ) + ")"）。
const HARD_CODED_CONCATS = ['"Default (" + (defaultAllowBracketedPaste'];

const ADV_MENU_KEYS = [
    "allowBracketedPaste",
    "defaultWithState",
    "on",
    "off",
    "clearOutputOnRestart",
    "runOnStartup",
    "debugConnection",
    "info",
    "verbose",
    "sessionDurability",
    "restartStandard",
    "restartDurable",
    "advanced",
    "closeToolbar",
] as const;

describe("term Advanced 子菜单 i18n 契约", () => {
    it("源码契约：20 处 Advanced 子菜单串不走硬编码英文，改走 term:advMenu.*", () => {
        for (const literal of HARD_CODED_LITERALS) {
            // 带引号形态逐条不回归。
            expect(termModelSource, literal).not.toContain(`"${literal}"`);
        }
        for (const concat of HARD_CODED_CONCATS) {
            expect(termModelSource, concat).not.toContain(concat);
        }
        // 14 键全部在源码被引用（on ×3、off ×4、sessionDurability ×2 复用，总数 = 20 处调用）。
        let calls = 0;
        for (const key of ADV_MENU_KEYS) {
            const ref = `i18n.t("term:advMenu.${key}"`;
            expect(termModelSource, ref).toContain(ref);
            calls += termModelSource.split(ref).length - 1;
        }
        expect(calls).toBeGreaterThanOrEqual(20);
    });

    it("locale 契约：en/zh advMenu 键组齐、en 逐字一致、zh 为中文且与 en 不同、插值占位符不丢", () => {
        const enExpected: Record<string, string> = {
            allowBracketedPaste: "Allow Bracketed Paste Mode",
            defaultWithState: "Default ({{state}})",
            on: "On",
            off: "Off",
            clearOutputOnRestart: "Clear Output On Restart",
            runOnStartup: "Run On Startup",
            debugConnection: "Debug Connection",
            info: "Info",
            verbose: "Verbose",
            sessionDurability: "Session Durability",
            restartStandard: "Restart Session in Standard Mode",
            restartDurable: "Restart Session in Durable Mode",
            advanced: "Advanced",
            closeToolbar: "Close Toolbar",
        };
        expect(Object.keys(en.advMenu).sort()).toEqual([...ADV_MENU_KEYS].sort());
        expect(Object.keys(zh.advMenu).sort()).toEqual([...ADV_MENU_KEYS].sort());
        for (const [key, value] of Object.entries(enExpected)) {
            const enValue = en.advMenu[key];
            const zhValue = zh.advMenu[key];
            expect(enValue, `en.${key}`).toBe(value);
            expect(zhValue, `zh.${key} 与 en 不同且含中文`).not.toBe(enValue);
            expect(zhValue).toMatch(/[\u4e00-\u9fff]/);
        }
        // defaultWithState 双语都保留 {{state}} 占位符。
        expect(en.advMenu.defaultWithState).toContain("{{state}}");
        expect(zh.advMenu.defaultWithState).toContain("{{state}}");
    });
});
