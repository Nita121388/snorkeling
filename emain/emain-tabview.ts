// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { RpcApi } from "@/app/store/wshclientapi";
import { adaptFromElectronKeyEvent, checkKeyPressed } from "@/util/keyutil";
import { CHORD_TIMEOUT } from "@/util/sharedconst";
import { nativeTheme, Rectangle, shell, WebContentsView } from "electron";
import { createNewWaveWindow, getFullConfigCached, getWaveWindowById } from "emain/emain-window";
import path from "path";
import { configureAuthKeyRequestInjection } from "./authkey";
import { setWasActive } from "./emain-activity";
import { getElectronAppBasePath, isDevVite, unamePlatform } from "./emain-platform";
import {
    decreaseZoomLevel,
    handleCtrlShiftFocus,
    handleCtrlShiftState,
    increaseZoomLevel,
    resetZoomLevel,
    shFrameNavHandler,
    shNavHandler,
} from "./emain-util";
import { ElectronWshClient } from "./emain-wsh";

function handleWindowsMenuAccelerators(
    waveEvent: WaveKeyboardEvent,
    tabView: WaveTabView,
    fullConfig: FullConfigType
): boolean {
    const waveWindow = getWaveWindowById(tabView.waveWindowId);

    if (checkKeyPressed(waveEvent, "Ctrl:Shift:n")) {
        createNewWaveWindow();
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:Shift:r")) {
        tabView.webContents.reloadIgnoringCache();
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:v")) {
        const ctrlVPaste = fullConfig?.settings?.["app:ctrlvpaste"];
        const shouldPaste = ctrlVPaste ?? true;
        if (!shouldPaste) {
            return false;
        }
        tabView.webContents.paste();
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:0")) {
        resetZoomLevel(tabView.webContents);
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:=") || checkKeyPressed(waveEvent, "Ctrl:Shift:=")) {
        increaseZoomLevel(tabView.webContents);
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:-") || checkKeyPressed(waveEvent, "Ctrl:Shift:-")) {
        decreaseZoomLevel(tabView.webContents);
        return true;
    }

    if (checkKeyPressed(waveEvent, "F11")) {
        if (waveWindow) {
            waveWindow.setFullScreen(!waveWindow.isFullScreen());
        }
        return true;
    }

    for (let i = 1; i <= 9; i++) {
        if (checkKeyPressed(waveEvent, `Alt:Ctrl:${i}`)) {
            const workspaceNum = i - 1;
            RpcApi.WorkspaceListCommand(ElectronWshClient).then((workspaceList) => {
                if (workspaceList && workspaceNum < workspaceList.length) {
                    const workspace = workspaceList[workspaceNum];
                    if (waveWindow) {
                        waveWindow.switchWorkspace(workspace.workspacedata.oid);
                    }
                }
            });
            return true;
        }
    }

    if (checkKeyPressed(waveEvent, "Alt:Shift:i")) {
        tabView.webContents.toggleDevTools();
        return true;
    }

    return false;
}

function getSystemShouldUseDarkColors(): boolean {
    try {
        return nativeTheme?.shouldUseDarkColors ?? true;
    } catch {
        return true;
    }
}

export function computeBgColor(fullConfig: FullConfigType, systemDark?: boolean): string {
    const settings = fullConfig?.settings;
    const isTransparent = settings?.["window:transparent"] ?? false;
    const isBlur = !isTransparent && (settings?.["window:blur"] ?? false);
    if (isTransparent || isBlur) {
        return "#00000000";
    }
    const themeMode = settings?.["app:theme"];
    if (themeMode === "light") {
        return "#f2eee5";
    }
    if (themeMode === "monochrome") {
        return "#f7f6f3";
    }
    if (themeMode === "dark") {
        return "#222222";
    }
    const useDark = systemDark ?? getSystemShouldUseDarkColors();
    return useDark ? "#222222" : "#f2eee5";
}

const wcIdToWaveTabMap = new Map<number, WaveTabView>();

export function getWaveTabViewByWebContentsId(webContentsId: number): WaveTabView {
    if (webContentsId == null) {
        return null;
    }
    return wcIdToWaveTabMap.get(webContentsId);
}

