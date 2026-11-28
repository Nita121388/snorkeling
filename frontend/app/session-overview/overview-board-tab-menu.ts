// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Overview 看板「按 Tab」列头右键的可见性判定（纯函数）。
//
// 菜单真源是 `frontend/app/tab/tabcontextmenu.ts` 的 `buildTabContextMenu()` —— 这里只负责把
// Overview 侧的运行时数据折算成 `TabContextMenuVisibility`，保证看板与 Tab 栏同一口径：
//   - active           → 收起激活 Tab 时先切走（pickCollapseSwitchTarget 用 workspace.tabids 物理顺序）
//   - hasUnreadDot     → 有未读 agent 状态点时收起项置灰（见 isTabHiddenFromBar 的优先级）
//   - renameAvailable  → 重命名 UI 只在 Tab 栏存在；Tab 已收进 ⋯ 时无回调 → 置灰
//
// 不依赖 React / jotai，调用方在右键事件里读快照后传入。

import { pickCollapseSwitchTarget, type TabMoreVisibilityContext } from "@/app/tab/tab-more-model";
import type { TabContextMenuVisibility } from "@/app/tab/tabcontextmenu";

export interface BoardTabColumnMenuContext {
    /** 该列对应的 Tab id（`tab:<id>` 列 key 解析所得）。 */
    tabId: string;
    /** workspace.tabids 物理顺序（pickCollapseSwitchTarget 据此找右邻/左邻）。 */
    tabIds: readonly string[];
    activeTabId: string | null;
    openedThisLaunch: ReadonlySet<string>;
    collapsedTabIds: ReadonlySet<string>;
    unreadTabIds: ReadonlySet<string>;
    /** 该 Tab 当前是否有可用内联重命名回调（Tab 栏可见并已挂载）。 */
    renameAvailable: boolean;
}

/** 折算 `buildTabContextMenu` 的 visibility 入参。 */
export function resolveBoardTabMenuVisibility(ctx: BoardTabColumnMenuContext): TabContextMenuVisibility {
    const visibilityCtx: TabMoreVisibilityContext = {
        activeTabId: ctx.activeTabId,
        openedThisLaunch: ctx.openedThisLaunch,
        unreadTabIds: ctx.unreadTabIds,
        collapsedTabIds: ctx.collapsedTabIds,
    };
    const active = ctx.activeTabId != null && ctx.activeTabId === ctx.tabId;
    return {
        active,
        hasUnreadDot: ctx.unreadTabIds.has(ctx.tabId),
        // 与 vtabbar 一致：切走目标只对激活 Tab 有意义（非激活传 undefined）。
        switchTargetTabId: active ? pickCollapseSwitchTarget(ctx.tabIds, ctx.tabId, visibilityCtx) : undefined,
        renameAvailable: ctx.renameAvailable,
    };
}
