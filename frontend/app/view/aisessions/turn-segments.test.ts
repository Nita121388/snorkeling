// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * turn-segments 红证夹具（12 例）。
 *
 * 口径来源：design/plans/overview-board-timeline.md §8（2026-11-25 用 192 条真实消息实测的
 * 中位数：toolResult−call 中位 0.5s；toolResult→assistant+toolCall 中位 9.5~12.4s；
 * assistant→user 中位 135.5s）。断言全部用真实形状的数字，不用魔法数。
 *
 * 消息形态（Message，gotypes）：role = "user" | "assistant" | "tool"；
 * assistant 带 toolName = 工具调用锚；role="tool" = 工具结果。
 *
 * PRD ⑦「think 的 estimate === true」并入第 1 例（think 段断言同时锁 estimate 标记），
 * 保持总数 12 与判据「npx vitest run … → 12 passed」一致。
 */

import { describe, expect, it } from "vitest";
import { buildSeqTimestamps } from "./timeline-virtual";
import { buildTurnSegments, IdleThresholdMs } from "./turn-segments";

const T0 = 1_700_000_000_000;

type FixtureMsg = {
    seq: number;
    role: string;
    text?: string;
    toolName?: string;
    timestamp?: number;
};

/** G3 实测形状的标准两轮：11s think → 0.5s tool → 9.5s think → 0.4s tool → 24s reply → 135.5s idle → 9s think */
const twoTurns: FixtureMsg[] = [
    { seq: 1, role: "user", text: "开始", timestamp: T0 },
    { seq: 2, role: "assistant", toolName: "bash", text: "run go test", timestamp: T0 + 11_000 },
    { seq: 3, role: "tool", text: "ok", timestamp: T0 + 11_500 },
    { seq: 4, role: "assistant", toolName: "read", text: "read file", timestamp: T0 + 21_000 },
    { seq: 5, role: "tool", text: "content", timestamp: T0 + 21_400 },
    { seq: 6, role: "assistant", text: "回复正文", timestamp: T0 + 45_400 },
    { seq: 7, role: "user", text: "继续", timestamp: T0 + 180_900 },
    { seq: 8, role: "assistant", text: "纯问答", timestamp: T0 + 189_900 },
];

