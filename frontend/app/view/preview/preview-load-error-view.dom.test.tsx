// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N4-1216 契约测试（DOM）：Preview 专视图错误页（errorStr 分支）必须是可读可复制的错误卡片。
//
// 锁定的回归点：
//  1. 错误正文完整渲染（含多行 / 长连续串），容器可滚动限高，不再被 .centered-div 的
//     overflow: hidden 裁成一行。
//  2. 正文 select-text + whitespace-pre-wrap + break-words：远端错误原文可选中复制。
//  3. 复制按钮把完整 errorStr 原文写入剪贴板（CopyButton 带「已复制」反馈）。
//  4. 重试按钮调用 model.refresh()。
//  5. i18n：en/zh 词条齐备（标题 / 复制 / 重试）。
//
// @vitest-environment jsdom

import { i18n, initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PreviewLoadErrorView } from "./preview-load-error-view";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LONG_ERROR = [
    "Connection Error: ssh: handshake failed: read tcp 192.168.11.2:52123->192.168.11.15:22:",
    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA: connection reset by peer",
    "second line stays visible",
].join("\n");

const ORIGINAL_CLIPBOARD = (navigator as { clipboard?: { writeText?: unknown } }).clipboard;

function stubClipboard() {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true, writable: true });
    return writeText;
}

function mount(errorStr: string, model: { refresh: () => void }) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(<PreviewLoadErrorView errorStr={errorStr} model={model} />);
    });
    return { container, root };
}

function click(el: Element | null) {
    expect(el).not.toBeNull();
    act(() => {
        el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
}

describe("PreviewLoadErrorView contract", () => {
    beforeAll(async () => {
        await initI18n("en");
    });

    afterAll(async () => {
        // 不污染其它测试文件的语言环境。
        if (i18n.language !== "en") {
            await i18n.changeLanguage("en");
        }
        if (ORIGINAL_CLIPBOARD == null) {
            delete (navigator as unknown as { clipboard?: unknown }).clipboard;
        } else {
            Object.defineProperty(navigator, "clipboard", {
                value: ORIGINAL_CLIPBOARD,
                configurable: true,
                writable: true,
            });
        }
    });

    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("错误正文完整渲染（多行保留），容器限高可滚动，不再单行裁切", () => {
        const refresh = vi.fn();
        const { container } = mount(LONG_ERROR, { refresh });
        const text = container.querySelector<HTMLElement>('[data-testid="preview-load-error-text"]');
        expect(text).not.toBeNull();
        // 多行错误原文完整在场（pre-wrap 保留换行）
        expect(text!.textContent).toContain("second line stays visible");
        expect(text!.textContent).toBe(LONG_ERROR);
        // 可滚动限高 + 可选中 + 换行/断长串三个 class 契约
        expect(text!.className).toContain("overflow-y-auto");
        expect(text!.className).toContain("select-text");
        expect(text!.className).toContain("whitespace-pre-wrap");
        expect(text!.className).toContain("break-words");
    });

    it("复制按钮把完整 errorStr 原文写入剪贴板", async () => {
        const writeText = stubClipboard();
        const refresh = vi.fn();
        const { container } = mount(LONG_ERROR, { refresh });
        const copyBtn = container.querySelector<HTMLElement>('[data-testid="preview-load-error-copy"]');
        expect(copyBtn).not.toBeNull();
        await act(async () => {
            copyBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        });
        expect(writeText).toHaveBeenCalledWith(LONG_ERROR);
        expect(writeText).toHaveBeenCalledTimes(1);
    });

    it("重试按钮调用 model.refresh()", () => {
        const refresh = vi.fn();
        const { container } = mount("Load Error: Unable to load file", { refresh });
        const retryBtn = container.querySelector<HTMLElement>('[data-testid="preview-load-error-retry"]');
        expect(retryBtn).not.toBeNull();
        click(retryBtn);
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it("en 词条：标题 / 复制 / 重试", () => {
        const refresh = vi.fn();
        const { container } = mount("x", { refresh });
        expect(container.textContent).toContain("Preview Failed to Load");
        expect(container.textContent).toContain("Copy Error");
        expect(container.textContent).toContain("Retry");
    });

    it("zh 词条：中文标题 / 复制错误 / 重试", async () => {
        await act(async () => {
            await i18n.changeLanguage("zh");
        });
        try {
            const refresh = vi.fn();
            const { container } = mount("x", { refresh });
            expect(container.textContent).toContain("预览加载失败");
            expect(container.textContent).toContain("复制错误");
            expect(container.textContent).toContain("重试");
        } finally {
            await act(async () => {
                await i18n.changeLanguage("en");
            });
        }
    });
});