export class WaveTabView extends WebContentsView {
    waveWindowId: string; // this will be set for any tabviews that are initialized. (unset for the hot spare)
    isActiveTab: boolean;
    isWaveAIOpen: boolean;
    private _waveTabId: string; // always set, WaveTabViews are unique per tab
    lastUsedTs: number; // ts milliseconds
    createdTs: number; // ts milliseconds
    initPromise: Promise<void>;
    initResolve: () => void;
    private initReject: (err: Error) => void;
    savedInitOpts: WaveInitOpts;
    waveReadyPromise: Promise<void>;
    waveReadyResolve: () => void;
    private waveReadyReject: (err: Error) => void;
    isInitialized: boolean = false;
    isWaveReady: boolean = false;
    isDestroyed: boolean = false;
    // 渲染进程 OOM/崩溃不会销毁 WebContents（isDestroyed() 仍为 false，"destroyed"
    // 永不触发），必须自己记账：isDead 的视图不得再流入热备/缓存/屏幕
    isDead: boolean = false;
    // initializeTab 期间置 true：保护新视图不被 LRU 驱逐（驱逐一个未就绪视图 = 用户看到黑屏）
    isInitializing: boolean = false;
    keyboardChordMode: boolean = false;
    resetChordModeTimeout: NodeJS.Timeout = null;

    constructor(fullConfig: FullConfigType) {
        console.log("createBareTabView");
        super({
            webPreferences: {
                preload: path.join(getElectronAppBasePath(), "preload", "index.cjs"),
                webviewTag: true,
            },
        });
        this.createdTs = Date.now();
        this.isWaveAIOpen = false;
        this.savedInitOpts = null;
        this.initPromise = new Promise((resolve, reject) => {
            this.initResolve = resolve;
            this.initReject = reject;
        });
        // 影子 catch（两个）：
        //   ① markDead 主动 reject 时，闲置的 HotSpareTab 不能把拒绝变成主进程的
        //      UnhandledPromiseRejection；
        //   ② `.then(...)` 会派生新 promise，拒绝会被转递下去 ——— 所以派生链自己也要
        //      在拒绝分支上吞掉（否则 vitest/node 会报 unhandled rejection）。
        this.initPromise.then(
            () => {
                this.isInitialized = true;
                console.log("tabview init", Date.now() - this.createdTs + "ms");
                // 不在预热完成后翻回 setBackgroundThrottling(true)：146 实测运行时
                // 动态翻转会导致后续离屏/上屏周期触发 Chromium disable_hidden_ 失步闪黑
            },
            () => {}
        );
        this.initPromise.catch(() => {});
        this.waveReadyPromise = new Promise((resolve, reject) => {
            this.waveReadyResolve = resolve;
            this.waveReadyReject = reject;
        });
        this.waveReadyPromise.then(
            () => {
                this.isWaveReady = true;
            },
            () => {}
        );
        this.waveReadyPromise.catch(() => {});
        const wcId = this.webContents.id;
        wcIdToWaveTabMap.set(wcId, this);
        // 保持 Chromium 默认后台节流（true），不调用 setBackgroundThrottling(false)：
        // 146/147 实测关闭后台节流会激活 Electron disable_hidden.patch 并让多个离屏
        // WebContentsView 在核显上抢占合成器，导致停留页面时整窗反复黑一下恢复。
        if (isDevVite) {
            // dev workaround: on some Windows machines Chromium fails to resolve `localhost` (DNS err vs ::1 / DoH),
            // causing appMain to crash with ERR_NAME_NOT_RESOLVED. Force IPv4 loopback so no DNS is involved.
            const devUrl = (process.env.ELECTRON_RENDERER_URL || "").replace(/\/\/localhost(?=[:/]|$)/, "//127.0.0.1");
            this.webContents.loadURL(`${devUrl}/index.html`).catch((err) => {
                console.log("[error] tabview loadURL failed", err);
                this.markDead("load-error");
            });
        } else {
            this.webContents.loadFile(path.join(getElectronAppBasePath(), "frontend", "index.html")).catch((err) => {
                console.log("[error] tabview loadFile failed", err);
                this.markDead("load-error");
            });
        }
        this.webContents.on("destroyed", () => {
            wcIdToWaveTabMap.delete(wcId);
            removeWaveTabView(this.waveTabId);
            this.isDestroyed = true;
        });
        // -3 = ERR_ABORTED：正常导航取消（reload / 用户改道）不是加载失败，
        // 子框架失败也不影响主页面 —— 只有主框架真失败才判死
        this.webContents.on(
            "did-fail-load",
            (_e, errorCode: number, errorDescription: string, _url: string, isMainFrame: boolean) => {
                if (!isMainFrame || errorCode === -3) {
                    return;
                }
                console.log("[error] tabview did-fail-load", this.waveTabId, errorCode, errorDescription);
                handleTabViewRendererGone(this, { reason: `did-fail-load:${errorCode}` });
            }
        );
        this.webContents.on("render-process-gone", (_e, details: { reason?: string }) => {
            handleTabViewRendererGone(this, details);
        });
        this.setBackgroundColor(computeBgColor(fullConfig));
    }

