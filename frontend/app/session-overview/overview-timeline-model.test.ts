// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    OverviewTimelineMaxRows,
    OverviewTimelineRangeDefault,
    OverviewTimelineRangeStorageKey,
    OverviewTimelineRanges,
    buildTimelineBar,
    buildTimelineRows,
    buildTimelineSegments,
    buildTimelineTicks,
    formatTimelineRangeLabel,
    readOverviewTimelineRange,
    splitTimelineRows,
    timelineRangeToMs,
    writeOverviewTimelineRange,
    type OverviewTimelineCardLike,
} from "./overview-timeline-model";

const NOW = new Date("2026-11-05T12:00:00").getTime();
const H = 3_600_000;

function card(blockId: string, sessionId = `s-${blockId}`): OverviewTimelineCardLike {
    return {
        blockId,
        sessionId,
        title: `session ${blockId}`,
        avatar: { kind: "emoji", emoji: "🦊" },
        providerLabel: "Claude",
        projectName: "snorkeling",
    };
}

function sessions(
    map: Record<string, { createdAt?: number; updatedAt?: number; messageCount?: number; live?: boolean }>
) {
    return map;
}

describe("formatTimelineRangeLabel / timelineRangeToMs", () => {
    it("labels hours and days", () => {
        expect(formatTimelineRangeLabel(2)).toBe("2h");
        expect(formatTimelineRangeLabel(8)).toBe("8h");
        expect(formatTimelineRangeLabel(24)).toBe("1d");
        expect(formatTimelineRangeLabel(168)).toBe("7d");
    });

    it("converts hours to ms", () => {
        expect(timelineRangeToMs(8)).toBe(8 * H);
    });
});

describe("buildTimelineRows", () => {
    it("sorts by last activity desc and drops sessions outside the window", () => {
        const rows = buildTimelineRows([card("a"), card("b"), card("old")], {
            nowMs: NOW,
            windowMs: 8 * H,
            sessions: sessions({
                "s-a": { createdAt: NOW - 2 * H, updatedAt: NOW - 10 * 60_000, messageCount: 12 },
                "s-b": { createdAt: NOW - 5 * H, updatedAt: NOW - 2 * H, messageCount: 3 },
                "s-old": { createdAt: NOW - 30 * H, updatedAt: NOW - 20 * H },
            }),
            states: { a: "working", b: "done", old: "idle" },
        });
        expect(rows.map((row) => row.blockId)).toEqual(["a", "b"]);
        expect(rows[0].state).toBe("working");
        expect(rows[0].messageCount).toBe(12);
    });

    it("marks missing createdAt as startUnknown and starts at updatedAt", () => {
        const rows = buildTimelineRows([card("a")], {
            nowMs: NOW,
            windowMs: 8 * H,
            sessions: sessions({ "s-a": { updatedAt: NOW - 2 * H } }),
            states: {},
        });
        expect(rows).toHaveLength(1);
        expect(rows[0].startUnknown).toBe(true);
        expect(rows[0].startedAt).toBe(NOW - 2 * H);
        expect(rows[0].endedAt).toBe(NOW - 2 * H);
    });

    it("extends live sessions to now", () => {
        const rows = buildTimelineRows([card("a")], {
            nowMs: NOW,
            windowMs: 8 * H,
            sessions: sessions({ "s-a": { createdAt: NOW - 3 * H, updatedAt: NOW - H, live: true } }),
            states: { a: "working" },
        });
        expect(rows[0].endedAt).toBe(NOW);
        expect(rows[0].live).toBe(true);
    });

    it("uses AgentStatus.activeSince as the start when the session summary is missing", () => {
        const rows = buildTimelineRows([card("a")], {
            nowMs: NOW,
            windowMs: 8 * H,
            sessions: sessions({ "s-a": { updatedAt: NOW } }),
            states: { a: "working" },
            activeSince: { a: NOW - 90 * 60_000 },
        });
        expect(rows[0].startedAt).toBe(NOW - 90 * 60_000);
        expect(rows[0].startUnknown).toBe(true);
    });

    it("keeps sessions without any timestamp visible (falls back to now)", () => {
        const rows = buildTimelineRows([card("a")], {
            nowMs: NOW,
            windowMs: 2 * H,
            sessions: sessions({}),
            states: {},
        });
        expect(rows).toHaveLength(1);
        expect(rows[0].startUnknown).toBe(true);
        expect(rows[0].endedAt).toBe(NOW);
    });

    it("returns nothing for empty input", () => {
        expect(buildTimelineRows([], { nowMs: NOW, windowMs: 8 * H, sessions: {}, states: {} })).toEqual([]);
    });
});

