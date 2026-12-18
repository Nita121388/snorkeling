// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// P8（N52-1218）时间线「思考 vs 工具调用」细分配色契约：
// state=working 的段按 phase 细分（thinking 紫 / tool 现行蓝 / shell-command 青 /
// approval 黄脉冲），phase 空/none/unknown 的 working 段回退现行蓝（旧数据视觉不变），
// 非 working 状态完全不受 phase 影响。数据源：agentstatus-history.jsonl 的
// AgentStatusSegment.Phase（pkg/agentstatus/agentstatus.go NormalizePhase 已归一）。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
    clearAgentStatusHistoryCache,
    ensureAgentStatusHistory,
    setAgentStatusHistoryFetcherForTesting,
} from "@/app/agent-status/agent-status-history-cache";
import { initI18n } from "@/i18n/config";
import { OverviewTimeline } from "./overview-timeline";
import type { OverviewTimelineRow } from "./overview-timeline-model";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date("2026-12-18T12:00:00").getTime();
const M = 60_000;

function makeRow(blockId: string, overrides: Partial<OverviewTimelineRow> = {}): OverviewTimelineRow {
    return {
        blockId,
        sessionId: `s-${blockId}`,
        title: `session ${blockId}`,
        avatar: { kind: "emoji", emoji: "🦊" },
        providerLabel: "Claude",
        projectName: "snorkeling",
        messageCount: 3,
        state: null,
        startedAt: NOW - 60 * M,
        startUnknown: false,
        endedAt: NOW - 5 * M,
        lastActivityAt: NOW - 5 * M,
        live: false,
        activeSince: 0,
        completedAt: 0,
        ...overrides,
    };
}

/** b-work：7 个 working 历史段覆盖 thinking/tool/shell-command/approval/空/none/unknown，
 *  再接一段当前开段（无 phase → 回退蓝）。 */
const workHistory = [
    { state: "working", phase: "thinking", fromMs: NOW - 60 * M, toMs: NOW - 50 * M },
    { state: "working", phase: "tool", fromMs: NOW - 50 * M, toMs: NOW - 40 * M },
    { state: "working", phase: "shell-command", fromMs: NOW - 40 * M, toMs: NOW - 30 * M },
    { state: "working", phase: "approval", fromMs: NOW - 30 * M, toMs: NOW - 22 * M },
    { state: "working", fromMs: NOW - 22 * M, toMs: NOW - 16 * M },
    { state: "working", phase: "none", fromMs: NOW - 16 * M, toMs: NOW - 13 * M },
    { state: "working", phase: "unknown", fromMs: NOW - 13 * M, toMs: NOW - 10 * M },
];

const workRow = makeRow("b-work", {
    state: "working",
    live: true,
    endedAt: NOW,
    lastActivityAt: NOW,
    activeSince: NOW - 10 * M,
});

/** 非 working：同一 state 两个不同 phase 的段 → 类名必须只由 state 决定。
 *  startedAt 对齐历史首段，避免模型层补 unknown 前导段干扰类名序列。 */
const nonWorkingRows: OverviewTimelineRow[] = [
    makeRow("b-done", {
        startedAt: NOW - 40 * M,
        endedAt: NOW - 20 * M,
        lastActivityAt: NOW - 20 * M,
    }),
    makeRow("b-idle", {
        startedAt: NOW - 40 * M,
        endedAt: NOW - 20 * M,
        lastActivityAt: NOW - 20 * M,
    }),
    makeRow("b-stale", {
        startedAt: NOW - 40 * M,
        endedAt: NOW - 20 * M,
        lastActivityAt: NOW - 20 * M,
    }),
    makeRow("b-error", {
        startedAt: NOW - 40 * M,
        endedAt: NOW - 20 * M,
        lastActivityAt: NOW - 20 * M,
    }),
    makeRow("b-unknown", {
        startedAt: NOW - 40 * M,
        endedAt: NOW - 20 * M,
        lastActivityAt: NOW - 20 * M,
    }),
];

const nonWorkingHistory: Record<string, { state: string; phase?: string; fromMs: number; toMs: number }[]> = {
    "b-done": [
        { state: "done", phase: "thinking", fromMs: NOW - 40 * M, toMs: NOW - 30 * M },
        { state: "done", phase: "tool", fromMs: NOW - 30 * M, toMs: NOW - 20 * M },
    ],
    "b-idle": [
        { state: "idle", phase: "thinking", fromMs: NOW - 40 * M, toMs: NOW - 30 * M },
        { state: "idle", phase: "approval", fromMs: NOW - 30 * M, toMs: NOW - 20 * M },
    ],
    "b-stale": [
        { state: "stale", phase: "shell-command", fromMs: NOW - 40 * M, toMs: NOW - 30 * M },
        { state: "stale", phase: "tool", fromMs: NOW - 30 * M, toMs: NOW - 20 * M },
    ],
    "b-error": [
        { state: "error", phase: "thinking", fromMs: NOW - 40 * M, toMs: NOW - 30 * M },
        { state: "error", phase: "tool", fromMs: NOW - 30 * M, toMs: NOW - 20 * M },
    ],
    "b-unknown": [
        { state: "unknown", phase: "thinking", fromMs: NOW - 40 * M, toMs: NOW - 30 * M },
        { state: "unknown", phase: "tool", fromMs: NOW - 30 * M, toMs: NOW - 20 * M },
    ],
};

