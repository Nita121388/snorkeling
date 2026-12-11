// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * per-block 状态历史缓存（N-1211 G2）。
 *
 * 背景：Overview 甘特图要有「整段过程」才能分段；后端 `agentstatushistory` 是只读 RPC
 * （历史不进 agentstatus 事件载荷——那是高频推送面）。这里负责：
 *   - 按 blockId 缓存历史段（`peek` 给渲染层直接读，零 async）
 *   - `ensure` 幂等取数：同一组 id 5s 内不重复请求，只补缺失的 id
 *   - 失败静默降级（时间线退回 G2.1 的两段形态），不阻塞 UI
 *   - `version` atom：缓存更新时 bump，让持有它的 memo 重派生
 *
 * 契约：任何消费者都不许在 render 里 await——先 peek，拿不到就不传 history。
 */

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { globalStore } from "@/app/store/jotaiStore";
import debug from "debug";
import { atom } from "jotai";

const log = debug("wave:agentstatus-history");

/** 缓存内容更新信号（bump 后消费者重派生）。 */
export const agentStatusHistoryVersionAtom = atom(0);

/** 最小请求间隔：同一组 id 5s 内不重复打 RPC。 */
export const HistoryFetchDedupMs = 5_000;

const cache = new Map<string, readonly AgentStatusSegment[]>();
let lastFetchAt = 0;
let inflight: Promise<void> | null = null;
/** 失败后的退避时间戳（避免后端不可用时空转打 RPC）。 */
let failedAt = 0;

/** 取数实现可注入（单测用假 fetcher；生产用 RPC）。 */
type HistoryFetcher = (blockIds: string[]) => Promise<Record<string, AgentStatusSegment[]>>;
let fetcher: HistoryFetcher = async (blockIds) => {
    const result = await RpcApi.AgentStatusHistoryCommand(TabRpcClient, blockIds, { timeout: 4000 });
    return result?.history ?? {};
};

export function setAgentStatusHistoryFetcherForTesting(next: HistoryFetcher | null): void {
    fetcher =
        next ??
        (async (blockIds) => {
            const result = await RpcApi.AgentStatusHistoryCommand(TabRpcClient, blockIds, { timeout: 4000 });
            return result?.history ?? {};
        });
}

function bumpVersion(): void {
    globalStore.set(agentStatusHistoryVersionAtom, (previous) => previous + 1);
}

/** 渲染层读：没有缓存返回 null（调用方据此走 G2.1 两段退化路径）。 */
export function peekAgentStatusHistory(blockId: string): readonly AgentStatusSegment[] | null {
    return cache.get(blockId) ?? null;
}

/** 测试/调试用：清空缓存（不动版本号）。 */
export function clearAgentStatusHistoryCache(): void {
    cache.clear();
    lastFetchAt = 0;
    failedAt = 0;
    inflight = null;
}

/**
 * 强制下一次 ensure 重新取数（窗口切换 / agentstatus 事件后失效）。
 *
 * 直接清缓存：失效意味着「已知历史可能不完整」，半旧数据比两段退化更误导
 * （会画出错误的短分段）。重取完成后 version bump，消费者自动重派生。
 */
export function invalidateAgentStatusHistory(): void {
    cache.clear();
    lastFetchAt = 0;
    failedAt = 0;
}

/**
 * 按需补数。幂等、去重、失败静默：
 *   - 5s 内的重复调用直接返回（同一批可见行会被 render 反复问）
 *   - 已缓存且非空的 id 不再请求
 *   - 并发只保留一个 inflight
 */
export async function ensureAgentStatusHistory(blockIds: readonly string[]): Promise<void> {
    const wanted = [...new Set(blockIds.filter((id) => id !== ""))];
    if (wanted.length === 0) return;
    if (inflight != null) return inflight;

    const now = Date.now();
    if (now - lastFetchAt < HistoryFetchDedupMs) return;
    if (failedAt !== 0 && now - failedAt < HistoryFetchDedupMs) return;

    const missing = wanted.filter((id) => {
        const cached = cache.get(id);
        return cached == null || cached.length === 0;
    });
    if (missing.length === 0) {
        lastFetchAt = now;
        return;
    }

    lastFetchAt = now;
    inflight = (async () => {
        try {
            const history = await fetcher(missing);
            let changed = false;
            for (const [blockId, segments] of Object.entries(history)) {
                const prev = cache.get(blockId);
                const next = segments ?? [];
                if (prev == null || prev.length !== next.length) {
                    cache.set(blockId, next);
                    changed = true;
                    continue;
                }
                // 长度相同但内容不同（同一窗口内状态变化）也要刷新。
                const same =
                    prev.length === 0 ||
                    (prev[0].fromMs === next[0]?.fromMs && prev[prev.length - 1].toMs === next[next.length - 1]?.toMs);
                if (!same) {
                    cache.set(blockId, next);
                    changed = true;
                }
            }
            // 后端没返回的块记为「空历史」，避免每次 render 都重问。
            for (const blockId of missing) {
                if (!(blockId in history) && !cache.has(blockId)) {
                    cache.set(blockId, []);
                    changed = true;
                }
            }
            if (changed) bumpVersion();
            failedAt = 0;
        } catch (err) {
            failedAt = Date.now();
            log("agentstatushistory 取数失败（时间线退回 G2.1 两段）: %s", err);
        } finally {
            inflight = null;
        }
    })();
    return inflight;
}
