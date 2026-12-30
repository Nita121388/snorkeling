// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1230-aisessions-agent-dispose-gate（2026-12-30 第 89 轮）：
// AiSessionsViewModel / AgentViewModel 的 promoteNewSession 生命周期契约。
//
// 查因（scout scan-dispose 候选 2+3）：
//   - AiSessionsViewModel.dispose()（aisessions.tsx:1028-1037）只退订 filter 状态、
//     清 filterStateTimer，无 disposed 闸门，也不清 promoteNewSession 的退避重试
//     定时器（:514-518，500ms→8s × 5 次）与 loadDetailDelta 的 setTimeout(0) 自续链；
//   - AgentViewModel（agent.tsx:35）实现 ViewModel 接口但全文没有 dispose()——
//     block.tsx 的 viewModel?.dispose?.() 对它是 no-op；promoteNewSession 与
//     AiSessionsViewModel 逐字同款（:196-219）。
// 后果：块关闭后，挂起的重试回调继续对已销毁 VM 发 Summary RPC（成功分支还级联
// loadDetail/loadSessions），失败分支按退避继续续排。
//
// 四条契约：
//   1. AiSessionsViewModel dispose 后 promoteNewSession 不再发 Summary RPC；
//   2. AiSessionsViewModel dispose 清挂起的 promote 重试定时器（总数停在 dispose 时）；
//   3. AgentViewModel 有 dispose() 且置闸门；
//   4. 正常路径防过度修复：未 dispose 时 promoteNewSession 照常（恰好 1 次 Summary）。

// @vitest-environment jsdom

import * as jotai from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// aisessions.tsx 的模块级导入链会拉进布局模型等重模块；本契约不需要它们。
vi.mock("@/layout/index", () => ({
    getLayoutModelForTabById: vi.fn(() => null),
}));

import { makeMockWaveEnv } from "@/preview/mock/mockwaveenv";
import { globalStore } from "@/store/jotaiStore";
import { AgentViewModel } from "./agent";
import { AiSessionsViewModel } from "./aisessions";

const SessionId = "sess-dispose-gate";
const PlaceholderSummary = { id: SessionId, key: `session:${SessionId}`, title: "placeholder" } as any;

/**
 * AiSessionsViewModel 构造器有 filter 持久化 / SetMetaCommand 等副作用（:314-470），
 * 用 Object.create(prototype) 跳过构造器，手工补齐本契约走到的字段
 * （类字段初始化器在 Object.create 下不生效）。
 */
function makeAiSessionsViewModel(summaryImpl: (req: any) => Promise<any>): AiSessionsViewModel {
    const vm = Object.create(AiSessionsViewModel.prototype) as AiSessionsViewModel & {
        service: { Summary: (req: any) => Promise<any> };
    };
    vm.blockId = "block:aisessions-dispose-test";
    vm.service = { Summary: summaryImpl } as any;
    vm.newSessionAtom = jotai.atom(PlaceholderSummary) as any;
    vm.sessionsAtom = jotai.atom([]) as any;
    vm.detailAtom = jotai.atom(null) as any;
    vm.selectedKeyAtom = jotai.atom("") as any;
    vm.historySyncErrorAtom = jotai.atom("") as any;
    vm.sortDescendingAtom = jotai.atom(true) as any;
    // dispose() 会遍历/清理的 filter 态宿主（真实构造器里由字段初始化器提供）。
    (vm as any).filterStateUnsubs = [];
    (vm as any).filterStateTimer = null;
    vi.spyOn(vm, "getConnection").mockReturnValue("");
    vi.spyOn(vm as any, "persistFilterState").mockImplementation(() => {});
    vi.spyOn(vm, "loadDetail").mockResolvedValue(undefined);
    vi.spyOn(vm, "loadSessions").mockResolvedValue(undefined);
    return vm;
}

/** AgentViewModel 构造器轻（agent-restore-bound.test.ts 既有先例），走真实构造 + mock env。 */
function makeAgentViewModel(summaryImpl: (req: any) => Promise<any>): AgentViewModel {
    const env = makeMockWaveEnv({});
    const vm = new AgentViewModel({
        blockId: "block:agent-dispose-test",
        nodeModel: {} as any,
        tabModel: {} as any,
        waveEnv: env,
    });
    // 防御：promoteNewSession 只走 this.service.Summary，直接替换掉构造器建的 service。
    (vm as any).service = { Summary: summaryImpl };
    globalStore.set((vm as any).newSessionAtom, PlaceholderSummary);
    vi.spyOn(vm, "getConnection").mockReturnValue("");
    vi.spyOn(vm, "loadDetail").mockResolvedValue(undefined);
    return vm;
}

describe("AiSessions/Agent ViewModel dispose 后 promote 链闸门（N-1230-aisessions-agent-dispose-gate）", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("AiSessionsViewModel：dispose 后 promoteNewSession 不再发 Summary RPC", async () => {
        const summary = vi.fn().mockResolvedValue({ id: SessionId, key: `session:${SessionId}` } as any);
        const vm = makeAiSessionsViewModel(summary);
        vm.dispose();
        await vm.promoteNewSession(SessionId);
        expect(summary).not.toHaveBeenCalled();
    });

    it("AiSessionsViewModel：dispose 清挂起的 promote 重试定时器（总数停在 dispose 时）", async () => {
        const summary = vi.fn().mockRejectedValue(new Error("backend not ready"));
        const vm = makeAiSessionsViewModel(summary);
        await vm.promoteNewSession(SessionId);
        const callsAtDispose = summary.mock.calls.length;
        // fixture 自检：首跑确实发了一次 Summary（catch 分支排入 500ms 重试）。
        expect(callsAtDispose).toBe(1);
        vm.dispose();
        // 推进 10s（覆盖退避上限 500ms→8s × 5 次），重试不得继续打 RPC。
        await vi.advanceTimersByTimeAsync(10_000);
        expect(summary.mock.calls.length).toBe(callsAtDispose);
    });

    it("AgentViewModel：有 dispose() 且置闸门（dispose 后 promoteNewSession 零 RPC）", async () => {
        const summary = vi.fn().mockResolvedValue({ id: SessionId, key: `session:${SessionId}` } as any);
        const vm = makeAgentViewModel(summary);
        expect(typeof (vm as any).dispose).toBe("function");
        (vm as any).dispose();
        await vm.promoteNewSession(SessionId);
        expect(summary).not.toHaveBeenCalled();
    });

    it("正常路径防过度修复：未 dispose 时 promoteNewSession 照常（恰好 1 次 Summary）", async () => {
        const summary = vi.fn().mockResolvedValue({ id: SessionId, key: `session:${SessionId}` } as any);
        const vm = makeAiSessionsViewModel(summary);
        await vm.promoteNewSession(SessionId);
        expect(summary).toHaveBeenCalledTimes(1);
    });
});
