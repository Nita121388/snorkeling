// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Search 面板（term / preview-edit / webview 三处共用的查找替换浮层）IME 合成守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. 搜索框 IME 合成期 Enter（isComposing=true）不得跳下一个结果，且不得 preventDefault
//     （否则输入法确认候选会被吞掉）。
//  2. 搜索框 IME 合成期 Enter（keyCode=229，Safari/Windows 口径）同上。
//  3. 搜索框 IME 合成期 Escape 不得关闭浮层（合成期 Esc 是「取消候选」）。
//  4. 替换框 IME 合成期 Enter 不得触发替换。
//  5. 非合成 Enter / Shift+Enter / Escape 行为不变（下一个 / 上一个 / 关闭）。
//  6. 替换框非合成 Enter 仍触发替换。
//
// @vitest-environment jsdom

import { atom } from "jotai";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";
import { Search } from "./search";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let onNext: ReturnType<typeof vi.fn>;
let onPrev: ReturnType<typeof vi.fn>;
let onReplace: ReturnType<typeof vi.fn>;
let onReplaceAll: ReturnType<typeof vi.fn>;
let isOpenAtom: ReturnType<typeof atom<boolean>>;

type MountOpts = { replace?: boolean; search?: string };

function mount(opts: MountOpts = {}) {
    onNext = vi.fn();
    onPrev = vi.fn();
    onReplace = vi.fn();
    onReplaceAll = vi.fn();
    isOpenAtom = atom<boolean>(true);
    const searchValue = atom<string>(opts.search ?? "");
    const resultsIndex = atom<number>(0);
    const resultsCount = atom<number>(1);
    const focusInput = atom<number>(0);
    const replaceValue = opts.replace ? atom<string>("") : undefined;

    act(() => {
        root.render(
            <Search
                searchValue={searchValue}
                resultsIndex={resultsIndex}
                resultsCount={resultsCount}
                isOpen={isOpenAtom}
                focusInput={focusInput}
                replaceValue={replaceValue}
                anchorRef={{ current: null }}
                onNext={onNext}
                onPrev={onPrev}
                onReplace={onReplace}
                onReplaceAll={onReplaceAll}
            />
        );
    });
}

beforeEach(async () => {
    await initI18n("en");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

function searchInput(): HTMLInputElement {
    const el = document.querySelector<HTMLInputElement>(".search-row input");
    if (el == null) throw new Error("search input not rendered");
    return el;
}

function replaceInput(): HTMLInputElement {
    const el = document.querySelector<HTMLInputElement>(".search-row.replace-row input");
    if (el == null) throw new Error("replace input not rendered");
    return el;
}

/** 构造带 IME 合成痕迹的 keydown（jsdom 不认 init 里的 isComposing/keyCode，手动 defineProperty） */
function keyEvent(key: string, patch: { isComposing?: boolean; keyCode?: number; shiftKey?: boolean } = {}) {
    const ev = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        shiftKey: patch.shiftKey ?? false,
    });
    if (patch.isComposing != null) Object.defineProperty(ev, "isComposing", { value: patch.isComposing });
    if (patch.keyCode != null) Object.defineProperty(ev, "keyCode", { value: patch.keyCode });
    return ev;
}

function press(el: HTMLElement, ev: KeyboardEvent) {
    act(() => {
        el.dispatchEvent(ev);
    });
    return ev;
}

describe("Search 面板 IME 合成守卫", () => {
    it("搜索框合成期 Enter（isComposing=true）不跳结果、不吞默认行为", () => {
        mount();
        const ev = press(searchInput(), keyEvent("Enter", { isComposing: true }));
        expect(onNext).not.toHaveBeenCalled();
        expect(onPrev).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });

    it("搜索框合成期 Enter（keyCode=229）不跳结果", () => {
        mount();
        press(searchInput(), keyEvent("Enter", { keyCode: 229 }));
        expect(onNext).not.toHaveBeenCalled();
        expect(onPrev).not.toHaveBeenCalled();
    });

    it("搜索框合成期 Escape（isComposing=true）不关闭浮层", () => {
        mount();
        const ev = press(searchInput(), keyEvent("Escape", { isComposing: true }));
        expect(isOpenAtom.init).toBe(true);
        expect(document.querySelector(".search-container")).not.toBeNull();
        expect(ev.defaultPrevented).toBe(false);
    });

    it("非合成 Enter 仍跳下一个结果（行为不变）", () => {
        mount();
        const ev = press(searchInput(), keyEvent("Enter"));
        expect(onNext).toHaveBeenCalledTimes(1);
        expect(ev.defaultPrevented).toBe(true);
    });

    it("非合成 Shift+Enter 仍跳上一个结果（行为不变）", () => {
        mount();
        press(searchInput(), keyEvent("Enter", { shiftKey: true }));
        expect(onPrev).toHaveBeenCalledTimes(1);
    });

    it("非合成 Escape 仍关闭浮层（行为不变）", () => {
        mount();
        const ev = press(searchInput(), keyEvent("Escape"));
        expect(ev.defaultPrevented).toBe(true);
        expect(document.querySelector(".search-container")).toBeNull();
    });

    it("替换框合成期 Enter（isComposing=true）不触发替换；非合成 Enter 仍触发", () => {
        mount({ replace: true, search: "abc" });
        // 展开替换行
        const toggle = document.querySelector<HTMLButtonElement>(".replace-toggle button");
        expect(toggle).not.toBeNull();
        act(() => {
            toggle!.click();
        });
        const input = replaceInput();
        const composingEv = press(input, keyEvent("Enter", { isComposing: true }));
        expect(onReplace).not.toHaveBeenCalled();
        expect(onReplaceAll).not.toHaveBeenCalled();
        expect(composingEv.defaultPrevented).toBe(false);
        press(input, keyEvent("Enter"));
        expect(onReplace).toHaveBeenCalledTimes(1);
    });
});
