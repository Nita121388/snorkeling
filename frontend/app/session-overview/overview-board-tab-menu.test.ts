// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 看板 Tab 列头右键 visibility 折算口径单测（task 11-28-overview-board-tab-column-menu）。
// 锁定：与 vtabbar.tsx 的 pickCollapseSwitchTarget / isTabHiddenFromBar 同一口径。

import { describe, expect, it } from "vitest";
import { resolveBoardTabMenuVisibility, type BoardTabColumnMenuContext } from "./overview-board-tab-menu";

function ctx(overrides: Partial<BoardTabColumnMenuContext> = {}): BoardTabColumnMenuContext {
    return {
        tabId: "tab-2",
        tabIds: ["tab-1", "tab-2", "tab-3"],
        activeTabId: "tab-1",
        openedThisLaunch: new Set(["tab-1", "tab-2"]),
        collapsedTabIds: new Set<string>(),
        unreadTabIds: new Set<string>(),
        renameAvailable: true,
        ...overrides,
    };
}

describe("resolveBoardTabMenuVisibility", () => {
    it("非激活 Tab：active=false，switchTarget 为 null（只对激活 Tab 解析切走目标）", () => {
        const v = resolveBoardTabMenuVisibility(ctx());
        expect(v.active).toBe(false);
        expect(v.switchTargetTabId).toBeUndefined();
    });

    it("激活 Tab：active=true，switchTarget 取右邻（与 vtabbar 同口径）", () => {
        const v = resolveBoardTabMenuVisibility(ctx({ tabId: "tab-1", activeTabId: "tab-1" }));
        expect(v.active).toBe(true);
        expect(v.switchTargetTabId).toBe("tab-2");
    });

    it("有未读点的 Tab：hasUnreadDot=true（菜单收起项据此置灰）", () => {
        const v = resolveBoardTabMenuVisibility(ctx({ unreadTabIds: new Set(["tab-2"]) }));
        expect(v.hasUnreadDot).toBe(true);
    });

    it("renameAvailable=false 原样透出（收进 ⋯ 的 Tab 重命名项置灰）", () => {
        const v = resolveBoardTabMenuVisibility(ctx({ renameAvailable: false }));
        expect(v.renameAvailable).toBe(false);
    });

    it("已手动收起的激活 Tab：切走目标跳过隐藏的邻居", () => {
        const v = resolveBoardTabMenuVisibility(
            ctx({
                tabId: "tab-2",
                activeTabId: "tab-2",
                collapsedTabIds: new Set(["tab-3"]),
                openedThisLaunch: new Set(["tab-1", "tab-2", "tab-3"]),
            })
        );
        // tab-3 已收起 → 右邻不可用 → 取左邻 tab-1
        expect(v.active).toBe(true);
        expect(v.switchTargetTabId).toBe("tab-1");
    });
});
