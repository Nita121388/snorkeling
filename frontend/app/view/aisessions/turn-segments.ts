// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * 轮内运行时长段（turn-duration segment）纯派生计算。
 *
 * 口径来源：design/plans/overview-board-timeline.md §8（2026-11-25 用 192 条真实消息实测的
 * 中位数：toolResult−call 0.5s；toolResult → assistant+toolCall 9.5~12.4s；
 * assistant 末条 → 下轮 user 135.5s）。本模块零存储、零 RPC、零 DOM 依赖。
 *
 * 段公式（与 prd/design 一一对应）：
 * - think  = t(assistant 带工具调用) − t(上一条有 ts 的消息)  估算（含网络/API），estimate=true
 * - tool   = t(toolResult) − t(对应 assistant+toolCall)      精确
 * - reply  = t(轮末 assistant 文本) − t(最后一条 toolResult)   精确
 * - idle   = t(下轮首条 user) − t(本轮末条)，≥ IdleThresholdMs  精确
 * - merged = 单轮段数 > 60 时反复合并最窄相邻段的产物
 *
 * 复用契约：seq→ts 映射必须走 timeline-virtual.buildSeqTimestamps（不重写）；
 * 展示格式化走 fold-duration.formatDuration（调用方负责）。
 */

import { buildSeqTimestamps } from "./timeline-virtual";

export type TurnSegmentKind = "think" | "tool" | "reply" | "idle" | "merged";

export interface TurnSegment {
    kind: TurnSegmentKind;
    fromMs: number;
    toMs: number;
    seqStart: number;
    seqEnd: number;
    /** think 段为 true（模型往返口径，含网络/API 延迟，UI 必须标 ≈） */
    estimate: boolean;
}

/** idle 段的最小间隔：小于它说明用户还没走开，不计「等人」。 */
export const IdleThresholdMs = 5 * 60_000;

/** 单轮段数上限：超过就合并最窄相邻段（虚拟行与可读性上限）。 */
export const MaxSegmentsPerTurn = 60;

export interface TurnSegmentsMessage {
    seq: number;
    role: string;
    text?: string;
    toolName?: string;
    timestamp?: number;
}

type TurnMessage = TurnSegmentsMessage & { ts: number };

/**
 * 拆分轮：role === "user" 开新轮；第一个 user 之前的前言不属于任何轮
 * （详情页前言不参与轮概念，避免造出没有 user 边界的幽灵段）。
 */
function splitTurns(messages: ReadonlyArray<TurnSegmentsMessage>): TurnMessage[][] {
    const turns: TurnMessage[][] = [];
    let current: TurnMessage[] | null = null;
    for (const message of messages) {
        const ts = message.timestamp ?? 0;
        if (message.role === "user") {
            current = [];
            turns.push(current);
            if (ts > 0) current.push({ ...message, ts });
            continue;
        }
        if (current == null) continue; // preface
        if (ts > 0) current.push({ ...message, ts });
    }
    return turns;
}

/**
 * 单轮内按「有 ts 的消息序列」产出 think/tool/reply 段。缺 ts 的消息被
 * 跳过（不参与、不推进时钟），因此段的边界永远落在真实 ts 上。
 */
