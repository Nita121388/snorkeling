// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N65（2026-12-19）：agent TUI 块右上角按钮「总变 Start Command」标本兼治契约。
//
// 查因：docs/project/agent-tui-redraw-button-report.md
// 三个补丁的行为契约（jsdom 层）：
//   补丁 1（治本·重试）：初始拉取 GetControllerStatus reject 或 resolve-null 时
//     安排延迟重试（1.5s 间隔、上限 3 次、拿到即停、dispose 清理定时器）。
//   补丁 2（治本·时机）：渲染端 resyncController（initial resize）完成后，若前端
//     状态仍未知则主动补拉一次（成功路径零额外 RPC）。
//   补丁 3（治标·显示）：shellProcFullStatus == null（未知态）渲染中性形态
//     （refresh icon + 查询中 title），只有确认 init 才显示 ▶ Start。
//
// 性能红线契约：成功路径（首次拉取即拿到状态）GetControllerStatus 调用次数 = 1，
// 与改前相同——不多打任何一次 RPC。

import { readFileSync } from "fs";
import { join } from "path";
import * as jotai from "jotai";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const destroyMock = vi.fn().mockResolvedValue(undefined);
const resyncMock = vi.fn().mockResolvedValue(undefined);
const getControllerStatusMock = vi.fn().mockResolvedValue(null);

vi.mock("@/store/services", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/store/services")>();
    return {
        ...actual,
        BlockService: {
            ...actual.BlockService,
            GetControllerStatus: (...args: unknown[]) => getControllerStatusMock(...args),
        },
    };
});

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        ControllerRedrawCommand: vi.fn().mockResolvedValue(undefined),
        ControllerDestroyCommand: (...args: unknown[]) => destroyMock(...args),
        ControllerResyncCommand: (...args: unknown[]) => resyncMock(...args),
    },
}));

vi.mock("@/app/store/wshrpcutil", () => ({
    TabRpcClient: {},
    DefaultRouter: { registerRoute: vi.fn(), unregisterRoute: vi.fn() },
}));

import { globalStore } from "@/store/global";
import { TermViewModel } from "./term-model";
import { decideHeaderStatusButton } from "./term-init-start";
import { i18n, initI18n } from "@/i18n/config";

// 状态按钮 title 改走 i18n 后必须先初始化实例并钉 en 基线（断言值不变，仍锁 en 行为）。
beforeAll(async () => {
    await initI18n("en");
});

const termModelSource = readFileSync(join(import.meta.dirname, "term-model.ts"), "utf8");
const termwrapSource = readFileSync(join(import.meta.dirname, "termwrap.ts"), "utf8");
const termSource = readFileSync(join(import.meta.dirname, "term.tsx"), "utf8");

// 跳过重型构造器（RPC 订阅 / 路由注册），只补齐本契约用到的方法宿主状态。
// 字段初始化器在 Object.create 下不生效，全部手工补。
function makeViewModel() {
    const vm = Object.create(TermViewModel.prototype) as TermViewModel & {
        shellProcStatusRetryTimer: ReturnType<typeof setTimeout> | null;
        controllerStatusRetries: number;
    };
    vm.blockId = "block:test-status-button";
    vm.termRef = { current: null };
    vm.shellProcFullStatus = jotai.atom(null) as jotai.PrimitiveAtom<any>;
    vm.shellProcStatusRetryTimer = null;
    vm.controllerStatusRetries = 0;
    // disposed 是类私有字段（不能进交叉类型，否则交叉结果塌缩 never）：直接补字段。
    (vm as any).disposed = false;
    return vm;
}