    /** 刷新原生视图底色以对齐当前主题（HotSpareTab 预建期间主题可能已切换） */
    syncBackgroundColor(fullConfig: FullConfigType): void {
        if (fullConfig == null) {
            return;
        }
        try {
            this.setBackgroundColor(computeBgColor(fullConfig));
        } catch (e) {
            // mock 或已销毁视图忽略
        }
    }

    /**
     * 视图是否还可信：未显式销毁、未判死、webContents 存活且未 crash。
     * 渲染进程 OOM 后 Electron 不会销毁 WebContents，所以除了 isDestroyed
     * 还必须看 isDead / isCrashed。
     */
    isHealthy(): boolean {
        if (this.isDestroyed || this.isDead) {
            return false;
        }
        const wc = this.webContents;
        if (wc == null) {
            return false;
        }
        try {
            if (wc.isDestroyed()) {
                return false;
            }
            if (typeof wc.isCrashed === "function" && wc.isCrashed()) {
                return false;
            }
        } catch (e) {
            return false;
        }
        return true;
    }

    /**
     * 判死（幂等）：让未 settle 的 init/wave-ready promise reject，
     * 这样等着它的 initializeTab / processActionQueue 能立即失败而不是永久挂起。
     */
    markDead(reason: string): void {
        if (this.isDead) {
            return;
        }
        this.isDead = true;
        console.log("[error] tabview dead", this.waveTabId, reason);
        const err = new Error(`tabview dead: ${reason}`);
        try {
            this.initReject?.(err);
        } catch (e) {
            // reject 已 settle 的 promise 是 no-op，这里只防意外
        }
        try {
            this.waveReadyReject?.(err);
        } catch (e) {
            // 同上
        }
        try {
            wcIdToWaveTabMap.delete(this.webContents?.id);
        } catch (e) {
            // ignore
        }
    }

    /** 后台节流开关：true=允许节流（闲置），false=全速（初始化期/上屏） */
    setBackgroundThrottling(enabled: boolean): void {
        try {
            this.webContents?.setBackgroundThrottling?.(enabled);
        } catch (e) {
            // 老 Electron / 特殊环境下可能没有该方法
        }
    }

    get waveTabId(): string {
        return this._waveTabId;
    }

    set waveTabId(waveTabId: string) {
        this._waveTabId = waveTabId;
    }

    setKeyboardChordMode(mode: boolean) {
        this.keyboardChordMode = mode;
        if (mode) {
            if (this.resetChordModeTimeout) {
                clearTimeout(this.resetChordModeTimeout);
            }
            this.resetChordModeTimeout = setTimeout(() => {
                this.keyboardChordMode = false;
            }, CHORD_TIMEOUT);
        } else {
            if (this.resetChordModeTimeout) {
                clearTimeout(this.resetChordModeTimeout);
                this.resetChordModeTimeout = null;
            }
        }
    }

    positionTabOnScreen(winBounds: Rectangle) {
        const curBounds = this.getBounds();
        if (
            curBounds.width == winBounds.width &&
            curBounds.height == winBounds.height &&
            curBounds.x == 0 &&
            curBounds.y == 0
        ) {
            return;
        }
        this.setBounds({ x: 0, y: 0, width: winBounds.width, height: winBounds.height });
    }

