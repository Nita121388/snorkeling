// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// `buildTabGroups` 的锁：Tab 组常驻规则 + Tab 栏可见性对齐。
//
// 为什么值得单独锁：Overview 列表是"扫一眼"的界面，组头少几个用户会以为那些 Tab
// 不存在（真机症状 2026-11-22：没打开过的 Tab 完全不显示）。三个历史缺陷都在
// "组被删掉"这一层：
//   1. 空组被 `blocks.length > 0` 过滤 → 只有 Overview 块的 Tab 自我消失；
//   2. 块未加载时组为空 → 同样被删（而且没有骨架，用户看不出是在加载）；
//   3. `agentsOnly` 先过滤组内行再删空组 → 没有 agent 的 Tab 整组消失。
// 所以断言的核心不是"能显示"，而是"什么条件下不允许减少组头"。
//
// 2026-12-05（F-1205）：Overview 的可见性口径改为复用 Tab 栏的
// `isTabHiddenFromBar`（激活 > 未读点 > 手动收起 > 本次未打开），
// 默认隐藏已收进「更多」的 Tab 组，`showCollectedTabs` 打开才放出。

import type { TabMoreVisibilityContext } from "@/app/tab/tab-more-model";
import { describe, expect, it } from "vitest";
import { buildTabGroups } from "./overview-tab-groups";
import type { OverviewBlock } from "./session-overview-model";

const OverviewBlockMeta = { "snorkeling:block-kind": "overview" };

function makeBlock(over: Partial<OverviewBlock> & { blockId: string; tabId: string }): OverviewBlock {
    return {
        tabName: "tab",
        block: { oid: over.blockId, otype: "block", version: 1, meta: {} } as any,
        view: "term",
        title: over.blockId,
        isAgentLike: false,
        agentProvider: null,
        sessionId: "",
        ...over,
    } as OverviewBlock;
}

function makeTab(blockids: string[]) {
    return { oid: "t", otype: "tab", version: 1, blockids, meta: {} } as any;
}

function makeBar(over: Partial<TabMoreVisibilityContext> = {}): TabMoreVisibilityContext {
    return {
        activeTabId: null,
        openedThisLaunch: new Set<string>(),
        unreadTabIds: new Set<string>(),
        collapsedTabIds: new Set<string>(),
        ...over,
    };
}

/** 本次启动打开过（→ 在 Tab 栏常驻）的 bar 上下文。 */
function barAllOpened(tabIds: string[], activeTabId: string | null = null): TabMoreVisibilityContext {
    return makeBar({ activeTabId, openedThisLaunch: new Set(tabIds) });
}

