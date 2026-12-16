// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// NoteDirectoryModal 目录输入框的 IME 合成守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. 合成期 Enter（isComposing=true）不得保存目录（旧实现直接 saveDirectory()：
//     写持久化设置 note:dir + 关弹窗）。
//  2. 合成期 Enter（keyCode=229，Safari/Windows 口径）同上。
//  3. 合成期 Enter（key="Process"，IE/旧 Edge 口径）同上。
//  4. 非合成 Enter 仍保存一次（SetConfigCommand with note:dir + popModal）。
//
// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";

const h = vi.hoisted(() => ({
    setConfig: vi.fn(async (_client: unknown, _payload: unknown) => {}),
    setMeta: vi.fn(async (_client: unknown, _payload: unknown) => {}),
    popModal: vi.fn(),
}));

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { SetConfigCommand: h.setConfig, SetMetaCommand: h.setMeta },
}));

vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

vi.mock("@/app/store/modalmodel", () => ({ modalsModel: { popModal: h.popModal } }));

vi.mock("@/store/wos", () => ({ makeORef: (otype: string, oid: string) => `${otype}:${oid}` }));

import { NoteDirectoryModal } from "./notedirectorymodal";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mainDiv: HTMLDivElement;
let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
    await initI18n("en");
    h.setConfig.mockClear();
    h.setMeta.mockClear();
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

function mount(initialDir = "~/notes") {
    act(() => {
        root.render(<NoteDirectoryModal initialDir={initialDir} />);
    });
}

function dirInput(): HTMLInputElement {
    const el = mainDiv.querySelector<HTMLInputElement>("input.input");
    if (el == null) throw new Error("note directory input not rendered");
    return el;
}

/** 构造带 IME 合成痕迹的 keydown（jsdom 不认 init 里的 isComposing/keyCode，手动 defineProperty） */
function keyEvent(key: string, patch: { isComposing?: boolean; keyCode?: number } = {}) {
    const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    if (patch.isComposing != null) Object.defineProperty(ev, "isComposing", { value: patch.isComposing });
    if (patch.keyCode != null) Object.defineProperty(ev, "keyCode", { value: patch.keyCode });
    return ev;
}

describe("NoteDirectoryModal IME 合成守卫", () => {
    it("合成期 Enter（isComposing=true）不保存目录、不关弹窗", async () => {
        mount();
        await act(async () => {
            dirInput().dispatchEvent(keyEvent("Enter", { isComposing: true }));
            await Promise.resolve();
        });
        expect(h.setConfig).not.toHaveBeenCalled();
        expect(h.popModal).not.toHaveBeenCalled();
    });

    it("合成期 Enter（keyCode=229）不保存目录", async () => {
        mount();
        await act(async () => {
            dirInput().dispatchEvent(keyEvent("Enter", { keyCode: 229 }));
            await Promise.resolve();
        });
        expect(h.setConfig).not.toHaveBeenCalled();
    });

    it('合成期 Enter（key="Process"）不保存目录', async () => {
        mount();
        await act(async () => {
            dirInput().dispatchEvent(keyEvent("Process"));
            await Promise.resolve();
        });
        expect(h.setConfig).not.toHaveBeenCalled();
    });

    it("非合成 Enter 仍保存一次（note:dir 写入 + 关弹窗，行为不变）", async () => {
        mount();
        await act(async () => {
            dirInput().dispatchEvent(keyEvent("Enter"));
            await Promise.resolve();
        });
        expect(h.setConfig).toHaveBeenCalledTimes(1);
        expect(h.setConfig.mock.calls[0][1]).toMatchObject({ "note:dir": "~/notes" });
    });
});
