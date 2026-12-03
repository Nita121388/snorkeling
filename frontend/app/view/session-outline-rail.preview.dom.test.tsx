// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 预览气泡头部（序号/总数/时间）与表面样式的回归测试。
//
// 回归背景：旧气泡只有一个 bg-panel 半透明盒子（浅色主题下透出终端文字显灰显脏），
// 且不显示消息序号与时间。新头部承诺三件事：
//   1. 头部显示会话级「序号/总数」（outline 截断时用 totalCount 补齐，见 outlinePreviewPosition）；
//   2. 头部显示该条用户消息的时间（timestamp 可选，缺失则整段时间不渲染）；
//   3. 表面用不透明浮层（bg-modalbg）+ 头身分层（border-b 分隔、正文独立滚动）。
//
// @vitest-environment jsdom

import { formatDateTimeToSecond } from "@/util/datetimeutil";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionOutlineRail, outlinePreviewPosition, type OutlinePrompt } from "./session-outline-rail";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => {
        root.unmount();
    });
    container.remove();
    vi.useRealTimers();
});

function renderRail(prompts: OutlinePrompt[], totalCount?: number | null): void {
    act(() => {
        root.render(
            <SessionOutlineRail
                prompts={prompts}
                activeSeq={prompts.length > 0 ? prompts[prompts.length - 1].seq : null}
                totalCount={totalCount}
            />
        );
    });
}

/** 悬停第 index 个 tick：mouseover → React 合成 mouseenter → 150ms hover-intent → 预览气泡出现。 */
async function hoverTick(index: number): Promise<void> {
    const tick = container.querySelectorAll(".overflow-y-auto > div")[index] as HTMLElement;
    expect(tick).toBeTruthy();
    await act(async () => {
        // React 的 onMouseEnter 由 mouseover/mouseout 合成，直接派 mouseenter 不会被感知。
        tick.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: null }));
        await vi.advanceTimersByTimeAsync(200);
    });
}

function previewCard(): HTMLElement | null {
    // 预览气泡走 portal 挂到 document.body
    const cards = Array.from(document.body.querySelectorAll<HTMLElement>("body > div")).filter(
        (node) => node.className.includes("bg-modalbg") || node.className.includes("backdrop-blur")
    );
    return cards[cards.length - 1] ?? null;
}

describe("outlinePreviewPosition", () => {
    it("falls back to rail-local numbering without totalCount", () => {
        expect(outlinePreviewPosition(1, 3)).toEqual({ ordinal: 2, total: 3 });
    });

    it("offsets by dropped older messages when the outline is truncated", () => {
        // outline 只回最近 50 条，会话共 100 条用户消息：轨上第 1 条是会话第 51 条。
        expect(outlinePreviewPosition(0, 50, 100)).toEqual({ ordinal: 51, total: 100 });
        expect(outlinePreviewPosition(49, 50, 100)).toEqual({ ordinal: 100, total: 100 });
    });

    it("never lets a stale totalCount shrink the denominator below the rail", () => {
        expect(outlinePreviewPosition(0, 3, 2)).toEqual({ ordinal: 1, total: 3 });
    });
});

describe("preview card header", () => {
    it("shows session-level ordinal/total and the message time", async () => {
        const prompts: OutlinePrompt[] = [
            { seq: 1, preview: "first message", timestamp: 1_736_000_000_000 },
            { seq: 2, preview: "second message", timestamp: 1_736_001_000_000 },
            { seq: 3, preview: "third message", timestamp: 1_736_002_000_000 },
        ];
        renderRail(prompts, 100);

        await hoverTick(1);

        const card = previewCard();
        expect(card).toBeTruthy();
        // 会话级序号：轨上第 2 条 = 会话第 99 条（100 - 3 + 2）
        expect(card.textContent).toContain("99/100");
        // timestamp（毫秒）按本地时区格式化后进头部（不断言具体时钟值，避免时区脆断）
        expect(card.textContent).toContain(formatDateTimeToSecond(1_736_001_000_000));
        expect(card.textContent).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
        // 正文仍完整渲染
        expect(card.textContent).toContain("second message");
    });

    it("omits the time entirely when timestamps are missing", async () => {
        renderRail([{ seq: 1, preview: "only message" }]);
        await hoverTick(0);

        const card = previewCard();
        expect(card).toBeTruthy();
        expect(card.textContent).toContain("1/1");
        expect(card.textContent).not.toMatch(/\d{2}:\d{2}:\d{2}/);
    });

    it("uses an opaque floating surface with a separated header row", async () => {
        renderRail([{ seq: 1, preview: "only message", timestamp: 1_736_000_000_000 }]);
        await hoverTick(0);

        const card = previewCard();
        expect(card).toBeTruthy();
        // 半透明 bg-panel 盖在终端文字上显脏；浮层必须用不透明底（modalbg）+ 背景模糊
        expect(card.className).toContain("bg-modalbg");
        expect(card.className).not.toContain("bg-panel");
        // 头身分层：头部行有底边框，正文区独立滚动
        const header = card.firstElementChild as HTMLElement;
        expect(header.className).toContain("border-b");
        const body = card.lastElementChild as HTMLElement;
        expect(body.className).toContain("overflow-y-auto");
    });
});
