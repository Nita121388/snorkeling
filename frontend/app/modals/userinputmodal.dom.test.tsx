// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// UserInputModal 输入框的 IME 合成守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. 合成期 Enter（isComposing=true）不得提交回答（旧实现 checkKeyPressed("Enter") 命中 →
//     SendUserInputResponse 把半成品拼音发给后端 + popModal）。
//  2. 合成期 Enter（keyCode=229，Safari/Windows 口径）同上。
//  3. 合成期 Escape（isComposing=true）不得发取消响应（合成期 Esc 是取消候选）。
//  4. 非合成 Enter 仍提交一次（text 响应 + popModal）。
//  5. 非合成 Escape 仍发取消响应（errormsg: "Canceled by the user" + popModal）。
//
// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
    sendResponse: vi.fn(async (_payload: unknown) => {}),
    popModal: vi.fn(),
}));

vi.mock("@/app/store/services", () => ({
    UserInputService: { SendUserInputResponse: h.sendResponse },
}));

vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { popModal: h.popModal },
}));

vi.mock("@/element/markdown", () => ({ Markdown: () => null }));

import { UserInputModal } from "./userinputmodal";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mainDiv: HTMLDivElement;
let container: HTMLDivElement;
let root: Root;

function makeRequest(overrides: Partial<UserInputRequest> = {}): UserInputRequest {
    return {
        requestid: "req-1",
        responsetype: "text",
        querytext: "请输入名称",
        title: "提问",
        markdown: false,
        timeoutms: 600000,
        oklabel: "确定",
        cancellabel: "取消",
        publictext: false,
        checkboxmsg: "",
        ...overrides,
    } as UserInputRequest;
}

beforeEach(() => {
    h.sendResponse.mockClear();
    h.popModal.mockClear();
    mainDiv = document.createElement("div");
    mainDiv.id = "main";
    document.body.appendChild(mainDiv);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    mainDiv.remove();
    container.remove();
});

function mount(request: UserInputRequest = makeRequest()) {
    act(() => {
        root.render(<UserInputModal {...request} />);
    });
}

function textInput(): HTMLInputElement {
    const el = mainDiv.querySelector<HTMLInputElement>("input[type='text'], input[type='password']");
    if (el == null) throw new Error("user input box not rendered");
    return el;
}

/** 构造带 IME 合成痕迹的 keydown（jsdom 不认 init 里的 isComposing/keyCode，手动 defineProperty） */
function keyEvent(key: string, patch: { isComposing?: boolean; keyCode?: number } = {}) {
    const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    if (patch.isComposing != null) Object.defineProperty(ev, "isComposing", { value: patch.isComposing });
    if (patch.keyCode != null) Object.defineProperty(ev, "keyCode", { value: patch.keyCode });
    return ev;
}

describe("UserInputModal IME 合成守卫", () => {
    it("合成期 Enter（isComposing=true）不提交回答、不关弹窗", async () => {
        mount();
        const ev = keyEvent("Enter", { isComposing: true });
        await act(async () => {
            textInput().dispatchEvent(ev);
            await Promise.resolve();
        });
        expect(h.sendResponse).not.toHaveBeenCalled();
        expect(h.popModal).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
    });

    it("合成期 Enter（keyCode=229）不提交回答、不关弹窗", async () => {
        mount();
        await act(async () => {
            textInput().dispatchEvent(keyEvent("Enter", { keyCode: 229 }));
            await Promise.resolve();
        });
        expect(h.sendResponse).not.toHaveBeenCalled();
        expect(h.popModal).not.toHaveBeenCalled();
    });

    it("合成期 Escape（isComposing=true）不发取消响应、不关弹窗", async () => {
        mount();
        await act(async () => {
            textInput().dispatchEvent(keyEvent("Escape", { isComposing: true }));
            await Promise.resolve();
        });
        expect(h.sendResponse).not.toHaveBeenCalled();
        expect(h.popModal).not.toHaveBeenCalled();
    });

    it("非合成 Enter 仍提交一次 text 响应并关弹窗（行为不变）", async () => {
        mount();
        const ev = keyEvent("Enter");
        await act(async () => {
            textInput().dispatchEvent(ev);
            await Promise.resolve();
        });
        expect(h.sendResponse).toHaveBeenCalledTimes(1);
        expect(h.sendResponse.mock.calls[0][0]).toMatchObject({
            type: "userinputresp",
            requestid: "req-1",
            text: "",
        });
        expect(h.popModal).toHaveBeenCalledTimes(1);
        expect(ev.defaultPrevented).toBe(true);
    });

    it("非合成 Escape 仍发取消响应并关弹窗（行为不变）", async () => {
        mount();
        await act(async () => {
            textInput().dispatchEvent(keyEvent("Escape"));
            await Promise.resolve();
        });
        expect(h.sendResponse).toHaveBeenCalledTimes(1);
        expect(h.sendResponse.mock.calls[0][0]).toMatchObject({
            type: "userinputresp",
            requestid: "req-1",
            errormsg: "Canceled by the user",
        });
        expect(h.popModal).toHaveBeenCalledTimes(1);
    });
});
