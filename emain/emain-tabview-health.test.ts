// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 「打开新 Tab / 冷 Tab 容易黑屏」P0 契约（根因 1：崩溃视图无人清理）。
//
// 真机实锤（design/plans/new-tab-black-screen-fix-2026-12-07.md §1 E1/E2）：
//   render-process-gone { reason: 'oom' } 之后 Electron **不会**销毁 WebContents，
//   所以 `isDestroyed()` 仍为 false、"destroyed" 事件永不触发 —— 僵尸 HotSpareTab 被
//   原样发给新 Tab，wcvCache 里的僵尸被摆到屏幕最前，两者都是永久黑屏。
//
// 这组用例锁死：健康态判定 / 死亡 reject（且不产生 unhandled rejection）/
// 僵尸驱逐与重建退避 / did-fail-load 不误杀普通导航 / 初始化期免 LRU 驱逐 /
// 后台节流开关。

type Handler = (...args: any[]) => void;

// vi.mock 工厂会被提升到文件顶部：所有被工厂引用的东西都必须来自 vi.hoisted。
const H = vi.hoisted(() => {
    let idCounter = 1000;
    const loadState = { nextLoadBehavior: "resolve" as "resolve" | "reject" };

    class MockWebContentsView {
        bounds = { x: 0, y: 0, width: 800, height: 600 };
        crashed = false;
        handlers = new Map<string, Handler[]>();
        setBoundsSpy = vi.fn((b: { x: number; y: number; width: number; height: number }) => {
            this.bounds = { ...b };
        });
        setBackgroundColor = vi.fn();
        webContents = {
            id: ++idCounter,
            handlers: new Map<string, Handler[]>(),
            send: vi.fn(),
            loadURL: vi.fn(() => Promise.resolve()),
            loadFile: vi.fn(() =>
                loadState.nextLoadBehavior === "reject" ? Promise.reject(new Error("load failed")) : Promise.resolve()
            ),
            close: vi.fn(),
            setZoomFactor: vi.fn(),
            setWindowOpenHandler: vi.fn(),
            isDestroyed: vi.fn(() => false),
            isCrashed: (): boolean => this.crashed,
            setBackgroundThrottling: vi.fn(),
            session: {},
            on(ev: string, handler: Handler) {
                const list = this.handlers.get(ev) ?? [];
                list.push(handler);
                this.handlers.set(ev, list);
            },
            emit(ev: string, ...args: any[]) {
                for (const handler of this.handlers.get(ev) ?? []) {
                    handler({}, ...args);
                }
            },
        };

        getBounds() {
            return { ...this.bounds };
        }

        setBounds(b: { x: number; y: number; width: number; height: number }) {
            this.setBoundsSpy(b);
        }
    }

    return {
        MockWebContentsView,
        loadState,
        removeTabViewMock: vi.fn(),
        handleTabViewGoneMock: vi.fn(),
    };
});

const removeTabViewMock = H.removeTabViewMock;
const handleTabViewGoneMock = H.handleTabViewGoneMock;
const loadState = H.loadState;

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/util/keyutil", () => ({ adaptFromElectronKeyEvent: vi.fn(), checkKeyPressed: vi.fn(() => false) }));
vi.mock("@/util/sharedconst", () => ({ CHORD_TIMEOUT: 1000 }));
vi.mock("electron", () => ({ shell: { openExternal: vi.fn() }, WebContentsView: H.MockWebContentsView, net: {} }));
vi.mock("emain/emain-window", () => ({
    createNewWaveWindow: vi.fn(),
    getFullConfigCached: vi.fn(async () => ({ settings: {} })),
    getWaveWindowById: vi.fn(() => ({
        removeTabView: (tabId: string) => H.removeTabViewMock(tabId),
        handleTabViewGone: (tabView: unknown, reason: string) => H.handleTabViewGoneMock(tabView, reason),
    })),
}));
vi.mock("./authkey", () => ({ configureAuthKeyRequestInjection: vi.fn() }));
vi.mock("./emain-activity", () => ({ setWasActive: vi.fn() }));
vi.mock("./emain-platform", () => ({
    getElectronAppBasePath: vi.fn(() => "/app"),
    isDevVite: false,
    unamePlatform: "win32",
}));
vi.mock("./emain-util", () => ({
    decreaseZoomLevel: vi.fn(),
    handleCtrlShiftFocus: vi.fn(),
    handleCtrlShiftState: vi.fn(),
    increaseZoomLevel: vi.fn(),
    resetZoomLevel: vi.fn(),
    shFrameNavHandler: vi.fn(),
    shNavHandler: vi.fn(),
}));
vi.mock("./emain-wsh", () => ({ ElectronWshClient: {} }));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    cancelHotSpareSchedule,
    clearTabCache,
    computeBgColor,
    ensureHotSpareTab,
    getHotSpareTab,
    getOrCreateWebViewForTab,
    getSpareTab,
    getWaveTabView,
    handleTabViewRendererGone,
    hasPendingHotSpareRebuild,
    HotSpareAfterColdReadyDelayMs,
    HotSparePostColdFallbackMs,
    setMaxTabCacheSize,
    setWaveTabView,
    WaveTabView,
} from "./emain-tabview";

