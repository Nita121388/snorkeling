// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

// headless-runs-store 行为锁（N71 Pack HR-1）：
//   1. 首次订阅触发 AgentRunListCommand({all:true}) 全量水合，且单飞只拉一次。
//   2. wps `agentrun` 事件订阅只注册一次，增量快照按 runId 覆盖进映射。
//   3. same-sessionId 多 run 时 useSessionHeadlessRun 取最新的非终态 run。
//   4. refreshHeadlessRuns 重新拉取全量并覆盖映射。

import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (event: { event: string; data?: unknown }) => void;

const wpsMock = vi.hoisted(() => {
    const handlers: Handler[] = [];
    const subscribe = vi.fn((sub: { eventType: string; handler: Handler }) => {
        handlers.push(sub.handler);
        return () => {};
    });
    return { handlers, subscribe };
});

vi.mock("@/app/store/wps", () => ({
    waveEventSubscribeSingle: wpsMock.subscribe,
}));

import {
    __resetHeadlessRunsStoreForTest,
    __setHeadlessRunsClientForTest,
    ensureHeadlessRunsHydrated,
    refreshHeadlessRuns,
    useHeadlessRuns,
    useHeadlessRunCounts,
    useSessionHeadlessRun,
} from "./headless-runs-store";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Now = 1_700_000_000_000;

function makeRun(overrides: Partial<AgentRunSnapshot> = {}): AgentRunSnapshot {
    return {
        runId: "r-1",
        source: "pi",
        sessionId: "sess-1",
        state: "streaming",
        phase: "thinking",
        agentActive: true,
        turnCount: 1,
        createdAt: Now - 10_000,
        updatedAt: Now - 1_000,
        ...overrides,
    };
}

async function flush() {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    __resetHeadlessRunsStoreForTest();
    wpsMock.handlers.length = 0;
    wpsMock.subscribe.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
});

function Harness({
    sessionId,
    onSnapshot,
}: {
    sessionId?: string;
    onSnapshot?: (data: { runs: AgentRunSnapshot[]; counts: unknown; sessionRun: AgentRunSnapshot | null }) => void;
}): React.ReactElement {
    const runs = useHeadlessRuns();
    const counts = useHeadlessRunCounts();
    const sessionRun = useSessionHeadlessRun(sessionId ?? null);
    onSnapshot?.({ runs, counts, sessionRun });
    return React.createElement("div");
}

