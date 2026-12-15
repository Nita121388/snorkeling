// Copyright 2026, Command Levine Inc.
// SPDX-License-Identifier: Apache-2.0

// 判据测试（12-16-block-header-tooltip-i18n）：Block 头部图标按钮 tooltip 原为 9 处
// 硬编码英文（More/Close/Split Horizontally…），同文件上下文菜单早已走
// i18n.t("block:headerMenu.*")，zh 界面每个块头悬浮都弹英文。本测试锁定四个契约：
//   1. 源码不再含这些英文字面量（改走 headerMenu 词条）；
//   2. 新键 en 逐字等于原字面量（en 界面观感零变化）；
//   3. zh 非空且 en 不含 CJK（zh 界面弹中文）；
//   4. en/zh 键集一致（check-parity 的最小闭环）。

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import enBlock from "./locales/en/block.json";
import zhBlock from "./locales/zh/block.json";

const REPO_ROOT = path.resolve(__dirname, "../..");
const HEADER_TSX = path.join(REPO_ROOT, "frontend/app/block/blockframe-header.tsx");

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const OUTLAWED_LITERALS = [
    'title: "Split Horizontally"',
    'title: "Split Vertically"',
    'title: "Show in Tab"',
    'title: "Add to Layout"',
    '? "Restore as Block" : "Merge into Previous Block"',
    '? "Close Preview" : "Close"',
    "`More (${realItems} hidden)`",
];

describe("12-16 block header tooltip i18n: 源码无硬编码英文 title", () => {
    test("blockframe-header.tsx 不再含被 i18n 化前的英文字面量", () => {
        const src = readFileSync(HEADER_TSX, "utf8");
        for (const literal of OUTLAWED_LITERALS) {
            expect(src.includes(literal), `应不再出现: ${literal}`).toBe(false);
        }
    });

    test("More 按钮的两处 title 均走 headerMenu.more / moreHidden", () => {
        const src = readFileSync(HEADER_TSX, "utf8");
        expect(src.includes('t("block:headerMenu.more")')).toBe(true);
        expect(src.includes('i18n.t("block:headerMenu.moreHidden", { count: realItems })')).toBe(true);
    });
});

describe("12-16 block header tooltip i18n: 词条契约", () => {
    const en = enBlock.headerMenu as Record<string, string>;
    const zh = zhBlock.headerMenu as Record<string, string>;

    test("新增键 en 逐字等于原字面量（en 观感零变化）", () => {
        expect(en.splitHorizontally).toBe("Split Horizontally");
        expect(en.splitVertically).toBe("Split Vertically");
        expect(en.more).toBe("More");
        expect(en.addToLayout).toBe("Add to Layout");
        expect(en.restoreAsBlock).toBe("Restore as Block");
        expect(en.mergeIntoPreviousBlock).toBe("Merge into Previous Block");
        expect(en.close).toBe("Close");
        expect(en.moreHidden).toBe("More ({{count}} hidden)");
    });

    test("新增/复用键 zh 非空；en 不含 CJK", () => {
        const keys = [
            "splitHorizontally",
            "splitVertically",
            "more",
            "moreHidden",
            "addToLayout",
            "restoreAsBlock",
            "mergeIntoPreviousBlock",
            "close",
            "showInTab",
            "closePreview",
        ];
        for (const key of keys) {
            expect(typeof en[key], `en.${key}`).toBe("string");
            expect((en[key] as string).length).toBeGreaterThan(0);
            expect(CJK_RE.test(en[key] as string), `en.${key} 应无 CJK`).toBe(false);
            expect(typeof zh[key], `zh.${key}`).toBe("string");
            expect((zh[key] as string).length).toBeGreaterThan(0);
        }
    });

    test("en/zh block.json 键集一致", () => {
        const flat = (obj: Record<string, unknown>, prefix = ""): string[] =>
            Object.entries(obj).flatMap(([k, v]) =>
                typeof v === "object" && v !== null ? flat(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]
            );
        expect(flat(enBlock)).toEqual(flat(zhBlock));
    });
});
