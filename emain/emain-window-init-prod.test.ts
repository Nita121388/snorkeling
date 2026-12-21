// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 「打开新 Tab / 冷 Tab 容易黑屏」P0/P1 主进程契约（生产模式 = isDev:false）。
//
// 真机实锤（design/plans/new-tab-black-screen-fix-2026-12-07.md §1 E1/E3）：
//   ① 生产包 awaitWithDevTimeout 直接 `return promise`，没有任何超时兜底 ——
//      initializeTab 挂死就把 processActionQueue 永久卡在 actionQueue[0]，整窗切 Tab 死锁；
//   ② initializeTab 在 wave-init 之前就 setBounds(0,0)+addChildView，纯黑视图盖住旧 Tab，
//      黑到 React 首帧完成（实测 200ms~71s）。
//
// 这组用例锁死：生产硬超时（15s）/ 离屏就绪后再上屏 / 失败驱逐 + 队列不锁死 /
// 崩溃自愈滑窗限流。
//
// 注意：isDev=true 的既有语义（120s 打开 DevTools 并继续等待）由 emain-window.test.ts 看住，
// 本文件专门覆盖 isDev=false 分支。

const stubs = vi.hoisted(() => ({
    getWaveTabView: vi.fn(),
    getOrCreateWebViewForTab: vi.fn(),
    getWaveTabViewByWebContentsId: vi.fn(),
    evictBrokenTabView: vi.fn(),
}));

vi.mock("@/app/store/services", () => ({
    ClientService: { GetClientData: vi.fn(async () => ({ oid: "client-1" })) },
    ObjectService: {},
    WindowService: {},
    WorkspaceService: { SetActiveTab: vi.fn(async () => {}), CreateTab: vi.fn(async () => "tab-new") },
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
    getWaveTabView: stubs.getWaveTabView,
    getOrCreateWebViewForTab: stubs.getOrCreateWebViewForTab,
    getWaveTabViewByWebContentsId: stubs.getWaveTabViewByWebContentsId,
    evictBrokenTabView: stubs.evictBrokenTabView,
    WaveTabView: class {},
}));
vi.mock("./emain-util", () => ({
    delay: vi.fn(),
    ensureBoundsAreVisible: (bounds: unknown) => bounds,
    waveKeyToElectronKey: vi.fn(),
}));
vi.mock("./emain-wsh", () => ({ ElectronWshClient: {} }));
vi.mock("./updater", () => ({ updater: { status: "idle" } }));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    evaluateCrashRecovery,
    primeFullConfigCache,
    ProdInitTimeoutMs,
    setTabSwitchQueueDecoupleEnabled,
    WaveBrowserWindow,
} from "./emain-window";

type AnyWindow = Record<string, any>;

function makeWindowStub(overrides: AnyWindow = {}): AnyWindow {
    // 用真实原型做 stub：initializeTab / setTabViewIntoWindow / awaitTabInitStep 都是
    // prototype 方法，`call(stub)` 时 this 上找不到它们就没法覆盖真实逻辑。
    const stub = Object.create(WaveBrowserWindow.prototype) as AnyWindow;
    Object.assign(stub, {
        actionQueue: [],
        allLoadedTabViews: new Map<string, any>(),
        activeTabView: null,
        contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
        getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1000, height: 700 })),
        isFullScreen: vi.fn(() => false),
        isDestroyed: vi.fn(() => false),
        ...overrides,
    });
    return stub;
}

type TabViewStub = {
    view: AnyWindow;
    resolveReady: () => void;
    rejectReady: (err: Error) => void;
};

function makeTabView(
    tabId: string,
    opts: { waveReady?: "resolve" | "reject" | "pending"; healthy?: boolean } = {}
): TabViewStub {
    const mode = opts.waveReady ?? "pending";
    let resolveReady: () => void = () => {};
    let rejectReady: (err: Error) => void = () => {};
    const waveReadyPromise = new Promise<void>((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
        if (mode === "resolve") resolve();
        if (mode === "reject") reject(new Error("wave-ready failed"));
    });
    waveReadyPromise.catch(() => {});
    const view: AnyWindow = {
        waveTabId: tabId,
        waveWindowId: "win-1",
        isActiveTab: false,
        isInitializing: false,
        isDead: false,
        savedInitOpts: null,
        initPromise: Promise.resolve(),
        waveReadyPromise,
        isHealthy: () => opts.healthy ?? true,
        positionTabOnScreen: vi.fn(),
        positionTabOffScreen: vi.fn(),
        setBackgroundThrottling: vi.fn(),
        destroy: vi.fn(),
        webContents: { send: vi.fn(), isFocused: () => true, focus: vi.fn() },
    };
    return { view, resolveReady, rejectReady };
}