    positionTabOffScreen(winBounds: Rectangle) {
        const curBounds = this.getBounds();
        if (
            curBounds.width == winBounds.width &&
            curBounds.height == winBounds.height &&
            curBounds.x == -15000 &&
            curBounds.y == -15000
        ) {
            return;
        }
        this.setBounds({
            x: -15000,
            y: -15000,
            width: winBounds.width,
            height: winBounds.height,
        });
        // 禁止在 positionTabOffScreen / positionTabOnScreen 动态切换 setBackgroundThrottling：
        // ① initializeTab 先设 false 后调 positionTabOffScreen 会被反手改回 true，导致离屏首帧被节流（100ms 假就绪上屏闪黑）；
        // ② 活视图反复翻转会触发 Electron disable_hidden.patch / FrameEvictor 可见性失步，切 Tab/回焦偶发闪黑。
    }

    isOnScreen() {
        const bounds = this.getBounds();
        return bounds.x == 0 && bounds.y == 0;
    }

    destroy() {
        console.log("destroy tab", this.waveTabId);
        removeWaveTabView(this.waveTabId);
        if (!this.isDestroyed) {
            this.webContents?.close();
        }
        this.isDestroyed = true;
    }
}

// win32 下 10 个缓存 Tab + 1 个热备 = 最多 11 个完整 Chromium 渲染进程，
// 在内存紧绷的主力机上会反复触发 OOM（E2）进而不断激活僵尸视图路径，
// 所以默认下调；`window:maxtabcachesize` 配置项仍然具有最高优先级
let MaxCacheSize = unamePlatform === "win32" ? 6 : 10;
const wcvCache = new Map<string, WaveTabView>();

export function setMaxTabCacheSize(size: number) {
    console.log("setMaxTabCacheSize", size);
    MaxCacheSize = size;
}

export function getWaveTabView(waveTabId: string): WaveTabView | undefined {
    const rtn = wcvCache.get(waveTabId);
    if (rtn) {
        rtn.lastUsedTs = Date.now();
    }
    return rtn;
}

function tryEvictEntry(waveTabId: string): boolean {
    const tabView = wcvCache.get(waveTabId);
    if (!tabView) {
        return false;
    }
    if (tabView.isActiveTab) {
        return false;
    }
    // 正在初始化的视图不能驱逐（正在 wave-init 的渲染器被杀 = 用户看到黑屏）
    if (tabView.isInitializing) {
        return false;
    }
    const lastUsedDiff = Date.now() - tabView.lastUsedTs;
    if (lastUsedDiff < 1000) {
        return false;
    }
    const ww = getWaveWindowById(tabView.waveWindowId);
    if (!ww) {
        // this shouldn't happen, but if it does, just destroy the tabview
        console.log("[error] WaveWindow not found for WaveTabView", tabView.waveTabId);
        tabView.destroy();
        return true;
    } else {
        // will trigger a destroy on the tabview
        ww.removeTabView(tabView.waveTabId, false);
        return true;
    }
}

function checkAndEvictCache(): void {
    const excess = wcvCache.size - MaxCacheSize;
    if (excess <= 0) {
        return;
    }
    const candidates = Array.from(wcvCache.values())
        .filter((tabView) => !tabView.isActiveTab)
        .sort((a, b) => a.lastUsedTs - b.lastUsedTs);
    let evicted = 0;
    for (let i = 0; i < candidates.length && evicted < excess; i++) {
        if (tryEvictEntry(candidates[i].waveTabId)) {
            evicted++;
        }
    }
}

export function clearTabCache() {
    const wcVals = Array.from(wcvCache.values());
    for (let i = 0; i < wcVals.length; i++) {
        const tabView = wcVals[i];
        tryEvictEntry(tabView.waveTabId);
    }
}

