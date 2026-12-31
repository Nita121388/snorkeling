// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1101-term-menu-i18n（2027-01-01 第 109 轮）：term 右键菜单/会话菜单文案 i18n 契约。
//
// 回归背景：term-model.ts 的 ContextMenuItem label（以及 MessageModal children）是
// 对象字面量硬编码英文（Copy / Copy Logical Line / ... / Save Session As... /
// Failed to save session scrollback），逃过 scan-hardcoded 闸门（只扫 JSX text/attr，
// 对象字面量属性不进任何分支——i18n 盲区根因）。同文件 hoverCard/env/failureCopy
// 早已走 i18n.t；本契约锁两件事：
//   1. 源码不再含这些带引号的硬编码英文串，且 25 处走 term:contextMenu.* / term:sessionMenu.*；
//   2. en/zh locale 两键组齐、en 与原文逐字一致、zh 为中文且与 en 不同、插值占位符不丢。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/term.json";
import zh from "@/i18n/locales/zh/term.json";

const termModelSource = readFileSync(join(import.meta.dirname, "term-model.ts"), "utf8");

// 改前 25 处硬编码原文（1372-1810 区间，两处 ×2 复用同键）。
const HARD_CODED_LITERALS = [
    "Copy",
    "Copy Logical Line",
    "Copy Selection as One Line",
    "Send to Wave AI",
    "Open in Preview",
    "Open File in Default App",
    "Show in Folder",
    "Copy File Path",
    "Open URL in External Browser",
    "Paste",
    "Copy Session Debug Info",
    "Show Terminal Environment…",
    "Open Agent Folder",
    "Copy Agent Session ID",
    "Open Session Detail",
    "Edit Agent Session Note...",
    "Copy Terminal Session ID",
    "Split Horizontally",
    "Split Vertically",
    "File Browser",
    "Save Session As...",
    "Failed to save session scrollback: ${errorMessage}",
    "No scrollback content to save.",
];

const CONTEXT_MENU_KEYS = [
    "copy",
    "copyLogicalLine",
    "copySelectionOneLine",
    "sendToWaveAi",
    "openInPreview",
    "openFileInDefaultApp",
    "showInFolder",
    "copyFilePath",
    "openUrlExternal",
    "paste",
] as const;

const SESSION_MENU_KEYS = [
    "copySessionDebugInfo",
    "showTerminalEnvironment",
    "openAgentFolder",
    "copyAgentSessionId",
    "openSessionDetail",
    "editAgentSessionNote",
    "copyTerminalSessionId",
    "splitHorizontally",
    "splitVertically",
    "fileBrowser",
    "saveSessionAs",
    "scrollbackSaveFailed",
    "scrollbackNoContent",
] as const;

describe("term 右键菜单/会话菜单 i18n 契约", () => {
    it("源码契约：25 处菜单/提示串不走硬编码英文，改走 term:contextMenu.*/term:sessionMenu.*", () => {
        for (const literal of HARD_CODED_LITERALS) {
            // 带引号形态逐条不回归（模板串锁反引号前缀，避免误伤注释/日志）。
            expect(termModelSource, literal).not.toContain(`"${literal}"`);
        }
        expect(termModelSource).not.toContain("`Failed to save session scrollback: ${errorMessage}`");
        // 23 键全部在源码被引用（×2 复用键出现两次，总数 ≥ 25 处调用）。
        let calls = 0;
        for (const key of CONTEXT_MENU_KEYS) {
            const ref = `i18n.t("term:contextMenu.${key}")`;
            expect(termModelSource, ref).toContain(ref);
            calls += termModelSource.split(ref).length - 1;
        }
        for (const key of SESSION_MENU_KEYS) {
            const ref = `i18n.t("term:sessionMenu.${key}"`;
            expect(termModelSource, ref).toContain(ref);
            calls += termModelSource.split(ref).length - 1;
        }
        expect(calls).toBeGreaterThanOrEqual(25);
    });

    it("locale 契约：en/zh 两键组齐、en 逐字一致、zh 为中文且与 en 不同、{{error}} 占位符不丢", () => {
        const enExpected: Record<string, string> = {
            copy: "Copy",
            copyLogicalLine: "Copy Logical Line",
            copySelectionOneLine: "Copy Selection as One Line",
            sendToWaveAi: "Send to Wave AI",
            openInPreview: "Open in Preview",
            openFileInDefaultApp: "Open File in Default App",
            showInFolder: "Show in Folder",
            copyFilePath: "Copy File Path",
            openUrlExternal: "Open URL in External Browser",
            paste: "Paste",
            copySessionDebugInfo: "Copy Session Debug Info",
            showTerminalEnvironment: "Show Terminal Environment…",
            openAgentFolder: "Open Agent Folder",
            copyAgentSessionId: "Copy Agent Session ID",
            openSessionDetail: "Open Session Detail",
            editAgentSessionNote: "Edit Agent Session Note...",
            copyTerminalSessionId: "Copy Terminal Session ID",
            splitHorizontally: "Split Horizontally",
            splitVertically: "Split Vertically",
            fileBrowser: "File Browser",
            saveSessionAs: "Save Session As...",
            scrollbackSaveFailed: "Failed to save session scrollback: {{error}}",
            scrollbackNoContent: "No scrollback content to save.",
        };
        expect(Object.keys(en.contextMenu).sort()).toEqual([...CONTEXT_MENU_KEYS].sort());
        expect(Object.keys(en.sessionMenu).sort()).toEqual([...SESSION_MENU_KEYS].sort());
        expect(Object.keys(zh.contextMenu).sort()).toEqual([...CONTEXT_MENU_KEYS].sort());
        expect(Object.keys(zh.sessionMenu).sort()).toEqual([...SESSION_MENU_KEYS].sort());
        const enGroups = { ...en.contextMenu, ...en.sessionMenu } as Record<string, string>;
        const zhGroups = { ...zh.contextMenu, ...zh.sessionMenu } as Record<string, string>;
        for (const [key, value] of Object.entries(enExpected)) {
            const enValue = enGroups[key];
            const zhValue = zhGroups[key];
            expect(enValue, `en.${key}`).toBe(value);
            expect(zhValue, `zh.${key} 与 en 不同且含中文`).not.toBe(enValue);
            expect(zhValue).toMatch(/[\u4e00-\u9fff]/);
        }
        expect(en.sessionMenu.scrollbackSaveFailed).toContain("{{error}}");
        expect(zh.sessionMenu.scrollbackSaveFailed).toContain("{{error}}");
    });
});
