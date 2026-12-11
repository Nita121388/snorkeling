// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1211：状态历史缓存契约。
//
// 覆盖语义：
//  - ensure 幂等去重（同一批 id 5s 内只打一次 RPC，只补缺失的 id）
//  - peek：未请求 → null（渲染层据此走 G2.1 两段退化）；已请求 → 只读快照
//  - 失败静默降级：不抛错、不清缓存、退避窗口内不重试
//  - invalidate 后强制重取
//  - 缓存更新 bump version atom（消费者重派生的信号）

// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { globalStore } from "@/app/store/jotaiStore";
import {
    agentStatusHistoryVersionAtom,
    clearAgentStatusHistoryCache,
    ensureAgentStatusHistory,
    HistoryFetchDedupMs,
    invalidateAgentStatusHistory,
    peekAgentStatusHistory,
    setAgentStatusHistoryFetcherForTesting,
} from "./agent-status-history-cache";

const SEG = (fromMs: number, toMs: number, state = "working") => ({ fromMs, toMs, state });

beforeEach(() => {
    clearAgentStatusHistoryCache();
    globalStore.set(agentStatusHistoryVersionAtom, 0);
});

afterEach(() => {
    setAgentStatusHistoryFetcherForTesting(null);
    vi.useRealTimers();
});

describe("agentStatusHistoryCache", () => {
    it("ensures once per dedupe window (same ids)", async () => {
        const fetcher = vi.fn(async () => ({ "b1": [SEG(1, 2)] }));
        setAgentStatusHistoryFetcherForTesting(fetcher);

        await ensureAgentStatusHistory(["b1"]);
        await ensureAgentStatusHistory(["b1"]);
        await ensureAgentStatusHistory(["b1", "b2"]);

        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(peekAgentStatusHistory("b1")).toEqual([SEG(1, 2)]);
    });

    it("peeks null before fetch and a readonly snapshot after", async () => {
        expect(peekAgentStatusHistory("b-unknown")).toBeNull();
        setAgentStatusHistoryFetcherForTesting(async (blockIds) =>
            Object.fromEntries(blockIds.map((id) => [id, id === "b-known" ? [SEG(5, 9, "idle")] : []]))
        );
        await ensureAgentStatusHistory(["b-known", "b-absent"]);
        expect(peekAgentStatusHistory("b-known")).toEqual([{ fromMs: 5, toMs: 9, state: "idle" }]);
        // 后端没返回的块记为空历史：peek 不再是 null（避免每次 render 重问）。
        expect(peekAgentStatusHistory("b-absent")).toEqual([]);
    });

    it("degrades silently on failure with backoff", async () => {
        const fetcher = vi.fn(async () => {
            throw new Error("rpc down");
        });
        setAgentStatusHistoryFetcherForTesting(fetcher);

        await expect(ensureAgentStatusHistory(["b1"])).resolves.toBeUndefined();
        // 退避窗口内的重试不再打 RPC。
        await expect(ensureAgentStatusHistory(["b1"])).resolves.toBeUndefined();
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(peekAgentStatusHistory("b1")).toBeNull();
    });

    it("refetches after invalidate even inside the dedupe window", async () => {
        let calls = 0;
        setAgentStatusHistoryFetcherForTesting(async () => {
            calls++;
            return { "b1": [SEG(calls, calls + 1)] };
        });
        await ensureAgentStatusHistory(["b1"]);
        invalidateAgentStatusHistory();
        await ensureAgentStatusHistory(["b1"]);
        expect(calls).toBe(2);
        expect(peekAgentStatusHistory("b1")).toEqual([SEG(2, 3)]);
    });

    it("bumps the version atom when cache content changes", async () => {
        setAgentStatusHistoryFetcherForTesting(async () => ({ "b1": [SEG(1, 2)] }));
        const before = globalStore.get(agentStatusHistoryVersionAtom);
        await ensureAgentStatusHistory(["b1"]);
        const after = globalStore.get(agentStatusHistoryVersionAtom);
        expect(after).toBeGreaterThan(before);
    });

    it("honors the dedupe window: same ids cached, new id fetched after the window", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(1_700_000_000_000);
        const fetcher = vi.fn(async (blockIds: string[]) =>
            Object.fromEntries(blockIds.map((id) => [id, [SEG(1, 2)]]))
        );
        setAgentStatusHistoryFetcherForTesting(fetcher);

        await ensureAgentStatusHistory(["b1"]);
        // 窗口内加新 id：整窗跳过（防止高频 render 逐个漏进来）。
        await ensureAgentStatusHistory(["b1", "b2"]);
        expect(fetcher).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(HistoryFetchDedupMs + 1);
        // 窗口过后：已缓存的 b1 不再请求，缺的 b2 才请求。
        await ensureAgentStatusHistory(["b1", "b2"]);
        expect(fetcher).toHaveBeenCalledTimes(2);
        expect(fetcher.mock.calls[1][0]).toEqual(["b2"]);
    });
});
