// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1230-vdom-dispose-gate（2026-12-30 第 88 轮）：VDomModel.dispose() 生命周期契约。
//
// 查因（scout scan-dispose 候选1）：dispose()（vdom-model.tsx:197-200）只做
// unregisterRoute + routeGoneUnsub，不置 this.disposed 也不清 this.queuedUpdate
// 定时器。queueUpdate（:316）与 _sendRenderRequest（:360）的既有闸门检查的是
// this.disposed —— 前端 dispose 后它仍为 false，挂起的 render 定时器（以及
// 构造器在途 WaitForRouteCommand 回调，两者最终都汇入 queueUpdate →
// _sendRenderRequest）会继续对已销毁块发 VDomRenderCommand RPC 并写已销毁
// model 的 atoms。同型先例：N-1230-term-disposed-gate（term-model.ts）。
//
// 三条契约：
//   1. dispose 后挂起的 render 定时器不再触发 VDomRenderCommand（对已销毁块零 RPC）；
//   2. dispose 后 queueUpdate 不再排新定时器（零新 RPC）；
//   3. 正常路径防过度修复：未 dispose 时 render 照常发出（恰好 1 次）。

// @vitest-environment jsdom

import * as jotai from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        // 空异步生成器：_sendRenderRequest 的 for-await 立即结束，不触发 handleBackendUpdate。
        VDomRenderCommand: vi.fn(async function* () {}),
        WaitForRouteCommand: vi.fn(() => Promise.resolve(true)),
    },
}));

vi.mock("@/app/store/wshrpcutil", () => ({
    TabRpcClient: {},
    DefaultRouter: { registerRoute: vi.fn(), unregisterRoute: vi.fn() },
}));

vi.mock("@/app/store/wps", () => ({
    waveEventSubscribeSingle: vi.fn(() => () => {}),
}));

import { RpcApi } from "@/app/store/wshclientapi";
import { VDomModel } from "./vdom-model";

const vdomRender = vi.mocked(RpcApi.VDomRenderCommand);

// 跳过重型构造器（路由注册 / wps 订阅 / WaitForRouteCommand 在途 Promise），
// 只补齐本契约走到的字段。字段初始化器在 Object.create 下不生效，全部手工补。
function makeViewModel() {
    const vm = Object.create(VDomModel.prototype) as VDomModel & {
        queuedUpdate: { timeoutId: any; ts: number; quick: boolean } | null;
    };
    vm.blockId = "block:test-vdom-dispose";
    vm.wshClient = { routeId: "feblock:test-vdom-dispose" } as any;
    vm.routeGoneUnsub = null;
    vm.backendRoute = jotai.atom("route-1") as any;
    vm.routeConfirmed = true;
    vm.disposed = false;
    vm.queuedUpdate = null;
    vm.needsUpdate = false;
    vm.hasPendingRequest = false;
    vm.needsImmediateUpdate = false;
    vm.maxNormalUpdateIntervalMs = 100;
    vm.lastUpdateTs = 0;
    vm.hasBackendWork = false;
    vi.spyOn(vm as any, "createFeUpdate").mockReturnValue({} as any);
    return vm;
}

describe("VDomModel dispose 生命周期（N-1230-vdom-dispose-gate）", () => {
    beforeEach(() => {
        vdomRender.mockClear();
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("dispose 后挂起的 render 定时器不再触发 VDomRenderCommand（对已销毁块零 RPC）", async () => {
        const vm = makeViewModel();
        vm.queueUpdate(true); // quick 路径：setTimeout(0) → _sendRenderRequest(true)
        vm.dispose();
        await vi.advanceTimersByTimeAsync(10);
        expect(vdomRender).not.toHaveBeenCalled();
    });

    it("dispose 后 queueUpdate 不再排新定时器（零新 RPC）", async () => {
        const vm = makeViewModel();
        vm.dispose();
        vm.queueUpdate(true);
        await vi.advanceTimersByTimeAsync(10);
        expect(vdomRender).not.toHaveBeenCalled();
    });

    it("正常路径防过度修复：未 dispose 时 render 照常发出（恰好 1 次）", async () => {
        const vm = makeViewModel();
        vm.queueUpdate(true);
        await vi.advanceTimersByTimeAsync(10);
        expect(vdomRender).toHaveBeenCalledTimes(1);
    });
});