// returns [tabview, initialized]
export async function getOrCreateWebViewForTab(waveWindowId: string, tabId: string): Promise<[WaveTabView, boolean]> {
    let tabView = getWaveTabView(tabId);
    if (tabView != null && !tabView.isHealthy()) {
        // 渲染进程已死但 WebContents 未销毁：复用 = 永久黑屏（E2），必须驱逐后冷建
        console.log("[error] cached tabview unhealthy, evicting and recreating", tabId);
        evictBrokenTabView(tabId, tabView);
        try {
            tabView.destroy();
        } catch (e) {
            console.log("[error] destroying unhealthy tabview failed", e);
        }
        tabView = null;
    }
    if (tabView) {
        return [tabView, true];
    }
    // W2-1（启动去重）：每个新 Tab 创建时不再单独发 GetFullConfigCommand，
    // 复用主进程启动期取回的 fullConfig（带 TTL 失效）。
    const fullConfig = await getFullConfigCached();
    tabView = getSpareTab(fullConfig);
    tabView.waveWindowId = waveWindowId;
    tabView.lastUsedTs = Date.now();
    setWaveTabView(tabId, tabView);
    tabView.waveTabId = tabId;
    tabView.webContents.on("will-navigate", shNavHandler);
    tabView.webContents.on("will-frame-navigate", shFrameNavHandler);
    tabView.webContents.on("did-attach-webview", (event, wc) => {
        wc.setWindowOpenHandler((details) => {
            if (wc == null || wc.isDestroyed() || tabView.webContents == null || tabView.webContents.isDestroyed()) {
                return { action: "deny" };
            }
            tabView.webContents.send("webview-new-window", wc.id, details);
            return { action: "deny" };
        });
    });
    tabView.webContents.on("before-input-event", (e, input) => {
        const waveEvent = adaptFromElectronKeyEvent(input);
        // console.log("WIN bie", tabView.waveTabId.substring(0, 8), waveEvent.type, waveEvent.code);
        handleCtrlShiftState(tabView.webContents, waveEvent);
        setWasActive(true);
        if (input.type == "keyDown" && tabView.keyboardChordMode) {
            e.preventDefault();
            tabView.setKeyboardChordMode(false);
            tabView.webContents.send("reinject-key", waveEvent);
            return;
        }

        if (unamePlatform === "win32" && input.type == "keyDown") {
            if (handleWindowsMenuAccelerators(waveEvent, tabView, fullConfig)) {
                e.preventDefault();
                return;
            }
        }
    });
    tabView.webContents.setWindowOpenHandler(({ url, frameName }) => {
        if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("file://")) {
            console.log("openExternal fallback", url);
            shell.openExternal(url);
        }
        console.log("window-open denied", url);
        return { action: "deny" };
    });
    tabView.webContents.on("blur", () => {
        handleCtrlShiftFocus(tabView.webContents, false);
    });
    configureAuthKeyRequestInjection(tabView.webContents.session);
    return [tabView, false];
}

export function setWaveTabView(waveTabId: string, wcv: WaveTabView): void {
    if (waveTabId == null) {
        return;
    }
    wcvCache.set(waveTabId, wcv);
    checkAndEvictCache();
}

function removeWaveTabView(waveTabId: string): void {
    if (waveTabId == null) {
        return;
    }
    wcvCache.delete(waveTabId);
}

/**
 * 驱逐一个坏掉的缓存视图（初始化失败回滚 / 崩溃清理共用）。
 * 只在缓存里还是同一个实例时才删，避免误删已被替换的新视图。
 */
export function evictBrokenTabView(waveTabId: string, tabView: WaveTabView): void {
    if (waveTabId == null) {
        return;
    }
    if (wcvCache.get(waveTabId) === tabView) {
        wcvCache.delete(waveTabId);
    }
}

let HotSpareTab: WaveTabView = null;

// 热备重建退避：OOM 死亡后立即重建会加剧内存压力（刚 OOM 就再造一个完整渲染进程）
const HotSpareRebuildDelayMs = 1000;
const HotSpareOomRebuildDelayMs = 3000;

// —— Pack 1（P0）：HotSpareTab 错峰重建 ——
//
// 旧行为：getSpareTab() 交出热备后立刻 `setTimeout(ensureHotSpareTab, 500)` ——
// 恰好撞上当前冷 Tab 首屏初始化最吃资源的阶段（新起渲染进程 + 加载 bundle 实测
// 2.5s~5s），两个渲染进程抢 CPU / 磁盘 I/O，把 wave-ready 拖到 4~8s。
//
// 新行为：借出热备时不再抢跑；改为等这个冷 Tab 的 waveReadyPromise settle
// （正常就绪 / 失败 reject 都算）之后再延迟 HotSpareAfterColdReadyDelayMs 重建。
// 单定时器去重 + 兼底定时器：渲染进程挂死导致 waveReadyPromise 永不 settle 时，
// 热备槽位也不能永久为空（否则下一发冷切又要现场新建渲染进程）。
export const HotSpareAfterColdReadyDelayMs = 1000;
export const HotSparePostColdFallbackMs = 15000;

