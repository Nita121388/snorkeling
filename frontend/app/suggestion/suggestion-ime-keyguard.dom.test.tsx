// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// SuggestionControl（Preview 块头「Open File...」文件模糊搜索 / Webview 书签 typeahead 共用的
// 输入面）IME 合成守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. 合成期 Enter（nativeEvent.isComposing=true）不得 onSelect（不得提前打开选中文件/书签）、
//     且不得 preventDefault（否则输入法确认候选被吞）。
//  2. 合成期 Enter（keyCode=229，Safari/Windows 口径）同上。
//  3. 合成期 Enter（key="Process"）同上。
//  4. 合成期 Escape（isComposing=true）不得 onClose（合成期 Esc 是「取消候选」，不是关面板）。
//  5. 合成期 ArrowDown 不得移动高亮行（↑↓ 属于输入法候选导航）。
//  6. 非合成 Enter 仍 onSelect 当前高亮项一次（行为不变）。
//  7. 非合成 Escape 仍 onClose 一次（行为不变）。
//  8. 非合成 ArrowDown 仍移动高亮行（行为不变）。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/global", async () => {
    const jotaiMod = await import("jotai");
    return {
        atoms: { fullConfigAtom: jotaiMod.atom(null) },
    };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { initI18n } from "@/i18n/config";
import { SuggestionControlInner } from "./suggestion";

let container: HTMLDivElement;
let root: Root;
let onClose: ReturnType<typeof vi.fn>;
let onSelect: ReturnType<typeof vi.fn>;

const Suggestions: SuggestionType[] = [
    { type: "file", suggestionid: "s0", display: "报告.md", subtext: "/vault/报告.md" },
    { type: "file", suggestionid: "s1", display: "会议记录.md", subtext: "/vault/会议记录.md" },
];

beforeEach(async () => {
    await initI18n("en");
    // jsdom 无布局：高亮行 reveal 的 scrollIntoView 不存在。
    if (typeof Element.prototype.scrollIntoView !== "function") {
        (Element.prototype as any).scrollIntoView = () => {};
    }
    onClose = vi.fn();
    onSelect = vi.fn(() => false);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

const anchorRef: { current: HTMLElement | null } = { current: null };

async function mount() {
    anchorRef.current = document.createElement("div");
    document.body.appendChild(anchorRef.current);
    const fetchSuggestions: SuggestionsFnType = async (_query, ctx) => ({
        reqnum: ctx.reqnum,
        suggestions: Suggestions,
    });
    await act(async () => {
        root.render(
            <SuggestionControlInner
                anchorRef={anchorRef as React.RefObject<HTMLElement>}
                onClose={onClose}
                onSelect={onSelect}
                fetchSuggestions={fetchSuggestions}
                placeholderText="Open File..."
            />
        );
    });
    // 等 fetchSuggestions 解析落进 suggestions state
    await act(async () => {
        await Promise.resolve();
    });
}

function input(): HTMLInputElement {
    const el = container.querySelector<HTMLInputElement>("input");
    if (el == null) throw new Error("typeahead input not rendered");
    return el;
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

describe("SuggestionControl — IME 合成期按键守卫", () => {
    it("isComposing=true 的 Enter 不 onSelect、不 preventDefault", async () => {
        await mount();
        const ev = await press(keyEvent("Enter", { isComposing: true }));
        expect(onSelect).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });

    it("keyCode=229 的 Enter 不 onSelect", async () => {
        await mount();
        await press(keyEvent("Enter", { keyCode: 229 }));
        expect(onSelect).not.toHaveBeenCalled();
    });

    it('key="Process" 的 Enter 不 onSelect', async () => {
        await mount();
        await press(keyEvent("Process"));
        expect(onSelect).not.toHaveBeenCalled();
    });

    it("合成期 Escape 不 onClose、不 preventDefault", async () => {
        await mount();
        const ev = await press(keyEvent("Escape", { isComposing: true }));
        expect(onClose).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });

    it("合成期 ArrowDown 不移动高亮行（候选导航留给输入法）", async () => {
        await mount();
        const ev = await press(keyEvent("ArrowDown", { isComposing: true }));
        expect(ev.defaultPrevented).toBe(false);
        // 高亮仍在第 0 行：随后非合成 Enter 选中第 0 项
        await press(keyEvent("Enter"));
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ suggestionid: "s0" });
    });

    it("非合成 Enter 仍选中当前高亮项", async () => {
        await mount();
        const ev = await press(keyEvent("Enter"));
        expect(ev.defaultPrevented).toBe(true);
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ suggestionid: "s0" });
    });

    it("非合成 Escape 仍 onClose", async () => {
        await mount();
        const ev = await press(keyEvent("Escape"));
        expect(ev.defaultPrevented).toBe(true);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("非合成 ArrowDown 仍移动高亮行", async () => {
        await mount();
        await press(keyEvent("ArrowDown"));
        await press(keyEvent("Enter"));
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toMatchObject({ suggestionid: "s1" });
    });
});
