// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1102f-markdown-placeholder-i18n（2027-01-03 第 146 轮）：markdown 块编辑器
// 空态 placeholder i18n 契约。
//
// 回归背景：markdown.tsx 的 getSlashFormatInfo 里 16 处 placeholder 字面量
// （Heading 1-6 / List item ×2 / To-do / Quote / Note / Warning / Tip / Code /
// Table / "Type '/' for commands"）是对象字面量硬编码英文，逃过 scan-hardcoded
// 闸门（只扫 JSX text/attr——i18n 盲区根因）。同文件 :1190 起已迁 element:markdown.*；
// 本契约锁两件事：
//   1. 16 处 placeholder 字面量不回归，全部改走 element:markdown.placeholder.*（10 键）；
//   2. en/zh placeholder 子组键集齐、en 逐字一致、zh 为中文且与 en 不同、{{level}} 插值不丢。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/element.json";
import zh from "@/i18n/locales/zh/element.json";

const markdownSource = readFileSync(join(import.meta.dirname, "markdown.tsx"), "utf8");

const PLACEHOLDER_KEYS = [
    "headingLevel",
    "listItem",
    "todo",
    "quote",
    "calloutNote",
    "calloutWarning",
    "calloutTip",
    "code",
    "table",
    "typeSlashCommands",
] as const;

describe("markdown 块编辑器 placeholder i18n 契约", () => {
    it("源码契约：16 处 placeholder 字面量不回归，改走 element:markdown.placeholder.*", () => {
        const hardCoded = [
            '"Heading 1"',
            '"Heading 2"',
            '"Heading 3"',
            '"Heading 4"',
            '"Heading 5"',
            '"Heading 6"',
            '"List item"',
            '"To-do"',
            '"Quote"',
            '"Note"',
            '"Warning"',
            '"Tip"',
            '"Code"',
            '"Table"',
            `"Type '/' for commands"`,
        ];
        for (const literal of hardCoded) {
            expect(markdownSource, `markdown.tsx 应不再含硬编码 ${literal}`).not.toContain(literal);
        }
        // 全部 10 键被引用，headingLevel 6 次（heading-1..6），listItem 2 次（ul/ol），总调用 ≥ 16。
        for (const key of PLACEHOLDER_KEYS) {
            expect(markdownSource, `源码应引用 placeholder.${key}`).toContain(`element:markdown.placeholder.${key}`);
        }
        expect(markdownSource.split("element:markdown.placeholder.headingLevel").length - 1).toBe(6);
        expect(markdownSource.split("element:markdown.placeholder.listItem").length - 1).toBe(2);
        const total = markdownSource.split("element:markdown.placeholder.").length - 1;
        expect(total).toBeGreaterThanOrEqual(16);
    });

    it("locale 契约：en 逐字原文、zh 自然中文、键集相等、{{level}} 双语保留", () => {
        const enExpected: Record<string, string> = {
            headingLevel: "Heading {{level}}",
            listItem: "List item",
            todo: "To-do",
            quote: "Quote",
            calloutNote: "Note",
            calloutWarning: "Warning",
            calloutTip: "Tip",
            code: "Code",
            table: "Table",
            typeSlashCommands: "Type '/' for commands",
        };
        expect(Object.keys(en.markdown.placeholder).sort()).toEqual([...PLACEHOLDER_KEYS].sort());
        expect(Object.keys(zh.markdown.placeholder).sort()).toEqual([...PLACEHOLDER_KEYS].sort());
        for (const key of PLACEHOLDER_KEYS) {
            expect(en.markdown.placeholder[key], `en.${key} 应为逐字原文`).toBe(enExpected[key]);
            expect(zh.markdown.placeholder[key], `zh.${key} 应为非空中文翻译`).toMatch(/[\u4e00-\u9fff]/);
            expect(zh.markdown.placeholder[key] !== en.markdown.placeholder[key], `zh.${key} 不应照抄 en`).toBe(true);
        }
        expect(en.markdown.placeholder.headingLevel).toContain("{{level}}");
        expect(zh.markdown.placeholder.headingLevel).toContain("{{level}}");
    });
});
