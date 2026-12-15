// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// SessionTagChips 渲染契约（N10-1216）：
//
// 背景：CommonText 属性折叠摘要按钮（<button data-commontext-properties-toggle>）里嵌
// SessionTagChips，静态 chip 曾是 <button disabled> → 无效 DOM（<button> 内嵌 <button>），
// 真实浏览器会拆树并破坏事件/水合。
//
// 契约：
//  - 静态 chip（无 onClick 且无 removable）渲染 <span data-tag-chip>，不再产生 button；
//  - 可点 chip（onClick）渲染 <button>，stopPropagation 不让父级误触发；
//  - 可删 chip（removable）渲染 <button> + ×，点 × 调 onRemove，不触发 onClick；
//  - 视觉类名两态一致（border/rounded/px-2/text-[11px] 等），只有可交互态才带 cursor-pointer。

// @vitest-environment jsdom

import { act } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionTagChips } from "./session-tag-chips";

let container: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    container = null;
    root = null;
});

function chips(): HTMLElement[] {
    return Array.from(container?.querySelectorAll<HTMLElement>("[data-tag-chip]") ?? []);
}

describe("SessionTagChips 静态/可点/可删三态渲染", () => {
    it("静态 chip 渲染 span（不产生 button，避免 button 嵌 button）", () => {
        act(() => root?.render(<SessionTagChips tags={["alpha", "beta"]} selectedTags={["alpha"]} />));
        expect(chips().map((el) => el.tagName)).toEqual(["SPAN", "SPAN"]);
        expect(container?.querySelectorAll("button").length).toBe(0);
        // 视觉类名保持与旧 button 一致（同一视觉，两态样式统一）
        expect(chips()[0].className).toContain("rounded-md");
        expect(chips()[0].className).toContain("border");
        expect(chips()[0].className).not.toContain("cursor-pointer");
        // 选中态仍是 accent 语义
        expect(chips()[0].className).toContain("bg-accent/10");
    });

    it("静态 chip 不再吞父级 click（span 冒泡，disabled button 曾吞掉）", () => {
        const onParent = vi.fn();
        act(() =>
            root?.render(
                <div onClick={onParent}>
                    <SessionTagChips tags={["alpha"]} />
                </div>
            )
        );
        act(() => {
            chips()[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(onParent).toHaveBeenCalledTimes(1);
    });

    it("可点 chip 仍是 button，click 调 onClick 且不冒泡", () => {
        const onTag = vi.fn();
        const onParent = vi.fn();
        act(() =>
            root?.render(
                <div onClick={onParent}>
                    <SessionTagChips tags={["alpha", "beta"]} onClick={onTag} />
                </div>
            )
        );
        const buttons = Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? []);
        expect(buttons.length).toBe(2);
        expect(buttons[0].className).toContain("cursor-pointer");
        act(() => {
            buttons[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(onTag).toHaveBeenCalledWith("beta");
        expect(onParent).not.toHaveBeenCalled();
    });

    it("可删 chip 渲染 × 并调 onRemove（不触发 onClick）", () => {
        const onRemove = vi.fn();
        const onTag = vi.fn();
        act(() =>
            root?.render(<SessionTagChips tags={["alpha"]} removable onRemove={onRemove} onClick={onTag} />)
        );
        const button = container?.querySelector<HTMLButtonElement>("button");
        expect(button).not.toBeNull();
        expect(button!.querySelector(".fa-xmark")).not.toBeNull();
        act(() => {
            button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(onRemove).toHaveBeenCalledWith("alpha");
        expect(onTag).not.toHaveBeenCalled();
    });

    it("countMap 在静态 chip 上仍渲染计数", () => {
        act(() => root?.render(<SessionTagChips tags={["alpha"]} countMap={new Map([["alpha", 7]])} />));
        expect(chips()[0].textContent).toContain("7");
    });
});