const proto = WaveBrowserWindow.prototype as unknown as AnyWindow;

beforeEach(() => {
    stubs.getOrCreateWebViewForTab.mockReset();
    stubs.evictBrokenTabView.mockReset();
    vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe("生产环境初始化硬超时 (awaitTabInitStep)", () => {
    it("promise 正常 resolve 时透传结果，并清掉超时定时器", async () => {
        vi.useFakeTimers();
        const win = makeWindowStub();
        const promise = proto.awaitTabInitStep.call(win, Promise.resolve("ready"), "initPromise", "tab-1");
        await vi.advanceTimersByTimeAsync(1);
        await expect(promise).resolves.toBe("ready");
        // 再等过一个完整超时窗口：不应有残留定时器/未捕获拒绝
        await vi.advanceTimersByTimeAsync(ProdInitTimeoutMs + 1000);
    });

    it(`promise 永不 settle 时在 ${ProdInitTimeoutMs}ms 后 reject，不再永久等待`, async () => {
        vi.useFakeTimers();
        const win = makeWindowStub();
        const neverSettles = new Promise<void>(() => {});
        const outcome = proto.awaitTabInitStep.call(win, neverSettles, "waveReadyPromise", "tab-1").then(
            () => "resolved",
            (e: Error) => e.message
        );
        await vi.advanceTimersByTimeAsync(ProdInitTimeoutMs - 1);
        let settled: string | null = null;
        void outcome.then((v: string) => (settled = v));
        await Promise.resolve();
        expect(settled).toBeNull();

        await vi.advanceTimersByTimeAsync(2);
        await expect(outcome).resolves.toContain("timed out");
        await expect(outcome).resolves.toContain("tab-1");
    });

    it("超时常量与既有 dev 常量分离（生产 15s ≠ dev 120s）", () => {
        expect(ProdInitTimeoutMs).toBe(15_000);
    });
});

describe("initializeTab 先离屏、就绪后才上屏", () => {
    it("addChildView 时视图已在 (-15000,-15000)，wave-ready 之前从不 setBounds(0,0)", async () => {
        const win = makeWindowStub();
        const { view, resolveReady } = makeTabView("tab-off");
        let boundsAtAttach: { x: number; y: number } = null;
        win.contentView.addChildView = vi.fn(() => {
            boundsAtAttach = { x: view.lastOffscreen.x, y: view.lastOffscreen.y };
        });
        view.positionTabOffScreen = vi.fn((bounds: any) => {
            view.lastOffscreen = { x: -15000, y: -15000, bounds };
        });
        view.positionTabOnScreen = vi.fn();
        view.lastOffscreen = { x: 0, y: 0 };

        const init = proto.initializeTab.call(win, view, false);
        for (let i = 0; i < 10; i++) {
            await Promise.resolve();
        }

        expect(win.contentView.addChildView).toHaveBeenCalledTimes(1);
        expect(boundsAtAttach).toEqual({ x: -15000, y: -15000 });
        expect(view.positionTabOnScreen).not.toHaveBeenCalled();
        expect(view.isInitializing).toBe(true);
        // 禁止在 initializeTab 调用 setBackgroundThrottling(false)：会触发 Electron disable_hidden_ 且与核显合成器冲突导致整窗闪黑
        expect(view.setBackgroundThrottling).not.toHaveBeenCalled();

        resolveReady();
        await init;

        expect(view.isInitializing).toBe(false);
        expect(view.webContents.send).toHaveBeenCalledWith("wave-init", expect.anything());
        expect(view.webContents.send).toHaveBeenCalledWith("fullscreen-change", false);
        const waveInitIdx = view.webContents.send.mock.calls.findIndex((c: any[]) => c[0] === "wave-init");
        const fullscreenIdx = view.webContents.send.mock.calls.findIndex((c: any[]) => c[0] === "fullscreen-change");
        expect(fullscreenIdx).toBeGreaterThan(waveInitIdx);
    });

    it("窗口已销毁 / 视图在挂载前变不健康 → 抛错且不挂到窗口", async () => {
        const win = makeWindowStub();
        const { view } = makeTabView("tab-unhealthy", { healthy: false });

        await expect(proto.initializeTab.call(win, view, false)).rejects.toThrow(/unhealthy/);
        expect(win.contentView.addChildView).not.toHaveBeenCalled();
        expect(view.isInitializing).toBe(false);
    });
});

describe("setTabViewIntoWindow 成功前不改写 activeTabView", () => {
    it("wave-ready 之前 activeTabView 仍是旧视图，就绪后才切并做 finalizePositioning", async () => {
        const oldView = makeTabView("tab-old").view;
        const win = makeWindowStub({ activeTabView: oldView });
        win.allLoadedTabViews.set("tab-old", oldView);
        const { view, resolveReady } = makeTabView("tab-new");

        const pending = proto.setTabViewIntoWindow.call(win, view, false, false);
        for (let i = 0; i < 10; i++) {
            await Promise.resolve();
        }

        // 初始化期间窗口 resize 不得把未就绪视图拖上屏；未就绪视图也不进 allLoadedTabViews
        expect(win.activeTabView).toBe(oldView);
        expect(win.allLoadedTabViews.has("tab-new")).toBe(false);

        resolveReady();
        await pending;

        expect(win.activeTabView).toBe(view);
        expect(win.allLoadedTabViews.get("tab-new")).toBe(view);
        expect(view.isActiveTab).toBe(true);
        expect(oldView.isActiveTab).toBe(false);
        expect(view.positionTabOnScreen).toHaveBeenCalled();
        expect(oldView.positionTabOffScreen).toHaveBeenCalled();
    });

    it("初始化失败 → 驱逐坏视图、保持旧视图在屏、向上抛错（供队列重试）", async () => {
        const oldView = makeTabView("tab-old2").view;
        oldView.isActiveTab = true;
        const win = makeWindowStub({ activeTabView: oldView });
        const { view } = makeTabView("tab-broken", { waveReady: "reject" });

        await expect(proto.setTabViewIntoWindow.call(win, view, false, false)).rejects.toThrow();

        expect(win.activeTabView).toBe(oldView);
        expect(win.allLoadedTabViews.has("tab-broken")).toBe(false);
        expect(win.contentView.removeChildView).toHaveBeenCalledWith(view);
        expect(stubs.evictBrokenTabView).toHaveBeenCalledWith("tab-broken", view);
        expect(view.destroy).toHaveBeenCalled();
        expect(oldView.isActiveTab).toBe(true);
    });
});

describe("processActionQueue 不会因初始化失败锁死", () => {
    it("首个 Tab 初始化超时 → 驱逐 + 重试一次 → 仍失败也不阻塞后续 Tab 切换", async () => {
        // 本用例锁的是「串行队列不因初始化失败锁死」的语义（解耦开关关闭路径）。
        // 解耦开关默认开启后，普通 switchtab 在队列里不再等 wave-ready，走 runner。
        setTabSwitchQueueDecoupleEnabled(false);
        vi.useFakeTimers();
        const win = makeWindowStub();
        win.actionQueue = [
            { op: "switchtab", tabId: "tab-a", setInBackend: false },
            { op: "switchtab", tabId: "tab-b", setInBackend: false },
        ];
        const created: string[] = [];
        stubs.getOrCreateWebViewForTab.mockImplementation(async (_winId: string, tabId: string) => {
            created.push(tabId);
            // waveReadyPromise 永不 settle → 每次都靠生产硬超时收场
            return [makeTabView(`${tabId}-attempt${created.length}`).view, false];
        });

        const run = proto.processActionQueue.call(win);
        for (let i = 0; i < 8; i++) {
            await vi.advanceTimersByTimeAsync(ProdInitTimeoutMs);
        }
        await run;

        expect(win.actionQueue.length).toBe(0);
        // 每个 Tab 一次原始尝试 + 一次重试
        expect(created.filter((t) => t === "tab-a").length).toBe(2);
        expect(created.filter((t) => t === "tab-b").length).toBe(2);
        expect(stubs.evictBrokenTabView).toHaveBeenCalled();
        setTabSwitchQueueDecoupleEnabled(true);
    });
});

describe("崩溃自愈滑窗限流", () => {
    it("同 Tab 10s 内最多自动恢复 2 次", () => {
        const t0 = 1_000_000;
        let history: number[] = [];
        const first = evaluateCrashRecovery(history, t0);
        expect(first.allowed).toBe(true);
        history = first.history;

        const second = evaluateCrashRecovery(history, t0 + 2_000);
        expect(second.allowed).toBe(true);
        history = second.history;

        const third = evaluateCrashRecovery(history, t0 + 4_000);
        expect(third.allowed).toBe(false);

        // 滑窗移出后重新放行
        const later = evaluateCrashRecovery(history, t0 + 11_000);
        expect(later.allowed).toBe(true);
    });
});

// cold-tab-switch-perf Pack 2：wave-init 透传契约。
// 主进程把缓存 fullConfig + workspaceId 附到首屏 wave-init 上，渲染器首屏免等
// GetFullConfigCommand、workspace 可与 core objects 并行拉；savedInitOpts（reinit
// 路径重发）必须剥离 fullConfig（体积大且 reinit 用不到）。
describe("initializeTab 透传 fullConfig / workspaceId（Pack 2）", () => {
    const resetFullConfigCache = () => primeFullConfigCache(null as unknown as never);

    afterEach(() => {
        resetFullConfigCache();
    });

    function findWaveInitPayload(view: AnyWindow): Record<string, any> {
        const call = (view.webContents.send as ReturnType<typeof vi.fn>).mock.calls.find(
            (c: unknown[]) => c[0] === "wave-init"
        );
        return call?.[1] ?? null;
    }

    it("缓存命中时 wave-init 携带 fullConfig + workspaceId，savedInitOpts 剥离 fullConfig", async () => {
        const fakeFullConfig = { settings: { "app:theme": "dark" } } as never;
        primeFullConfigCache(fakeFullConfig);
        const win = makeWindowStub({ workspaceId: "ws-passthrough" });
        const { view, resolveReady } = makeTabView("tab-passthrough");

        const init = proto.initializeTab.call(win, view, false);
        for (let i = 0; i < 10; i++) {
            await Promise.resolve();
        }
        resolveReady();
        await init;

        const payload = findWaveInitPayload(view);
        expect(payload).not.toBeNull();
        expect(payload.fullConfig).toBe(fakeFullConfig);
        expect(payload.workspaceId).toBe("ws-passthrough");
        expect(payload.activate).toBe(true);
        // reinit 载荷：不重发大体积 fullConfig，其余字段保留
        expect("fullConfig" in view.savedInitOpts).toBe(false);
        expect(view.savedInitOpts.workspaceId).toBe("ws-passthrough");
        expect(view.savedInitOpts.activate).toBe(false);
    });

    it("缓存为空时不透传 fullConfig（渲染器走 RPC 兜底），workspaceId 仍透传", async () => {
        resetFullConfigCache();
        const win = makeWindowStub({ workspaceId: "ws-nocache" });
        const { view, resolveReady } = makeTabView("tab-nocache");

        const init = proto.initializeTab.call(win, view, false);
        for (let i = 0; i < 10; i++) {
            await Promise.resolve();
        }
        resolveReady();
        await init;

        const payload = findWaveInitPayload(view);
        expect(payload).not.toBeNull();
        expect("fullConfig" in payload).toBe(false);
        expect(payload.workspaceId).toBe("ws-nocache");
        expect("fullConfig" in view.savedInitOpts).toBe(false);
    });

    it("workspaceId 缺失时（异常窗口）不透传，渲染器回落旧路径", async () => {
        resetFullConfigCache();
        const win = makeWindowStub({});
        const { view, resolveReady } = makeTabView("tab-nows");

        const init = proto.initializeTab.call(win, view, false);
        for (let i = 0; i < 10; i++) {
            await Promise.resolve();
        }
        resolveReady();
        await init;

        const payload = findWaveInitPayload(view);
        expect(payload).not.toBeNull();
        expect("workspaceId" in payload).toBe(false);
    });
});
