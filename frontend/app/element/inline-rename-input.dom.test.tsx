// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// InlineRenameInput 的 IME 合成守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. IME 合成期 Enter（isComposing=true）不得 commit —— 输入法确认候选不能当"提交重命名"。
//  2. IME 合成期 Enter（keyCode=229，Safari/Windows 口径）同上。
//  3. 非合成 Enter 行为不变：preventDefault + 用当前值 commit 一次。
//  4. Escape 行为不变：cancel 一次、不 commit。
//
// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InlineRenameInput } from "./inline-rename-input";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function mount(defaultValue: string, onCommit = vi.fn(), onCancel = vi.fn()) {
    act(() => {
        root.render(<InlineRenameInput defaultValue={defaultValue} onCommit={onCommit} onCancel={onCancel} />);
    });
    const input = container.querySelector("input");
    if (input == null) {
        throw new Error("input not rendered");
    }
    return { input, onCommit, onCancel };
}

function pressEnter(el: HTMLInputElement, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init });
    act(() => {
        el.dispatchEvent(event);
    });
    return event;
}

describe("InlineRenameInput IME 合成守卫", () => {
    it("合成期 Enter（isComposing=true）不提交重命名", () => {
        const { input, onCommit } = mount("笔记.md");
        const event = pressEnter(input, { isComposing: true } as KeyboardEventInit);
        expect(onCommit).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it("合成期 Enter（keyCode=229）不提交重命名", () => {
        const { input, onCommit } = mount("笔记.md");
        pressEnter(input, { keyCode: 229 } as KeyboardEventInit);
        expect(onCommit).not.toHaveBeenCalled();
    });

    it("非合成 Enter 仍提交当前值一次（行为不变）", () => {
        const { input, onCommit } = mount("笔记.md");
        const event = pressEnter(input);
        expect(onCommit).toHaveBeenCalledTimes(1);
        expect(onCommit).toHaveBeenCalledWith("笔记.md");
        expect(event.defaultPrevented).toBe(true);
    });

    it("Escape 仍取消且不提交（行为不变）", () => {
        const { input, onCommit, onCancel } = mount("笔记.md");
        const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
        act(() => {
            input.dispatchEvent(event);
        });
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(onCommit).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(true);
    });
});
