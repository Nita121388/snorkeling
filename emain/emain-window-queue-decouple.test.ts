// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * 动作队列与 wave-ready 解耦（N-1127-perf-tab-queue-decouple）的回归锁。
 *
 * 阶段一（本文件当前内容）：只用既有实现面上能跑的断言，先拿到红证。
 *  - 槽位策略：挂起的 closetab 不得被随后的 switchtab 点击覆盖丢弃（顺序类真实缺陷）
 *  - initializeTab 发送顺序：wave-init 必须在 await initPromise 之后（竞态 4 的主进程侧不变量）
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/services", () => ({
    ClientService: { GetClientData: vi.fn(async () => ({ oid: "client-1" })) },
    ObjectService: {},
    WindowService: {},
    WorkspaceService: {},
}));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: vi.fn() }));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/util/util", () => ({ fireAndForget: vi.fn() }));
vi.mock("electron", () => ({
    BaseWindow: class {},
    dialog: {},
    globalShortcut: {},
    ipcMain: { handle: vi.fn(), on: vi.fn() },
    screen: {},
}));
vi.mock("emain/emain-events", () => ({ globalEvents: { emit: vi.fn() } }));
vi.mock("./emain-activity", () => ({
    getGlobalIsQuitting: vi.fn(),
    getGlobalIsRelaunching: vi.fn(),
    setGlobalIsRelaunching: vi.fn(),
    setWasActive: vi.fn(),
    setWasInFg: vi.fn(),
}));
vi.mock("./emain-log", () => ({ log: vi.fn() }));
vi.mock("./emain-platform", () => ({
    getElectronAppBasePath: vi.fn(),
    isDev: false,
    unamePlatform: "win32",
}));
vi.mock("./emain-tabview", () => ({
    evictBrokenTabView: vi.fn(),
    getOrCreateWebViewForTab: vi.fn(),
    getWaveTabViewByWebContentsId: vi.fn(),
    WaveTabView: class {},
}));
vi.mock("./emain-util", () => ({
    delay: vi.fn(),
    ensureBoundsAreVisible: (bounds: unknown) => bounds,
    waveKeyToElectronKey: vi.fn(),
}));
vi.mock("./emain-wsh", () => ({ ElectronWshClient: {} }));
vi.mock("./updater", () => ({ updater: { status: "idle" } }));

import {
    WaveBrowserWindow,
    decideTabSwitchCommit,
    isTabSwitchPending,
    planQueuedActionInsert,
    shouldRefocusTabView,
    shouldSkipBoundsPollerFinalize,
} from "./emain-window";

type QueueEntryLike = { op: string; tabId?: string };

function makeWindowStub(): any {
    const win: any = Object.create(WaveBrowserWindow.prototype);
    win.actionQueue = [];
    win.processActionQueue = vi.fn(async () => {});
    return win;
}

describe("action queue 槽位策略（顺序锁：不得吞掉挂起动作）", () => {
    it("挂起的 closetab 不会被随后的 switchtab 点击覆盖丢弃", async () => {
        const win = makeWindowStub();
        win.actionQueue = [
            { op: "switchtab", tabId: "tab-a", setInBackend: true },
            { op: "closetab", tabId: "tab-b" },
        ];

        await win._queueActionInternal({ op: "switchtab", tabId: "tab-c", setInBackend: true });

        expect(win.actionQueue.map((e: QueueEntryLike) => e.op)).toEqual(["switchtab", "closetab", "switchtab"]);
        expect(win.actionQueue[1]).toEqual({ op: "closetab", tabId: "tab-b" });
        expect(win.actionQueue[2]).toEqual({ op: "switchtab", tabId: "tab-c", setInBackend: true });
    });

    it("挂起的 createtab / switchworkspace 同样不被 switchtab 吞掉", async () => {
        for (const pending of [{ op: "createtab" }, { op: "switchworkspace", workspaceId: "ws-2" }]) {
            const win = makeWindowStub();
            win.actionQueue = [{ op: "switchtab", tabId: "tab-a", setInBackend: true }, pending];

            await win._queueActionInternal({ op: "switchtab", tabId: "tab-b", setInBackend: true });

            expect(win.actionQueue[1]).toEqual(pending);
        }
    });

    it("两个连续的 switchtab 仍然只占一个槽位（既有替换语义保持）", async () => {
        const win = makeWindowStub();
        win.actionQueue = [
            { op: "switchtab", tabId: "tab-a", setInBackend: true },
            { op: "switchtab", tabId: "tab-b", setInBackend: true },
        ];

        await win._queueActionInternal({ op: "switchtab", tabId: "tab-c", setInBackend: true });

        expect(win.actionQueue).toHaveLength(2);
        expect(win.actionQueue[1]).toEqual({ op: "switchtab", tabId: "tab-c", setInBackend: true });
    });
});

function makeTabViewStub(tabId: string) {
    const events: string[] = [];
    let resolveInit: () => void = () => {};
    let resolveWaveReady: () => void = () => {};
    const tabView: any = {
        waveTabId: tabId,
        isInitializing: false,
        isActiveTab: false,
        savedInitOpts: null,
        initPromise: new Promise<void>((resolve) => {
            resolveInit = resolve;
        }),
        waveReadyPromise: new Promise<void>((resolve) => {
            resolveWaveReady = resolve;
        }),
        setBackgroundThrottling: vi.fn(),
        isHealthy: () => true,
        positionTabOffScreen: vi.fn(() => events.push("position-offscreen")),
        destroy: vi.fn(),
        webContents: {
            send: (channel: string) => events.push(`send:${channel}`),
            focus: vi.fn(),
            isFocused: () => false,
        },
    };
    return { tabView, events, resolveInit, resolveWaveReady };
}

