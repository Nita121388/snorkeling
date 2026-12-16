// Copyright 2026, Command Lab Inc.
// SPDX-License-Identifier: Apache-2.0

// Files 面板路径搜索浮窗（NewFilesFloatingWindow）IME 合成期按键守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. 合成期 Enter（nativeEvent.isComposing=true）不得 onSelect 打开路径、不得 onClose、
//     不 preventDefault（输入法确认候选被吞）。
//  2. 合成期 Enter（keyCode=229）同上。
//  3. 合成期 Enter（key="Process"）同上（防未来 key 归一化回退的契约）。
//  4. 合成期 Escape 不得关面板（合成期 Esc 是「取消候选」；floating-ui useDismiss 侧
//     自带 compositionstart 感知，本契约只锁组件自身 handleKeyDown）。
//  5. 合成期 ArrowDown 不得移动高亮行（↑↓ 属于输入法候选导航）。
//  6. 非合成 Enter 仍打开当前高亮/首行路径（行为不变）。
//  7. 非合成 Escape 仍关面板（行为不变）。
//  8. 非合成 ArrowDown 仍移动高亮行（行为不变）。
//
// 真实场景：用户用中文输入法搜中文路径（vault 目录常见），按 Enter 本意是确认输入法候选，
// 旧实现直接 onSelect 打开高亮路径。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { initI18n } from "@/i18n/config";
import { NewFilesFloatingWindow, type PinnedDirectory } from "./preview-new-files";

let container: HTMLDivElement;
let root: Root;
let onClose: ReturnType<typeof vi.fn>;
let onSelect: ReturnType<typeof vi.fn>;

const PinnedDirs: PinnedDirectory[] = [
    { path: "/home/nita/中文文档", label: "中文文档" },
    { path: "/home/nita/工作", label: "工作" },
];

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

async function mount(): Promise<void> {
    const reference = document.createElement("button");
    document.body.appendChild(reference);
    await act(async () => {
        root.render(
            <NewFilesFloatingWindow
                isOpen={true}
                onClose={onClose}
                onSelect={onSelect}
                referenceElement={reference}
                pinnedDirs={PinnedDirs}
                usageEntries={[]}
                onTogglePin={vi.fn()}
                onRemoveUsage={vi.fn()}
            />
        );
    });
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

/** 模拟输入法合成开始（floating-ui useDismiss 靠 document 级 compositionstart 感知合成期）。 */
function startIme(): void {
    input().dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
}

/** 构造带 IME 合成痕迹的 keydown（jsdom 不认 init 里的 isComposing/keyCode，手动 defineProperty）。 */
function keyEvent(key: string, patch: { isComposing?: boolean; keyCode?: number } = {}) {
    const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    if (patch.isComposing != null) Object.defineProperty(ev, "isComposing", { value: patch.isComposing });
    if (patch.keyCode != null) Object.defineProperty(ev, "keyCode", { value: patch.keyCode });
    return ev;
}

async function press(ev: KeyboardEvent) {
    await act(async () => {
        input().dispatchEvent(ev);
    });
    return ev;
}

describe("Files 面板路径搜索 — IME 合成期按键守卫", () => {
    it("isComposing=true 的 Enter 不打开路径、不关面板、不 preventDefault", async () => {
        await mount();
        startIme();
        const ev = await press(keyEvent("Enter", { isComposing: true }));
        expect(onSelect).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });

    it("keyCode=229 的 Enter 不打开路径", async () => {
        await mount();
        startIme();
        await press(keyEvent("Enter", { keyCode: 229 }));
        expect(onSelect).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
    });

    it('key="Process" 的 Enter 不打开路径（契约：防未来 key 归一化回退）', async () => {
        await mount();
        startIme();
        await press(keyEvent("Process"));
        expect(onSelect).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("合成期 Escape 不关面板", async () => {
        await mount();
        startIme();
        const ev = await press(keyEvent("Escape", { isComposing: true }));
        expect(onClose).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });

    it("合成期 ArrowDown 不移动高亮行（候选导航留给输入法）", async () => {
        await mount();
        startIme();
        await press(keyEvent("ArrowDown", { isComposing: true }));
        await press(keyEvent("ArrowDown", { isComposing: true }));
        // 高亮未动（-1）：随后非合成 Enter 落在第 0 行
        await press(keyEvent("Enter"));
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ path: "/home/nita/中文文档" });
    });

    it("非合成 Enter 仍打开当前高亮/首行路径", async () => {
        await mount();
        const ev = await press(keyEvent("Enter"));
        expect(ev.defaultPrevented).toBe(true);
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ path: "/home/nita/中文文档" });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("非合成 Escape 仍关面板", async () => {
        await mount();
        const ev = await press(keyEvent("Escape"));
        expect(ev.defaultPrevented).toBe(true);
        expect(onClose).toHaveBeenCalled();
    });

    it("非合成 ArrowDown 仍移动高亮行（两下后 Enter 打开第 2 行）", async () => {
        await mount();
        const ev = await press(keyEvent("ArrowDown"));
        expect(ev.defaultPrevented).toBe(true);
        await press(keyEvent("ArrowDown"));
        await press(keyEvent("Enter"));
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ path: "/home/nita/工作" });
    });
});