describe("buildTimelineBar", () => {
    const row = (overrides: Partial<Parameters<typeof buildTimelineBar>[0]> = {}) => ({
        blockId: "a",
        sessionId: "s-a",
        title: "session a",
        avatar: { kind: "emoji" as const, emoji: "🦊" },
        providerLabel: "Claude",
        projectName: "snorkeling",
        messageCount: 3,
        state: "working",
        startedAt: NOW - 2 * H,
        startUnknown: false,
        endedAt: NOW,
        lastActivityAt: NOW,
        live: true,
        activeSince: 0,
        completedAt: 0,
        ...overrides,
    });

    it("places a full-width window bar from 0% to 100%", () => {
        const bar = buildTimelineBar(row(), { nowMs: NOW, windowMs: 2 * H });
        expect(bar).not.toBeNull();
        expect(bar!.leftPct).toBe(0);
        expect(bar!.widthPct).toBe(100);
    });

    it("clips bars that start before the window", () => {
        // 起点在窗外、终点落在窗口中间 → 左边界裁到 0%，右边界保持 50%。
        const bar = buildTimelineBar(row({ startedAt: NOW - 10 * H, endedAt: NOW - H }), {
            nowMs: NOW,
            windowMs: 2 * H,
        });
        expect(bar!.leftPct).toBe(0);
        expect(bar!.widthPct).toBeCloseTo(50, 5);
    });

    it("drops bars that end exactly at the window start (zero width)", () => {
        expect(buildTimelineBar(row({ endedAt: NOW - 2 * H }), { nowMs: NOW, windowMs: 2 * H })).toBeNull();
    });

    it("keeps a visible tail for live work and no tail when the state is unknown", () => {
        // tailPct 现在是「最后一段的宽度」：没有 activeSince 时整条就是当前态 → 100%。
        const live = buildTimelineBar(row({ startedAt: NOW - 10 * 60_000 }), { nowMs: NOW, windowMs: 8 * H });
        expect(live!.tailPct).toBeGreaterThan(0);
        // state=null → 段落是 unknown，tailPct 跟着是最后一段（unknown）的宽度，不再是 0。
        const unknown = buildTimelineBar(row({ state: null }), { nowMs: NOW, windowMs: 8 * H });
        expect(unknown!.segments.every((segment) => segment.state === "unknown")).toBe(true);
    });

    it("keeps a minimum visible width for zero-span sessions and colours it with the state", () => {
        const bar = buildTimelineBar(row({ startedAt: NOW, endedAt: NOW, live: true }), {
            nowMs: NOW,
            windowMs: 8 * H,
        });
        expect(bar).not.toBeNull();
        expect(bar!.widthPct).toBeGreaterThan(0.5);
        expect(bar!.leftPct + bar!.widthPct).toBeLessThanOrEqual(100.0001);
        expect(bar!.tailPct).toBe(100);
        expect(bar!.segments).toHaveLength(1);
        const unknown = buildTimelineBar(row({ startedAt: NOW, endedAt: NOW, state: null }), {
            nowMs: NOW,
            windowMs: 8 * H,
        });
        expect(unknown!.segments[0].state).toBe("unknown");
    });

    it("returns null when the bar ends before the window", () => {
        expect(buildTimelineBar(row({ endedAt: NOW - 5 * H }), { nowMs: NOW, windowMs: 2 * H })).toBeNull();
    });
});