type MockView = WaveTabView & {
    webContents: any;
    setBoundsSpy: ReturnType<typeof vi.fn>;
    setBackgroundColor: ReturnType<typeof vi.fn>;
};

function asMock(view: WaveTabView): MockView {
    return view as unknown as MockView;
}

function makeTab(tabId: string, opts?: { active?: boolean; lastUsedTs?: number }): MockView {
    const view = new WaveTabView({ settings: {} } as unknown as FullConfigType);
    view.waveTabId = tabId;
    view.waveWindowId = "win-1";
    view.isActiveTab = !!opts?.active;
    view.lastUsedTs = opts?.lastUsedTs ?? Date.now();
    return asMock(view);
}

function emitGone(view: MockView, details: Record<string, unknown> = { reason: "oom", exitCode: -536870904 }) {
    view.webContents.emit("render-process-gone", details);
}

const fullConfig = { settings: {} } as unknown as FullConfigType;

beforeEach(() => {
    removeTabViewMock.mockReset();
    handleTabViewGoneMock.mockReset();
});

afterEach(() => {
    cancelHotSpareSchedule();
    setMaxTabCacheSize(10);
    clearTabCache();
    // 清掉可能残留的热备（否则用例之间互相污染）
    const spare = getHotSpareTab();
    if (spare != null) {
        (spare as unknown as MockView).webContents.emit("render-process-gone", { reason: "test-reset" });
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("WaveTabView 健康态与死亡语义", () => {
    it("markDead 让 initPromise / waveReadyPromise reject、isHealthy()=false，且不产生 unhandled rejection", async () => {
        const view = makeTab("tab-dead");
        const initCatch = vi.fn();
        const readyCatch = vi.fn();
        view.initPromise.catch(initCatch);
        view.waveReadyPromise.catch(readyCatch);

        expect(view.isHealthy()).toBe(true);
        view.markDead("unit-test");

        await Promise.resolve();
        await Promise.resolve();
        expect(view.isDead).toBe(true);
        expect(view.isHealthy()).toBe(false);
        expect(initCatch).toHaveBeenCalledTimes(1);
        expect(readyCatch).toHaveBeenCalledTimes(1);
        // 幂等：重复调用不再 reject（也不会把已 settle 的 promise 翻面）
        view.markDead("unit-test-again");
        expect(view.isDead).toBe(true);
    });

    it("webContents.isCrashed() 为 true 时 isHealthy()=false", () => {
        const view = makeTab("tab-crashed");
        view.webContents.isCrashed = () => true;
        expect(view.isHealthy()).toBe(false);
    });

    it("loadFile 失败 → 标记为 dead（load-error 出口，不再让僵尸视图流入热备/缓存）", async () => {
        loadState.nextLoadBehavior = "reject";
        try {
            const view = makeTab("tab-loadfail");
            await Promise.resolve();
            await Promise.resolve();
            expect(view.isDead).toBe(true);
            expect(view.isHealthy()).toBe(false);
        } finally {
            loadState.nextLoadBehavior = "resolve";
        }
    });
});

describe("did-fail-load 只杀主框架真失败（不误杀普通导航）", () => {
    it("errorCode=-3 (ERR_ABORTED) 主框架取消 / 子框架失败 → 存活", () => {
        const aborted = makeTab("tab-aborted");
        aborted.webContents.emit("did-fail-load", -3, "ERR_ABORTED", "http://x", true);
        expect(aborted.isDead).toBe(false);

        const subframe = makeTab("tab-subframe");
        subframe.webContents.emit("did-fail-load", -105, "ERR_NAME_NOT_RESOLVED", "http://x", false);
        expect(subframe.isDead).toBe(false);
        expect(subframe.isHealthy()).toBe(true);
    });

    it("主框架真失败（非 -3）→ 判死", () => {
        const failed = makeTab("tab-failed");
        failed.webContents.emit("did-fail-load", -105, "ERR_NAME_NOT_RESOLVED", "http://x", true);
        expect(failed.isDead).toBe(true);
    });
});

describe("HotSpareTab 僵尸清理与退避重建", () => {
    it("热备 OOM 死亡后不再被 getSpareTab 复用，且 OOM 退避后重建健康热备", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "log").mockImplementation(() => {});

        ensureHotSpareTab(fullConfig);
        const spare = asMock(getHotSpareTab());
        expect(spare).not.toBeNull();
        expect(spare.isHealthy()).toBe(true);

        emitGone(spare, { reason: "oom", exitCode: -536870904 });
        expect(spare.isDead).toBe(true);
        // 僵尸必须立刻从热备槽位摘掉（否则下一发 getSpareTab 直接把它发给新 Tab）
        expect(getHotSpareTab()).toBeNull();

        // OOM 退避期间不许立刻重建（内存紧绷时再起进程会加剧 OOM 风暴）
        await vi.advanceTimersByTimeAsync(2999);
        expect(getHotSpareTab()).toBeNull();

        await vi.advanceTimersByTimeAsync(2);
        const rebuilt = getHotSpareTab();
        expect(rebuilt).not.toBeNull();
        expect(rebuilt.isHealthy()).toBe(true);
    });

    it("非 OOM 死亡退避 1000ms 重建", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "log").mockImplementation(() => {});

        ensureHotSpareTab(fullConfig);
        const spare = asMock(getHotSpareTab());
        emitGone(spare, { reason: "crashed", exitCode: 139 });
        expect(getHotSpareTab()).toBeNull();

        await vi.advanceTimersByTimeAsync(1001);
        expect(getHotSpareTab()).not.toBeNull();
    });

    it("getSpareTab 发现热备已不健康时丢弃并新建健康视图", () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        ensureHotSpareTab(fullConfig);
        const damaged = asMock(getHotSpareTab());
        damaged.webContents.isCrashed = () => true;

        const handed = asMock(getSpareTab(fullConfig));
        expect(handed).not.toBe(damaged);
        expect(handed.isHealthy()).toBe(true);
        expect(damaged.isDestroyed).toBe(true);
    });
});

