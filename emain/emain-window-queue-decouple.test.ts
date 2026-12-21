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
    getWaveTabView: vi.fn(),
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

import * as tabviewMock from "./emain-tabview";
import { fireAndForget } from "@/util/util";
import { WorkspaceService } from "@/app/store/services";
import {
    WaveBrowserWindow,
    TABSWITCH_QUEUE_DECOUPLE_ENABLED,
    WARM_TAB_INSTANT_COMMIT_ENABLED,
    canInstantCommitWarmTab,
    isWarmTabInstantCommitEnabled,
    setWarmTabInstantCommitEnabled,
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

// ---------------------------------------------------------------------------
// N-1209-perf-tabswitch-main-fastpath：热切即时上屏 + 冷切→热切交错竞态锁
// ---------------------------------------------------------------------------

describe("热切快路径开关与纯判定（canInstantCommitWarmTab）", () => {
    it("默认开关打开，且可在单测里翻回关闭", () => {
        expect(TABSWITCH_QUEUE_DECOUPLE_ENABLED).toBe(true);
        expect(WARM_TAB_INSTANT_COMMIT_ENABLED).toBe(true);
        expect(isWarmTabInstantCommitEnabled()).toBe(true);
        setWarmTabInstantCommitEnabled(false);
        expect(isWarmTabInstantCommitEnabled()).toBe(false);
        setWarmTabInstantCommitEnabled(true);
        expect(isWarmTabInstantCommitEnabled()).toBe(true);
    });

    it("只有健康、已初始化、有 savedInitOpts 且非 primaryStartupTab 的缓存视图才可即时上屏", () => {
        const warm = { isHealthy: () => true, isInitializing: false, savedInitOpts: { tabId: "t1" } };
        expect(canInstantCommitWarmTab(warm, false)).toBe(true);
        expect(canInstantCommitWarmTab(warm, true)).toBe(false);
        expect(canInstantCommitWarmTab(warm, false, false)).toBe(false);
        expect(canInstantCommitWarmTab(null, false)).toBe(false);
        expect(canInstantCommitWarmTab(undefined, false)).toBe(false);
        expect(canInstantCommitWarmTab({ isHealthy: () => false, isInitializing: false, savedInitOpts: {} }, false)).toBe(
            false
        );
        expect(canInstantCommitWarmTab({ ...warm, isInitializing: true }, false)).toBe(false);
        expect(canInstantCommitWarmTab({ ...warm, savedInitOpts: null }, false)).toBe(false);
        expect(canInstantCommitWarmTab({ isInitializing: false, savedInitOpts: {} } as never, false)).toBe(false);
    });
});

function makeWarmTabViewStub(tabId: string) {
    const tabView: any = {
        waveTabId: tabId,
        isInitializing: false,
        isActiveTab: false,
        savedInitOpts: { tabId },
        initPromise: Promise.resolve(),
        waveReadyPromise: Promise.resolve(),
        isHealthy: () => true,
        positionTabOffScreen: vi.fn(),
        destroy: vi.fn(),
        webContents: { send: vi.fn(), focus: vi.fn(), isFocused: () => false },
    };
    return tabView;
}

function makeRealQueueWindow() {
    const win: any = Object.create(WaveBrowserWindow.prototype);
    win.actionQueue = [];
    win.workspaceId = "ws-1";
    win.waveWindowId = "win-1";
    win.switchGen = 0;
    win.pendingSwitchTabIds = new Set<string>();
    win.allLoadedTabViews = new Map();
    win.closedTabIds = new Set<string>();
    win.activeTabView = null;
    win.isDestroyed = () => false;
    win.getContentBounds = () => ({ x: 0, y: 0, width: 800, height: 500 });
    win.isFullScreen = () => false;
    // commit 是同步块：单测里用 own property 影子捕获「谁被上屏」，并同步 activeTabView
    win.commitTabViewIntoWindow = vi.fn((tabView: any) => {
        win.activeTabView = tabView;
        win.allLoadedTabViews.set(tabView.waveTabId, tabView);
        tabView.isActiveTab = true;
    });
    return win;
}

describe("热切即时上屏时序（先 setview 再等 Go 落库）", () => {
    it("SetActiveTab 未 resolve 时视图已经上屏；resolve 后队列才释放（写入仍串行）", async () => {
        const win = makeRealQueueWindow();
        const warm = makeWarmTabViewStub("tab-warm");
        (tabviewMock.getWaveTabView as any).mockReturnValue(warm);

        let resolveBackend: () => void = () => {};
        const backendPromise = new Promise<void>((resolve) => {
            resolveBackend = resolve;
        });
        (WorkspaceService as any).SetActiveTab = vi.fn(() => backendPromise);

        const switching = win.setActiveTab("tab-warm", true);

        await new Promise<void>((resolve) => setTimeout(resolve, 20));
        // 后端还没返回，但视图已经上屏（1~2ms 路径）——这正是 R2 的修复点
        expect(win.commitTabViewIntoWindow).toHaveBeenCalledTimes(1);
        expect(win.commitTabViewIntoWindow.mock.calls[0][0]).toBe(warm);
        // 队列仍占着 [0]：写入顺序与 R9.2 回声去重依赖这个串行槽位
        expect(win.actionQueue).toHaveLength(1);
        expect(win.switchGen).toBe(1);

        resolveBackend();
        await switching;
        expect(win.actionQueue).toHaveLength(0);
        expect(win.activeTabView).toBe(warm);
    });

    it("后端报错不吞掉已上屏的视图（catch 记录后释放队列）", async () => {
        const win = makeRealQueueWindow();
        const warm = makeWarmTabViewStub("tab-warm-err");
        (tabviewMock.getWaveTabView as any).mockReturnValue(warm);
        (WorkspaceService as any).SetActiveTab = vi.fn(async () => {
            throw new Error("backend down");
        });

        await win.setActiveTab("tab-warm-err", true);

        expect(win.commitTabViewIntoWindow).toHaveBeenCalledTimes(1);
        expect(win.actionQueue).toHaveLength(0);
        expect(win.activeTabView).toBe(warm);
    });

    it("不健康 / 初始化中的缓存视图不即时上屏（退回冷切路径）", async () => {
        const win = makeRealQueueWindow();
        const unhealthy = makeWarmTabViewStub("tab-sick");
        unhealthy.isHealthy = () => false;
        (tabviewMock.getWaveTabView as any).mockReturnValue(unhealthy);
        (WorkspaceService as any).SetActiveTab = vi.fn(async () => {});

        await win.setActiveTab("tab-sick", false);

        // 快路径必须放弃：没有同步 commit，改走解耦冷切（代次推进 + 进 pending 集合；
        // fireAndForget 在单测里被 mock 掉，所以到这里就结束）
        expect(win.commitTabViewIntoWindow).not.toHaveBeenCalled();
        expect(win.switchGen).toBe(1);
        expect(win.pendingSwitchTabIds.has("tab-sick")).toBe(true);
    });

    it("primaryStartupTab 恒走常规路径（首屏必须在窗口 show 前就绪）", async () => {
        const win = makeRealQueueWindow();
        const warm = makeWarmTabViewStub("tab-primary");
        (tabviewMock.getWaveTabView as any).mockReturnValue(warm);
        (WorkspaceService as any).SetActiveTab = vi.fn(async () => {});
        (tabviewMock.getOrCreateWebViewForTab as any).mockResolvedValue([warm, true]);

        await win.setActiveTab("tab-primary", true, true);

        expect(tabviewMock.getOrCreateWebViewForTab).toHaveBeenCalled();
        expect(win.commitTabViewIntoWindow).toHaveBeenCalled();
    });
});

describe("冷切→热切交错竞态（核心锁：冷 Tab 不得反抢已切好的热 Tab）", () => {
    it("先点冷 X 挂起，再点热 A 即时上屏；冷 X 就绪后只被保留离屏，不抢屏", async () => {
        const win = makeRealQueueWindow();
        const warmA = makeWarmTabViewStub("tab-a");
        (tabviewMock.getWaveTabView as any).mockImplementation((tabId: string) =>
            tabId === "tab-a" ? warmA : undefined
        );

        const coldX: any = {
            waveTabId: "tab-x",
            isInitializing: true,
            isActiveTab: false,
            savedInitOpts: null,
            isHealthy: () => true,
            positionTabOffScreen: vi.fn(),
            destroy: vi.fn(),
            webContents: { send: vi.fn(), focus: vi.fn(), isFocused: () => false },
        };
        let resolveColdInit: () => void = () => {};
        let resolveColdReady: () => void = () => {};
        coldX.initPromise = new Promise<void>((resolve) => {
            resolveColdInit = resolve;
        });
        coldX.waveReadyPromise = new Promise<void>((resolve) => {
            resolveColdReady = resolve;
        });
        (tabviewMock.getOrCreateWebViewForTab as any).mockResolvedValue([coldX, false]);
        win.initializeTab = vi.fn(async (tabView: any) => {
            await tabView.initPromise;
            await tabView.waveReadyPromise;
        });

        (WorkspaceService as any).SetActiveTab = vi.fn(async () => {});

        // 1) 冷切：代次 1 的 runner 在队列外等待 wave-ready
        const genX = ++win.switchGen;
        win.pendingSwitchTabIds.add("tab-x");
        const decoupledX = win.runDecoupledTabSwitch("tab-x", genX, false);
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
        expect(win.activeTabView).toBeNull();

        // 2) 热切 A：走队列，先上屏（并推进 switchGen 作废旧代次）
        await win.setActiveTab("tab-a", true);
        expect(win.activeTabView).toBe(warmA);
        expect(win.switchGen).toBe(2);

        // 3) 冷 X 就绪：必须判定 superseded → keep-loaded（离屏保留），不能反抢
        resolveColdInit();
        resolveColdReady();
        await decoupledX;

        expect(win.activeTabView).toBe(warmA);
        expect(coldX.positionTabOffScreen).toHaveBeenCalled();
        expect(win.allLoadedTabViews.get("tab-x")).toBe(coldX);
        expect(coldX.isActiveTab).toBe(false);
        expect(win.pendingSwitchTabIds.has("tab-x")).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// Pack 1（P0）：冷切提交上屏不得误发二次 wave-init（去重 Reinit Wave）
// ---------------------------------------------------------------------------

/**
 * 与 makeRealQueueWindow 的区别：不影子化 commitTabViewIntoWindow，
 * 跑真实的同步提交块（真实 commit 会走 markTabOpenedThisLaunch / finalizePositioning），
 * 用于断言「提交阶段到底发没发二次 wave-init」。 */
function makeCommitWindow() {
    const win: any = Object.create(WaveBrowserWindow.prototype);
    win.actionQueue = [];
    win.workspaceId = "ws-1";
    win.waveWindowId = "win-1";
    win.switchGen = 0;
    win.pendingSwitchTabIds = new Set<string>();
    win.allLoadedTabViews = new Map();
    win.closedTabIds = new Set<string>();
    win.activeTabView = null;
    win.isDestroyed = () => false;
    win.getContentBounds = () => ({ x: 0, y: 0, width: 800, height: 500 });
    win.isFullScreen = () => false;
    // 补焦点拍子会挂 10/30ms 定时器，这里用空实现避免悬挂定时器干扰断言
    win.refocusActiveTabWebContents = vi.fn();
    return win;
}

function makeCommitTabViewStub(tabId: string, opts?: { initializing?: boolean; savedInitOpts?: unknown }) {
    const sends: string[] = [];
    const tabView: any = {
        waveTabId: tabId,
        waveWindowId: "win-1",
        isInitializing: opts?.initializing ?? false,
        isActiveTab: false,
        savedInitOpts: opts?.savedInitOpts ?? null,
        initPromise: Promise.resolve(),
        waveReadyPromise: Promise.resolve(),
        isHealthy: () => true,
        positionTabOffScreen: vi.fn(),
        positionTabOnScreen: vi.fn(),
        destroy: vi.fn(),
        webContents: {
            send: vi.fn((channel: string) => sends.push(channel)),
            focus: vi.fn(),
            isFocused: () => false,
        },
        sends,
    };
    return tabView;
}

function sentChannels(tabView: any): string[] {
    return tabView.webContents.send.mock.calls.map((c: any[]) => c[0]);
}

async function runDecoupled(win: any, tabId: string) {
    const gen = ++win.switchGen;
    win.pendingSwitchTabIds.add(tabId);
    await win.runDecoupledTabSwitch(tabId, gen, false);
}

describe("Pack 1：冷切提交上屏不触发二次 wave-init（去重 Reinit Wave）", () => {
    it("普通冷切（非汇合分支）：initializeTab 完成后提交，只 finalizePositioning，不重发 wave-init", async () => {
        const win = makeCommitWindow();
        const cold = makeCommitTabViewStub("tab-cold1");
        win.initializeTab = vi.fn(async () => {});
        (tabviewMock.getOrCreateWebViewForTab as any).mockResolvedValue([cold, false]);

        await runDecoupled(win, "tab-cold1");

        expect(win.initializeTab).toHaveBeenCalledTimes(1);
        expect(win.activeTabView).toBe(cold);
        expect(win.allLoadedTabViews.get("tab-cold1")).toBe(cold);
        // 核心：提交阶段不得发二次 wave-init（旧行为会多发一次 activate:false 的 reinit）
        expect(cold.webContents.send).not.toHaveBeenCalledWith("wave-init", expect.anything());
        expect(sentChannels(cold)).toEqual(["fullscreen-change"]);
        // 冷切必须走 finalizePositioning（视图上屏 + 兼容旧视图离屏）
        expect(cold.positionTabOnScreen).toHaveBeenCalled();
        expect(win.pendingSwitchTabIds.has("tab-cold1")).toBe(false);
    });

    it("汇合分支（连点同 Tab，前一个 runner 初始化中）：只等 wave-ready，提交不重发 wave-init", async () => {
        const win = makeCommitWindow();
        const joined = makeCommitTabViewStub("tab-joined", { initializing: true });
        let resolveReady: () => void = () => {};
        joined.waveReadyPromise = new Promise<void>((resolve) => {
            resolveReady = resolve;
        });
        win.initializeTab = vi.fn(async () => {});
        (tabviewMock.getOrCreateWebViewForTab as any).mockResolvedValue([joined, true]);

        const switching = runDecoupled(win, "tab-joined");
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
        // wave-ready 未到：不提交、不发任何消息
        expect(win.activeTabView).toBeNull();
        expect(sentChannels(joined)).toEqual([]);

        resolveReady();
        await switching;

        expect(win.initializeTab).not.toHaveBeenCalled();
        expect(win.activeTabView).toBe(joined);
        // 汇合分支：视图刚跑完完整 wave-init（activate:true），提交也不得重入 reinit
        expect(joined.webContents.send).not.toHaveBeenCalledWith("wave-init", expect.anything());
        expect(sentChannels(joined)).toEqual(["fullscreen-change"]);
    });

    it("反例锁（既有语义不缩减）：真正命中缓存的已初始化视图提交时仍然重发 wave-init reinit", async () => {
        const win = makeCommitWindow();
        const warm = makeCommitTabViewStub("tab-warm-reuse", {
            savedInitOpts: { tabId: "tab-warm-reuse", activate: false },
        });
        win.initializeTab = vi.fn(async () => {});
        (tabviewMock.getOrCreateWebViewForTab as any).mockResolvedValue([warm, true]);

        await runDecoupled(win, "tab-warm-reuse");

        expect(win.initializeTab).not.toHaveBeenCalled();
        expect(win.activeTabView).toBe(warm);
        expect(warm.webContents.send).toHaveBeenCalledWith("wave-init", { tabId: "tab-warm-reuse", activate: false });
        expect(sentChannels(warm)).toContain("opened-this-launch-tab-ids-change");
        expect(sentChannels(warm)).toContain("collapsed-tab-ids-change");
    });

    it("连点同一正在冷初始化中的 Tab：processActionQueue 合并同 Tab 点击，不自增 switchGen 也不自废 superseded", async () => {
        const win = makeRealQueueWindow();
        win.latestDecoupledTabId = null;
        const cold = makeCommitTabViewStub("tab-same-cold", { initializing: true });
        (tabviewMock.getWaveTabView as any).mockReturnValue(cold);
        (WorkspaceService as any).SetActiveTab = vi.fn(async () => {});

        await win.setActiveTab("tab-same-cold", false);
        expect(win.switchGen).toBe(1);
        expect(win.latestDecoupledTabId).toBe("tab-same-cold");
        expect(win.pendingSwitchTabIds.has("tab-same-cold")).toBe(true);

        // 等待期再次点击同一个冷 Tab：必须直接合并，switchGen 保持 1
        await win.setActiveTab("tab-same-cold", false);
        expect(win.switchGen).toBe(1);
        expect(win.latestDecoupledTabId).toBe("tab-same-cold");
    });

    it("retainTabViewOffScreen 防御竞态：当前已是 activeTabView 时绝不反手踢回离屏", () => {
        const win = makeCommitWindow();
        const active = makeCommitTabViewStub("tab-already-active");
        active.isActiveTab = true;
        win.activeTabView = active;

        win.retainTabViewOffScreen(active);

        expect(active.isActiveTab).toBe(true);
        expect(active.positionTabOffScreen).not.toHaveBeenCalled();
    });
});