describe("buildTimelineSegments — G2.1 真实分段", () => {
    const rowOf = (overrides: Partial<Parameters<typeof buildTimelineSegments>[0]> = {}) => ({
        blockId: "a",
        sessionId: "s-a",
        title: "session a",
        avatar: { kind: "emoji" as const, emoji: "🦊" },
        providerLabel: "Claude",
        projectName: "snorkeling",
        messageCount: 3,
        state: "working",
        startedAt: NOW - 2 * H,
        startUnknown: false,
        endedAt: NOW,
        lastActivityAt: NOW,
        live: true,
        activeSince: 0,
        completedAt: 0,
        ...overrides,
    });

    it("falls back to a single segment when activeSince is unknown", () => {
        const segments = buildTimelineSegments(rowOf(), { nowMs: NOW, windowMs: 8 * H });
        expect(segments).toHaveLength(1);
        expect(segments[0]).toMatchObject({ state: "working", fromMs: NOW - 2 * H, toMs: NOW });
    });

    it("splits into unknown history + current state at activeSince", () => {
        const activeSince = NOW - 30 * 60_000;
        const segments = buildTimelineSegments(rowOf({ activeSince }), { nowMs: NOW, windowMs: 8 * H });
        expect(segments).toHaveLength(2);
        expect(segments[0]).toMatchObject({ state: "unknown", fromMs: NOW - 2 * H, toMs: activeSince });
        expect(segments[1]).toMatchObject({ state: "working", fromMs: activeSince, toMs: NOW });
    });

    it("ignores an activeSince outside the bar (before start / after end)", () => {
        const before = buildTimelineSegments(rowOf({ activeSince: NOW - 5 * H }), { nowMs: NOW, windowMs: 8 * H });
        expect(before).toHaveLength(1);
        const after = buildTimelineSegments(rowOf({ activeSince: NOW + H }), { nowMs: NOW, windowMs: 8 * H });
        expect(after).toHaveLength(1);
    });

    it("clips the bar to the window before splitting", () => {
        const segments = buildTimelineSegments(
            rowOf({ startedAt: NOW - 10 * H, endedAt: NOW - H, activeSince: NOW - 3 * H }),
            { nowMs: NOW, windowMs: 2 * H }
        );
        // 窗口起点 NOW-2H 之后的可见部分：一段（activeSince 在窗外左侧 → 整段都是当前态）
        expect(segments[0].fromMs).toBe(NOW - 2 * H);
        expect(segments[0].toMs).toBe(NOW - H);
        expect(segments[0].state).toBe("working");
    });

    it("uses supplied history verbatim and pads a leading gap with unknown", () => {
        const segments = buildTimelineSegments(rowOf(), {
            nowMs: NOW,
            windowMs: 8 * H,
            history: [{ state: "working", fromMs: NOW - 90 * 60_000, toMs: NOW - 30 * 60_000 }],
        });
        // N-1211 起：历史之后还要接当前开段（state=working，activeSince 未知 → 从 lastTo 起算）。
        expect(segments).toHaveLength(3);
        expect(segments[0]).toMatchObject({ state: "unknown", fromMs: NOW - 2 * H });
        expect(segments[1]).toMatchObject({ state: "working", toMs: NOW - 30 * 60_000 });
        expect(segments[2]).toMatchObject({ state: "working", fromMs: NOW - 30 * 60_000, toMs: NOW });
    });
});

