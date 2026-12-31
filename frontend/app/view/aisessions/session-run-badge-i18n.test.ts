// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1231-session-run-badge-i18n 契约（2026-12-31，i18n 盲区候选 6）：
// session-run-badge-view.ts 与 session-run-badge.tsx 两文件原先 0 处 i18n——运行徽章
// label（Chat / Running / Thinking / Replying / Tool / Background / Error）与 tooltip
// ~14 串硬编码英文全部逃过 scan-hardcoded 闸门（纯 .ts 返回串 + 局部变量赋值，闸门只扫
// JSX text/attr）。本契约锁两件事：
//   1. 源码契约：带引号/模板的硬编码英文不再出现，aisessions:runBadge.* / aisessions:run.*
//      调用齐全，引用的键在 en/zh locale 中都存在；
//   2. locale 契约：runBadge 组 en/zh 键集相等、en 逐字保持迁移前原文、zh 为自然中文且含
//      相同插值占位符；复用的 run.* 标签键两语言齐备。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const viewSource = readFileSync(join(import.meta.dirname, "session-run-badge-view.ts"), "utf8");
const badgeSource = readFileSync(join(import.meta.dirname, "session-run-badge.tsx"), "utf8");
const bothSource = viewSource + "\n" + badgeSource;
const enAisessions = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../../i18n/locales/en/aisessions.json"), "utf8")
);
const zhAisessions = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../../i18n/locales/zh/aisessions.json"), "utf8")
);

// 迁移前 en 原文逐字（含标点）——en 界面观感零变化。
const ExpectedEnRunBadge: Record<string, string> = {
    chat: "Chat",
    guiChatTitle: "GUI chat is running in this session",
    jumpSuffix: " — click to jump to block",
    liveBlockTitle: "This session has a live block in the app — click to jump to block",
    toolPlain: "Tool",
    headlessInProgress: "Headless run in progress — {{label}}; closing this view does not interrupt it",
    headlessFinished: "Headless run finished its turn — the agent stays warm in the background",
    headlessFailed: "Headless run failed",
};

// 复用的既有 run.* 标签键（thinking/replying/running/background/error/tool: {{name}}）。
const ReusedRunKeys = ["thinking", "replying", "running", "background", "error", "tool"];

function placeholders(s: string): string[] {
    return [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();
}

describe("源码契约：两文件硬编码英文清零 + runBadge/run i18n 调用齐全", () => {
    it("带引号/模板的硬编码英文不再出现，i18n 前缀调用数达标且键在 locale 中存在", () => {
        const forbidden = [
            'label: "Chat"',
            'title: "GUI chat is running in this session"',
            'label: "Running"',
            'title: "This session has a live block in the app — click to jump to block"',
            "— click to jump to block`",
            'label = "Running"',
            'label = "Thinking"',
            'label = "Replying"',
            'label = "Tool"',
            "Tool: ${run.toolName}",
            "`Headless run in progress — ",
            'label: "Background"',
            'title: "Headless run finished its turn — the agent stays warm in the background"',
            'label: "Error"',
            '"Headless run failed"',
        ];
        for (const pat of forbidden) {
            expect(bothSource.includes(pat), `硬编码残留：${pat}`).toBe(false);
        }
        const runBadgeCalls = bothSource.match(/aisessions:runBadge\.[a-zA-Z]+/g) ?? [];
        expect(runBadgeCalls.length).toBeGreaterThanOrEqual(8);
        const runCalls = bothSource.match(/aisessions:run\.[a-zA-Z]+/g) ?? [];
        expect(runCalls.length).toBeGreaterThanOrEqual(6);
        // 源码引用的每个键在两语言 locale 中都存在（防键名笔误）。
        for (const m of bothSource.matchAll(/aisessions:(runBadge|run)\.([a-zA-Z]+)/g)) {
            const group = m[1];
            const key = m[2];
            expect(enAisessions[group]?.[key], `en 缺键 ${group}.${key}`).toBeDefined();
            expect(zhAisessions[group]?.[key], `zh 缺键 ${group}.${key}`).toBeDefined();
        }
    });
});

describe("locale 契约：runBadge 键组 en/zh 对齐 + en 逐字 + zh 中文 + 复用 run 标签键", () => {
    it("runBadge 键集相等、en 逐字保持原文、zh 自然中文同占位符、run 标签键双语齐备", () => {
        const en = enAisessions.runBadge as Record<string, string>;
        const zh = zhAisessions.runBadge as Record<string, string>;
        expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
        expect(Object.keys(en).sort()).toEqual(Object.keys(ExpectedEnRunBadge).sort());
        for (const [key, expected] of Object.entries(ExpectedEnRunBadge)) {
            expect(en[key], `en runBadge.${key} 需逐字一致`).toBe(expected);
            expect(zh[key], `zh runBadge.${key} 应与 en 不同`).not.toBe(expected);
            expect(/[\u4e00-\u9fff]/.test(zh[key]), `zh runBadge.${key} 应含中文`).toBe(true);
            expect(placeholders(zh[key]), `zh runBadge.${key} 占位符应与 en 一致`).toEqual(
                placeholders(expected)
            );
        }
        // 复用的既有 run.* 标签键：两语言都有且非空。
        for (const key of ReusedRunKeys) {
            expect(enAisessions.run?.[key], `en 缺 run.${key}`).toBeTruthy();
            expect(zhAisessions.run?.[key], `zh 缺 run.${key}`).toBeTruthy();
        }
    });
});