describe("Pack 1：HotSpareTab 错峰重建（借出后不再 500ms 抢跑）", () => {
    it("getSpareTab 借出热备后 500ms 不重建；waveReadyPromise settle 后再延迟重建", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "log").mockImplementation(() => {});

        ensureHotSpareTab(fullConfig);
        const handed = asMock(getSpareTab(fullConfig));
        expect(getHotSpareTab()).toBeNull();

        // 旧行为会在 +500ms 立刻拉起下一个渲染进程（正好撞冷 Tab 首屏初始化最吃资源的阶段）
        await vi.advanceTimersByTimeAsync(500);
        expect(getHotSpareTab()).toBeNull();
        await vi.advanceTimersByTimeAsync(900);
        expect(getHotSpareTab()).toBeNull();
        expect(hasPendingHotSpareRebuild()).toBe(true);

        // wave-ready 到达（正常就绪）：仍需等延迟，不得立即重建
        handed.waveReadyResolve();
        await Promise.resolve();
        await Promise.resolve();
        await vi.advanceTimersByTimeAsync(HotSpareAfterColdReadyDelayMs - 1);
        expect(getHotSpareTab()).toBeNull();

        await vi.advanceTimersByTimeAsync(2);
        const rebuilt = getHotSpareTab();
        expect(rebuilt).not.toBeNull();
        expect(rebuilt).not.toBe(handed as unknown as WaveTabView);
        expect(rebuilt.isHealthy()).toBe(true);
        expect(hasPendingHotSpareRebuild()).toBe(false);
    });

    it("waveReadyPromise reject（冷 Tab 初始化失败）也照样延迟重建热备", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "log").mockImplementation(() => {});

        ensureHotSpareTab(fullConfig);
        const handed = asMock(getSpareTab(fullConfig));
        expect(getHotSpareTab()).toBeNull();

        handed.markDead("unit-test-cold-fail");
        await Promise.resolve();
        await Promise.resolve();
        await vi.advanceTimersByTimeAsync(HotSpareAfterColdReadyDelayMs - 1);
        expect(getHotSpareTab()).toBeNull();

        await vi.advanceTimersByTimeAsync(2);
        expect(getHotSpareTab()).not.toBeNull();
        expect(getHotSpareTab().isHealthy()).toBe(true);
    });

    it("兜底：waveReadyPromise 永不 settle（渲染进程挂死/视图被销毁）时兑底定时器拉起热备", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "log").mockImplementation(() => {});

        ensureHotSpareTab(fullConfig);
        getSpareTab(fullConfig);
        expect(getHotSpareTab()).toBeNull();

        // wave-ready 永不到来，1s 延迟计时也从未挂上：只能靠兑底定时器
        await vi.advanceTimersByTimeAsync(HotSpareAfterColdReadyDelayMs);
        expect(getHotSpareTab()).toBeNull();
        await vi.advanceTimersByTimeAsync(HotSparePostColdFallbackMs - HotSpareAfterColdReadyDelayMs - 1);
        expect(getHotSpareTab()).toBeNull();

        await vi.advanceTimersByTimeAsync(2);
        expect(getHotSpareTab()).not.toBeNull();
        expect(getHotSpareTab().isHealthy()).toBe(true);
        expect(hasPendingHotSpareRebuild()).toBe(false);
    });

    it("现场新建视图（无热备可用）同样错峰：不 500ms 抢跑，wave-ready 后延迟重建", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "log").mockImplementation(() => {});

        // 不预建热备 → getSpareTab 现场新建分支
        const handed = asMock(getSpareTab(fullConfig));
        expect(handed.isHealthy()).toBe(true);
        expect(getHotSpareTab()).toBeNull();

        await vi.advanceTimersByTimeAsync(500);
        expect(getHotSpareTab()).toBeNull();

        handed.waveReadyResolve();
        await Promise.resolve();
        await Promise.resolve();
        await vi.advanceTimersByTimeAsync(HotSpareAfterColdReadyDelayMs - 1);
        expect(getHotSpareTab()).toBeNull();
        await vi.advanceTimersByTimeAsync(2);
        expect(getHotSpareTab()).not.toBeNull();
    });
});

