// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 右侧 WidgetsBar 的 action 分发契约（任务 11-24-schedtask-entry-fix）。
//
// 回归点：需求是「点右侧定时任务 widget 打开 CommonText 同款弹窗」，不是建 Block。
// commit 8939d11f5 把入口做成 Overview 工具栏按钮，widget 仍走 blockdef 建块 —— 本文件锁定
// 「scheduledtasks:manager 这个 action 必须打开管理弹窗」这条链路。

// @vitest-environment jsdom

import { modalsModel } from "@/app/store/modalmodel";
import { globalStore } from "@/app/store/jotaiStore";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HeroRosterWidgetAction, runWidgetAction, ScheduledTaskManagerWidgetAction } from "./widget-actions";

function modalStack() {
    return globalStore.get(modalsModel.modalsAtom);
}

describe("runWidgetAction", () => {
    beforeEach(() => {
        while (modalsModel.hasOpenModals()) {
            modalsModel.popModal();
        }
    });

    it("scheduledtasks:manager 打开 ScheduledTaskManagerModal（不是建块）", () => {
        expect(ScheduledTaskManagerWidgetAction).toBe("scheduledtasks:manager");
        expect(runWidgetAction(ScheduledTaskManagerWidgetAction)).toBe(true);
        const stack = modalStack();
        expect(stack).toHaveLength(1);
        expect(stack[0].displayName).toBe("ScheduledTaskManagerModal");
    });

    it("hero:roster 打开 HeroRosterModal（不是建块，任务 12-08-hero-widget-modal）", () => {
        expect(HeroRosterWidgetAction).toBe("hero:roster");
        expect(runWidgetAction(HeroRosterWidgetAction)).toBe(true);
        const stack = modalStack();
        expect(stack).toHaveLength(1);
        expect(stack[0].displayName).toBe("HeroRosterModal");
    });

    it("未知 action 返回 false（保持既有 warn 语义）", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(runWidgetAction("nope:nothing")).toBe(false);
        expect(modalStack()).toHaveLength(0);
        warn.mockRestore();
    });
});

// 点击链路本身没法在 jsdom 里跑（widgets.tsx 要整张 store 图 + layout model），
// 所以用源码契约锁住「hero 点击开弹窗、不建块」这条回归线（任务 12-08-hero-widget-modal）。
describe("widgets.tsx hero 点击分支（源码契约）", () => {
    const src = readFileSync(join(__dirname, "widgets.tsx"), "utf8");

    function heroBranch(): string {
        // 定位点击分支（带 pushModal 的那段），而不是上面 isTargetWidget / hover 分支里的同名判断。
        const anchor = src.indexOf('modalsModel.pushModal("HeroRosterModal"');
        expect(anchor).toBeGreaterThan(-1);
        const start = src.lastIndexOf("widgetId === HeroWidgetId", anchor);
        expect(start).toBeGreaterThan(-1);
        return src.slice(start, anchor + 200);
    }

    it("deps 里有 closeHeroLaunchWindow（开弹窗前先收 hover 浮窗）", () => {
        const heroCalls = src.match(/closeHeroLaunchWindow\(\)/g) ?? [];
        // 至少两处：runWidgetAction 成功后的 hero 分支 + HeroWidgetId 兜底分支。
        expect(heroCalls.length).toBeGreaterThanOrEqual(2);
    });

    it("HeroWidgetId 分支推 HeroRosterModal，不再 createBlock 建名册块", () => {
        const branch = heroBranch();
        expect(branch).toContain('modalsModel.pushModal("HeroRosterModal"');
        expect(branch).not.toContain("createBlock");
        expect(branch).not.toContain('view: "hero"');
    });

    it("widgets.tsx 里已无 view=hero 的建块调用", () => {
        expect(src).not.toContain('view: "hero"');
    });
});
