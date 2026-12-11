// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// F-1211：段条可读性 DOM 契约。
//
// 覆盖语义（与 turn-duration-row.scss 一一对应）：
//  - 四类段类名逐字一致（F-1210 修过的 class/选择器错配不许回来）
//  - 每段自带 title = 该段 kind + 时长；think 带 ≈ 前缀（估算是模型往返口径）
//  - 根 aria-label 聚合文案保持不变（读屏/verify 探针共用的旧契约）
//  - 极短段仍有保底宽度（1.5%）
//  - idle 与 think 的类名区分（斜纹样式在 scss，DOM 层只锁类名）

// @vitest-environment jsdom

import { act } from "react";

// jsdom 下 act(...) 需要显式开关，否则 React 打 "not configured to support act" 噪音。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initI18n } from "@/i18n/config";
import { TurnDurationRow } from "./turn-duration-row";
import type { TurnSegment } from "./turn-segments";

const segments: TurnSegment[] = [
    { kind: "think", fromMs: 0, toMs: 9500, seqStart: 1, seqEnd: 2, estimate: true },
    { kind: "tool", fromMs: 9500, toMs: 10000, seqStart: 2, seqEnd: 3, estimate: false },
    { kind: "reply", fromMs: 10000, toMs: 25000, seqStart: 3, seqEnd: 4, estimate: false },
    { kind: "idle", fromMs: 25000, toMs: 325000, seqStart: 4, seqEnd: 5, estimate: false },
];

let container: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

beforeEach(async () => {
    await initI18n("en");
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

function render(rows: TurnSegment[] = segments) {
    act(() => root?.render(<TurnDurationRow segments={rows} />));
    const bar = container?.querySelector<HTMLElement>(".turn-duration-row");
    if (bar == null) throw new Error("未渲染 .turn-duration-row");
    return bar;
}

function segsOf(bar: HTMLElement): HTMLElement[] {
    return Array.from(bar.querySelectorAll<HTMLElement>(".turn-duration-row__segment"));
}

describe("TurnDurationRow 可读性契约（F-1211）", () => {
    it("四类段类名与 scss 选择器逐字一致", () => {
        const bar = render();
        const kinds = segsOf(bar).map((el) =>
            ["think", "tool", "reply", "idle", "merged"].find((k) =>
                el.classList.contains(`turn-duration-row__segment--${k}`)
            )
        );
        expect(kinds).toEqual(["think", "tool", "reply", "idle"]);
    });

    it("每段自带 title（kind 名 + 时长），不再只有整条一个 title", () => {
        const bar = render();
        const titles = segsOf(bar).map((el) => el.getAttribute("title") ?? "");
        expect(titles.every((t) => t.trim().length > 0)).toBe(true);
        expect(titles[0]).toContain("Thinking");
        expect(titles[1]).toContain("Tools");
        expect(titles[2]).toContain("Reply");
        expect(titles[3]).toContain("Idle");
        // 时长数字必须出现（9.5s / 0.5s / 15s / 5m）
        expect(titles[2]).toMatch(/\d/);
    });

    it("think 段 title 带 ≈ 前缀（估算口径不许伪装成精确值）", () => {
        const bar = render();
        const titles = segsOf(bar).map((el) => el.getAttribute("title") ?? "");
        expect(titles[0]).toContain("≈");
        expect(titles[1]).not.toContain("≈");
        expect(titles[2]).not.toContain("≈");
    });

    it("根 aria-label 聚合文案保持不变（旧契约）", () => {
        const bar = render();
        const label = bar.getAttribute("aria-label") ?? "";
        expect(bar.getAttribute("role")).toBe("img");
        expect(label).toContain("Thinking");
        expect(label).toContain("≈");
        expect(label).toContain("Tools");
    });

    it("极短段仍有保底宽度（1.5%）", () => {
        const bar = render([
            { kind: "think", fromMs: 0, toMs: 10000, seqStart: 1, seqEnd: 2, estimate: true },
            { kind: "tool", fromMs: 10000, toMs: 10010, seqStart: 2, seqEnd: 3, estimate: false },
        ]);
        const widths = segsOf(bar).map((el) => Number.parseFloat(el.style.width));
        expect(widths.every((w) => Number.isFinite(w) && w >= 1.5)).toBe(true);
    });

    it("idle 与 think 类名可区分（斜纹在 scss 层）", () => {
        const bar = render();
        const idle = bar.querySelector(".turn-duration-row__segment--idle");
        const think = bar.querySelector(".turn-duration-row__segment--think");
        expect(idle).not.toBeNull();
        expect(think).not.toBeNull();
        expect(idle?.className).not.toBe(think?.className);
    });
});