describe("wcvCache 僵尸驱逐", () => {
    it("崩溃的缓存 Tab 会从缓存与窗口移除，并通知窗口恢复", () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        const zombie = makeTab("tab-zombie");
        setWaveTabView(zombie.waveTabId, zombie);

        emitGone(zombie, { reason: "oom" });

        expect(getWaveTabView("tab-zombie")).toBeUndefined();
        expect(handleTabViewGoneMock).toHaveBeenCalledTimes(1);
        expect(handleTabViewGoneMock.mock.calls[0][1]).toContain("oom");
        // 不走 removeTabView（那条路径会因 isActiveTab 守卫提前 return），必须直接清缓存
        expect(removeTabViewMock).not.toHaveBeenCalled();
    });

    it("getOrCreateWebViewForTab 命中僵尸缓存时不得复用，必须驱逐并冷建健康视图", async () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        const zombie = makeTab("tab-cold");
        setWaveTabView(zombie.waveTabId, zombie);
        zombie.webContents.isCrashed = () => true;

        const [tabView, initialized] = await getOrCreateWebViewForTab("win-1", "tab-cold");

        expect(tabView).not.toBe(zombie);
        expect(initialized).toBe(false);
        expect(tabView.isHealthy()).toBe(true);
        expect(getWaveTabView("tab-cold")).toBe(tabView as WaveTabView);
        expect(zombie.isDestroyed).toBe(true);
    });

    it("handleTabViewRendererGone 幂等：同一个视图重复上报只清一次缓存", () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        const view = makeTab("tab-once");
        setWaveTabView(view.waveTabId, view);

        handleTabViewRendererGone(view as WaveTabView, { reason: "oom" } as any);
        handleTabViewRendererGone(view as WaveTabView, { reason: "oom" } as any);

        expect(handleTabViewGoneMock).toHaveBeenCalledTimes(1);
    });
});