describe("buildTabGroups", () => {
    it("有内容的 Tab → live，blocks 与 agentCount 正确", () => {
        const groups = buildTabGroups({
            tabIds: ["t1"],
            tabById: new Map([["t1", makeTab(["b1", "b2"])]]),
            blocks: [
                makeBlock({ blockId: "b1", tabId: "t1", isAgentLike: true }),
                makeBlock({ blockId: "b2", tabId: "t1" }),
            ],
            barContext: barAllOpened(["t1"], "t1"),
            showCollectedTabs: false,
            agentsOnly: false,
        });
        expect(groups).toHaveLength(1);
        expect(groups[0].status).toBe("live");
        expect(groups[0].blockCount).toBe(2);
        expect(groups[0].agentCount).toBe(1);
        expect(groups[0].hiddenInBar).toBe(false);
    });

    it("只有 Overview 块的 Tab → empty 且组存在（历史缺陷 1）", () => {
        const groups = buildTabGroups({
            tabIds: ["t1"],
            tabById: new Map([["t1", makeTab(["ov1"])]]),
            // useOverviewBlocks 会主动跳过 sessionoverview 块，所以这里是空数组
            blocks: [],
            overviewBlockIds: new Set(["ov1"]),
            barContext: barAllOpened(["t1"]),
            showCollectedTabs: false,
            agentsOnly: false,
        });
        expect(groups).toHaveLength(1);
        expect(groups[0].status).toBe("empty");
        expect(groups[0].blockCount).toBe(0);
    });

    it("块 tag 未解析 → loading，且骨架组不被过滤（历史缺陷 2）", () => {
        const groups = buildTabGroups({
            tabIds: ["t1"],
            tabById: new Map([["t1", null]]),
            blocks: [],
            barContext: makeBar(),
            showCollectedTabs: false,
            agentsOnly: false,
        });
        expect(groups).toHaveLength(1);
        expect(groups[0].status).toBe("loading");
        expect(groups[0].hiddenInBar).toBe(false);
    });

    it("本次启动未打开且非当前 Tab → 收进「更多」，组仍在但标记 collected", () => {
        const groups = buildTabGroups({
            tabIds: ["t1"],
            tabById: new Map([["t1", makeTab(["b1"])]]),
            blocks: [makeBlock({ blockId: "b1", tabId: "t1" })],
            barContext: makeBar({ activeTabId: "other" }),
            showCollectedTabs: true,
            agentsOnly: false,
        });
        expect(groups).toHaveLength(1);
        expect(groups[0].status).toBe("collected");
        expect(groups[0].hiddenInBar).toBe(true);
        expect(groups[0].unopened).toBe(true);
    });

    it("showCollectedTabs=false（默认）只删已收纳组，不碰 empty/loading 组", () => {
        const groups = buildTabGroups({
            tabIds: ["t1", "t2", "t3"],
            tabById: new Map([
                ["t1", makeTab(["b1"])],
                ["t2", makeTab([])],
                ["t3", makeTab(["b3"])],
            ]),
            blocks: [makeBlock({ blockId: "b1", tabId: "t1" }), makeBlock({ blockId: "b3", tabId: "t3" })],
            // t3 未打开过 → 收进「更多」；t1 已打开 → 常驻
            barContext: makeBar({ openedThisLaunch: new Set(["t1"]) }),
            showCollectedTabs: false,
            agentsOnly: false,
        });
        expect(groups.map((g) => g.tabId)).toEqual(["t1", "t2"]);
    });

    it("showCollectedTabs=true 把已收纳组放回来（含手动收起到更多的 Tab）", () => {
        const groups = buildTabGroups({
            tabIds: ["t1", "t2", "t3"],
            tabById: new Map([
                ["t1", makeTab(["b1"])],
                ["t2", makeTab(["b2"])],
                ["t3", makeTab(["b3"])],
            ]),
            blocks: [
                makeBlock({ blockId: "b1", tabId: "t1" }),
                makeBlock({ blockId: "b2", tabId: "t2" }),
                makeBlock({ blockId: "b3", tabId: "t3" }),
            ],
            // t2 手动收起到「更多」（尽管本次打开过）
            barContext: makeBar({ openedThisLaunch: new Set(["t1", "t2"]), collapsedTabIds: new Set(["t2"]) }),
            showCollectedTabs: true,
            agentsOnly: false,
        });
        expect(groups.map((g) => g.tabId)).toEqual(["t1", "t2", "t3"]);
        expect(groups.find((g) => g.tabId === "t2")?.hiddenInBar).toBe(true);
        expect(groups.find((g) => g.tabId === "t1")?.hiddenInBar).toBe(false);
    });

    it("有未读状态点的已收纳 Tab 不被隐藏（未读豁免，与 Tab 栏一致）", () => {
        const groups = buildTabGroups({
            tabIds: ["t1", "t2"],
            tabById: new Map([
                ["t1", makeTab(["b1"])],
                ["t2", makeTab(["b2"])],
            ]),
            blocks: [makeBlock({ blockId: "b1", tabId: "t1" }), makeBlock({ blockId: "b2", tabId: "t2" })],
            barContext: makeBar({ openedThisLaunch: new Set(["t1"]), unreadTabIds: new Set(["t2"]) }),
            showCollectedTabs: false,
            agentsOnly: false,
        });
        // t2 本次未打开但有未读点 → Tab 栏强制露出 → Overview 也不许删
        expect(groups.map((g) => g.tabId)).toEqual(["t1", "t2"]);
        expect(groups.find((g) => g.tabId === "t2")?.hiddenInBar).toBe(false);
    });

    it("agentsOnly 开关前后组数相等（历史缺陷 3）", () => {
        const args = {
            tabIds: ["t1", "t2", "t3"],
            tabById: new Map([
                ["t1", makeTab(["b1"])],
                ["t2", makeTab(["b2"])],
                ["t3", makeTab([])],
            ]),
            blocks: [
                makeBlock({ blockId: "b1", tabId: "t1", isAgentLike: true }),
                makeBlock({ blockId: "b2", tabId: "t2" }),
            ],
            barContext: barAllOpened(["t1", "t2", "t3"], "t1"),
            showCollectedTabs: false,
        };
        const off = buildTabGroups({ ...args, agentsOnly: false });
        const on = buildTabGroups({ ...args, agentsOnly: true });
        expect(on.length).toBe(off.length);
        expect(on.length).toBe(3);
        // 过滤只影响组内行
        expect(on.find((g) => g.tabId === "t2")?.blocks).toHaveLength(0);
        expect(on.find((g) => g.tabId === "t2")?.agentCount).toBe(0);
    });

    it("当前 Tab 即使本次启动未激活过也不算被收纳", () => {
        const groups = buildTabGroups({
            tabIds: ["t1"],
            tabById: new Map([["t1", makeTab(["b1"])]]),
            blocks: [makeBlock({ blockId: "b1", tabId: "t1" })],
            barContext: makeBar({ activeTabId: "t1" }),
            showCollectedTabs: false,
            agentsOnly: false,
        });
        expect(groups[0].status).toBe("live");
        expect(groups[0].hiddenInBar).toBe(false);
    });

    it("未读豁免下仍未打开过的 Tab → status still unopened（灰行），但组常驻", () => {
        const groups = buildTabGroups({
            tabIds: ["t1"],
            tabById: new Map([["t1", makeTab(["b1"])]]),
            blocks: [makeBlock({ blockId: "b1", tabId: "t1" })],
            barContext: makeBar({ unreadTabIds: new Set(["t1"]) }),
            showCollectedTabs: false,
            agentsOnly: false,
        });
        expect(groups).toHaveLength(1);
        expect(groups[0].status).toBe("unopened");
        expect(groups[0].unopened).toBe(true);
        expect(groups[0].hiddenInBar).toBe(false);
    });

    it("组内行按 tabId 归属，不串到别的组", () => {
        const groups = buildTabGroups({
            tabIds: ["t1", "t2"],
            tabById: new Map([
                ["t1", makeTab(["b1"])],
                ["t2", makeTab(["b2", "b3"])],
            ]),
            blocks: [
                makeBlock({ blockId: "b1", tabId: "t1" }),
                makeBlock({ blockId: "b2", tabId: "t2" }),
                makeBlock({ blockId: "b3", tabId: "t2" }),
            ],
            barContext: barAllOpened(["t1", "t2"], "t1"),
            showCollectedTabs: false,
            agentsOnly: false,
        });
        expect(groups.find((g) => g.tabId === "t1")?.blocks.map((b) => b.blockId)).toEqual(["b1"]);
        expect(groups.find((g) => g.tabId === "t2")?.blocks.map((b) => b.blockId)).toEqual(["b2", "b3"]);
    });

    it("无 Tab 时可展示块也不凭空造组", () => {
        const groups = buildTabGroups({
            tabIds: [],
            tabById: new Map(),
            blocks: [makeBlock({ blockId: "b1", tabId: "t9" })],
            barContext: barAllOpened(["t1"]),
            showCollectedTabs: true,
            agentsOnly: false,
        });
        expect(groups).toEqual([]);
    });

    it("已收纳组被删时，汇总数按删除后的组算（blockCount 相加一致）", () => {
        const args = {
            tabIds: ["t1", "t2"],
            tabById: new Map([
                ["t1", makeTab(["b1"])],
                ["t2", makeTab(["b2"])],
            ]),
            blocks: [makeBlock({ blockId: "b1", tabId: "t1" }), makeBlock({ blockId: "b2", tabId: "t2" })],
            barContext: makeBar({ openedThisLaunch: new Set(["t1"]) }),
            agentsOnly: false,
        };
        const hidden = buildTabGroups({ ...args, showCollectedTabs: false });
        const shown = buildTabGroups({ ...args, showCollectedTabs: true });
        expect(hidden.reduce((n, g) => n + g.blockCount, 0)).toBe(1);
        expect(shown.reduce((n, g) => n + g.blockCount, 0)).toBe(2);
    });
});

// 保底：OverviewBlockMeta 常量被上面 fake 使用过，避免 lint 报未使用
void OverviewBlockMeta;
