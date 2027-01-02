// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1102b-term-init-start-i18n（2027-01-02 第 125 轮）：term-init-start.ts header 状态按钮 title i18n 契约。
//
// 回归背景：term-init-start.ts 里 3 处状态按钮 title（「Checking Controller Status…」导出常量 /
// "Click to Start " + (isCmd ? "Command" : "Shell") 拼接 / "Redraw TUI"）是硬编码英文，
// 经 term-model.ts:564 decideHeaderStatusButton 渲染为 iconbutton tooltip——i18n 盲区 term 族
// 最后独立片（对象字面量/常量不进 scan-hardcoded）。本契约锁两件事：
//   1. 源码不再含带引号的硬编码 title，改走 term:statusTip.*（函数调用期 i18n.t 求值，
//      不冻结 locale；导出常量 UnknownControllerStatusTitle 已移除）；
//   2. en/zh statusTip 键组齐、en 逐字一致（含省略号 …）、zh 含中文且与 en 不同。

import { readFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { i18n, initI18n } from "@/i18n/config";
import en from "@/i18n/locales/en/term.json";
import zh from "@/i18n/locales/zh/term.json";
import { decideHeaderStatusButton } from "./term-init-start";

const termInitStartSource = readFileSync(join(import.meta.dirname, "term-init-start.ts"), "utf8");

// 改前 3 处硬编码原文（:55 / :84 拼接 / :89）。
const HARD_CODED_LITERALS = ['"Checking Controller Status…', '"Click to Start ', '"Redraw TUI"'];

const INIT_START_KEYS = [
    "checkingControllerStatus",
    "clickToStartCommand",
    "clickToStartShell",
    "redrawTui",
] as const;

beforeEach(async () => {
    await initI18n("en");
});

describe("term-init-start header 状态按钮 i18n 契约", () => {
    it("源码契约：3 处硬编码 title 不回归，改走 term:statusTip.* 且调用期求值", () => {
        for (const literal of HARD_CODED_LITERALS) {
            expect(termInitStartSource, literal).not.toContain(literal);
        }
        expect(termInitStartSource).not.toContain("UnknownControllerStatusTitle");
        for (const key of INIT_START_KEYS) {
            expect(termInitStartSource, key).toContain(`"term:statusTip.${key}"`);
        }
        // 三分支行为：en 基线值来自 i18n.t 而非字面量。
        expect(decideHeaderStatusButton(null, true)).toEqual({
            icon: "refresh",
            title: i18n.t("term:statusTip.checkingControllerStatus"),
            action: "start-if-absent",
        });
        expect(decideHeaderStatusButton({ shellprocstatus: "init" }, true)).toEqual({
            icon: "play",
            title: i18n.t("term:statusTip.clickToStartCommand"),
            action: "start-if-absent",
        });
        expect(decideHeaderStatusButton({ shellprocstatus: "init" }, false)).toEqual({
            icon: "play",
            title: i18n.t("term:statusTip.clickToStartShell"),
            action: "start-if-absent",
        });
        expect(decideHeaderStatusButton({ shellprocstatus: "running" }, true)).toEqual({
            icon: "refresh",
            title: i18n.t("term:statusTip.redrawTui"),
            action: "redraw",
        });
        expect(decideHeaderStatusButton({ shellprocstatus: "done" }, true)?.title).toBe(i18n.t("term:statusTip.redrawTui"));
        expect(decideHeaderStatusButton({ shellprocstatus: "weird" }, true)).toBeNull();
    });

    it("locale 契约：en 逐字一致（含 …）、zh 含中文且与 en 不同、statusTip 键集相等", () => {
        const enExpected: Record<string, string> = {
            checkingControllerStatus: "Checking Controller Status…",
            clickToStartCommand: "Click to Start Command",
            clickToStartShell: "Click to Start Shell",
            redrawTui: "Redraw TUI",
        };
        for (const key of INIT_START_KEYS) {
            const enValue = en.statusTip[key];
            const zhValue = zh.statusTip[key];
            expect(enValue, `en.${key}`).toBe(enExpected[key]);
            expect(zhValue, `zh.${key} 非空`).toBeTruthy();
            expect(zhValue, `zh.${key} 与 en 不同`).not.toBe(enValue);
            expect(zhValue, `zh.${key} 含中文`).toMatch(/[\u4e00-\u9fff]/);
        }
        // 省略号 … 双语原样保留（不是 ASCII 三点）。
        expect(en.statusTip.checkingControllerStatus.endsWith("…")).toBe(true);
        expect(zh.statusTip.checkingControllerStatus.endsWith("…")).toBe(true);
        // 两语言键集完整相等（防只加一侧）。
        expect(Object.keys(en.statusTip).sort()).toEqual(Object.keys(zh.statusTip).sort());
    });
});