describe("buildTimelineSegments — G2 环形历史（N-1211）", () => {
    const rowOf = (overrides: Partial<Parameters<typeof buildTimelineSegments>[0]> = {}) => ({
        blockId: "a",
        sessionId: "s-a",
        title: "session a",
        avatar: { kind: "emoji" as const, emoji: "🦊" },
        providerLabel: "Claude",
        projectName: "snorkeling",
        messageCount: 3,
        state: "working",
        startedAt: NOW - 2 * H,
        startUnknown: false,
        endedAt: NOW,
        lastActivityAt: NOW,
        live: true,
        activeSince: 0,
        completedAt: 0,
        ...overrides,
    });
    const M = 60_000;

    it("clips history to the window without producing empty segments", () => {
        const segments = buildTimelineSegments(
            rowOf({ startedAt: NOW - 10 * H, endedAt: NOW, activeSince: NOW - 10 * M }),
            {
                nowMs: NOW,
                windowMs: 2 * H,
                history: [
                    { state: "working", fromMs: NOW - 6 * H, toMs: NOW - 4 * H },
                    { state: "idle", fromMs: NOW - 4 * H, toMs: NOW - 30 * M },
                ],
            }
        );
        // 窗口起点 NOW-2H 之前的整段被裁掉；第二段被裁头；
        // 关闭段（-30M）与当前开段（-10M）之间的 20M 空洞补 unknown。
        expect(segments).toHaveLength(3);
        expect(segments[0]).toMatchObject({ state: "idle", fromMs: NOW - 2 * H, toMs: NOW - 30 * M });
        expect(segments[1]).toMatchObject({ state: "unknown", fromMs: NOW - 30 * M, toMs: NOW - 10 * M });
        expect(segments[2]).toMatchObject({ state: "working", fromMs: NOW - 10 * M, toMs: NOW });
    });

    it("pads the gap before the first history segment with unknown", () => {
        const segments = buildTimelineSegments(
            rowOf({ activeSince: NOW - 20 * M }),
            {
                nowMs: NOW,
                windowMs: 8 * H,
                history: [
                    { state: "working", fromMs: NOW - 50 * M, toMs: NOW - 30 * M },
                    { state: "idle", fromMs: NOW - 30 * M, toMs: NOW - 20 * M },
                ],
            }
        );
        expect(segments[0]).toMatchObject({ state: "unknown", fromMs: NOW - 2 * H, toMs: NOW - 50 * M });
    });

    it("appends the current open segment after the history tail (live block)", () => {
        const segments = buildTimelineSegments(
            rowOf({ state: "working", activeSince: NOW - 10 * M }),
            {
                nowMs: NOW,
                windowMs: 8 * H,
                history: [
                    { state: "working", fromMs: NOW - 50 * M, toMs: NOW - 30 * M },
                    { state: "idle", fromMs: NOW - 30 * M, toMs: NOW - 10 * M },
                ],
            }
        );
        expect(segments).toHaveLength(4);
        expect(segments[3]).toMatchObject({ state: "working", fromMs: NOW - 10 * M, toMs: NOW });
        expect(segments[2]).toMatchObject({ state: "idle", fromMs: NOW - 30 * M, toMs: NOW - 10 * M });
    });

    it("drops zero-width history segments instead of rendering empty slices", () => {
        const segments = buildTimelineSegments(rowOf({ state: null }), {
            nowMs: NOW,
            windowMs: 8 * H,
            history: [
                { state: "working", fromMs: NOW - 50 * M, toMs: NOW - 50 * M },
                { state: "idle", fromMs: NOW - 50 * M, toMs: NOW - 20 * M },
            ],
        });
        // 零宽段被丢弃；无当前态（state=null）的尾洞补 unknown（to=NOW）。
        expect(segments).toHaveLength(3);
        expect(segments[1]).toMatchObject({ state: "idle", toMs: NOW - 20 * M });
        expect(segments[2]).toMatchObject({ state: "unknown", fromMs: NOW - 20 * M, toMs: NOW });
    });

    it("does not append a current tail for released blocks (state=null)", () => {
        const segments = buildTimelineSegments(rowOf({ state: null, live: false, endedAt: NOW - 20 * M }), {
            nowMs: NOW,
            windowMs: 8 * H,
            history: [{ state: "working", fromMs: NOW - 50 * M, toMs: NOW - 20 * M }],
        });
        expect(segments).toHaveLength(2);
        expect(segments[segments.length - 1].toMs).toBe(NOW - 20 * M);
    });

    it("falls back to the G2.1 two-segment shape when history is empty (regression)", () => {
        const activeSince = NOW - 30 * M;
        const segments = buildTimelineSegments(rowOf({ activeSince }), { nowMs: NOW, windowMs: 8 * H });
        expect(segments).toHaveLength(2);
        expect(segments[0]).toMatchObject({ state: "unknown" });
        expect(segments[1]).toMatchObject({ state: "working", fromMs: activeSince, toMs: NOW });
    });

    it("turns history segments into bar percentages that sum to the bar width", () => {
        const bar = buildTimelineBar(
            rowOf({ startedAt: NOW - 60 * M, activeSince: NOW - 10 * M }),
            {
                nowMs: NOW,
                windowMs: 8 * H,
                history: [
                    { state: "working", fromMs: NOW - 60 * M, toMs: NOW - 40 * M },
                    { state: "idle", fromMs: NOW - 40 * M, toMs: NOW - 30 * M },
                    { state: "working", fromMs: NOW - 30 * M, toMs: NOW - 10 * M },
                ],
            }
        );
        expect(bar).not.toBeNull();
        const sum = bar!.segments.reduce((acc, seg) => acc + seg.widthPct, 0);
        expect(sum).toBeCloseTo(100, 1);
        expect(bar!.segments.map((seg) => seg.state)).toEqual(["working", "idle", "working", "working"]);
    });
});

