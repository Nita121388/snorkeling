// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1101-clipboard-menu-i18n（2027-01-01 第 112 轮）：剪贴板上下文菜单文案 i18n 契约。
//
// 回归背景：app.tsx 的 Electron 剪贴板上下文菜单（ContextMenuItem label：
// Cut / Copy / Paste / Open Clipboard URL ({{host}})）是对象字面量硬编码英文，
// 逃过 scan-hardcoded 闸门（只扫 JSX text/attr，对象字面量属性不进任何分支——
// i18n 盲区根因）。common:contextMenu 键组已有 saveImage 先例。本契约锁两件事：
//   1. 源码不再含这些带引号的硬编码英文串，且 4 处走 common:contextMenu.*；
//   2. en/zh 两键组齐、en 与原文逐字一致、zh 为中文且与 en 不同、{{host}} 占位符不丢。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/common.json";
import zh from "@/i18n/locales/zh/common.json";

const appSource = readFileSync(join(import.meta.dirname, "app.tsx"), "utf8");

// 改前 4 处硬编码原文（190-206 区间）。
const HARD_CODED_LITERALS = ['label: "Cut"', 'label: "Copy"', 'label: "Paste"', "Open Clipboard URL ("];

const CLIPBOARD_MENU_KEYS = ["cut", "copy", "paste", "openClipboardUrl"] as const;

describe("剪贴板上下文菜单 i18n 契约", () => {
    it("源码契约：4 处菜单串不走硬编码英文，改走 common:contextMenu.*", () => {
        for (const literal of HARD_CODED_LITERALS) {
            expect(appSource, literal).not.toContain(literal);
        }
        let calls = 0;
        for (const key of CLIPBOARD_MENU_KEYS) {
            const ref = `i18n.t("common:contextMenu.${key}"`;
            expect(appSource, ref).toContain(ref);
            calls += appSource.split(ref).length - 1;
        }
        expect(calls).toBeGreaterThanOrEqual(4);
        // 插值必须传 host，不能丢占位符上下文。
        expect(appSource).toContain("common:contextMenu.openClipboardUrl\", { host: clipboardURL.hostname })");
    });

    it("locale 契约：en/zh 两键组齐、en 逐字一致、zh 为中文且与 en 不同、{{host}} 占位符不丢", () => {
        const enExpected: Record<string, string> = {
            cut: "Cut",
            copy: "Copy",
            paste: "Paste",
            openClipboardUrl: "Open Clipboard URL ({{host}})",
        };
        expect(Object.keys(en.contextMenu).sort()).toEqual(["copy", "cut", "openClipboardUrl", "paste", "saveImage"]);
        expect(Object.keys(zh.contextMenu).sort()).toEqual(["copy", "cut", "openClipboardUrl", "paste", "saveImage"]);
        for (const [key, value] of Object.entries(enExpected)) {
            const enValue = en.contextMenu[key];
            const zhValue = zh.contextMenu[key];
            expect(enValue, `en.${key}`).toBe(value);
            expect(zhValue, `zh.${key} 与 en 不同且含中文`).not.toBe(enValue);
            expect(zhValue).toMatch(/[\u4e00-\u9fff]/);
        }
        expect(en.contextMenu.openClipboardUrl).toContain("{{host}}");
        expect(zh.contextMenu.openClipboardUrl).toContain("{{host}}");
    });
});
