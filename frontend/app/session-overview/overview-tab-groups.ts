// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Overview 列表视图 Tab 分组的纯逻辑（tab-first 契约）。
//
// 为什么单独成模块：三个历史缺陷（2026-11-22）全在"组被删掉"这一层 ——
// 空组被 `blocks.length > 0` 过滤、块未加载时组为空同样被删、`agentsOnly`
// 先过滤组内行再删空组。这里把判定规则锁成纯函数（不依赖 React/jotai），
// 用 vitest 锁"什么条件下不允许减少组头"，渲染层只消费 `OverviewTabGroup[]`。
//
// 2026-12-05（F-1205）：可见性口径改为**复用 Tab 栏的单一直觉源**
// `tab-more-model.isTabHiddenFromBar`（激活 > 未读点 > 手动收起 > 本次未打开）。
// 以前 Overview 自己只认"本次是否打开过"一个信号，于是 Tab 栏上已收进「更多」的
// Tab 仍在 Overview 占组占卡，两边认知撕裂。现在：
//   · 状态 `collected` = 该 Tab 已被收进「更多」（per bar 口径）；
//   · 删组权力从 `hideUnopenedTabs 删 unopened` 换成 `showCollectedTabs=false 删 collected`。
//
// 判定顺序（每 Tab，先到先得）：
//   1. tab 未解析 → `loading`（骨架，对任何过滤器都免疫）
//   2. 可展示块数 === 0（blockids 空或仅含 Overview 块）→ `empty`（对过滤器免疫）
//   3. bar 口径判定为隐藏（收进「更多」）→ `collected`
//   4. 本次启动未打开且非当前 Tab（未读点豁免后仍可见）→ `unopened`
//   5. 其余 → `live`
// 过滤器的删组权力：只有 `showCollectedTabs === false` 可以删组（且只删 `collected` 组）；
// `agentsOnly` 永远不删组，只过滤组内行。

import { isTabHiddenFromBar, type TabMoreVisibilityContext } from "@/app/tab/tab-more-model";
import { i18n } from "@/i18n/config";
import type { OverviewBlock } from "./session-overview-model";

export type OverviewTabGroupStatus = "live" | "empty" | "unopened" | "collected" | "loading";

export interface OverviewTabGroup {
    tabId: string;
    tabName: string;
    status: OverviewTabGroupStatus;
    /** 仅 `live` / `unopened` / `collected` 填（已按 agentsOnly 过滤）；`loading` / `empty` 恒为空。 */
    blocks: OverviewBlock[];
    /** `tab.blockids` 去掉 Overview 块后的数量（徽章/汇总行用）。 */
    blockCount: number;
    /** 组内 agent-like 块数（agentsOnly 过滤后）。 */
    agentCount: number;
    /** 本次启动未激活过 且 非当前 Tab（灰行提示用；`collected` 组也带）。 */
    unopened: boolean;
    /** 已收进 Tab 栏「更多」——与 Tab 栏同一口径判定。 */
    hiddenInBar: boolean;
}

export type BuildTabGroupsArgs = {
    tabIds: string[];
    /** `null` = tab 对象还没解析（prime/单件拉取在路上）→ `loading`。 */
    tabById: Map<string, Tab | null>;
    /** `useOverviewBlocks` 的输出（不含 sessionoverview 块）。 */
    blocks: OverviewBlock[];
    /** meta view === "sessionoverview" 的块 id（这些块不算"可展示块"）。 */
    overviewBlockIds?: ReadonlySet<string>;
    /**
     * Tab 栏可见性上下文（**单一真源**，与 VTabBar /「更多」下拉同一份）。
     * 不要在 Overview 侧自己拼第二套判定：口径一旦分叉，就回到"栏上没了、列表还在"。
     */
    barContext: TabMoreVisibilityContext;
    /** true = 已收进「更多」的 Tab 组也展示（旧「本次启动未打开」开关的语义替代）。 */
    showCollectedTabs: boolean;
    agentsOnly: boolean;
};

function countDisplayableBlockIds(tab: Tab, overviewBlockIds: ReadonlySet<string>): number {
    let count = 0;
    for (const blockId of tab.blockids ?? []) {
        if (overviewBlockIds.has(blockId)) continue;
        count++;
    }
    return count;
}

/**
 * 构建 Tab 分组。组头常驻：只要 Tab 在 `tabIds` 里就会产出一个组
 * （唯一例外：`showCollectedTabs === false` 删 `collected` 组 —— 这是它唯一的删组权力）。
 */
export function buildTabGroups(args: BuildTabGroupsArgs): OverviewTabGroup[] {
    const overviewBlockIds = args.overviewBlockIds ?? new Set<string>();
    const groups: OverviewTabGroup[] = [];
    for (const tabId of args.tabIds) {
        const tab = args.tabById.get(tabId) ?? null;
        if (tab == null) {
            // 历史缺陷 2：块/tab 未解析时不能让组消失，也不能参与过滤判定。
            groups.push({
                tabId,
                tabName: i18n.t("session-overview:dialog.untitled"),
                status: "loading",
                blocks: [],
                blockCount: 0,
                agentCount: 0,
                unopened: false,
                hiddenInBar: false,
            });
            continue;
        }
        const tabName = tab.name ?? i18n.t("session-overview:dialog.untitled");
        const blockCount = countDisplayableBlockIds(tab, overviewBlockIds);
        if (blockCount === 0) {
            // 历史缺陷 1：只有 Overview 块的 Tab 不能自我消失。
            groups.push({
                tabId,
                tabName,
                status: "empty",
                blocks: [],
                blockCount: 0,
                agentCount: 0,
                unopened: false,
                hiddenInBar: false,
            });
            continue;
        }
        // 未读点豁免已内含在 isTabHiddenFromBar 里（有未读点的 Tab 恒为可见）。
        const hiddenInBar = isTabHiddenFromBar(tabId, args.barContext);
        const unopened = !args.barContext.openedThisLaunch.has(tabId) && tabId !== args.barContext.activeTabId;
        // agentsOnly 只过滤组内行，不删组（历史缺陷 3）。
        const groupBlocks = args.blocks.filter((block) => block.tabId === tabId);
        const visibleBlocks = args.agentsOnly ? groupBlocks.filter((block) => block.isAgentLike) : groupBlocks;
        const status: OverviewTabGroupStatus = hiddenInBar ? "collected" : unopened ? "unopened" : "live";
        groups.push({
            tabId,
            tabName,
            status,
            blocks: visibleBlocks,
            blockCount,
            agentCount: visibleBlocks.filter((block) => block.isAgentLike).length,
            unopened,
            hiddenInBar,
        });
    }
    if (!args.showCollectedTabs) {
        return groups.filter((group) => group.status !== "collected");
    }
    return groups;
}
