// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1102-term-status-tip-i18n（2027-01-02 第 116 轮）：term 头部/状态提示文案 i18n 契约。
//
// 回归背景：term-model.ts 的头部 tooltip / 状态 iconbutton title / 右键菜单 ternary 项 /
// scrollback 错误 fallback 共 17 处硬编码英文，是对象字面量或局部赋值，逃过 scan-hardcoded
// 闸门（只扫 JSX text/attr——i18n 盲区根因）。同文件 109/114/115 轮已迁
// contextMenu/sessionMenu/termMenu/advMenu 四组键；本契约锁：
//   1. 源码不再含这些带引号的硬编码英文串（含 3 个 ternary-in-object 形态与 1 个 fallback），
//      且改走 term:statusTip.*；
//   2. en/zh locale 两键组齐、en 与原文逐字一致（含 em dash/括号/句点）、zh 为中文且与 en 不同、
//      exitCode/openUrlWithHost 双语占位符 {{code}}/{{host}} 不丢。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/term.json";
import zh from "@/i18n/locales/zh/term.json";

const termModelSource = readFileSync(join(import.meta.dirname, "term-model.ts"), "utf8");
// 第 125 轮（N-1102b-term-init-start-i18n）把 header 状态按钮 3 串也接进 term:statusTip 组，
// 引用点在 term-init-start.ts 而非 term-model.ts——本契约的必要同步。
const termInitStartSource = readFileSync(join(import.meta.dirname, "term-init-start.ts"), "utf8");
const INIT_START_KEYS = ["checkingControllerStatus", "clickToStartCommand", "clickToStartShell", "redrawTui"] as const;

// 改前 17 处硬编码原文（含 em dash 的 3 条 shell/WebGL 状态与 fallback）。
const HARD_CODED_LITERALS = [
    '"Click to copy full path"',
    '"Switch back to Terminal"',
    '"Switch to Wave App"',
    '"Restarting Command"',
    '"Command Exited Successfully"',
    '"Exit Code: "',
    '"Multi Input ON"',
    '"Input will be sent to all connected terminals (click to disable)"',
    '"No shell integration — Wave AI unable to run commands."',
    '"Shell ready — Wave AI can run commands in this terminal."',
    '"WebGL not supported"',
    '"WebGL enabled (click to disable)"',
    '"WebGL disabled (click to enable)"',
    '"An unknown error occurred"',
    '"Restart Agent Session"',
    '"Restart Shell"',
];

// 3 个 ternary-in-object / 拼接形态（1500 / 1533 / 2024；3714 同型）。
const HARD_CODED_TERNARIES = [
    '"Open URL (" + hoveredURL.hostname + ")"',
    'magnified ? "Un-Magnify Block" : "Magnify Block"',
    'isAgentBlock ? "Restart Agent Session" : "Restart Shell"',
];

const STATUS_TIP_KEYS = [
    "clickToCopyFullPath",
    "switchBackToTerminal",
    "switchToWaveApp",
    "restartingCommand",
    "commandExitedSuccessfully",
    "exitCode",
    "multiInputON",
    "multiInputTooltip",
    "noShellIntegration",
    "shellReady",
    "webglNotSupported",
    "webglEnabled",
    "webglDisabled",
    "openUrlWithHost",
    "openUrl",
    "unMagnifyBlock",
    "magnifyBlock",
    "restartAgentSession",
    "restartShell",
    "unknownError",
] as const;
const ALL_STATUS_TIP_KEYS = [...STATUS_TIP_KEYS, ...INIT_START_KEYS];

// en 键 → 改前原文（逐字，含标点/em dash/括号）。
const EN_ORIGINALS: Record<(typeof ALL_STATUS_TIP_KEYS)[number], string> = {
    clickToCopyFullPath: "Click to copy full path",
    switchBackToTerminal: "Switch back to Terminal",
    switchToWaveApp: "Switch to Wave App",
    restartingCommand: "Restarting Command",
    commandExitedSuccessfully: "Command Exited Successfully",
    exitCode: "Exit Code: {{code}}",
    multiInputON: "Multi Input ON",
    multiInputTooltip: "Input will be sent to all connected terminals (click to disable)",
    noShellIntegration: "No shell integration — Wave AI unable to run commands.",
    shellReady: "Shell ready — Wave AI can run commands in this terminal.",
    webglNotSupported: "WebGL not supported",
    webglEnabled: "WebGL enabled (click to disable)",
    webglDisabled: "WebGL disabled (click to enable)",
    openUrlWithHost: "Open URL ({{host}})",
    openUrl: "Open URL",
    unMagnifyBlock: "Un-Magnify Block",
    magnifyBlock: "Magnify Block",
    restartAgentSession: "Restart Agent Session",
    restartShell: "Restart Shell",
    unknownError: "An unknown error occurred",
    checkingControllerStatus: "Checking Controller Status…",
    clickToStartCommand: "Click to Start Command",
    clickToStartShell: "Click to Start Shell",
    redrawTui: "Redraw TUI",
};

describe("term 状态/提示文案 i18n 契约", () => {
    it("源码契约：17 处状态/提示串不走硬编码英文，改走 term:statusTip.*", () => {
        for (const literal of [...HARD_CODED_LITERALS, ...HARD_CODED_TERNARIES]) {
            expect(termModelSource, `term-model.ts 不应再含硬编码 ${literal}`).not.toContain(literal);
        }
        const i18nCalls = termModelSource.match(/i18n\.t\("term:statusTip\./g) ?? [];
        expect(i18nCalls.length, "term:statusTip 调用数应 ≥ 17").toBeGreaterThanOrEqual(17);
        // 引用键必须在 en/zh 双语都存在（源码引用即用户可见，缺键即回退键名）。
        for (const key of STATUS_TIP_KEYS) {
            expect(termModelSource, `源码应引用 statusTip.${key}`).toContain(`"term:statusTip.${key}"`);
        }
        for (const key of INIT_START_KEYS) {
            expect(termInitStartSource, `term-init-start.ts 应引用 statusTip.${key}`).toContain(`term:statusTip.${key}`);
        }
        expect(Object.keys(en.statusTip).sort()).toEqual([...ALL_STATUS_TIP_KEYS].sort());
        expect(Object.keys(zh.statusTip).sort()).toEqual([...ALL_STATUS_TIP_KEYS].sort());
    });

    it("locale 契约：en 逐字原文 + zh 自然中文 + 键集相等 + 插值占位符", () => {
        for (const key of ALL_STATUS_TIP_KEYS) {
            expect(en.statusTip[key], `en.${key} 应为逐字原文`).toBe(EN_ORIGINALS[key]);
            expect(zh.statusTip[key], `zh.${key} 应为非空中文翻译`).toMatch(/[\u4e00-\u9fff]/);
            expect(zh.statusTip[key] !== en.statusTip[key], `zh.${key} 不应照抄 en`).toBe(true);
        }
        expect(en.statusTip.exitCode).toContain("{{code}}");
        expect(zh.statusTip.exitCode).toContain("{{code}}");
        expect(en.statusTip.openUrlWithHost).toContain("{{host}}");
        expect(zh.statusTip.openUrlWithHost).toContain("{{host}}");
    });
});
