// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 后台无头运行态（F-1213 Pack 5）：
//  - buildHeadlessRunBadgeView：五条分支的文案 / 跑时 / 图标，纯函数锁死。
//  - SessionRunBadge 的 headless 分支渲染（DOM 级：圆点 / 图标 / 不可点击）。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { initI18n } from "@/i18n/config";

// 文案已迁 i18n（N-1231-session-run-badge-i18n）：纯函数分支锁断言英文基线，钉 en。
beforeAll(async () => {
    await initI18n("en");
});
import {
    buildHeadlessRunBadgeView,
    SessionRunBadge,
    type HeadlessAgentRun,
    type SessionRunBadgeProps,
} from "./session-run-badge";

const Now = 1_700_000_000_000;

function run(overrides: Partial<HeadlessAgentRun> = {}): HeadlessAgentRun {
    return {
        runId: "r-1",
        source: "pi",
        sessionId: "sess-1",
        state: "streaming",
        startedAt: Now - 60_000,
        updatedAt: Now - 1_000,
        ...overrides,
    };
}

describe("buildHeadlessRunBadgeView — 分支锁", () => {
    it("queued/sending/streaming 走状态词 + 跑时（active）", () => {
        const sending = buildHeadlessRunBadgeView(run({ state: "sending", phase: "none" }), Now);
        expect(sending?.label).toBe("Running");
        expect(sending?.active).toBe(true);
        expect(sending?.runtime).not.toBe("");

        const thinking = buildHeadlessRunBadgeView(run({ phase: "thinking" }), Now);
        expect(thinking?.label).toBe("Thinking");

        const tool = buildHeadlessRunBadgeView(run({ phase: "tool", toolName: "Read" }), Now);
        expect(tool?.label).toBe("Tool: Read");

        const reply = buildHeadlessRunBadgeView(run({ phase: "reply" }), Now);
        expect(reply?.label).toBe("Replying");
    });

    it("idle = 后台保活（区别于普通已结束会话，无跑时）", () => {
        const view = buildHeadlessRunBadgeView(run({ state: "idle" }), Now);
        expect(view?.label).toBe("Background");
        expect(view?.classSuffix).toBe("is-idle");
        expect(view?.active).toBe(false);
        expect(view?.runtime).toBe("");
    });

    it("error 显示错误态", () => {
        const view = buildHeadlessRunBadgeView(run({ state: "error", error: "boom" }), Now);
        expect(view?.label).toBe("Error");
        expect(view?.classSuffix).toBe("is-error");
        expect(view?.title).toBe("boom");
    });

    it("aborted/closed/无 run 不渲染", () => {
        expect(buildHeadlessRunBadgeView(run({ state: "aborted" }), Now)).toBeNull();
        expect(buildHeadlessRunBadgeView(run({ state: "closed" }), Now)).toBeNull();
        expect(buildHeadlessRunBadgeView(null, Now)).toBeNull();
    });
});

describe("SessionRunBadge — headless 渲染", () => {
    let container: HTMLDivElement | null = null;
    let root: Root | null = null;

    beforeEach(async () => {
        await initI18n();
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => {
            root?.unmount();
        });
        container?.remove();
        container = null;
        root = null;
    });

    function renderBadge(props: Partial<SessionRunBadgeProps> = {}) {
        act(() => {
            root?.render(
                <SessionRunBadge
                    runningState={null}
                    chatRunning={false}
                    run={null}
                    onJumpToBlock={() => {}}
                    {...props}
                />
            );
        });
    }

    it("流式无头运行渲染圆点 + 状态词，非交互", () => {
        renderBadge({ run: run({ phase: "tool", toolName: "Bash" }) });
        const badge = container?.querySelector(".session-run-badge--headless");
        expect(badge).not.toBeNull();
        expect(badge?.getAttribute("data-run-tone")).toBe("headless");
        expect(badge?.querySelector(".session-run-badge-dot")).not.toBeNull();
        expect(badge?.querySelector(".session-run-badge-label")?.textContent).toContain("Tool: Bash");
        // headless 没有块可跳：渲染成 span，不是 button。
        expect(badge?.tagName).toBe("SPAN");
    });

    it("idle 无头运行渲染 moon 图标 + Background", () => {
        renderBadge({ run: run({ state: "idle" }) });
        const badge = container?.querySelector(".session-run-badge--headless");
        expect(badge?.className).toContain("is-idle");
        expect(badge?.querySelector(".session-run-badge-label")?.textContent).toBe("Background");
        expect(badge?.querySelector(".session-run-badge-icon.fa-moon")).not.toBeNull();
    });

    it("headless 优先于 chatRunning 分支", () => {
        renderBadge({ run: run({ state: "idle" }), chatRunning: true });
        expect(container?.querySelector(".session-run-badge--headless")).not.toBeNull();
        expect(container?.querySelector(".session-run-badge--chat")).toBeNull();
    });

    it("无 run 且无其它运行态时不渲染", () => {
        renderBadge({});
        expect(container?.querySelector(".session-run-badge")).toBeNull();
    });
});
