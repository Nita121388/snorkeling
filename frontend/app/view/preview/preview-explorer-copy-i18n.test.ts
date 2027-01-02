// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1102d-explorer-copy-i18n（2027-01-02 第 133 轮）：preview-explorer 内容搜索右键菜单文案 i18n 契约。
//
// 回归背景：preview-explorer.tsx 的内容搜索分组/命中上下文菜单 label（Copy File
// Location ×2 / Copy Text Location）是对象字面量硬编码英文，逃过 scan-hardcoded
// 闸门（只扫 JSX text/attr——i18n 盲区根因）。同文件 17 处早已走 i18n.t；本契约锁：
//   1. 源码不再含这些带引号的硬编码英文串，i18n.t 调用数不减少（既有 17 + 新 3 = 20）；
//   2. 新键 preview:menu.copyFileLocation / copyTextLocation 在 en/zh 双语存在，
//      en 逐字原文、zh 为中文；menu 键组不回退（115 轮既有键仍在）。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/preview.json";
import zh from "@/i18n/locales/zh/preview.json";

const explorerSource = readFileSync(join(import.meta.dirname, "preview-explorer.tsx"), "utf8");

const HARD_CODED_LITERALS = ['"Copy File Location"', '"Copy Text Location"', '"Copy Folder Location"'];

const COPY_LOCATION_KEYS = ["copyFileLocation", "copyTextLocation", "copyFolderLocation"] as const;

describe("preview-explorer 复制位置菜单文案 i18n 契约", () => {
    it("源码契约：3 处菜单 label 不再硬编码英文，改走 preview:menu.*", () => {
        for (const literal of HARD_CODED_LITERALS) {
            expect(explorerSource, `preview-explorer.tsx 不应再含硬编码 ${literal}`).not.toContain(literal);
        }
        const i18nCalls = explorerSource.match(/i18n\.t\(/g) ?? [];
        expect(i18nCalls.length, "i18n.t 总调用数应 ≥ 22（改前 17 + 新 5）").toBeGreaterThanOrEqual(22);
        const previewCalls = explorerSource.match(/i18n\.t\("preview:/g) ?? [];
        expect(previewCalls.length, "preview 命名空间调用数应 ≥ 20（改前 15 + 新 5）").toBeGreaterThanOrEqual(20);
        for (const key of COPY_LOCATION_KEYS) {
            expect(explorerSource, `源码应引用 menu.${key}`).toContain(`preview:menu.${key}`);
        }
    });

    it("locale 契约：新键双语存在、en 逐字、zh 中文；menu 键组不回退", () => {
        for (const key of COPY_LOCATION_KEYS) {
            expect(en.menu[key], `en.menu.${key} 缺失`).toBeTruthy();
            expect(zh.menu[key], `zh.menu.${key} 缺失`).toBeTruthy();
        }
        expect(en.menu.copyFileLocation).toBe("Copy File Location");
        expect(en.menu.copyTextLocation).toBe("Copy Text Location");
        expect(en.menu.copyFolderLocation).toBe("Copy Folder Location");
        for (const key of COPY_LOCATION_KEYS) {
            expect(zh.menu[key], `zh.menu.${key} 应为中文`).toMatch(/[\u4e00-\u9fff]/);
            expect(zh.menu[key] !== en.menu[key], `zh.menu.${key} 不应照抄 en`).toBe(true);
        }
        // 115 轮 preview-directory-utils 建的 menu 键组不回退（抽既有键存在性，不断言全键集）。
        for (const legacy of ["previewHere", "copyFullPath", "copyFileName", "export"] as const) {
            expect(en.menu[legacy], `en.menu.${legacy} 回退丢失`).toBeTruthy();
            expect(zh.menu[legacy], `zh.menu.${legacy} 回退丢失`).toBeTruthy();
        }
    });
});
