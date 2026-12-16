// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// OverviewNewTabModal 的 IME 合成守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. IME 合成期 Enter（isComposing=true）不得创建 Tab —— 输入法确认候选不能当「提交创建」，
//     且不得 preventDefault（否则候选上不了屏）。
//  2. IME 合成期 Enter（keyCode=229，Safari/Windows 口径）同上。
//  3. IME 合成期 Escape 不得关弹窗 —— 合成期 Esc 是「取消候选」，不是「关弹窗」。
//  4. 非合成 Enter 行为不变：焦点在名称框 → preventDefault + onSubmit 一次。
//  5. 非合成 Escape 行为不变：preventDefault + onClose 一次。
//
// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";
import { OverviewNewTabModal } from "./overview-new-tab-modal";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// profile 探测 mock：不走 FindCommand RPC。
vi.mock("@/app/workspace/use-agent-profile-options", () => ({
    useDetectedAgentProfileOptions: () => [{ name: "pi", label: "Pi", cmd: "pi", isDefault: true }],
}));

// 全局 store 在 jsdom 里懒加载失败（与 overview-add-agent-modal.dom.test.tsx 同一处理）。
vi.mock("@/app/store/global", async () => {
    const { atom: jotaiAtom } = await import("jotai");
    return { atoms: { settingsAtom: jotaiAtom<unknown>(null) } };
});

let mainDiv: HTMLDivElement;
let container: HTMLDivElement;
let root: Root;
let onClose: ReturnType<typeof vi.fn>;
let onSubmit: ReturnType<typeof vi.fn>;

beforeEach(async () => {
    await initI18n("en");
    // Modal 通过 createPortal 挂到 #main
    mainDiv = document.createElement("div");
    mainDiv.id = "main";
    document.body.appendChild(mainDiv);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClose = vi.fn();
    onSubmit = vi.fn();
    act(() => {
        root.render(<OverviewNewTabModal onClose={onClose} onSubmit={onSubmit} />);
    });
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    mainDiv.remove();
});

function nameInput(): HTMLInputElement {
    const input = mainDiv.querySelector<HTMLInputElement>("[data-new-tab-name]");
    if (input == null) {
        throw new Error("new-tab name input not rendered");
    }
    return input;
}

/** 在名称框上派发 keydown（window capture 监听器会先看到它，和真实浏览器一致）。 */
async function pressKey(key: string, opts: { isComposing?: boolean; keyCode?: number } = {}) {
    const target = nameInput();
    const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...(opts.isComposing ? { isComposing: true } : {}),
    });
    if (opts.keyCode != null) {
        Object.defineProperty(event, "keyCode", { value: opts.keyCode, configurable: true });
    }
    await act(async () => {
        target.dispatchEvent(event);
        await Promise.resolve();
    });
    return event;
}

describe("OverviewNewTabModal IME 合成守卫", () => {
    it("合成期 Enter（isComposing=true）不创建 Tab，且不 preventDefault", async () => {
        const event = await pressKey("Enter", { isComposing: true });
        expect(onSubmit).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it("合成期 Enter（keyCode=229）不创建 Tab", async () => {
        await pressKey("Enter", { keyCode: 229 });
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("合成期 Escape（isComposing=true）不关弹窗", async () => {
        const event = await pressKey("Escape", { isComposing: true });
        expect(onClose).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it("非合成 Enter 仍创建一次（行为不变）", async () => {
        // 挂载 effect 已自动聚焦名称框（Enter 直接创建的前提）
        expect(document.activeElement).toBe(nameInput());
        const event = await pressKey("Enter");
        expect(event.defaultPrevented).toBe(true);
        expect(onSubmit).toHaveBeenCalledTimes(1);
        expect(onSubmit.mock.calls[0][0]).toMatchObject({ kind: "empty", addAgent: false });
        expect((onSubmit.mock.calls[0][0] as { name: string }).name).not.toBe("");
    });

    it("非合成 Escape 仍关闭弹窗一次（行为不变）", async () => {
        const event = await pressKey("Escape");
        expect(event.defaultPrevented).toBe(true);
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