describe("decideHeaderStatusButton（补丁 3：未知态中性形态）", () => {
    it("未知态（fullStatus == null）渲染 refresh + 查询中 title，绝不冒充 Click to Start Command", () => {
        const spec = decideHeaderStatusButton(null, true);
        expect(spec).not.toBeNull();
        expect(spec.icon).toBe("refresh");
        expect(spec.title).toBe(i18n.t("term:statusTip.checkingControllerStatus"));
        expect(spec.title).not.toBe("Click to Start Command");
        // 未知态点击沿用安全的 probe→adopt 决策（term-init-start），不冒充「未启动就重启」。
        expect(spec.action).toBe("start-if-absent");
    });

    it("确认态 init 才显示 ▶ Click to Start Command", () => {
        expect(decideHeaderStatusButton({ shellprocstatus: "init" }, true)).toEqual({
            icon: "play",
            title: i18n.t("term:statusTip.clickToStartCommand"),
            action: "start-if-absent",
        });
    });

    it("非 cmd 块确认态 init 显示 Click to Start Shell（noun 跟随 isCmd）", () => {
        expect(decideHeaderStatusButton({ shellprocstatus: "init" }, false)).toMatchObject({
            title: i18n.t("term:statusTip.clickToStartShell"),
        });
    });

    it("running / done 显示 Redraw TUI（防回归，与改前一致）", () => {
        expect(decideHeaderStatusButton({ shellprocstatus: "running" }, true)).toEqual({
            icon: "refresh",
            title: i18n.t("term:statusTip.redrawTui"),
            action: "redraw",
        });
        expect(decideHeaderStatusButton({ shellprocstatus: "done" }, true)).toEqual({
            icon: "refresh",
            title: i18n.t("term:statusTip.redrawTui"),
            action: "redraw",
        });
    });

    it("其他确定态（如空 status）不渲染按钮（与改前一致）", () => {
        expect(decideHeaderStatusButton({ shellprocstatus: "weird" }, true)).toBeNull();
    });
});

