// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Markdown 链接编辑器（Markdown 预览里点链接铅笔图标弹出的「编辑链接」浮层）IME 合成守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. 合成期 Enter（nativeEvent.isComposing=true）不得 submit（不得把半成品拼音写成链接）、
//     且不得 preventDefault（否则输入法确认候选被吞）。
//  2. 合成期 Enter（keyCode=229，Safari/Windows 口径）同上。
//  3. 合成期 Enter（key="Process"）同上。
//  4. 合成期 Escape（isComposing=true）不得 onCancel（合成期 Esc 是「取消候选」，不是关表单）。
//  5. 非合成 Enter 仍 submit 一次（label/url 原样传出），行为不变。
//  6. 非合成 Escape 仍 onCancel 一次，行为不变。
//
// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";
import { MarkdownLinkEditor } from "./markdown";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let anchor: HTMLAnchorElement;
let onSave: ReturnType<typeof vi.fn>;
let onCancel: ReturnType<typeof vi.fn>;

beforeEach(async () => {
    await initI18n("en");
    onSave = vi.fn();
    onCancel = vi.fn();
    anchor = document.createElement("a");
    anchor.textContent = "old label";
    document.body.appendChild(anchor);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    anchor.remove();
});

function mount(opts: { mode?: "markdown" | "wiki"; label?: string; url?: string } = {}) {
    act(() => {
        root.render(
            <MarkdownLinkEditor
                anchor={anchor}
                mode={opts.mode ?? "markdown"}
                initialLabel={opts.label ?? "站点"}
                initialUrl={opts.url ?? "https://x.dev"}
                onSave={onSave}
                onCancel={onCancel}
            />
        );
    });
}

/** 「显示文本」输入框（markdown 模式第一个 field；wiki 模式只有一个「目标」框）。 */
function labelInput(): HTMLInputElement {
    const el = container.querySelector<HTMLInputElement>(".markdown-link-editor-field input");
    if (el == null) throw new Error("label input not rendered");
    return el;
}

/** 构造带 IME 合成痕迹的 keydown（jsdom 不认 init 里的 isComposing/keyCode，手动 defineProperty） */
function keyEvent(key: string, patch: { isComposing?: boolean; keyCode?: number } = {}) {
    const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    if (patch.isComposing != null) Object.defineProperty(ev, "isComposing", { value: patch.isComposing });
    if (patch.keyCode != null) Object.defineProperty(ev, "keyCode", { value: patch.keyCode });
    return ev;
}

function press(ev: KeyboardEvent) {
    act(() => {
        labelInput().dispatchEvent(ev);
    });
    return ev;
}

describe("MarkdownLinkEditor — IME 合成期 Enter 守卫", () => {
    it("isComposing=true 的 Enter 不提交链接、不 preventDefault", () => {
        mount();
        const ev = press(keyEvent("Enter", { isComposing: true }));
        expect(onSave).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });

    it("keyCode=229 的 Enter 不提交链接", () => {
        mount();
        const ev = press(keyEvent("Enter", { keyCode: 229 }));
        expect(onSave).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });

    it('key="Process" 的 Enter 不提交链接', () => {
        mount();
        const ev = press(keyEvent("Process"));
        expect(onSave).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });
});

describe("MarkdownLinkEditor — IME 合成期 Escape 守卫", () => {
    it("isComposing=true 的 Escape 不取消编辑", () => {
        mount();
        const ev = press(keyEvent("Escape", { isComposing: true }));
        expect(onCancel).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });

    it("keyCode=229 的 Escape 不取消编辑", () => {
        mount();
        press(keyEvent("Escape", { keyCode: 229 }));
        expect(onCancel).not.toHaveBeenCalled();
    });
});

describe("MarkdownLinkEditor — 非合成路径行为不变", () => {
    it("非合成 Enter 仍提交一次，label/url 原样传出", () => {
        mount({ label: "站点", url: "https://x.dev" });
        press(keyEvent("Enter"));
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onSave).toHaveBeenCalledWith("站点", "https://x.dev");
    });

    it("非合成 Escape 仍取消一次", () => {
        mount();
        press(keyEvent("Escape"));
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it("wiki 模式下非合成 Enter 提交 target（行为不变）", () => {
        mount({ mode: "wiki", label: "", url: "My Note" });
        press(keyEvent("Enter"));
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onSave).toHaveBeenCalledWith("", "My Note");
    });
});