let hotSpareColdTimer: ReturnType<typeof setTimeout> = null;
let hotSpareFallbackTimer: ReturnType<typeof setTimeout> = null;
let hotSpareColdConfig: FullConfigType = null;

/** 触发一次错峰重建：清掉两个定时器后用记下的 fullConfig（缺失时现取）ensureHotSpareTab */
function fireHotSpareRebuild(): void {
    if (hotSpareColdTimer != null) {
        clearTimeout(hotSpareColdTimer);
        hotSpareColdTimer = null;
    }
    if (hotSpareFallbackTimer != null) {
        clearTimeout(hotSpareFallbackTimer);
        hotSpareFallbackTimer = null;
    }
    const cfg = hotSpareColdConfig;
    hotSpareColdConfig = null;
    if (cfg != null) {
        ensureHotSpareTab(cfg);
        return;
    }
    getFullConfigCached()
        .then((fullConfig) => ensureHotSpareTab(fullConfig))
        .catch((e) => {
            console.log("[error] hot spare rebuild after cold ready failed", e);
        });
}

/** 仅测试/诊断：清掉错峰重建的两个定时器（崩溃退避的 scheduleHotSpareRebuild 不受影响） */
export function cancelHotSpareSchedule(): void {
    if (hotSpareColdTimer != null) {
        clearTimeout(hotSpareColdTimer);
        hotSpareColdTimer = null;
    }
    if (hotSpareFallbackTimer != null) {
        clearTimeout(hotSpareFallbackTimer);
        hotSpareFallbackTimer = null;
    }
    hotSpareColdConfig = null;
}

/** 仅测试/诊断：错峰重建是否已挂上定时器 */
export function hasPendingHotSpareRebuild(): boolean {
    return hotSpareColdTimer != null || hotSpareFallbackTimer != null;
}

/**
 * 错峰重建：等 view 的 waveReadyPromise settle（就绪 / 失败都算）之后再延迟
 * delayMs 重建 HotSpareTab。单定时器去重：连续多次冷切只保留最后一次的重备计时。
 */
export function scheduleHotSpareAfterColdReady(
    view: WaveTabView,
    fullConfig: FullConfigType = null,
    delayMs: number = HotSpareAfterColdReadyDelayMs
): void {
    if (fullConfig != null) {
        hotSpareColdConfig = fullConfig;
    }
    // 兼底只挂一次：waveReadyPromise 可能永不 settle（渲染进程挂死 / 视图被提前销毁）
    if (hotSpareFallbackTimer == null) {
        hotSpareFallbackTimer = setTimeout(() => {
            hotSpareFallbackTimer = null;
            console.log("hot spare rebuild fallback (wave-ready never settled)");
            fireHotSpareRebuild();
        }, HotSparePostColdFallbackMs);
    }
    const arm = () => {
        if (hotSpareColdTimer != null) {
            clearTimeout(hotSpareColdTimer);
        }
        hotSpareColdTimer = setTimeout(() => {
            hotSpareColdTimer = null;
            fireHotSpareRebuild();
        }, Math.max(0, delayMs));
    };
    const ready = view?.waveReadyPromise;
    if (ready != null && typeof ready.then === "function") {
        // 成功/失败分支都要重建：markDead reject 的坏视图不能让热备槽位永久为空
        ready.then(arm, arm);
    } else {
        arm();
    }
}

function scheduleHotSpareRebuild(delayMs: number): void {
    setTimeout(() => {
        getFullConfigCached()
            .then((fullConfig) => ensureHotSpareTab(fullConfig))
            .catch((e) => {
                console.log("[error] hot spare rebuild failed", e);
            });
    }, delayMs);
}

