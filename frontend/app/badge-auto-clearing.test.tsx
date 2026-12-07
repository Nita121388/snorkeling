// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// BadgeAutoClearing 空布局模型崩溃的回归（根因 4）。
//
// 真机实锤（2026-12-07 09:04:53，design/plans/new-tab-black-screen-fix-2026-12-07.md §1 E4）：
//   `fe-log root-render-error: TypeError: Cannot read properties of undefined (reading 'focusedNode')`
//   —— 新 Tab 首屏时 tabData 还没加载完，getLayoutModelForStaticTab() 直接 `return;`（undefined），
//   组件却无条件 `useAtomValue(layoutModel.focusedNode)`，整棵 App 被错误边界接住 → 首屏崩塌黑屏。
//
// 契约：layoutModel 缺失时组件必须安静返回 null，不许抛；布局模型就绪后原有的
// 「聚焦切换/停留后自动清徽章」行为必须保持不变（防止修崩溃把功能关了）。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
    layoutModel: null as any,
    blockBadge: null as any,
    tabBadge: null as any,
    clearBlockOnFocus: vi.fn(),
    clearTabOnFocus: vi.fn(),
}));

vi.mock("jotai", async (importOriginal) => {
    const actual = await importOriginal<typeof import("jotai")>();
    return {
        ...actual,
        // 假 atom：读取 ".__value"（测试里直接给值），这样无需 Provider 也能渲染
        useAtomValue: (a: any) => a?.__value,
    };
});
vi.mock("@/layout/index", () => ({
    getLayoutModelForStaticTab: () => state.layoutModel,
}));
vi.mock("@/app/store/badge", () => ({
    getBlockBadgeAtom: () => ({ __value: state.blockBadge }),
    getBadgeAtom: () => ({ __value: state.tabBadge }),
    clearBadgesForBlockOnFocus: state.clearBlockOnFocus,
    clearBadgesForTabOnFocus: state.clearTabOnFocus,
}));
vi.mock("@/store/global", () => ({
    atoms: {
        staticTabId: { __value: "tab-1" },
        documentHasFocus: { __value: true },
    },
}));
vi.mock("@/app/store/jotaiStore", () => ({
    globalStore: {
        get: (a: any) => a?.__value,
    },
}));
vi.mock("@/util/util", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/util/util")>();
    return {
        ...actual,
        NullAtom: { __value: null },
    };
});

import { BadgeAutoClearing } from "./badge-auto-clearing";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    // jsdom 的 document.hasFocus() 恒为 false，真实浏览器首屏为 true
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    state.layoutModel = null;
    state.blockBadge = null;
    state.tabBadge = null;
    state.clearBlockOnFocus.mockReset();
    state.clearTabOnFocus.mockReset();
});

afterEach(() => {
    act(() => {
        root.unmount();
    });
    container.remove();
    vi.useRealTimers();
});

function render(): void {
    act(() => {
        root.render(<BadgeAutoClearing />);
    });
}

describe("BadgeAutoClearing 空布局模型", () => {
    it("getLayoutModelForStaticTab() 返回 undefined 时安静渲染，不抛错（新 Tab 首屏不再崩）", () => {
        state.layoutModel = undefined;
        expect(() => render()).not.toThrow();
        expect(container.innerHTML).toBe("");
    });

    it("布局模型缺失期间推进定时器也不该有任何清徽章副作用", async () => {
        state.layoutModel = null;
        render();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000);
        });
        expect(state.clearBlockOnFocus).not.toHaveBeenCalled();
        expect(state.clearTabOnFocus).not.toHaveBeenCalled();
    });
});

describe("BadgeAutoClearing 正常路径不回归", () => {
    it("布局模型就绪、聚焦块有徽章时，3s 后自动清该块徽章（修崩溃不把功能关了）", async () => {
        const focusedNode = { __value: { data: { blockId: "blk-1" } } };
        state.layoutModel = { focusedNode };
        state.blockBadge = { color: "red" };

        render();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3000);
        });
        expect(state.clearBlockOnFocus).toHaveBeenCalledWith("blk-1");
    });
});
