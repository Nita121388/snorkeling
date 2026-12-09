// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 回归锁 (N-1210-tab-agent-entries-subscribe-gap):
// 聚合 atom 在「block 先进入 tab.blockids → 聚合 atom 先派生 → workspace hook 后 acquire」
// 的时序下，必须能被 store 侧的 entry 诞生信号唤醒重派生，否则该 agent 在 Tab 栏永久缺员，
// 只能靠切 Tab / 分钟 tick 等巧合捞回。
//
// 本文件走真实 AgentStatusStore 实例（不 mock peek*），只 mock 事件订阅与首个 GetAgentStatus，
// 因此能复现真实时序：acquire 之前 peek 返回 null，acquire 之后 handler 才能写状态。

import { globalStore } from "@/app/store/jotaiStore";
import * as WPS from "@/app/store/wps";
import * as services from "@/store/services";
import * as WOS from "@/store/wos";
import { atom } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentStatusStore } from "./agent-status-store";
import {
    __resetTabAgentStatusDotAtomCacheForTests,
    __resetTabAgentStatusEntryAtomCacheForTests,
    getTabAgentStatusDotsAtom,
    getTabAgentStatusEntriesAtom,
} from "./agent-status-tab-aggregate";
import type { AgentStatus } from "./agent-status-types";

function makeStatus(overrides: Partial<AgentStatus>): AgentStatus {
    return {
        blockId: "block-1",
        provider: "codex",
        state: "working",
        phase: "thinking",
        source: "hook",
        confidence: "high",
        reason: "test",
        updatedAt: Date.now(),
        ...overrides,
    };
}

describe("tab aggregate atoms pick up a block acquired AFTER the first derive", () => {
    // blockId -> 事件 handler，由 mock 的 waveEventSubscribeSingle 登记
    let handlers: Map<string, (event: { data: AgentStatus }) => void>;
    let tabAtom: ReturnType<typeof atom<Tab>>;
    let blockAtoms: Map<string, ReturnType<typeof atom<Block>>>;

    function setupTab(tabId: string, blockIds: string[]) {
        tabAtom = atom({ blockids: blockIds } as unknown as Tab);
        blockAtoms = new Map();
        for (const blockId of blockIds) {
            blockAtoms.set(
                blockId,
                atom({
                    blockid: blockId,
                    subblockids: [],
                    meta: { "agent:provider": "codex", "agent:sessionid": `session-${blockId}` },
                } as unknown as Block)
            );
        }
        vi.spyOn(WOS, "getWaveObjectAtom").mockImplementation((oref: string) => {
            if (oref === WOS.makeORef("tab", tabId)) return tabAtom as never;
            const blockId = oref.slice(oref.indexOf(":") + 1);
            return (blockAtoms.get(blockId) ?? atom({ blockid: blockId, subblockids: [] } as unknown as Block)) as never;
        });
    }

    beforeEach(() => {
        handlers = new Map();
        vi.spyOn(WPS, "waveEventSubscribeSingle").mockImplementation(((subscription: {
            scope?: string;
            handler?: (event: { data: AgentStatus }) => void;
        }) => {
            const scope = String(subscription?.scope ?? "");
            const blockId = scope.slice(scope.indexOf(":") + 1);
            if (subscription?.handler) {
                handlers.set(blockId, subscription.handler);
            }
            return () => {
                handlers.delete(blockId);
            };
        }) as never);
        vi.spyOn(services.BlockService, "GetAgentStatus").mockResolvedValue(null as never);
        // 真实 store 实例：peek 语义与生产一致（未 acquire → null）
        AgentStatusStore.resetInstance();
        __resetTabAgentStatusDotAtomCacheForTests();
        __resetTabAgentStatusEntryAtomCacheForTests();
    });

    afterEach(() => {
        AgentStatusStore.resetInstance();
        vi.restoreAllMocks();
    });

    it("entries atom re-derives after a late acquire (the reported 缺员 bug)", () => {
        setupTab("tab-late", ["a", "b"]);
        
        const entriesAtom = getTabAgentStatusEntriesAtom("tab-late");
        const unsubscribe = globalStore.sub(entriesAtom, () => {});

        // 1) 首帧派生：tab 已有 blockids，但还没人 acquire → peek 返回 null，跳过
        expect(globalStore.get(entriesAtom)).toEqual([]);

        // 2) useAcquireWorkspaceBlockStatuses 的 effect 后到
        const store = AgentStatusStore.getInstance();
        store.acquire("a");
        store.acquire("b");

        // 3) 首个状态到达（真实事件通道）
        handlers.get("a")?.({
            data: makeStatus({ blockId: "a", state: "working", phase: "thinking", updatedAt: Date.now() }),
        });
        handlers.get("b")?.({
            data: makeStatus({ blockId: "b", state: "working", phase: "tool", toolName: "Bash", updatedAt: Date.now() }),
        });

        // 4) 必须出现，且一次都没靠切 Tab / 分钟 tick 之类的巧合
        expect(globalStore.get(entriesAtom).map((entry) => entry.blockId)).toEqual(["a", "b"]);

        unsubscribe();
        store.release("a");
        store.release("b");
    });

    it("dots atom re-derives after a late acquire (blocked 未阅必须上圆点)", () => {
        setupTab("tab-late-dots", ["c"]);
        
        const dotsAtom = getTabAgentStatusDotsAtom("tab-late-dots");
        const unsubscribe = globalStore.sub(dotsAtom, () => {});

        expect(globalStore.get(dotsAtom)).toEqual([]);

        const store = AgentStatusStore.getInstance();
        store.acquire("c");
        handlers.get("c")?.({
            data: makeStatus({ blockId: "c", state: "blocked", phase: "approval", updatedAt: Date.now() }),
        });

        expect(globalStore.get(dotsAtom).map((dot) => [dot.blockId, dot.kind])).toEqual([["c", "R"]]);

        unsubscribe();
        store.release("c");
    });

    it("entries atom drops the todo entry once the store tears the entry down", async () => {
        setupTab("tab-late-teardown", ["d"]);
        
        const entriesAtom = getTabAgentStatusEntriesAtom("tab-late-teardown");
        const unsubscribe = globalStore.sub(entriesAtom, () => {});

        const store = AgentStatusStore.getInstance();
        store.acquire("d");
        handlers.get("d")?.({
            data: makeStatus({ blockId: "d", state: "working", phase: "thinking", updatedAt: Date.now() }),
        });
        expect(globalStore.get(entriesAtom).map((entry) => entry.blockId)).toEqual(["d"]);

        // teardown 后聚合缓存必须同步消失（否则已关闭的 block 会挂在那里）
        store.release("d");
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(globalStore.get(entriesAtom)).toEqual([]);

        unsubscribe();
    });
});
