// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1231-refresh-status-icon-i18n 契约（2026-12-31）：refresh-status-icon 整模块 i18n。
// 背景：STATUS_CONFIG 的 ariaLabel、tooltip 分支与 formatElapsed/formatCountdown 相对时间串
// 都是对象字面量/局部变量赋值——scan-hardcoded 只扫 JSX text/attr 全部逃逸
// （同 N-1231-refresh-overview-i18n 前科）。zh UI 下 aisessions 头部出现英文 tooltip。
// 本契约锁两件事：① 源码无硬编码英文文案且走 element:refreshStatus.* 键（render 期求值，
// 不冻结 locale）；② en/zh 双语键组齐全，en 与迁移前逐字一致（观感零变化）、zh 为中文。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const source = readFileSync(join(import.meta.dirname, "refresh-status-icon.tsx"), "utf8");
const enElement = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../i18n/locales/en/element.json"), "utf8")
);
const zhElement = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../i18n/locales/zh/element.json"), "utf8")
);

describe("refresh-status-icon i18n 契约", () => {
    it("源码：无硬编码英文文案（带引号字面量形态），全部走 element:refreshStatus.* 键（i18n.t 求值）", () => {
        // 锁「用户可见字面量」而非注释：注释里出现 Auto-refresh interval 等技术词是合法的。
        expect(source).not.toMatch(/"Up to date"/);
        expect(source).not.toMatch(/"Syncing sessions…"/);
        expect(source).not.toMatch(/"Refresh failed/);
        expect(source).not.toMatch(/"Auto-refresh in /);
        expect(source).not.toMatch(/"Last synced /);
        expect(source).not.toMatch(/"just now"/);
        expect(source).not.toMatch(/"Connection error"/);
        expect(source).not.toMatch(/`[^`]*s ago`/);
        expect(source).not.toMatch(/"Data may be stale"/);
        expect(source).toContain("element:refreshStatus.");
        expect(source).toContain("i18n.t(");
    });

    it("locale：refreshStatus 键组 en/zh 齐全，en 逐字一致、zh 为中文", () => {
        const en = enElement.refreshStatus ?? {};
        const zh = zhElement.refreshStatus ?? {};
        const enKeys = Object.keys(en);
        expect(enKeys.length).toBeGreaterThanOrEqual(10);
        expect(Object.keys(zh)).toEqual(enKeys);
        expect(en.tooltipSyncingSessions).toBe("Syncing sessions…");
        expect(en.tooltipRefreshFailed).toBe("Refresh failed — click to retry");
        expect(en.tooltipUpToDate).toBe("Up to date");
        expect(en.timeJustNow).toBe("just now");
        expect(en.tooltipAutoRefreshIn).toBe("Auto-refresh in {{time}} (last: {{last}})");
        for (const key of enKeys) {
            expect(zh[key]).toBeTruthy();
            expect(/[\u4e00-\u9fff]/.test(zh[key])).toBe(true);
        }
        expect(zh.tooltipSyncingSessions).not.toBe(en.tooltipSyncingSessions);
    });
});
