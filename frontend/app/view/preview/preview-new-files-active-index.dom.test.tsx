// Copyright 2026, Command Lab Inc.
// SPDX-License-Identifier: Apache-2.0

// Files 面板路径搜索浮窗（NewFilesFloatingWindow）高亮索引与过滤结果解耦契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. ArrowDown 到末行后改词把列表缩小：activeIndex 越界（如 4 而列表只剩 3 行），
//     Enter 不得静默无响应 —— 应打开当前过滤结果的首行。
//  2. 改词后 activeIndex 仍落在范围内时也不得沿用旧索引打开错行 —— Enter 应打开
//     新过滤结果的首行（对照 suggestion.tsx onChange 里 setSelectedIndex(0) 的口径）。
//  3. 行集合因外部数据收缩（pinnedDirs/usageEntries 变化）而变小：越界的 activeIndex
//     同样不得让 Enter 静默失效。
//  4. 非变化路径零改动：只按 ↑↓ 不改词，Enter 仍打开当前高亮行。
//  5. 改词后 ↑↓ 必须在新列表内从头起算（高亮回到首行语义），不得拿旧索引对新列表取模。
//
// 真实场景：用户 ArrowDown 浏览路径列表后想继续打字过滤，旧实现的 activeIndex 与
// 过滤结果脱钩——要么 Enter 毫无反应，要么打开一个与输入词无关的旧行。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { initI18n } from "@/i18n/config";
import { NewFilesFloatingWindow, type PinnedDirectory } from "./preview-new-files";

const Now = Date.parse("2026-12-17T00:00:00Z");

const PinnedDirs: PinnedDirectory[] = [
    { path: "/home/u/proj-one", label: "proj-one" },
    { path: "/home/u/proj-two", label: "proj-two" },
    { path: "/home/u/proj-three", label: "proj-three" },
];

// count>=2 才进 Frequent 分区；与 Pinned 不同 key，共 3+2=5 行（Pinned 3 + Frequent 2）。
const UsageEntries: PathUsageEntryType[] = [
    { path: "/home/u/extra-a", connection: undefined, kind: "dir", count: 3, lastAt: Now },
    { path: "/home/u/extra-b", connection: undefined, kind: "dir", count: 3, lastAt: Now },
];

let container: HTMLDivElement;
let root: Root;
let onClose: ReturnType<typeof vi.fn>;
let onSelect: ReturnType<typeof vi.fn>;

function renderWindow(usageEntries: PathUsageEntryType[]): void {
    const reference = document.createElement("button");
    document.body.appendChild(reference);
    act(() => {
        root.render(
            <NewFilesFloatingWindow
                isOpen={true}
                onClose={onClose}
                onSelect={onSelect}
                referenceElement={reference}
                pinnedDirs={PinnedDirs}
                usageEntries={usageEntries}
                onTogglePin={vi.fn()}
                onRemoveUsage={vi.fn()}
            />
        );
    });
}

beforeEach(async () => {
    await initI18n("en");
    onClose = vi.fn();
    onSelect = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

async function mount(usageEntries: PathUsageEntryType[] = UsageEntries): Promise<void> {
    renderWindow(usageEntries);
    // 挂载 effect 里有 setTimeout(0) 才 focus 搜索框
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
    });
}

function input(): HTMLInputElement {
    const el = document.querySelector<HTMLInputElement>("input");
    if (el == null) throw new Error("path search input not rendered");
    return el;
}

async function press(key: string): Promise<void> {
    await act(async () => {
        input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
}

async function type(value: string): Promise<void> {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
        setter?.call(input(), value);
        input().dispatchEvent(new Event("input", { bubbles: true }));
    });
}

describe("Files 路径搜索 — 高亮索引与过滤结果解耦", () => {
    it("ArrowDown 到末行后改词缩小列表：Enter 打开过滤结果首行而非静默无响应", async () => {
        await mount();
        await press("ArrowDown");
        await press("ArrowDown");
        await press("ArrowDown");
        await press("ArrowDown");
        await press("ArrowDown"); // activeIndex=4（extra-b，共 5 行）
        await type("proj"); // 过滤后剩 3 行，activeIndex=4 越界
        await press("Enter");
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ path: "/home/u/proj-one" });
    });

    it("改词后 activeIndex 仍落在范围内：Enter 也不得沿用旧索引打开错行", async () => {
        await mount();
        await press("ArrowDown");
        await press("ArrowDown"); // activeIndex=1（proj-two）
        await type("proj"); // 过滤后 3 行，旧索引 1 仍有效但指向旧行序
        await press("Enter");
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ path: "/home/u/proj-one" });
    });

    it("行集合因外部数据收缩（usageEntries 变少）：越界 activeIndex 不让 Enter 静默失效", async () => {
        await mount();
        await press("ArrowDown");
        await press("ArrowDown");
        await press("ArrowDown");
        await press("ArrowDown");
        await press("ArrowDown"); // activeIndex=4
        renderWindow([]); // usage 清空 → 3 行
        await press("Enter");
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ path: "/home/u/proj-one" });
    });

    it("基线不变：只按 ↑↓ 不改词，Enter 仍打开当前高亮行", async () => {
        await mount();
        await press("ArrowDown");
        await press("ArrowDown");
        await press("ArrowDown"); // activeIndex=2（proj-three）
        await press("Enter");
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ path: "/home/u/proj-three" });
    });

    it("改词后 ↑↓ 在新列表内从头起算，Enter 打开新列表首行", async () => {
        await mount();
        await press("ArrowDown");
        await press("ArrowDown"); // activeIndex=1
        await type("proj"); // 过滤后 3 行
        await press("ArrowDown"); // 应从头起算 → 高亮首行
        await press("Enter");
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ path: "/home/u/proj-one" });
    });
});