describe("endIconButtons 接线（未知态与确认 init 在渲染层分离）", () => {
    it("endIconButtons 直接读 shellProcFullStatus 判定按钮形态（null 不再被抹平成 init）", () => {
        expect(termModelSource).toMatch(/decideHeaderStatusButton\(\s*get\(this\.shellProcFullStatus\)/);
    });
});

describe("初始拉取与延迟重试（补丁 1）", () => {
    beforeEach(() => {
        getControllerStatusMock.mockReset();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("成功路径：首次拉取拿到状态后只调用 1 次 GetControllerStatus，零额外 RPC", async () => {
        vi.useFakeTimers();
        getControllerStatusMock.mockResolvedValue({
            blockid: "block:test-status-button",
            version: 2,
            shellprocstatus: "running",
        });
        const vm = makeViewModel();
        (vm as any).loadInitialControllerStatus();
        await vi.advanceTimersByTimeAsync(10_000);
        expect(getControllerStatusMock).toHaveBeenCalledTimes(1);
        expect(globalStore.get(vm.shellProcFullStatus)?.shellprocstatus).toBe("running");
    });

    it("resolve-null（controller 未注册）后走延迟重试，拿到即停", async () => {
        vi.useFakeTimers();
        getControllerStatusMock
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({
                blockid: "block:test-status-button",
                version: 2,
                shellprocstatus: "running",
            });
        const vm = makeViewModel();
        (vm as any).loadInitialControllerStatus();
        await vi.advanceTimersByTimeAsync(1_500);
        expect(getControllerStatusMock).toHaveBeenCalledTimes(2);
        expect(globalStore.get(vm.shellProcFullStatus)).toBeNull();
        await vi.advanceTimersByTimeAsync(1_500);
        expect(getControllerStatusMock).toHaveBeenCalledTimes(3);
        expect(globalStore.get(vm.shellProcFullStatus)?.shellprocstatus).toBe("running");
        // 拿到即停：再等 10s 也不再有 RPC
        await vi.advanceTimersByTimeAsync(10_000);
        expect(getControllerStatusMock).toHaveBeenCalledTimes(3);
    });

    it("reject（transport 竞态）后同样走延迟重试，不产生 unhandled rejection", async () => {
        vi.useFakeTimers();
        const unhandled = vi.fn();
        process.on("unhandledRejection", unhandled);
        try {
            getControllerStatusMock
                .mockRejectedValueOnce(new Error("wavesrv not ready"))
                .mockResolvedValueOnce({
                    blockid: "block:test-status-button",
                    version: 1,
                    shellprocstatus: "init",
                });
            const vm = makeViewModel();
            (vm as any).loadInitialControllerStatus();
            await vi.advanceTimersByTimeAsync(1_500);
            expect(globalStore.get(vm.shellProcFullStatus)?.shellprocstatus).toBe("init");
            await vi.advanceTimersByTimeAsync(10_000);
            expect(getControllerStatusMock).toHaveBeenCalledTimes(2);
            expect(unhandled).not.toHaveBeenCalled();
        } finally {
            process.off("unhandledRejection", unhandled);
        }
    });

    it("重试有上限：持续 null 时总共只有 1（初始）+ 3（重试）次调用，无常驻轮询", async () => {
        vi.useFakeTimers();
        getControllerStatusMock.mockResolvedValue(null);
        const vm = makeViewModel();
        (vm as any).loadInitialControllerStatus();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(getControllerStatusMock).toHaveBeenCalledTimes(4);
    });

    it("拿到即停：重试挂起期间事件流先送达状态，定时器被取消", async () => {
        vi.useFakeTimers();
        getControllerStatusMock.mockResolvedValue(null);
        const vm = makeViewModel();
        (vm as any).scheduleControllerStatusRetry("initial fetch: no controller yet");
        // controllerstatus 事件先到（如 resync 启动后端立刻推送）
        vm.updateShellProcStatus({ blockid: vm.blockId, version: 5, shellprocstatus: "running" } as any);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(getControllerStatusMock).not.toHaveBeenCalled();
        expect(globalStore.get(vm.shellProcFullStatus)?.shellprocstatus).toBe("running");
    });

    it("dispose 清理挂起的重试定时器（防泄漏）", async () => {
        vi.useFakeTimers();
        getControllerStatusMock.mockResolvedValue(null);
        const vm = makeViewModel();
        (vm as any).scheduleControllerStatusRetry("initial fetch rejected");
        vm.dispose();
        await vi.advanceTimersByTimeAsync(10_000);
        expect(getControllerStatusMock).not.toHaveBeenCalled();
    });
});

describe("resync 完成后的补拉钩子（补丁 2）", () => {
    beforeEach(() => {
        getControllerStatusMock.mockReset();
    });

    it("状态已知时（成功路径）零额外 GetControllerStatus 调用", async () => {
        const vm = makeViewModel();
        vm.updateShellProcStatus({ blockid: vm.blockId, version: 4, shellprocstatus: "running" } as any);
        vm.handleControllerResynced("initial resize");
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(getControllerStatusMock).not.toHaveBeenCalled();
    });

    it("状态仍未知时 resync 后主动补拉一次并采纳真值", async () => {
        getControllerStatusMock.mockResolvedValue({
            blockid: "block:test-status-button",
            version: 3,
            shellprocstatus: "running",
        });
        const vm = makeViewModel();
        vm.handleControllerResynced("initial resize");
        await vi.waitFor(() => {
            expect(globalStore.get(vm.shellProcFullStatus)?.shellprocstatus).toBe("running");
        });
        expect(getControllerStatusMock).toHaveBeenCalledTimes(1);
    });
});

describe("resync 回调接线（termwrap / term.tsx）", () => {
    it("TermWrap.resyncController 在 RPC settle 后通知 onControllerResynced", () => {
        expect(termwrapSource).toMatch(/this\.onControllerResynced\?\.\(reason\)/);
    });

    it("term.tsx 构造 TermWrap 时把 model.handleControllerResynced 接到回调", () => {
        expect(termSource).toMatch(/onControllerResynced:\s*model\.handleControllerResynced\.bind\(model\)/);
    });
});

describe("dispose 后补拉闸门（N-1230-term-disposed-gate）", () => {
    beforeEach(() => {
        getControllerStatusMock.mockReset();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("dispose 后 resync 回调不再发起 GetControllerStatus（对已销毁块零 RPC）", async () => {
        vi.useFakeTimers();
        getControllerStatusMock.mockResolvedValue(null);
        const vm = makeViewModel();
        vm.dispose();
        vm.handleControllerResynced("initial resize");
        await vi.advanceTimersByTimeAsync(10_000);
        expect(getControllerStatusMock).not.toHaveBeenCalled();
    });

    it("dispose 时在途补拉 resolve 后不再续排重试（无新定时器/新 RPC）", async () => {
        vi.useFakeTimers();
        let releaseProbe: (v: unknown) => void = () => {};
        getControllerStatusMock.mockImplementation(
            () =>
                new Promise((resolve) => {
                    releaseProbe = resolve;
                })
        );
        const vm = makeViewModel();
        (vm as any).retryControllerStatusFetch("resync(initial resize)");
        vm.dispose();
        releaseProbe(null);
        await vi.advanceTimersByTimeAsync(10_000);
        // 在途那次（1 次）之外，不得再有新 RPC（重试续排被 disposed 闸门挡住）
        expect(getControllerStatusMock).toHaveBeenCalledTimes(1);
    });
});
