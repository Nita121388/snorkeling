// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import * as jotai from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const redrawMock = vi.fn().mockResolvedValue(undefined);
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
        ControllerRedrawCommand: (...args: unknown[]) => redrawMock(...args),
        ControllerDestroyCommand: (...args: unknown[]) => destroyMock(...args),
        ControllerResyncCommand: (...args: unknown[]) => resyncMock(...args),
    },
}));

vi.mock("@/app/store/wshrpcutil", () => ({
    TabRpcClient: {},
    DefaultRouter: { registerRoute: vi.fn() },
}));

import { TermViewModel } from "./term-model";

// Construct a minimal TermViewModel-shaped instance without running the heavy
// constructor (RPC subscriptions, jotai stores, router registration).
function makeViewModel() {
    const vm = Object.create(TermViewModel.prototype);
    vm.blockId = "block:test-redraw";
    vm.termRef = { current: null };
    return vm;
}

describe("TermViewModel.redrawTUI", () => {
    beforeEach(() => {
        redrawMock.mockClear();
        destroyMock.mockClear();
        resyncMock.mockClear();
    });

    it("sends an xterm refresh when a terminal is attached", async () => {
        const refresh = vi.fn();
        const vm = makeViewModel();
        vm.termRef = {
            current: { terminal: { rows: 24, refresh } },
        };
        vm.redrawTUI();
        await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
        expect(refresh).toHaveBeenCalledWith(0, 23);
    });

    it("still fires the RPC when no terminal is attached (frontend repaint is optional)", async () => {
        const vm = makeViewModel();
        vm.redrawTUI();
        await vi.waitFor(() => expect(redrawMock).toHaveBeenCalled());
        expect(redrawMock).toHaveBeenCalledWith({}, "block:test-redraw");
    });

    it("never calls ControllerDestroyCommand or ControllerResyncCommand", async () => {
        const vm = makeViewModel();
        vm.redrawTUI();
        await vi.waitFor(() => expect(redrawMock).toHaveBeenCalled());
        expect(destroyMock).not.toHaveBeenCalled();
        expect(resyncMock).not.toHaveBeenCalled();
    });

    it("does not throw when refresh fails (e.g. rows are 0 on an unrendered terminal)", () => {
        const refresh = vi.fn().mockImplementation(() => {
            throw new Error("boom");
        });
        const vm = makeViewModel();
        vm.termRef = { current: { terminal: { rows: 0, refresh } } };
        expect(() => vm.redrawTUI()).not.toThrow();
    });
});
describe("TermViewModel.redrawTUI webgl handling", () => {
    it("clears the webgl texture atlas when the term renderer is webgl", async () => {
        const clearTextureAtlas = vi.fn();
        const vm = makeViewModel();
        vm.termRef = {
            current: {
                getTermRenderer: () => "webgl",
                terminal: { rows: 24, refresh: vi.fn(), clearTextureAtlas },
            },
        };
        vm.redrawTUI();
        expect(clearTextureAtlas).toHaveBeenCalled();
    });

    it("does not touch the atlas for the dom renderer", () => {
        const clearTextureAtlas = vi.fn();
        const vm = makeViewModel();
        vm.termRef = {
            current: {
                getTermRenderer: () => "dom",
                terminal: { rows: 24, refresh: vi.fn(), clearTextureAtlas },
            },
        };
        vm.redrawTUI();
        expect(clearTextureAtlas).not.toHaveBeenCalled();
    });
});