const expectedNonWorkingClass: Record<string, string> = {
    "b-done": "is-done",
    "b-idle": "is-idle",
    "b-stale": "is-stale",
    "b-error": "",
    "b-unknown": "",
};

type Mounted = { container: HTMLDivElement; root: Root };
const mounted: Mounted[] = [];

beforeAll(async () => {
    await initI18n("en");
});

beforeEach(() => {
    clearAgentStatusHistoryCache();
    setAgentStatusHistoryFetcherForTesting(async () => ({
        "b-work": workHistory,
        ...nonWorkingHistory,
    }));
});

afterEach(() => {
    for (const { container, root } of mounted.splice(0)) {
        act(() => root.unmount());
        container.remove();
    }
});

afterAll(() => {
    setAgentStatusHistoryFetcherForTesting(null);
    clearAgentStatusHistoryCache();
});

function mountTimeline(rows: readonly OverviewTimelineRow[]): HTMLDivElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ container, root });
    act(() => {
        root.render(<OverviewTimeline rows={rows} range={2} now={NOW} onOpenSession={() => {}} />);
    });
    return container;
}

/** 取某行所有段的「状态类名」（is-* token；无则空串）。 */
function rowSegClasses(container: HTMLElement, blockId: string): string[] {
    const row = container.querySelector(`[data-block-id="${blockId}"]`);
    expect(row).not.toBeNull();
    return [...row!.querySelectorAll(".session-overview-timeline-bar-seg")].map((seg) => {
        const cls = [...(seg as HTMLElement).classList].find((token) => token.startsWith("is-"));
        return cls ?? "";
    });
}

async function seedHistory(rows: readonly OverviewTimelineRow[]): Promise<void> {
    await ensureAgentStatusHistory(rows.map((row) => row.blockId));
}

describe("OverviewTimeline working 段按 phase 细分配色（P8 N52-1218）", () => {
    it("同 state=working 下，thinking 与 tool 渲染的 segment 类名不同", async () => {
        await seedHistory([workRow]);
        const container = mountTimeline([workRow]);
        const classes = rowSegClasses(container, "b-work");
        // 段序 = 历史段顺序：thinking、tool 在最前。
        expect(classes.length).toBeGreaterThanOrEqual(2);
        expect(classes[0]).toBe("is-working-thinking");
        expect(classes[1]).toBe("is-working");
        expect(classes[0]).not.toBe(classes[1]);
    });

    it("shell-command / approval 各有独立类名", async () => {
        await seedHistory([workRow]);
        const container = mountTimeline([workRow]);
        const classes = rowSegClasses(container, "b-work");
        expect(classes[2]).toBe("is-working-shell-command");
        expect(classes[3]).toBe("is-working-approval");
        // 四个 phase 类两两不同。
        const phaseClasses = classes.slice(0, 4);
        expect(new Set(phaseClasses).size).toBe(4);
    });

    it("phase 为空 / none / unknown 的 working 段回退现行蓝色类 is-working", async () => {
        await seedHistory([workRow]);
        const container = mountTimeline([workRow]);
        const classes = rowSegClasses(container, "b-work");
        // 第 5/6/7 段：空 phase、none、unknown；第 8 段是模型层接的当前开段（无 phase）。
        expect(classes[4]).toBe("is-working");
        expect(classes[5]).toBe("is-working");
        expect(classes[6]).toBe("is-working");
        expect(classes[7]).toBe("is-working");
        // 整条只有 8 段（7 历史 + 1 当前开段）。
        expect(classes).toHaveLength(8);
    });

    it("非 working 状态（done/idle/stale/error/unknown）完全不受 phase 影响", async () => {
        await seedHistory(nonWorkingRows);
        const container = mountTimeline(nonWorkingRows);
        for (const row of nonWorkingRows) {
            const classes = rowSegClasses(container, row.blockId);
            expect(classes).toHaveLength(2);
            // 同 state 不同 phase → 同一个类名（且是既有的六态类名，不新增）。
            expect(classes[0]).toBe(classes[1]);
            expect(classes[0]).toBe(expectedNonWorkingClass[row.blockId]);
        }
    });

    it("图例补「思考 / 工具 / 命令 / 待批准」四项且文案互不相同", async () => {
        const container = mountTimeline([workRow]);
        const legend = container.querySelector(".session-overview-timeline-legend");
        expect(legend).not.toBeNull();
        for (const phaseSwatch of [
            "is-working-thinking",
            "is-working-tool",
            "is-working-shell-command",
            "is-working-approval",
        ]) {
            expect(legend!.querySelector(`.session-overview-timeline-legend-swatch.${phaseSwatch}`)).not.toBeNull();
        }
        // 四个新图例项的文案非空且两两不同。
        const texts = [
            "is-working-thinking",
            "is-working-tool",
            "is-working-shell-command",
            "is-working-approval",
        ].map((phaseSwatch) => {
            const swatch = legend!.querySelector(`.session-overview-timeline-legend-swatch.${phaseSwatch}`)!;
            return (swatch.parentElement!.textContent ?? "").replace(swatch.textContent ?? "", "").trim();
        });
        expect(texts.every((text) => text !== "")).toBe(true);
        expect(new Set(texts).size).toBe(4);
    });
});
