// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1231-tsunami-menu-i18n（2026-12-31 第 103 轮）：tsunami 右键菜单 4 项文案 i18n 契约。
//
// 回归背景：tsunami.tsx 的 tsunamiItems（ContextMenuItem[]）4 个 label 是对象字面量
// 硬编码英文（Stop WaveApp / Restart WaveApp / Restart WaveApp and Force Rebuild /
// Remix WaveApp in Builder），逃过 scan-hardcoded 闸门（只扫 JSX text/attr）。
// 同文件其余文案已走 i18n.t；本契约锁两件事：
//   1. 源码不再含带引号的硬编码英文 label，且 4 处走 tsunami:menu.*；
//   2. en/zh locale menu 段 4 键齐、en 与原文逐字一致、zh 为中文且与 en 不同。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/tsunami.json";
import zh from "@/i18n/locales/zh/tsunami.json";

const tsunamiSource = readFileSync(join(import.meta.dirname, "tsunami.tsx"), "utf8");

const MENU_KEYS = ["stop", "restart", "restartRebuild", "remix"] as const;
const EN_EXPECTED = {
    stop: "Stop WaveApp",
    restart: "Restart WaveApp",
    restartRebuild: "Restart WaveApp and Force Rebuild",
    remix: "Remix WaveApp in Builder",
} as const;

describe("tsunami 右键菜单 i18n 契约", () => {
    it("源码契约：4 个菜单 label 不走硬编码英文，改走 tsunami:menu.*", () => {
        expect(tsunamiSource).not.toContain('"Stop WaveApp"');
        expect(tsunamiSource).not.toContain('"Restart WaveApp"');
        expect(tsunamiSource).not.toContain('"Restart WaveApp and Force Rebuild"');
        expect(tsunamiSource).not.toContain('"Remix WaveApp in Builder"');
        for (const key of MENU_KEYS) {
            expect(tsunamiSource).toContain(`i18n.t("tsunami:menu.${key}")`);
        }
    });

    it("locale 契约：en/zh menu 键齐、en 逐字一致、zh 为中文且与 en 不同", () => {
        for (const key of MENU_KEYS) {
            expect(en.menu[key]).toBe(EN_EXPECTED[key]);
            expect(typeof zh.menu[key]).toBe("string");
            expect(zh.menu[key]).not.toBe(en.menu[key]);
            expect(zh.menu[key]).toMatch(/[\u4e00-\u9fff]/);
        }
    });
});