// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// TabV 名称框（contenteditable）IME 合成守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. 合成期 Enter（isComposing=true）不得提交重命名，且不得 preventDefault
//     （旧实现 preventDefault + blur → onRename 收到半成品拼音）。
//  2. 合成期 Enter（keyCode=229，Safari/Windows 口径）同上。
//  3. 合成期 Escape（isComposing=true）不得把名字还原/退出编辑。
//  4. 非合成 Enter 仍提交重命名一次（行为不变）。
//  5. 非合成 Escape 仍还原并退出（行为不变）。
//
// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";

// TabV 只在 hover 时渲染 TabInfoCard（走 WOS/env），jsdom 里没有 env；把悬浮卡替成空壳。
vi.mock("@/app/element/info-card/info-card-hover", () => ({
    useInfoCardHover: () => ({ isHovered: false, targetProps: {} }),
    InfoCardPortal: () => null,
}));

vi.mock("@/element/button", () => ({
    Button: ({ children }: { children?: React.ReactNode }) => <button type="button">{children}</button>,
}));

vi.mock("./tabbadges", () => ({
    TabBadges: () => null,
}));

import { TabV } from "./tab";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let onRename: ReturnType<typeof vi.fn>;

beforeEach(async () => {
    await initI18n("en");
    onRename = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function mount(tabName = "alpha") {
    act(() => {
        root.render(
            <TabV
                tabId="tab-1"
                tabName={tabName}
                active={true}
                showDivider={false}
                isDragging={false}
                tabWidth={160}
                isNew={false}
                unopenedThisLaunch={false}
                onClick={vi.fn()}
                onClose={vi.fn()}
                onDragStart={vi.fn()}
                onContextMenu={vi.fn()}
                onRename={onRename}
            />
        );
    });
}

function nameDiv(): HTMLDivElement {
    const el = container.querySelector<HTMLDivElement>(".tab-inner .name");
    if (el == null) throw new Error("tab name node not rendered");
    return el;
}

/** 双击进入编辑态（startRename 有 50ms setTimeout 去 focus+select，这里等它落定）。 */
async function enterEdit() {
    act(() => {
        nameDiv().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
    });
}

/** 构造带 IME 合成痕迹的 keydown（jsdom 不认 init 里的 isComposing/keyCode，手动 defineProperty） */
function keyEvent(key: string, patch: { isComposing?: boolean; keyCode?: number } = {}) {
    const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    if (patch.isComposing != null) Object.defineProperty(ev, "isComposing", { value: patch.isComposing });
    if (patch.keyCode != null) Object.defineProperty(ev, "keyCode", { value: patch.keyCode });
    return ev;
}

describe("TabV 名称框 IME 合成守卫", () => {
    it("合成期 Enter（isComposing=true）不提交重命名、不退出编辑、不吞默认行为", async () => {
        mount();
        await enterEdit();
        const el = nameDiv();
        el.innerText = "banming";
        const ev = keyEvent("Enter", { isComposing: true });
        act(() => {
            el.dispatchEvent(ev);
        });
        expect(onRename).not.toHaveBeenCalled();
        expect(ev.defaultPrevented).toBe(false);
        expect(nameDiv().getAttribute("contenteditable")).toBe("true");
    });

    it("合成期 Enter（keyCode=229）不提交重命名", async () => {
        mount();
        await enterEdit();
        const el = nameDiv();
        el.innerText = "banming";
        act(() => {
            el.dispatchEvent(keyEvent("Enter", { keyCode: 229 }));
        });
        expect(onRename).not.toHaveBeenCalled();
    });

    it("合成期 Escape（isComposing=true）不还原、不退出编辑", async () => {
        mount();
        await enterEdit();
        const el = nameDiv();
        el.innerText = "banming";
        act(() => {
            el.dispatchEvent(keyEvent("Escape", { isComposing: true }));
        });
        expect(el.innerText).toBe("banming");
        expect(nameDiv().getAttribute("contenteditable")).toBe("true");
        expect(onRename).not.toHaveBeenCalled();
    });

    it("非合成 Enter 仍提交重命名一次（行为不变）", async () => {
        mount();
        await enterEdit();
        const el = nameDiv();
        el.innerText = "新名字";
        act(() => {
            el.dispatchEvent(keyEvent("Enter"));
        });
        expect(onRename).toHaveBeenCalledTimes(1);
        expect(onRename).toHaveBeenCalledWith("新名字");
    });

    it("非合成 Escape 仍还原原名并退出（行为不变）", async () => {
        mount("alpha");
        await enterEdit();
        const el = nameDiv();
        el.innerText = "changed";
        act(() => {
            el.dispatchEvent(keyEvent("Escape"));
        });
        expect(onRename).toHaveBeenCalledWith("alpha");
    });
});
