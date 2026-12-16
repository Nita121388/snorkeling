// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// PageIconSlot（Common Text 页面图标）emoji picker 高亮索引契约（jsdom 组件级）。
//
// 锁定的交互（与 agent-emoji-picker.tsx 同款口径，N36「高亮索引与派生列表脱钩」族）：
//   1. 无搜索词时 ↑↓ 把高亮移到旧序号后，再打搜索词过滤 → 高亮必须回落到
//      过滤结果第一条（改前：高亮消失或停在旧序号行）。
//   2. 同场景按 Enter → 选中的必须是过滤结果第一条（改前：Math.min 兜底选中
//      没有任何可见高亮的末项）。
//   3. 基线：无搜索词时 ↑↓ 高亮随行移动、Enter 选高亮项（改前即绿，锁旧行为）。

// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { initI18n } from "@/i18n/config";
import { PageIconSlot } from "./commontext-page-icon";
import { __resetEmojiAliasesForTests } from "@/app/element/markdown-transform/emoji-aliases";
import { loadEmojiCatalog } from "@/app/element/markdown-transform/emoji";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let onChange: ReturnType<typeof vi.fn>;

function makeLocalStorageMock() {
    const store = new Map<string, string>();
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
            store.set(key, String(value));
        },
        removeItem: (key: string) => {
            store.delete(key);
        },
        clear: () => store.clear(),
        key: () => null,
        get length() {
            return store.size;
        },
        _store: store,
    };
}

function mountPageIcon() {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
        root.render(<PageIconSlot emoji="" title="test" onChange={onChange} />);
    });
}

function openButton(): HTMLButtonElement {
    const btn = document.body.querySelector<HTMLButtonElement>("[data-commontext-page-icon]");
    if (btn == null) {
        throw new Error("page icon button not found");
    }
    return btn;
}

function searchInput(): HTMLInputElement {
    const input = document.body.querySelector<HTMLInputElement>(".markdown-emoji-search");
    if (input == null) {
        throw new Error("emoji search input not found");
    }
    return input;
}

function emojiItems(): HTMLButtonElement[] {
    return Array.from(document.body.querySelectorAll<HTMLButtonElement>(".markdown-emoji-item"));
}

function activeItem(): HTMLButtonElement | null {
    return document.body.querySelector<HTMLButtonElement>(".markdown-emoji-item.is-active");
}

function click(el: Element) {
    act(() => {
        el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

function key(node: Element, init: KeyboardEventInit) {
    act(() => {
        node.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
    });
}

function type(input: HTMLInputElement, value: string) {
    act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

beforeEach(async () => {
    await initI18n("en");
    Object.defineProperty(window, "localStorage", {
        value: makeLocalStorageMock(),
        configurable: true,
        writable: true,
    });
    __resetEmojiAliasesForTests();
    onChange = vi.fn();
    vi.stubGlobal(
        "IntersectionObserver",
        class {
            observe() {}
            unobserve() {}
            disconnect() {}
            takeRecords() {
                return [];
            }
        }
    );
    await loadEmojiCatalog();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    // jsdom has no layout, so scrollIntoView (used for active-row reveal) is missing.
    Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.querySelectorAll(".markdown-emoji-picker").forEach((el) => el.remove());
    vi.unstubAllGlobals();
});

describe("PageIconSlot emoji picker highlight index", () => {
    it("resets the highlight to the first filtered result after typing a query", () => {
        mountPageIcon();
        click(openButton());
        // 无搜索词：↑↓ 把高亮移到旧序号（远超典型搜索结果长度）。
        for (let i = 0; i < 8; i++) {
            key(searchInput(), { key: "ArrowDown" });
        }
        expect(emojiItems().length).toBeGreaterThan(8); // 未过滤的全量网格
        type(searchInput(), "smile");
        const items = emojiItems();
        expect(items.length).toBeGreaterThanOrEqual(2); // 过滤结果非单条
        // 高亮必须回落到过滤结果第一条（改前停在旧序号行 items[8]）。
        expect(activeItem()).toBe(items[0]);
    });

    it("Enter picks the first filtered result after typing a query", () => {
        mountPageIcon();
        click(openButton());
        for (let i = 0; i < 8; i++) {
            key(searchInput(), { key: "ArrowDown" });
        }
        type(searchInput(), "smile");
        const items = emojiItems();
        expect(items.length).toBeGreaterThanOrEqual(2);
        key(searchInput(), { key: "Enter" });
        // 选中的必须是过滤结果第一条，而不是 Math.min 兜底的末项。
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith(items[0].textContent);
    });

    it("baseline: arrow keys move the highlight and Enter picks it (no query)", () => {
        mountPageIcon();
        click(openButton());
        const before = emojiItems();
        expect(before.length).toBeGreaterThan(3);
        key(searchInput(), { key: "ArrowDown" });
        key(searchInput(), { key: "ArrowDown" });
        expect(activeItem()).toBe(before[2]);
        key(searchInput(), { key: "Enter" });
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith(before[2].textContent);
    });
});
