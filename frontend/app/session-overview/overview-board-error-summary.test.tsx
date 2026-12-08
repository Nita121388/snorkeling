// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 看板卡报错摘要行（N-1208-agent-error-message-ui）的 DOM 契约：
//   · error / rate-limited 且 message 非空 → 渲染一行只读摘要 [data-board-error-summary]，
//     文本与 title 都是 message 全文（截断交给 CSS ellipsis）；
//   · 非错误状态带 message → 不渲染（message 只属于错误面，不许污染正常卡）；
//   · error 但没有 message → 不渲染（不留空行，卡高不跳）；
//   · 零新增按钮：摘要行里没有任何 button / data-board-* 动作位；
//   · 非错误卡 DOM 与改动前等价（同一张卡带不带 message 的 outerHTML 相同）。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentStatus } from "@/app/agent-status/agent-status-types";
import { BoardCard } from "./overview-board";
import type { OverviewBoardCard } from "./overview-board-model";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NowMs = 1_700_000_000_000;

function makeStatus(overrides: Partial<AgentStatus> = {}): AgentStatus {
    return {
        blockId: "block-error",
        provider: "pi",
        state: "error",
        phase: "none",
        source: "hook",
        confidence: "high",
        reason: "model-safety-check",
        message: "400: safety check failed",
        updatedAt: NowMs,
        activeSince: NowMs,
        phaseSince: NowMs,
        ...overrides,
    };
}

function makeCard(overrides: Partial<OverviewBoardCard> = {}): OverviewBoardCard {
    return {
        blockId: "block-error",
        tabId: "tab-1",
        sessionId: "session-1",
        tabName: "Tab 1",
        isAgentLike: true,
        title: "pi agent",
        avatar: { kind: "emoji", emoji: "🤖" },
        providerLabel: "pi",
        provider: "pi",
        propRows: { visible: [], hiddenCount: 0 },
        projectName: "",
        tags: [],
        kindLabel: "",
        preview: "",
        note: "",
        updatedAt: 0,
        recentMessages: [],
        messagesOverflow: 0,
        ...overrides,
    };
}

type Mounted = { container: HTMLDivElement; root: Root };
const mounted: Mounted[] = [];

afterEach(() => {
    for (const { container, root } of mounted.splice(0)) {
        act(() => root.unmount());
        container.remove();
    }
});

function mountCard(status: AgentStatus | null, card: OverviewBoardCard = makeCard()): HTMLDivElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ container, root });
    act(() => {
        root.render(
            <BoardCard
                card={card}
                status={status}
                columnKey={status == null ? "status:none" : "status:error"}
                now={NowMs}
                onOpenCard={() => {}}
            />
        );
    });
    return container;
}

function summary(container: HTMLElement): HTMLElement | null {
    return container.querySelector<HTMLElement>("[data-board-error-summary]");
}

describe("BoardCard error summary (N-1208)", () => {
    it("error + message → 渲染一行摘要，文本与 title 都是报错原文", () => {
        const container = mountCard(makeStatus());
        const row = summary(container);
        expect(row).not.toBeNull();
        expect(row!.textContent).toBe("400: safety check failed");
        expect(row!.getAttribute("title")).toBe("400: safety check failed");
    });

    it("rate-limited + message → 同样渲染", () => {
        const container = mountCard(
            makeStatus({ state: "rate-limited", reason: "model-http-429", message: "429: rate limit exceeded" })
        );
        const row = summary(container);
        expect(row).not.toBeNull();
        expect(row!.textContent).toBe("429: rate limit exceeded");
    });

    it("error 但没有 message → 不渲染空行（卡高不跳）", () => {
        const container = mountCard(makeStatus({ message: "" }));
        expect(summary(container)).toBeNull();
    });

    it("非错误状态即使带 message 也不渲染（正常卡 DOM 零变化）", () => {
        const withMessage = mountCard(makeStatus({ state: "working", phase: "tool", toolName: "Bash" }));
        const withoutMessage = mountCard(
            makeStatus({ state: "working", phase: "tool", toolName: "Bash", message: "" })
        );
        expect(summary(withMessage)).toBeNull();
        expect(summary(withoutMessage)).toBeNull();
        expect(withMessage.innerHTML).toBe(withoutMessage.innerHTML);
    });

    it("状态为空时不渲染（不留空行）", () => {
        expect(summary(mountCard(null))).toBeNull();
    });

    it("摘要行零新增按钮：行内无 button，动作位仍只有原有那几个", () => {
        const container = mountCard(makeStatus());
        const row = summary(container)!;
        expect(row.querySelectorAll("button")).toHaveLength(0);
        expect(row.querySelectorAll("[data-board-send], [data-board-jump], [data-board-restore]")).toHaveLength(0);
        // 只传 onOpenCard 时，卡片上一个动作按钮都不该出现（与改动前一致）。
        expect(container.querySelectorAll(".session-overview-board-card-action")).toHaveLength(0);
    });
});
