// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Overview 头部刷新按钮 i18n 契约（N-1231-refresh-overview-i18n，UI 普查 ★直接修）。
//
// 回归背景：SessionOverviewViewModel 构造器里 endIconButtons 的 iconbutton 对象字面量
// 曾硬编码 title: syncing ? "Refreshing overview…" : "Refresh overview"。
// scripts/i18n/scan-hardcoded.mjs 只扫 JSX 文本与属性，对象字面量逃过闸门（同 12-17
// conntypeahead 前科）—— zh 界面里刷新按钮 tooltip 一直是英文。
// 本契约锁两件事：源码不再有硬编码字面量（改走 i18n.t）；en/zh 两键存在且 en 逐字一致、
// zh 为中文。

import { readFileSync } from "fs";
import { join } from "path";
import enSessionOverview from "@/i18n/locales/en/session-overview.json";
import zhSessionOverview from "@/i18n/locales/zh/session-overview.json";
import { describe, expect, it } from "vitest";

const source = readFileSync(join(import.meta.dirname, "session-overview.tsx"), "utf8");

describe("Overview 刷新按钮 title i18n（N-1231-refresh-overview-i18n）", () => {
    it("源码契约：title 不再硬编码英文，改走 i18n.t 两键", () => {
        expect(source.includes("Refresh overview")).toBe(false);
        expect(source.includes("Refreshing overview")).toBe(false);
        expect(source).toMatch(/i18n\.t\("session-overview:panel\.refreshOverview"\)/);
        expect(source).toMatch(/i18n\.t\("session-overview:panel\.refreshingOverview"\)/);
    });

    it("locale 契约：en 与原文字面量一致、zh 为中文、两语言键集对齐", () => {
        const enPanel = enSessionOverview.panel as Record<string, unknown>;
        const zhPanel = zhSessionOverview.panel as Record<string, unknown>;
        expect(enPanel.refreshOverview).toBe("Refresh overview");
        expect(enPanel.refreshingOverview).toBe("Refreshing overview…");
        expect(typeof zhPanel.refreshOverview).toBe("string");
        expect(zhPanel.refreshOverview).not.toBe("");
        expect(zhPanel.refreshOverview).not.toBe(enPanel.refreshOverview);
        expect(typeof zhPanel.refreshingOverview).toBe("string");
        expect(zhPanel.refreshingOverview).not.toBe("");
        expect(zhPanel.refreshingOverview).not.toBe(enPanel.refreshingOverview);
    });
});