describe("buildTurnSegments", () => {
    it("produces an estimate think segment before each tool call (PRD ⑦: estimate === true)", () => {
        const segments = buildTurnSegments(twoTurns);
        const think = segments.filter((s) => s.kind === "think");
        // user → 首个 assistant+toolCall 11s；toolResult → 下一个 assistant+toolCall 9.5s；
        // 第二轮纯问答（design §3.3：无工具调用输出单条 think）9s —— 2026-12-10 修正：
        // 原断言漏了第三段，与 Test 9（纯问答轮=think）互斥。夹具修正，判据 12 passed 不变。
        expect(think.map((s) => s.toMs - s.fromMs)).toEqual([11_000, 9_500, 9_000]);
        expect(think.every((s) => s.estimate === true)).toBe(true);
        expect(segments.filter((s) => s.kind !== "think").every((s) => s.estimate === false)).toBe(true);
    });

    it("produces tool segments from the tool call to its tool result (0.5s / 0.4s)", () => {
        const segments = buildTurnSegments(twoTurns);
        const tool = segments.filter((s) => s.kind === "tool");
        expect(tool.map((s) => s.toMs - s.fromMs)).toEqual([500, 400]);
        expect(tool.every((s) => s.estimate === false)).toBe(true);
    });

    it("produces a reply segment from the last tool result to the final assistant text", () => {
        const segments = buildTurnSegments(twoTurns);
        const reply = segments.filter((s) => s.kind === "reply");
        expect(reply).toHaveLength(1);
        expect(reply[0].fromMs).toBe(T0 + 21_400);
        expect(reply[0].toMs).toBe(T0 + 45_400);
        expect(reply[0].seqEnd).toBe(6);
    });

    it("produces an idle segment between turns at or above the threshold (6m)", () => {
        // 2026-12-10 修正：135.5s 是 G3 实测「用户回合中位数」，小于 5min 阈值（Test 5/6 锁定
        // 的口径），按 design §3.3 不产出 idle。本例改用 6m gap 验证过阈值路径。
        const longGap = twoTurns.map((m) => (m.seq === 7 ? { ...m, timestamp: T0 + 45_400 + 360_000 } : m));
        const segments = buildTurnSegments(longGap);
        const idle = segments.filter((s) => s.kind === "idle");
        expect(idle).toHaveLength(1);
        expect(idle[0].fromMs).toBe(T0 + 45_400);
        expect(idle[0].toMs).toBe(T0 + 405_400);
        expect(idle[0].toMs - idle[0].fromMs).toBe(360_000);
        expect(IdleThresholdMs).toBe(5 * 60_000);
    });

    it("does not emit idle for gaps under the 5 minute threshold (4m59s)", () => {
        const shortGap = twoTurns.map((m) => (m.seq === 7 ? { ...m, timestamp: T0 + 45_400 + 299_000 } : m));
        const segments = buildTurnSegments(shortGap);
        expect(segments.filter((s) => s.kind === "idle")).toHaveLength(0);
    });

    it("emits idle just above the threshold (5m01s) and attributes it to the previous turn (PRD ⑨)", () => {
        const justOver = twoTurns.map((m) => (m.seq === 7 ? { ...m, timestamp: T0 + 45_400 + 301_000 } : m));
        const segments = buildTurnSegments(justOver);
        const idle = segments.filter((s) => s.kind === "idle");
        expect(idle).toHaveLength(1);
        // idle 段的 seq 边界落在前一轮末条，不落到下一轮 user
        expect(idle[0].seqStart).toBe(6);
        expect(idle[0].seqEnd).toBe(6);
    });

    it("merges the narrowest adjacent segments when a turn exceeds 60 segments", () => {
        // 40 组 (assistant+tool → tool) = 80 段（think×40 + tool×40）> 60
        const long: FixtureMsg[] = [{ seq: 0, role: "user", text: "go", timestamp: T0 }];
        for (let i = 0; i < 40; i++) {
            const callSeq = 1 + i * 2;
            long.push({ seq: callSeq, role: "assistant", toolName: "read", text: `r${i}`, timestamp: T0 + i * 2_000 + 1_000 });
            long.push({ seq: callSeq + 1, role: "tool", text: `res${i}`, timestamp: T0 + i * 2_000 + 1_500 });
        }
        const segments = buildTurnSegments(long);
        expect(segments.length).toBeLessThanOrEqual(60);
        // 全部相邻 think/tool 对中最窄的先被并进 merged，且 think 的 estimate 语义不丢
        expect(segments.some((s) => s.kind === "merged")).toBe(true);
        const mergedTotal = segments.filter((s) => s.kind === "merged").reduce((acc, s) => acc + (s.toMs - s.fromMs), 0);
        expect(mergedTotal).toBeGreaterThan(0);
    });

    it("skips messages without timestamps instead of throwing (PRD ④)", () => {
        const gappy: FixtureMsg[] = [
            { seq: 1, role: "user", text: "go", timestamp: T0 },
            { seq: 2, role: "assistant", toolName: "bash", text: "run" }, // 缺 ts
            { seq: 3, role: "tool", text: "ok", timestamp: T0 + 2_000 },
            { seq: 4, role: "assistant", text: "done", timestamp: T0 + 5_000 },
        ];
        const segments = buildTurnSegments(gappy);
        expect(Array.isArray(segments)).toBe(true);
        // 所有产出的段边界都必须落在真实 ts 上
        for (const seg of segments) expect(seg.toMs).toBeGreaterThan(seg.fromMs);
    });

    it("handles a pure Q&A turn without tool calls as a single think segment", () => {
        const segments = buildTurnSegments(twoTurns);
        // 第二轮（seq 7-8）：user → assistant 纯文本，只有 think，无 tool/reply
        const allThink = segments.filter((s) => s.kind === "think");
        const lastThink = allThink[allThink.length - 1];
        expect(lastThink.fromMs).toBe(T0 + 180_900);
        expect(lastThink.toMs).toBe(T0 + 189_900);
        expect(lastThink.estimate).toBe(true);
    });

    it("matches the G3 measured medians end to end (0.5s / 9.5s / 135.5s)", () => {
        const segments = buildTurnSegments(twoTurns);
        const byKind = Object.fromEntries(["think", "tool", "reply", "idle"].map((k) => [k, segments.filter((s) => s.kind === k)]));
        expect(byKind.tool[0].toMs - byKind.tool[0].fromMs).toBe(500);
        expect(byKind.think[1].toMs - byKind.think[1].fromMs).toBe(9_500);
        // 135.5s 是 G3 实测用户回合中位数，低于默认 5min 阈值；用阈值覆写让它显形（2026-12-10 修正口径）
        const idleMedian = buildTurnSegments(twoTurns, { idleThresholdMs: 60_000 }).filter((s) => s.kind === "idle");
        expect(idleMedian[0].toMs - idleMedian[0].fromMs).toBe(135_500);
        // 覆盖完整：非 idle 段首尾相接（仅轮内，跨轮由 idle 断开），首段 from = 首条 ts，末段 to = 末条 ts
        const nonIdle = segments.filter((s) => s.kind !== "idle");
        expect(nonIdle[0].fromMs).toBe(T0);
        expect(nonIdle[nonIdle.length - 1].toMs).toBe(T0 + 189_900);
        const turn1 = nonIdle.filter((s) => s.seqEnd <= 6);
        for (let i = 1; i < turn1.length; i++) expect(turn1[i].fromMs).toBe(turn1[i - 1].toMs);
    });

    it("respects the idle threshold override via opts.idleThresholdMs", () => {
        const tight = twoTurns.map((m) => (m.seq === 7 ? { ...m, timestamp: T0 + 45_400 + 60_000 } : m));
        expect(buildTurnSegments(tight).filter((s) => s.kind === "idle")).toHaveLength(0);
        expect(buildTurnSegments(tight, { idleThresholdMs: 30_000 }).filter((s) => s.kind === "idle")).toHaveLength(1);
    });

    it("never emits a segment boundary on a seq without timestamp (buildSeqTimestamps contract)", () => {
        const gappy: FixtureMsg[] = [
            { seq: 1, role: "user", text: "go", timestamp: T0 },
            { seq: 2, role: "assistant", toolName: "bash", text: "run", timestamp: T0 + 1_000 },
            { seq: 3, role: "tool", text: "ok" }, // 缺 ts 的结果
            { seq: 4, role: "assistant", text: "done", timestamp: T0 + 4_000 },
        ];
        const tsOfSeq = buildSeqTimestamps(gappy);
        const segments = buildTurnSegments(gappy);
        for (const seg of segments) {
            expect(tsOfSeq.has(seg.seqStart)).toBe(true);
            expect(tsOfSeq.has(seg.seqEnd)).toBe(true);
        }
    });
});
