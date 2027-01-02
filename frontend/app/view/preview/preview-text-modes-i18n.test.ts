// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1102f-htmlopenmode-i18n 契约（2027-01-03，i18n 盲区清理续）：
// HtmlOpenModeEntries 的英文 label 曾直出 4 个消费点（preview-model tooltip/菜单 ×3
// + preview-directory-utils 的 `HTML: ${entry.label}` 模板——105 轮 dirutils 清理的漏网）。
// 本契约锁两件事：
//   1. 源码契约：entries 不再携带 label/description 字面量（label 改 htmlOpenModeLabel
//      调用期 i18n.t；description 无消费方已删），dirutils 不再含硬编码 "HTML: " 前缀；
//   2. locale 契约：preview:htmlOpenMode 3 键 en 逐字原文（en 界面观感零变化）、
//      zh 自然中文、键集相等、htmlOpenModeLabel 在 initI18n("en") 后逐 id 返回 en 值。

import { readFileSync } from "fs";
import { join } from "path";
import { beforeAll, describe, expect, it } from "vitest";
import { htmlOpenModeLabel, type HtmlOpenMode } from "./preview-text-modes";
import { initI18n } from "@/i18n/config";

const modesSource = readFileSync(join(import.meta.dirname, "preview-text-modes.ts"), "utf8");
const dirutilsSource = readFileSync(join(import.meta.dirname, "preview-directory-utils.tsx"), "utf8");
const enPreview = JSON.parse(readFileSync(join(import.meta.dirname, "../../../i18n/locales/en/preview.json"), "utf8"));
const zhPreview = JSON.parse(readFileSync(join(import.meta.dirname, "../../../i18n/locales/zh/preview.json"), "utf8"));

beforeAll(async () => {
    await initI18n("en");
});

const ExpectedEn: Record<HtmlOpenMode, string> = {
    source: "Source",
    preview: "Internal Preview",
    system: "System Default App",
};

describe("html open mode i18n 契约", () => {
    it("源码契约：entries 无 label/description 字面量，dirutils 无硬编码 HTML: 前缀，4 消费点走 helper", () => {
        for (const literal of ['label: "Source"', 'label: "Internal Preview"', 'label: "System Default App"']) {
            expect(modesSource.includes(literal), `硬编码英文回归：${literal}`).toBe(false);
        }
        expect(modesSource.includes("description:"), "entry description 死数据不应复活").toBe(false);
        expect(dirutilsSource.includes("HTML: "), "dirutils 不应再含硬编码 HTML: 前缀模板").toBe(false);
        // preview-model 的三个消费点都改走 htmlOpenModeLabel（tooltip×2 + 菜单）。
        const modelSource = readFileSync(join(import.meta.dirname, "preview-model.tsx"), "utf8");
        expect(modelSource.includes("entry.label"), "preview-model 消费点应改走 helper").toBe(false);
        expect(modelSource.includes("currentHtmlEntry.label"), "preview-model 消费点应改走 helper").toBe(false);
        const callCount = modelSource.split("htmlOpenModeLabel(").length - 1;
        expect(callCount).toBeGreaterThanOrEqual(3);
    });

    it("locale 契约：htmlOpenMode 3 键 en 逐字、zh 自然中文、键集相等，helper 在 en 下逐 id 返回 en 值", () => {
        const enGroup = enPreview.htmlOpenMode;
        const zhGroup = zhPreview.htmlOpenMode;
        for (const [id, en] of Object.entries(ExpectedEn) as [HtmlOpenMode, string][]) {
            expect(enGroup[id], `en.htmlOpenMode.${id}`).toBe(en);
            const zh = zhGroup[id];
            expect(typeof zh === "string" && zh.length > 0, `zh.htmlOpenMode.${id} 非空`).toBe(true);
            expect(zh).not.toBe(en);
            expect(/[\u4e00-\u9fff]/.test(zh), `zh.htmlOpenMode.${id} 应含中文`).toBe(true);
            expect(htmlOpenModeLabel(id), `htmlOpenModeLabel(${id}) 在 en 基线下应返回逐字原文`).toBe(en);
        }
        expect(Object.keys(enGroup).sort()).toEqual(Object.keys(ExpectedEn).sort());
        expect(Object.keys(zhGroup).sort()).toEqual(Object.keys(ExpectedEn).sort());
    });
});