describe("buildTimelineBar — segments 与完成点", () => {
    const rowOf = (overrides: Partial<Parameters<typeof buildTimelineBar>[0]> = {}) => ({
        blockId: "a",
        sessionId: "s-a",
        title: "session a",
        avatar: { kind: "emoji" as const, emoji: "🦊" },
        providerLabel: "Claude",
        projectName: "snorkeling",
        messageCount: 3,
        state: "idle",
        startedAt: NOW - 2 * H,
        startUnknown: false,
        endedAt: NOW,
        lastActivityAt: NOW,
        live: true,
        activeSince: 0,
        completedAt: 0,
        ...overrides,
    });

    it("maps segments to width percentages that sum to 100", () => {
        const bar = buildTimelineBar(rowOf({ activeSince: NOW - 30 * 60_000 }), { nowMs: NOW, windowMs: 2 * H });
        expect(bar!.segments).toHaveLength(2);
        const sum = bar!.segments.reduce((n, segment) => n + segment.widthPct, 0);
        expect(sum).toBeCloseTo(100, 5);
    });

    it("gives the idle segment exactly the time since completedAt", () => {
        // 关键判据：idle 段宽度 = (now - completedAt) / 条长 —— 不再用 6min/20% 猜。
        const completedAt = NOW - 45 * 60_000;
        const bar = buildTimelineBar(rowOf({ state: "idle", activeSince: completedAt, completedAt }), {
            nowMs: NOW,
            windowMs: 2 * H,
        });
        const last = bar!.segments[bar!.segments.length - 1];
        expect(last.state).toBe("idle");
        // 条长 = 2h（窗口内），idle 段 = 45min → 37.5%
        expect(last.widthPct).toBeCloseTo(37.5, 5);
    });

    it("places the completion mark at completedAt", () => {
        const bar = buildTimelineBar(rowOf({ completedAt: NOW - 30 * 60_000 }), { nowMs: NOW, windowMs: 2 * H });
        expect(bar!.completedPct).toBeCloseTo(75, 5);
    });

    it("omits the completion mark when completedAt is outside the bar", () => {
        expect(buildTimelineBar(rowOf({ completedAt: NOW - 5 * H }), { nowMs: NOW, windowMs: 2 * H })!.completedPct).toBeNull();
        expect(buildTimelineBar(rowOf({ completedAt: 0 }), { nowMs: NOW, windowMs: 2 * H })!.completedPct).toBeNull();
    });
});

describe("buildTimelineTicks", () => {
    it("spans the window with a now tick at 100%", () => {
        const ticks = buildTimelineTicks(8, NOW);
        expect(ticks).toHaveLength(9);
        expect(ticks[0].leftPct).toBe(0);
        expect(ticks[ticks.length - 1].leftPct).toBe(100);
    });

    it("uses HH:MM for short ranges and MM/DD HH:MM for long ranges", () => {
        const shortTick = buildTimelineTicks(2, NOW)[1];
        expect(shortTick.label).toMatch(/^\d{2}:\d{2}$/);
        const longTick = buildTimelineTicks(168, NOW)[1];
        expect(longTick.label).toMatch(/^\d{2}\/\d{2} \d{2}:\d{2}$/);
    });
});

describe("timeline range persistence", () => {
    function fakeStorage(initial: Record<string, string> = {}) {
        const data = { ...initial };
        return {
            data,
            getItem: (key: string) => data[key] ?? null,
            setItem: (key: string, value: string) => {
                data[key] = value;
            },
            removeItem: (key: string) => {
                delete data[key];
            },
        };
    }

    it("defaults to 8h for missing / corrupt / unimplemented ranges", () => {
        expect(OverviewTimelineRangeDefault).toBe(8);
        expect(readOverviewTimelineRange(null)).toBe(8);
        expect(readOverviewTimelineRange(fakeStorage())).toBe(8);
        expect(readOverviewTimelineRange(fakeStorage({ [OverviewTimelineRangeStorageKey]: "5" }))).toBe(8);
        expect(readOverviewTimelineRange(fakeStorage({ [OverviewTimelineRangeStorageKey]: "abc" }))).toBe(8);
    });

    it("round-trips every documented range and rejects unknown writes", () => {
        const storage = fakeStorage();
        for (const range of OverviewTimelineRanges) {
            expect(writeOverviewTimelineRange(storage, range)).toBe(range);
            expect(readOverviewTimelineRange(storage)).toBe(range);
        }
        expect(writeOverviewTimelineRange(storage, 5 as never)).toBeNull();
    });
});

describe("splitTimelineRows", () => {
    const rows = Array.from({ length: 55 }, (_, i) => ({ blockId: `b${i}` }));

    it("keeps everything when under the cap", () => {
        const split = splitTimelineRows(rows.slice(0, 10));
        expect(split.visible).toHaveLength(10);
        expect(split.hiddenCount).toBe(0);
    });

    it("caps visible rows and reports the hidden count", () => {
        const split = splitTimelineRows(rows);
        expect(split.visible).toHaveLength(OverviewTimelineMaxRows);
        expect(split.hiddenCount).toBe(55 - OverviewTimelineMaxRows);
        // 保留的都是"最新的"（rows 已按最后活动倒序）
        expect(split.visible[0].blockId).toBe("b0");
        expect(split.visible[split.visible.length - 1].blockId).toBe(`b${OverviewTimelineMaxRows - 1}`);
    });

    it("does not mutate the input and handles degenerate caps", () => {
        const original = [...rows];
        expect(splitTimelineRows(rows, 0).hiddenCount).toBe(55);
        expect(splitTimelineRows(rows, 0).visible).toHaveLength(0);
        expect(splitTimelineRows(rows, Number.NaN).hiddenCount).toBe(0);
        expect(rows).toEqual(original);
    });
});