/**
 * 渲染进程死亡 / 主框架加载失败的统一清理入口（幂等）。
 *
 * - 死的是 HotSpareTab：摘掉槽位、销毁、退避重建（OOM 退避更久）
 * - 死的是 wcvCache 里的 Tab：驱逐并通知所属窗口（窗口自己决定要不要重建当前 Tab）
 */
export function handleTabViewRendererGone(tabView: WaveTabView, details: { reason?: string }): void {
    if (tabView == null || tabView.isDead) {
        return;
    }
    const reason = details?.reason != null ? `render-process-gone:${details.reason}` : "render-process-gone:unknown";
    tabView.markDead(reason);
    if (tabView === HotSpareTab) {
        console.log("[error] hot spare tab died, discarding", details?.reason);
        HotSpareTab = null;
        try {
            tabView.destroy();
        } catch (e) {
            console.log("[error] destroying dead hot spare failed", e);
        }
        scheduleHotSpareRebuild(details?.reason === "oom" ? HotSpareOomRebuildDelayMs : HotSpareRebuildDelayMs);
        return;
    }
    evictBrokenTabView(tabView.waveTabId, tabView);
    const waveWindow = getWaveWindowById(tabView.waveWindowId);
    if (waveWindow == null) {
        try {
            tabView.destroy();
        } catch (e) {
            console.log("[error] destroying dead tabview failed", e);
        }
        return;
    }
    try {
        waveWindow.handleTabViewGone(tabView, reason);
    } catch (e) {
        console.log("[error] window.handleTabViewGone failed", e);
    }
}

/** 仅供测试/诊断：当前热备槽位（可能为 null） */
export function getHotSpareTab(): WaveTabView {
    return HotSpareTab;
}

export function ensureHotSpareTab(fullConfig: FullConfigType) {
    console.log("ensureHotSpareTab");
    if (HotSpareTab == null) {
        HotSpareTab = new WaveTabView(fullConfig);
    }
}

export function getSpareTab(fullConfig: FullConfigType): WaveTabView {
    // 僵尸热备不得发出去：它已经死了，但 webContents 还没 Destroyed（E1）
    if (HotSpareTab != null && !HotSpareTab.isHealthy()) {
        console.log("getSpareTab: hot spare unhealthy, discarding");
        const dead = HotSpareTab;
        HotSpareTab = null;
        try {
            dead.destroy();
        } catch (e) {
            console.log("[error] destroying unhealthy hot spare failed", e);
        }
    }
    // Pack 1：移除无条件的 `setTimeout(ensureHotSpareTab, 500)` 抢跑重建 ——
    // 那恰好撞上冷 Tab 首屏初始化最吃资源的阶段。改为借出视图的 waveReadyPromise
    // settle 之后延迟重建（见 scheduleHotSpareAfterColdReady）。
    if (HotSpareTab != null) {
        const rtn = HotSpareTab;
        HotSpareTab = null;
        console.log("getSpareTab: returning hotspare");
        scheduleHotSpareAfterColdReady(rtn, fullConfig);
        return rtn;
    } else {
        console.log("getSpareTab: creating new tab");
        const rtn = new WaveTabView(fullConfig);
        scheduleHotSpareAfterColdReady(rtn, fullConfig);
        return rtn;
    }
}

// resetTabViewsForBackendRespawn is called right after a respawned wavesrv is
// ready: the pre-loaded HotSpareTab renderer still holds the old (dead) random
// port, so destroy it (the next getSpareTab recreates it against the new
// port), and hand back the still-alive cached tab views so the caller can
// refresh their sessions and reload each of them exactly once.
export function resetTabViewsForBackendRespawn(): WaveTabView[] {
    if (HotSpareTab != null) {
        try {
            console.log("respawn: destroying hot spare tab (stale endpoint)");
            HotSpareTab.destroy();
        } catch (e) {
            console.log("respawn: error destroying hot spare tab", e);
        }
        HotSpareTab = null;
    }
    const aliveTabViews: WaveTabView[] = [];
    for (const tabView of wcvCache.values()) {
        if (tabView == null || tabView.isDestroyed || tabView.isDead) {
            continue;
        }
        if (tabView.webContents != null && !tabView.webContents.isDestroyed()) {
            aliveTabViews.push(tabView);
        }
    }
    return aliveTabViews;
}