describe("headless-runs-store", () => {
    it("首次订阅触发一次 AgentRunListCommand({all:true}) 水合，并发调用单飞", async () => {
        const runs = [makeRun(), makeRun({ runId: "r-2", sessionId: "sess-2", state: "idle" })];
        const listRuns = vi.fn(async () => runs);
        __setHeadlessRunsClientForTest({ listRuns });

        let latest: { runs: AgentRunSnapshot[]; counts: unknown; sessionRun: AgentRunSnapshot | null } | null = null;
        await React.act(async () => {
            root.render(React.createElement(Harness, { onSnapshot: (d) => (latest = d) }));
            await flush();
        });

        expect(listRuns).toHaveBeenCalledTimes(1);
        expect(listRuns).toHaveBeenCalledWith({ all: true });
        expect(latest!.runs.map((r) => r.runId).sort()).toEqual(["r-1", "r-2"]);
        // 订阅只注册一次
        expect(wpsMock.subscribe).toHaveBeenCalledTimes(1);
        expect(wpsMock.subscribe.mock.calls[0][0].eventType).toBe("agentrun");

        // 再次 ensure（并发/重复挂载）不再触发拉取
        await React.act(async () => {
            ensureHeadlessRunsHydrated();
            ensureHeadlessRunsHydrated();
            await flush();
        });
        expect(listRuns).toHaveBeenCalledTimes(1);
        // 排序：运行中排在空闲之前
        expect(latest!.runs[0].runId).toBe("r-1");
        expect(latest!.counts).toEqual({ running: 1, idle: 1, error: 0, totalActive: 2 });
    });

    it("wps agentrun 事件按 runId 增量覆盖映射（保留终态供已结束筛选）", async () => {
        const listRuns = vi.fn(async () => [makeRun()]);
        __setHeadlessRunsClientForTest({ listRuns });

        let latest: { runs: AgentRunSnapshot[]; counts: unknown; sessionRun: AgentRunSnapshot | null } | null = null;
        await React.act(async () => {
            root.render(React.createElement(Harness, { onSnapshot: (d) => (latest = d) }));
            await flush();
        });

        const handler = wpsMock.handlers[0];
        expect(handler).toBeDefined();

        await React.act(async () => {
            handler({
                event: "agentrun",
                data: makeRun({ state: "error", phase: "none", error: "boom", updatedAt: Now }),
            });
            await flush();
        });
        expect(latest!.runs).toHaveLength(1);
        expect(latest!.runs[0].state).toBe("error");
        expect(latest!.runs[0].error).toBe("boom");
        expect(latest!.runs[0].phase).toBe("none");
        expect(latest!.counts).toEqual({ running: 0, idle: 0, error: 1, totalActive: 1 });

        await React.act(async () => {
            handler({ event: "agentrun", data: makeRun({ runId: "r-1", state: "closed" }) });
            await flush();
        });
        expect(latest!.runs).toHaveLength(1);
        expect(latest!.runs[0].state).toBe("closed");
        expect(latest!.counts).toEqual({ running: 0, idle: 0, error: 0, totalActive: 0 });
    });

    it("按 sessionId 匹配最新非终态 run", async () => {
        const listRuns = vi.fn(async () => [
            makeRun({ runId: "r-old", sessionId: "sess-1", state: "idle", updatedAt: Now - 5000 }),
            makeRun({ runId: "r-new", sessionId: "sess-1", state: "streaming", updatedAt: Now - 100 }),
            makeRun({ runId: "r-dead", sessionId: "sess-1", state: "closed", updatedAt: Now }),
            makeRun({ runId: "r-other", sessionId: "sess-2", state: "streaming", updatedAt: Now }),
        ]);
        __setHeadlessRunsClientForTest({ listRuns });

        let latest: { runs: AgentRunSnapshot[]; counts: unknown; sessionRun: AgentRunSnapshot | null } | null = null;
        await React.act(async () => {
            root.render(React.createElement(Harness, { sessionId: "sess-1", onSnapshot: (d) => (latest = d) }));
            await flush();
        });

        expect(latest!.sessionRun?.runId).toBe("r-new");
        // 无匹配 session 返回 null
        await React.act(async () => {
            root.render(React.createElement(Harness, { sessionId: "sess-missing", onSnapshot: (d) => (latest = d) }));
            await flush();
        });
        expect(latest!.sessionRun).toBeNull();
    });

    it("refreshHeadlessRuns 重新拉取并覆盖映射", async () => {
        const listRuns = vi
            .fn()
            .mockResolvedValueOnce([makeRun()])
            .mockResolvedValueOnce([makeRun({ state: "idle" }), makeRun({ runId: "r-9", sessionId: "sess-9" })]);
        __setHeadlessRunsClientForTest({ listRuns });

        let latest: { runs: AgentRunSnapshot[]; counts: unknown; sessionRun: AgentRunSnapshot | null } | null = null;
        await React.act(async () => {
            root.render(React.createElement(Harness, { onSnapshot: (d) => (latest = d) }));
            await flush();
        });
        expect(latest!.runs.map((r) => r.runId)).toEqual(["r-1"]);

        await React.act(async () => {
            await refreshHeadlessRuns();
            await flush();
        });
        expect(listRuns).toHaveBeenCalledTimes(2);
        expect(latest!.runs.map((r) => r.runId).sort()).toEqual(["r-1", "r-9"]);
        expect(latest!.runs.find((r) => r.runId === "r-1")?.state).toBe("idle");
    });
});
