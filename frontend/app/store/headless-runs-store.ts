// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 后台无头运行（headless agent runs）共享水合 Store。
//
// 为什么集中在这里：
//   - CommonText Hub 的「⚙️ 后台运行」Tab、会话列表的运行徽章、详情页都读同一份
//     运行清单。之前徽章自己维护一份 session 键控的 wps 快照，没有全量水合，
//     新开的窗口看不到启动前就在跑的 run。
//   - 本模块做一次「单飞」全量拉取（AgentRunListCommand）+ 一次 wps `agentrun`
//     事件订阅（增量覆盖），之后所有消费方只读 atom。
//
// 契约：
//   - atom 按 `runId` 索引（同 sessionId 可有多个历史 run，不能按 session 折叠）。
//   - 全量拉取包含已结束（closed/aborted）的 run（`all: true`）；终态 run 保留在
//     映射里供 Hub 的「已结束」筛选使用，会话徽章侧自行过滤终态。
//   - 水合失败静默（console.warn）——徽章/Hub 退化为空列表，不阻断会话列表渲染。

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import * as jotai from "jotai";
import * as React from "react";

/** 水合所需的最小 RPC 面（测试可注入假实现）。 */
export type HeadlessRunsListClient = {
    listRuns: (req?: AgentRunListRequest) => Promise<AgentRunSnapshot[]>;
};

export type HeadlessRunCounts = {
    /** queued/sending/streaming */
    running: number;
    idle: number;
    error: number;
    /** 非终态（running + idle + error） */
    totalActive: number;
};

const defaultListClient: HeadlessRunsListClient = {
    listRuns: (req) =>
        TabRpcClient != null
            ? RpcApi.AgentRunListCommand(TabRpcClient, req ?? { all: true })
            : Promise.resolve([]),
};

const headlessRunsMapAtom = jotai.atom<Record<string, AgentRunSnapshot>>({});

let hydrated = false;
let hydrateInFlight: Promise<void> | null = null;
let wpsSubscribed = false;
let injectedClient: HeadlessRunsListClient | null = null;

function activeListClient(): HeadlessRunsListClient {
    return injectedClient ?? defaultListClient;
}

/**
 * 状态优先级：运行中（queued/sending/streaming）> 报错 > 空闲 > 已结束（aborted/closed）。
 * 同优先级按 updatedAt 降序（最近的 floater 在前）。
 */
export function headlessRunPriority(state: string): number {
    switch (state) {
        case "queued":
        case "sending":
        case "streaming":
            return 0;
        case "error":
            return 1;
        case "idle":
            return 2;
        case "aborted":
            return 3;
        default:
            return 4;
    }
}

export function isHeadlessRunRunning(state: string): boolean {
    return state === "queued" || state === "sending" || state === "streaming";
}

export function isHeadlessRunEnded(state: string): boolean {
    return state === "aborted" || state === "closed";
}

export function sortHeadlessRuns(runs: AgentRunSnapshot[]): AgentRunSnapshot[] {
    return [...runs].sort((a, b) => {
        const pa = headlessRunPriority(a.state);
        const pb = headlessRunPriority(b.state);
        if (pa !== pb) return pa - pb;
        return (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0);
    });
}

export function countHeadlessRuns(runs: AgentRunSnapshot[]): HeadlessRunCounts {
    let running = 0;
    let idle = 0;
    let error = 0;
    for (const r of runs) {
        if (isHeadlessRunRunning(r.state)) running++;
        else if (r.state === "idle") idle++;
        else if (r.state === "error") error++;
    }
    return { running, idle, error, totalActive: running + idle + error };
}

function applyRunEvent(run: AgentRunSnapshot): void {
    jotai.getDefaultStore().set(headlessRunsMapAtom, (current) => {
        if (current[run.runId] === run) return current;
        return { ...current, [run.runId]: run };
    });
}

function ensureWpsSubscription(): void {
    if (wpsSubscribed) return;
    wpsSubscribed = true;
    waveEventSubscribeSingle({
        eventType: "agentrun",
        handler: (event) => {
            const run = event.data as AgentRunSnapshot | undefined;
            if (run == null || typeof run.runId !== "string" || run.runId === "") return;
            applyRunEvent(run);
        },
    });
}

async function fetchRunsIntoStore(): Promise<void> {
    let runs: AgentRunSnapshot[];
    try {
        runs = (await activeListClient().listRuns({ all: true })) ?? [];
    } catch (e) {
        console.warn("headless runs hydration failed", e);
        return;
    }
    const next: Record<string, AgentRunSnapshot> = {};
    for (const run of runs) {
        if (run != null && typeof run.runId === "string" && run.runId !== "") {
            next[run.runId] = run;
        }
    }
    jotai.getDefaultStore().set(headlessRunsMapAtom, next);
}

/**
 * 首次调用触发一次全量水合（单飞：并发调用共享同一次拉取）+ 注册一次 wps
 * `agentrun` 事件订阅。幂等，可在任意组件 effect 里无脑调用。
 */
export function ensureHeadlessRunsHydrated(): void {
    ensureWpsSubscription();
    if (hydrated) return;
    hydrated = true;
    hydrateInFlight = fetchRunsIntoStore().finally(() => {
        hydrateInFlight = null;
    });
}

/** 强制重新拉取全量运行清单（Hub 刷新按钮 / 动作后对账）。 */
export async function refreshHeadlessRuns(): Promise<void> {
    ensureWpsSubscription();
    hydrated = true;
    await fetchRunsIntoStore();
}

/** 全部运行，按优先级排序（运行中 > 报错 > 空闲 > 已结束）。 */
export function useHeadlessRuns(): AgentRunSnapshot[] {
    React.useEffect(() => {
        ensureHeadlessRunsHydrated();
    }, []);
    const map = jotai.useAtomValue(headlessRunsMapAtom);
    return React.useMemo(() => sortHeadlessRuns(Object.values(map)), [map]);
}

export function useHeadlessRunCounts(): HeadlessRunCounts {
    const runs = useHeadlessRuns();
    return React.useMemo(() => countHeadlessRuns(runs), [runs]);
}

/** 某会话最新的非终态运行（同 sessionId 多个 run 时取最近更新的）。 */
export function useSessionHeadlessRun(sessionId: string | null | undefined): AgentRunSnapshot | null {
    const runs = useHeadlessRuns();
    return React.useMemo(() => {
        if (sessionId == null || sessionId === "") return null;
        let best: AgentRunSnapshot | null = null;
        for (const r of runs) {
            if (r.sessionId !== sessionId) continue;
            if (isHeadlessRunEnded(r.state)) continue;
            const rStamp = r.updatedAt ?? r.createdAt ?? 0;
            const bStamp = best?.updatedAt ?? best?.createdAt ?? 0;
            if (best == null || rStamp > bStamp) best = r;
        }
        return best;
    }, [runs, sessionId]);
}

// ---------------------------------------------------------------------------
// 测试专用（生产代码不要调用）
// ---------------------------------------------------------------------------

export function __resetHeadlessRunsStoreForTest(): void {
    jotai.getDefaultStore().set(headlessRunsMapAtom, {});
    hydrated = false;
    hydrateInFlight = null;
    wpsSubscribed = false;
    injectedClient = null;
}

export function __setHeadlessRunsClientForTest(client: HeadlessRunsListClient | null): void {
    injectedClient = client;
}