describe("解耦决策面（纯函数，逐条锁 6 项竞态）", () => {
    it("挂起槽位上限：超限丢后续 switchtab，但副作用型动作宁可超限也不丢", () => {
        // 队首不是 switchtab 时才可能走到 drop（队首是 switchtab 一定 supersede）
        const pending = [{ op: "closetab", tabId: "c" }, { op: "switchtab", tabId: "t1" }, { op: "switchtab", tabId: "t2" }];
        expect(planQueuedActionInsert(pending, { op: "switchtab", tabId: "x" }, 3).mode).toBe("drop");
        expect(planQueuedActionInsert(pending, { op: "closetab", tabId: "x" }, 3).mode).toBe("enqueue");
        expect(planQueuedActionInsert([], { op: "switchtab", tabId: "x" }, 3).mode).toBe("enqueue");
        // 只合并紧邻的 switchtab→switchtab
        expect(planQueuedActionInsert([{ op: "closetab", tabId: "a" }], { op: "switchtab", tabId: "b" }, 3).mode).toBe("enqueue");
        expect(planQueuedActionInsert([{ op: "switchtab", tabId: "a" }], { op: "switchtab", tabId: "b" }, 3).mode).toBe("supersede");
    });

    it("提交决策：窗口销毁/视图不健康/初始化期已关闭 → abandon；被更新代次取代 → keep-loaded；否则 activate", () => {
        const base = { windowDestroyed: false, viewHealthy: true, tabClosedDuringInit: false, supersededByNewerSwitch: false };
        expect(decideTabSwitchCommit(base)).toBe("activate");
        expect(decideTabSwitchCommit({ ...base, windowDestroyed: true })).toBe("abandon");
        expect(decideTabSwitchCommit({ ...base, viewHealthy: false })).toBe("abandon");
        expect(decideTabSwitchCommit({ ...base, tabClosedDuringInit: true })).toBe("abandon");
        expect(decideTabSwitchCommit({ ...base, supersededByNewerSwitch: true })).toBe("keep-loaded");
        // 被取代的视图即便已关闭也必须 abandon（不能留着已关闭 Tab 的视图）
        expect(decideTabSwitchCommit({ ...base, supersededByNewerSwitch: true, tabClosedDuringInit: true })).toBe("abandon");
    });

    it("bounds 轮询让位：队列非空或在飞切换非空都要让位", () => {
        expect(shouldSkipBoundsPollerFinalize({ queueLength: 0, pendingSwitchCount: 0 })).toBe(false);
        expect(shouldSkipBoundsPollerFinalize({ queueLength: 1, pendingSwitchCount: 0 })).toBe(true);
        expect(shouldSkipBoundsPollerFinalize({ queueLength: 0, pendingSwitchCount: 1 })).toBe(true);
    });

    it("补焦点守卫：只有当前仍是 activeTabView 且未聚焦的视图才能补焦点", () => {
        const base = { windowDestroyed: false, viewTabId: "tab-1", activeTabId: "tab-1", viewFocused: false };
        expect(shouldRefocusTabView(base)).toBe(true);
        expect(shouldRefocusTabView({ ...base, windowDestroyed: true })).toBe(false);
        expect(shouldRefocusTabView({ ...base, viewTabId: "tab-0" })).toBe(false);
        expect(shouldRefocusTabView({ ...base, viewFocused: true })).toBe(false);
    });

    it("R9.2 去重：队列与在飞切换任一命中即视为 pending", () => {
        const queued = [{ op: "switchtab", tabId: "tab-a" }, { op: "closetab", tabId: "tab-b" }];
        expect(isTabSwitchPending(queued, new Set<string>(), "tab-a")).toBe(true);
        expect(isTabSwitchPending(queued, new Set<string>(["tab-c"]), "tab-c")).toBe(true);
        expect(isTabSwitchPending(queued, new Set<string>(["tab-c"]), "tab-b")).toBe(false);
        expect(isTabSwitchPending([], null, "tab-a")).toBe(false);
        expect(isTabSwitchPending([], undefined, null as unknown as string)).toBe(false);
    });
});

describe("initializeTab 消息顺序（竞态 4 主进程侧不变量）", () => {
    it("wave-init 只在 initPromise 解析后发出，fullscreen-change 晚于 wave-ready，先离屏后挂载", async () => {
        const win = makeWindowStub();
        win.isDestroyed = () => false;
        win.getContentBounds = () => ({ x: 0, y: 0, width: 800, height: 500 });
        win.isFullScreen = () => false;
        const addChildView = vi.fn();
        win.contentView = { addChildView };

        const { tabView, events, resolveInit, resolveWaveReady } = makeTabViewStub("tab-1");
        const initDone = win.initializeTab(tabView, false);

        // initPromise 还没解析：不允许先发 wave-init（渲染进程 handler 尚未注册，竞态 4）
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
        expect(events).toEqual([]);

        resolveInit();
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
        expect(events).toEqual(["position-offscreen", "send:wave-init"]);
        expect(addChildView).toHaveBeenCalledOnce();
        // wave-ready 未到：不能提前发 fullscreen-change
        expect(events).not.toContain("send:fullscreen-change");

        resolveWaveReady();
        await initDone;
        expect(events).toEqual(["position-offscreen", "send:wave-init", "send:fullscreen-change"]);
        expect(tabView.isInitializing).toBe(false);
    });
});