describe("初始化期免 LRU 驱逐", () => {
    it("isInitializing=true 的视图即使超出缓存上限也不会被驱逐", () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        setMaxTabCacheSize(1);
        const initializing = makeTab("tab-initing", { lastUsedTs: Date.now() - 60_000 });
        initializing.isInitializing = true;
        setWaveTabView(initializing.waveTabId, initializing);

        const other = makeTab("tab-other", { lastUsedTs: Date.now() - 30_000 });
        setWaveTabView(other.waveTabId, other);

        expect(getWaveTabView("tab-initing")).toBeDefined();
        expect(removeTabViewMock).not.toHaveBeenCalledWith("tab-initing");
    });
});

describe("后台节流稳定性（禁止运行时动态翻转，防止 146 闪黑）", () => {
    it("positionTabOffScreen / positionTabOnScreen 不得动态切换 setBackgroundThrottling", () => {
        const view = makeTab("tab-throttle");
        const winBounds = { x: 0, y: 0, width: 1200, height: 800 };
        view.webContents.setBackgroundThrottling.mockClear();

        view.positionTabOffScreen(winBounds);
        view.positionTabOnScreen(winBounds);
        view.positionTabOffScreen(winBounds);

        expect(view.webContents.setBackgroundThrottling).not.toHaveBeenCalled();
    });

    it("initPromise 预热完成后也不得将 setBackgroundThrottling 翻回 true", async () => {
        const view = makeTab("tab-init-throttle");
        view.webContents.setBackgroundThrottling.mockClear();

        view.initResolve();
        await view.initPromise;
        await Promise.resolve();

        expect(view.webContents.setBackgroundThrottling).not.toHaveBeenCalledWith(true);
    });

    it("WaveTabView 构造期不得调用 setBackgroundThrottling(false)（保持默认节流，防止 AMD 核显整窗反复闪黑）", () => {
        const view = makeTab("tab-ctor-throttle");
        expect(view.webContents.setBackgroundThrottling).not.toHaveBeenCalled();
    });
});

describe("主题底色对齐（防浅色/单色主题冷切切屏瞬间闪 #222222 黑底）", () => {
    it("computeBgColor 按 app:theme 与系统明暗返回对应 --main-bg-color", () => {
        expect(computeBgColor({ settings: { "app:theme": "light" } } as any)).toBe("#f2eee5");
        expect(computeBgColor({ settings: { "app:theme": "monochrome" } } as any)).toBe("#f7f6f3");
        expect(computeBgColor({ settings: { "app:theme": "dark" } } as any)).toBe("#222222");
        expect(computeBgColor({ settings: { "app:theme": "system" } } as any, false)).toBe("#f2eee5");
        expect(computeBgColor({ settings: { "app:theme": "system" } } as any, true)).toBe("#222222");
        expect(computeBgColor({ settings: { "window:transparent": true, "app:theme": "light" } } as any)).toBe(
            "#00000000"
        );
        expect(computeBgColor({ settings: { "window:blur": true, "app:theme": "light" } } as any)).toBe("#00000000");
    });

    it("HotSpare 构造后主题变化时，syncBackgroundColor 刷新原生视图底色", () => {
        const view = makeTab("tab-bg-sync");
        view.setBackgroundColor.mockClear();

        view.syncBackgroundColor({ settings: { "app:theme": "light" } } as any);
        expect(view.setBackgroundColor).toHaveBeenCalledWith("#f2eee5");

        view.syncBackgroundColor({ settings: { "app:theme": "monochrome" } } as any);
        expect(view.setBackgroundColor).toHaveBeenCalledWith("#f7f6f3");
    });
});