// 2026-12-01：header 右上角 init 态按钮（▶ Start）不再无条件重启。
// 根因：init 既可能是"真的没起来"，也可能是"前端状态未知"（首次拉取无 .catch /
// version 单调守卫不自愈），旧实现一律 forceRestartController → 误杀运行中的 agent。
describe("TermViewModel.startControllerIfAbsent (init 态按钮)", () => {
    beforeEach(() => {
        redrawMock.mockClear();
        destroyMock.mockClear();
        resyncMock.mockClear();
        getControllerStatusMock.mockReset();
    });

    function makeInitViewModel() {
        const vm = makeViewModel();
        vm.isRestarting = jotai.atom(false);
        vm.triggerRestartAtom = vi.fn();
        vm.redrawTUI = vi.fn();
        vm.updateShellProcStatus = vi.fn();
        // forceRestartController 本体依赖 atoms.staticTabId（测试环境不初始化全局 store），
        // 这里只锁「走到重启分支」这个决策：destroy/resync 的语义由该函数自身保证。
        vm.forceRestartController = vi.fn().mockResolvedValue(undefined);
        return vm;
    }

    it("adopts the live backend status instead of killing a running agent", async () => {
        getControllerStatusMock.mockResolvedValue({ blockid: "block:test-redraw", version: 7, shellprocstatus: "running" });
        const vm = makeInitViewModel();
        await vm.startControllerIfAbsent();
        expect(vm.forceRestartController).not.toHaveBeenCalled();
        expect(destroyMock).not.toHaveBeenCalled();
        expect(resyncMock).not.toHaveBeenCalled();
        expect(vm.updateShellProcStatus).toHaveBeenCalledWith(
            expect.objectContaining({ shellprocstatus: "running" }),
            expect.objectContaining({ force: true })
        );
    });

    it("does not restart when the probe itself fails (unknown state must not kill)", async () => {
        getControllerStatusMock.mockRejectedValue(new Error("rpc dead"));
        const vm = makeInitViewModel();
        await vm.startControllerIfAbsent();
        expect(vm.forceRestartController).not.toHaveBeenCalled();
        expect(destroyMock).not.toHaveBeenCalled();
        expect(resyncMock).not.toHaveBeenCalled();
        expect(vm.redrawTUI).toHaveBeenCalled();
    });

    it("still starts normally when the backend confirms there is no controller", async () => {
        getControllerStatusMock.mockResolvedValue(null);
        const vm = makeInitViewModel();
        await vm.startControllerIfAbsent();
        expect(vm.forceRestartController).toHaveBeenCalledTimes(1);
        expect(vm.redrawTUI).not.toHaveBeenCalled();
    });

    it("starts when the backend controller exists but never started the process", async () => {
        getControllerStatusMock.mockResolvedValue({ blockid: "block:test-redraw", version: 3, shellprocstatus: "init" });
        const vm = makeInitViewModel();
        await vm.startControllerIfAbsent();
        expect(vm.forceRestartController).toHaveBeenCalledTimes(1);
    });
});

describe("TermViewModel.refreshControllerStatusFromBackend", () => {
    beforeEach(() => {
        getControllerStatusMock.mockReset();
    });

    it("force-adopts the backend truth (version may have been reset by a respawn)", async () => {
        getControllerStatusMock.mockResolvedValue({ blockid: "block:test-redraw", version: 1, shellprocstatus: "running" });
        const vm = makeViewModel();
        vm.updateShellProcStatus = vi.fn();
        await vm.refreshControllerStatusFromBackend("reconnect");
        expect(vm.updateShellProcStatus).toHaveBeenCalledWith(expect.objectContaining({ version: 1 }), {
            force: true,
        });
    });

    it("stays silent when the probe fails", async () => {
        getControllerStatusMock.mockRejectedValue(new Error("rpc dead"));
        const vm = makeViewModel();
        vm.updateShellProcStatus = vi.fn();
        await expect(vm.refreshControllerStatusFromBackend("reconnect")).resolves.toBeUndefined();
        expect(vm.updateShellProcStatus).not.toHaveBeenCalled();
    });

    it("ignores a null status (no controller yet)", async () => {
        getControllerStatusMock.mockResolvedValue(null);
        const vm = makeViewModel();
        vm.updateShellProcStatus = vi.fn();
        await vm.refreshControllerStatusFromBackend("reconnect");
        expect(vm.updateShellProcStatus).not.toHaveBeenCalled();
    });
});