function buildTurnBodySegments(turn: TurnMessage[]): TurnSegment[] {
    const segments: TurnSegment[] = [];
    let lastTs = 0;
    let lastSeq = 0;
    let pendingCallTs = 0;
    let pendingCallSeq = 0;
    let hasToolResult = false;

    const push = (kind: TurnSegmentKind, fromMs: number, toMs: number, seqStart: number, seqEnd: number, estimate: boolean) => {
        if (!(toMs > fromMs)) return; // 同一时刻 / 脏数据：不产出空段
        segments.push({ kind, fromMs, toMs, seqStart, seqEnd, estimate });
    };

    for (const message of turn) {
        if (lastSeq === 0) {
            // 轮首（user）：只作为时钟起点。
            lastTs = message.ts;
            lastSeq = message.seq;
            continue;
        }
        if (message.role === "tool") {
            if (pendingCallSeq > 0) {
                push("tool", pendingCallTs, message.ts, pendingCallSeq, message.seq, false);
                pendingCallSeq = 0;
                hasToolResult = true;
            }
            lastTs = message.ts;
            lastSeq = message.seq;
            continue;
        }
        const isToolCall = message.role === "assistant" && !!(message.toolName ?? "").trim();
        if (isToolCall) {
            push("think", lastTs, message.ts, lastSeq, message.seq, true);
            pendingCallTs = message.ts;
            pendingCallSeq = message.seq;
            lastTs = message.ts;
            lastSeq = message.seq;
            continue;
        }
        // assistant 文本：有工具结果 ⇒ reply（精确）；否则纯问答的模型往返 ⇒ think（估算）。
        if (hasToolResult) {
            push("reply", lastTs, message.ts, lastSeq, message.seq, false);
        } else {
            push("think", lastTs, message.ts, lastSeq, message.seq, true);
        }
        lastTs = message.ts;
        lastSeq = message.seq;
    }
    return segments;
}

/** 反复合并最窄的相邻段，直到段数 ≤ MaxSegmentsPerTurn（宽度和最小者先合）。 */
function mergeNarrowest(segments: TurnSegment[], limit: number): TurnSegment[] {
    const out = segments.slice();
    while (out.length > limit) {
        let bestIdx = 0;
        let bestWidth = Number.POSITIVE_INFINITY;
        for (let i = 0; i < out.length - 1; i++) {
            const width = out[i].toMs - out[i].fromMs + (out[i + 1].toMs - out[i + 1].fromMs);
            if (width < bestWidth) {
                bestWidth = width;
                bestIdx = i;
            }
        }
        const left = out[bestIdx];
        const right = out[bestIdx + 1];
        out.splice(bestIdx, 2, {
            kind: "merged",
            fromMs: left.fromMs,
            toMs: right.toMs,
            seqStart: left.seqStart,
            seqEnd: right.seqEnd,
            estimate: left.estimate || right.estimate,
        });
    }
    return out;
}

/**
 * 构建整会话的轮内时长段。最后一轮（未收口 / live）不出 idle；下轮 user
 * 到达后自然补齐。全轮缺 ts 的轮返回空段。
 */
export function buildTurnSegments(
    messages: ReadonlyArray<TurnSegmentsMessage>,
    opts?: { idleThresholdMs?: number }
): TurnSegment[] {
    if (!messages || messages.length === 0) return [];
    const idleThreshold = opts?.idleThresholdMs ?? IdleThresholdMs;
    // 复用既有 seq→ts 映射（含缺 ts 的 seq 不出现的契约）。
    const tsOfSeq = buildSeqTimestamps(messages);
    if (tsOfSeq.size === 0) return [];

    const turns = splitTurns(messages);
    const result: TurnSegment[] = [];
    for (let turnIndex = 0; turnIndex < turns.length; turnIndex++) {
        const turn = turns[turnIndex].filter((message) => tsOfSeq.has(message.seq));
        if (turn.length < 2) continue; // 单条消息成不了段
        const body = mergeNarrowest(buildTurnBodySegments(turn), MaxSegmentsPerTurn);
        result.push(...body);

        // idle 归属前一轮：从本轮末条 ts 到下轮首条 user 的 ts。
        const nextTurn = turns[turnIndex + 1];
        if (!nextTurn || nextTurn.length === 0) continue; // 未收口轮不出 idle
        const last = turn[turn.length - 1];
        const nextFirst = nextTurn[0];
        const idleMs = nextFirst.ts - last.ts;
        if (idleMs >= idleThreshold && idleMs > 0) {
            result.push({
                kind: "idle",
                fromMs: last.ts,
                toMs: nextFirst.ts,
                seqStart: last.seq,
                seqEnd: last.seq,
                estimate: false,
            });
        }
    }
    return result;
}
