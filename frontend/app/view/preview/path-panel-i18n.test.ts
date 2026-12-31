// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1231-path-panel-i18n 契约（2026-12-31，i18n 盲区候选 4）：
// path-panel-model 纯 .ts 工厂的分区标题/空态文案原先硬编码英文（对象字面量逃过
// scan-hardcoded——该闸门只扫 JSX text/attr），zh UI 的新建文件路径面板全英文。
// 本契约锁两件事：
//   1. 源码契约：不再出现带引号的英文文案，且 preview:pathPanel.* 调用齐全（7 处）；
//   2. locale 契约：en/zh 的 pathPanel 段 7 键齐全，en 逐字保持迁移前原文
//      （en 界面观感零变化），zh 为自然中文（与 en 不同且含 CJK）。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const modelSource = readFileSync(join(import.meta.dirname, "path-panel-model.ts"), "utf8");

const ExpectedEn: Record<string, string> = {
    search: "Search",
    pinned: "Pinned",
    frequent: "Frequent",
    recent: "Recent",
    emptySearch: "No matching paths.",
    emptyFrequent: "Paths you use often will show up here.",
    emptyRecent: "Directories and files you open will show up here.",
};
const enPreview = JSON.parse(readFileSync(join(import.meta.dirname, "../../../i18n/locales/en/preview.json"), "utf8"));
const zhPreview = JSON.parse(readFileSync(join(import.meta.dirname, "../../../i18n/locales/zh/preview.json"), "utf8"));

describe("path-panel-model i18n 契约", () => {
    it("源码契约：分区标题/空态无带引号硬编码英文，preview:pathPanel.* 调用齐全", () => {
        for (const literal of [
            'title: "Search"',
            'title: "Pinned"',
            'title: "Frequent"',
            'title: "Recent"',
            '"No matching paths."',
            '"Paths you use often will show up here."',
            '"Directories and files you open will show up here."',
        ]) {
            expect(modelSource.includes(literal), `硬编码英文回归：${literal}`).toBe(false);
        }
        const callCount = modelSource.split("preview:pathPanel.").length - 1;
        expect(callCount).toBeGreaterThanOrEqual(7);
    });

    it("locale 契约：pathPanel 7 键 en 逐字原文一致、zh 自然中文", () => {
        const enPanel = enPreview.pathPanel;
        const zhPanel = zhPreview.pathPanel;
        for (const [key, en] of Object.entries(ExpectedEn)) {
            expect(enPanel[key], `en.pathPanel.${key}`).toBe(en);
            const zh = zhPanel[key];
            expect(typeof zh === "string" && zh.length > 0, `zh.pathPanel.${key} 非空`).toBe(true);
            expect(zh).not.toBe(en);
            expect(/[\u4e00-\u9fff]/.test(zh), `zh.pathPanel.${key} 应含中文`).toBe(true);
        }
        expect(Object.keys(enPanel).sort()).toEqual(Object.keys(ExpectedEn).sort());
        expect(Object.keys(zhPanel).sort()).toEqual(Object.keys(ExpectedEn).sort());
    });
});
