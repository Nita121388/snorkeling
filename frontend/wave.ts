// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Country flag emoji polyfill — must run BEFORE any React rendering.
// On Windows, Segoe UI Emoji has no flag glyphs; this polyfill injects a
// Twemoji-based font face so 🇨🇳🇺🇸🇯🇵 etc. render as actual flags.
// Uses a local copy of TwemojiCountryFlags.woff2 (copied to public/fonts/)
// so it works offline / without CDN. The polyfill auto-detects via canvas
// whether flags are missing and only injects on affected platforms.
import { polyfillCountryFlagEmojis } from "country-flag-emoji-polyfill";
polyfillCountryFlagEmojis("Twemoji Country Flags", "fonts/TwemojiCountryFlags.woff2");

import { App } from "@/app/app";
import { registerBuiltinViews } from "@/app/block/builtinviews";
import { ensureMonacoLoaded, setMonacoTheme } from "@/app/monaco/monaco-env";
import { loadBadges } from "@/app/store/badge";
import { GlobalModel } from "@/app/store/global-model";
import {
    globalRefocus,
    registerBuilderGlobalKeys,
    registerControlShiftStateUpdateHandler,
    registerElectronReinjectKeyHandler,
    registerGlobalKeys,
} from "@/app/store/keymodel";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { makeBuilderRouteId, makeTabRouteId } from "@/app/store/wshrouter";
import { initWshrpc, TabRpcClient } from "@/app/store/wshrpcutil";
import { initCollapsedTabIdsSync } from "@/app/tab/tab-collapse-state";
import { initOpenedThisLaunchTabIdsSync } from "@/app/tab/tab-open-state";
import { applyAppTheme, resolveAppTheme } from "@/app/theme-mode";
import {
    hideBodyForInit,
    notifyFontsReadyNonBlocking,
    revealBody,
    runInitWaveLifecycle,
    waitForPaint,
} from "@/app/wave/init-boot";
import {
    executeBatchedWorkspaceTabReloads,
    executeCoalescedReinitReloads,
    executeReinitReloads,
    executeWorkspaceTabReloads,
} from "@/app/wave/reinit-wave-executor";
import {
    buildInitWavePrimeORefs,
    didReinitObjectsChange,
    planReinitWave,
    planWorkspaceTabReload,
    REINITWAVE_COALESCE_ENABLED,
    shouldSkipReinitRpc,
    WAVE_INIT_BATCH_PRIME_ENABLED,
} from "@/app/wave/reinit-wave-plan";
import { clearOptimisticActiveTab } from "@/app/tab/tab-optimistic-active";
import { globalWS } from "@/app/store/ws";
import { BuilderApp } from "@/builder/builder-app";
import { getLayoutModelForStaticTab } from "@/layout/index";
import { countersClear, countersPrint } from "@/store/counters";
import {
    atoms,
    getApi,
    globalStore,
    initGlobal,
    initGlobalWaveEventSubs,
    loadConnStatus,
    subscribeToConnEvents,
} from "@/store/global";
import { activeTabIdAtom } from "@/store/tab-model";
import * as WOS from "@/store/wos";
import { loadFonts } from "@/util/fontutil";
import { setKeyUtilPlatform } from "@/util/keyutil";
import { isMacOS, setMacOSVersion } from "@/util/platformutil";
import { createElement } from "react";
import { createRoot } from "react-dom/client";

registerBuiltinViews();

const platform = getApi().getPlatform();
document.title = `Wave Terminal`;
let savedInitOpts: WaveInitOpts = null;

// Paths handed to us by the OS ("Open with Snorkeling") that arrived before the
// wave environment finished initializing. Flushed once first render completes.
let pendingExternalOpenPaths: string[] = [];
let externalOpenFlushScheduled = false;

(window as any).WOS = WOS;
(window as any).globalStore = globalStore;
(window as any).globalAtoms = atoms;
(window as any).RpcApi = RpcApi;
(window as any).isFullScreen = false;
(window as any).countersPrint = countersPrint;
(window as any).countersClear = countersClear;
(window as any).getLayoutModelForStaticTab = getLayoutModelForStaticTab;
(window as any).modalsModel = modalsModel;

function updateZoomFactor(zoomFactor: number) {
    console.log("update zoomfactor", zoomFactor);
    document.documentElement.style.setProperty("--zoomfactor", String(zoomFactor));
    document.documentElement.style.setProperty("--zoomfactor-inv", String(1 / zoomFactor));
}

function syncUpdaterStatus() {
    try {
        const status = getApi().getUpdaterStatus();
        if (status != null) {
            globalStore.set(atoms.updaterStatusAtom, status);
        }
    } catch (e) {
        console.log("failed to sync updater status", e);
    }
}

function syncAppTheme(mode: string) {
    const appTheme = resolveAppTheme(mode);
    applyAppTheme(appTheme);
    setMonacoTheme(appTheme);
}

function scheduleUpdaterStatusSync() {
    syncUpdaterStatus();
    setTimeout(syncUpdaterStatus, 1000);
    setTimeout(syncUpdaterStatus, 5000);
}

// 首屏关键 RPC 的硬上限：后端 SQLite 单连接（SetMaxOpenConns(1)）在高频写入争用时
// 会把 object 读取拖到 context deadline exceeded（E4②），不能让首屏无限等
const InitRpcTimeoutMs = 5000;

/** 等一个 RPC，超时后 reject（timer 必清，不许泄漏） */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> = null;
    return Promise.race([
        promise,
        new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => {
                reject(new Error(`${label} timed out after ${timeoutMs}ms`));
            }, timeoutMs);
        }),
    ]).finally(() => {
        clearTimeout(timer);
    });
}

function initLog(message: string): void {
    getApi().sendLog(message);
    console.log(message);
}

/** initWave 失败时的最后一块屏：可重试的错误提示（Reload 按钮），绝不能留空 #main */
function renderInitErrorFallback(err: unknown): void {
    try {
        const elem = document.getElementById("main");
        if (elem == null) {
            return;
        }
        const message = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
        elem.replaceChildren();
        const wrapper = document.createElement("div");
        wrapper.setAttribute(
            "style",
            "padding:32px;color:#c3c8c2;font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;"
        );
        const title = document.createElement("h2");
        title.textContent = "App failed to initialize";
        const detail = document.createElement("pre");
        detail.setAttribute("style", "white-space:pre-wrap;opacity:0.7;font-size:12px;");
        detail.textContent = message;
        const button = document.createElement("button");
        button.setAttribute("style", "margin-top:16px;padding:8px 16px;cursor:pointer;");
        button.textContent = "Reload";
        button.addEventListener("click", () => {
            window.location.reload();
        });
        wrapper.append(title, detail, button);
        elem.appendChild(wrapper);
    } catch (renderErr) {
        // 兑底本身失败也不许把 wave-ready 吞掉（由 runInitWaveLifecycle 保证）
        console.error("render init error fallback failed", renderErr);
    }
}

async function initBare() {
    getApi().sendLog("Init Bare");
    syncAppTheme("system");
    hideBodyForInit(document.body);
    getApi().onExternalOpenPaths((paths) => {
        pendingExternalOpenPaths.push(...paths);
        if (!savedInitOpts && !isWaveFullyReady()) {
            return;
        }
        flushExternalOpenPaths();
    });
    getApi().onWaveInit(initWaveWrap);
    getApi().onBuilderInit(initBuilderWrap);
    setKeyUtilPlatform(platform);
    loadFonts();
    updateZoomFactor(getApi().getZoomFactor());
    getApi().onZoomFactorChange((zoomFactor) => {
        updateZoomFactor(zoomFactor);
    });
    // "ready"（主进程 initPromise 的闸门）不再被 9.47MB 字体加载阻塞：
    // 注册完监听器就发；字体就绪只作为后置动作（日志）
    notifyFontsReadyNonBlocking(
        typeof document !== "undefined" ? (document as { fonts?: FontFaceSet }).fonts : null,
        () => {
            initLog("Init Bare Done");
            getApi().setWindowInitStatus("ready");
        },
        () => {
            initLog("Init Bare Fonts Ready");
        }
    );
}

// HTML 解析早于脚本执行完成时（罕见但真实存在），DOMContentLoaded 已经错过，
// 再挂监听器就永远不会触发 —— 退化为直接执行
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
        void initBare();
    });
} else {
    void initBare();
}

// The wave env is only usable once first render completed (set wave-ready). Before
// that we can't open preview blocks, so we buffer external-open requests.
let waveFullyReady = false;
function isWaveFullyReady(): boolean {
    return waveFullyReady;
}

function flushExternalOpenPaths() {
    if (externalOpenFlushScheduled || pendingExternalOpenPaths.length === 0) {
        return;
    }
    externalOpenFlushScheduled = true;
    setTimeout(() => {
        externalOpenFlushScheduled = false;
        if (!isWaveFullyReady()) {
            return;
        }
        const paths = pendingExternalOpenPaths.splice(0, pendingExternalOpenPaths.length);
        for (const p of paths) {
            import("@/app/view/preview/file-link-navigation").then(({ openPathInPreview }) => {
                openPathInPreview(p).catch((e) => console.error("external-open failed for", p, e));
            });
        }
    }, 0);
}

async function initWaveWrap(initOpts: WaveInitOpts) {
    if (savedInitOpts) {
        await reinitWave();
        return;
    }
    savedInitOpts = initOpts;
    // 任何异常路径都必须发 wave-ready：否则主进程 waveReadyPromise 永远等不到，
    // processActionQueue 死锁、整窗 Tab 切换全部失效（E4②）
    await runInitWaveLifecycle(() => initWave(initOpts), {
        reveal: () => revealBody(document.body),
        waitForPaint: () => waitForPaint(),
        sendWaveReady: () => {
            waveFullyReady = true;
            flushExternalOpenPaths();
            getApi().setWindowInitStatus("wave-ready");
        },
        renderFallbackError: (err) => renderInitErrorFallback(err),
        logError: (message, err) => {
            getApi().sendLog(
                `${message} ${err instanceof Error ? err.message : String(err)}\n${err instanceof Error ? (err.stack ?? "") : ""}`
            );
            console.error(message, err);
        },
    });
}

// 上次 reinit 见到的 workspace tabids（浅拷贝），用于判断是否需要重刷所有 tab。
// 首帧为 undefined → planWorkspaceTabReload 返回当前 tabids（保持现状语义）。
let lastWsTabIds: readonly string[] | undefined;

// N-1209-perf-tabswitch Pack 2：热切 reinit 轻量化状态。
// - lastReinitOkTs：上次对账成功时间（2s 未断连短冷却窗口的基准）；
// - lastReinitWsReconnectTimes：上次对账时 globalWS 的重连计数，变了 = 中途断连过，必须重新对账；
// - lastReinitCachedIds：上次对账确认的 workspaceId / layoutId（单批合并 prime 的依据）。
let lastReinitOkTs = 0;
let lastReinitWsReconnectTimes = 0;
let lastReinitCachedIds: { workspaceId: string; layoutId: string } = { workspaceId: null, layoutId: null };

/** 5 个核心对象的版本快照（key = "otype:oid"），didReinitObjectsChange 的 prev 输入。 */
function collectCoreObjectVersions(deps: { clientId: string; windowId: string; tabId: string }): Map<string, number> {
    const prev = new Map<string, number>();
    const orefs = [
        WOS.makeORef("client", deps.clientId),
        WOS.makeORef("window", deps.windowId),
        WOS.makeORef("tab", deps.tabId),
        lastReinitCachedIds.workspaceId != null ? WOS.makeORef("workspace", lastReinitCachedIds.workspaceId) : null,
        lastReinitCachedIds.layoutId != null ? WOS.makeORef("layout", lastReinitCachedIds.layoutId) : null,
    ];
    for (const oref of orefs) {
        if (oref == null) continue;
        const obj = WOS.getObjectValue<any>(oref);
        if (obj != null && typeof obj.version === "number") {
            prev.set(oref, obj.version);
        }
    }
    return prev;
}

async function reinitWave() {
    console.log("Reinit Wave");
    getApi().sendLog("Reinit Wave");

    // 入口第 0 帧（任何 await 之前）：先可见、可交互，再对账。
    // 热切的视觉反馈不应等 5 次 RPC 往返（0.0.148 实测 backend p50=35ms、p90=368ms）。
    // 旧实现把 revealBody / wave-ready / globalRefocus(50ms 延迟) 全压在 finally。
    clearOptimisticActiveTab();
    revealBody(document.body);
    getApi().setWindowInitStatus("wave-ready");
    requestAnimationFrame(() => {
        globalRefocus();
    });

    // We use this hack to prevent a flicker of the previously-hovered tab when this view was last active.
    document.body.classList.add("nohover");
    requestAnimationFrame(() =>
        setTimeout(() => {
            document.body.classList.remove("nohover");
        }, 100)
    );

    const deps = { clientId: savedInitOpts.clientId, windowId: savedInitOpts.windowId, tabId: savedInitOpts.tabId };
    let initialTab: Tab = null;

    // 2s 未断连短冷却：刚对账过且 WS 一直在线 → 0 次 HTTP，只同步 updater 状态
    if (
        REINITWAVE_COALESCE_ENABLED &&
        shouldSkipReinitRpc({
            now: Date.now(),
            lastSuccessTs: lastReinitOkTs,
            wsOpen: globalWS != null && globalWS.open === true,
            wsReconnectedSinceLast: globalWS != null && globalWS.reconnectTimes !== lastReinitWsReconnectTimes,
        })
    ) {
        scheduleUpdaterStatusSync();
        return;
    }

    try {
        const plan = planReinitWave(deps);
        const prevVersions = collectCoreObjectVersions(deps);
        const exec = {
            makeORef: WOS.makeORef,
            reloadWaveObject: WOS.reloadWaveObject,
            primeWaveObjects: WOS.primeWaveObjects,
            getCachedObject: (oref: string) => WOS.getObjectValue<any>(oref),
        };
        // 5 次单件 reload → 1 次批量 GetObjects（cachedIds 缺失时自动回退逐项路径）
        const results = await executeCoalescedReinitReloads(deps, lastReinitCachedIds, exec);

        const ws = results.get("workspace") as Workspace;
        initialTab = results.get("tab") as Tab;
        const waveWindow = results.get("window") as WaveWindow;

        const tabIdsToReload = planWorkspaceTabReload(lastWsTabIds, ws?.tabids);
        lastWsTabIds = ws?.tabids ? [...ws.tabids] : undefined;
        // N 次单件 tab reload → 1 次批量 prime（tabIdsToReload 为 null 时一次都不发）
        void executeBatchedWorkspaceTabReloads(tabIdsToReload, exec);

        // 只有核心对象 version / tabids 真变化才递增 reinitVersion：
        // 每次递增都会触发 TabBar.setSizeAndPosition 的同步 DOM 测量。
        const coreObjectsChanged = didReinitObjectsChange(
            prevVersions,
            [results.get("client"), waveWindow, initialTab, ws, results.get("layout")],
            tabIdsToReload != null
        );
        if (coreObjectsChanged) {
            globalStore.set(atoms.reinitVersion, globalStore.get(atoms.reinitVersion) + 1);
        }
        scheduleUpdaterStatusSync();

        if (waveWindow?.workspaceid != null && initialTab?.layoutstate != null) {
            lastReinitCachedIds = { workspaceId: waveWindow.workspaceid, layoutId: initialTab.layoutstate };
        }
        lastReinitOkTs = Date.now();
        if (globalWS != null) {
            lastReinitWsReconnectTimes = globalWS.reconnectTimes;
        }
    } catch (e) {
        // 单个 reload 超时（如 context deadline exceeded）只记日志，不许把
        // setWindowInitStatus("wave-ready") 与 globalRefocus 一起吞掉
        getApi().sendLog("Error in reinitWave " + e.message + "\n" + e.stack);
        console.error("Error in reinitWave", e);
    } finally {
        if (initialTab != null) {
            document.title = `Wave Terminal - ${initialTab.name}`;
        }
    }
}

function loadAllWorkspaceTabs(ws: Workspace) {
    if (ws == null || !ws.tabids?.length) {
        return;
    }
    ws.tabids?.forEach((tabid) => {
        WOS.getObjectValue<Tab>(WOS.makeORef("tab", tabid));
    });
}

async function initWave(initOpts: WaveInitOpts) {
    getApi().sendLog("Init Wave " + JSON.stringify(initOpts));
    const globalInitOpts: GlobalInitOptions = {
        tabId: initOpts.tabId,
        clientId: initOpts.clientId,
        windowId: initOpts.windowId,
        platform,
        environment: "renderer",
        primaryTabStartup: initOpts.primaryTabStartup,
    };
    console.log("Wave Init", globalInitOpts);
    globalStore.set(activeTabIdAtom, initOpts.tabId);
    await GlobalModel.getInstance().initialize(globalInitOpts);
    initGlobal(globalInitOpts);
    (window as any).globalAtoms = atoms;

    // Init WPS event handlers
    const globalWS = initWshrpc(makeTabRouteId(initOpts.tabId));
    (window as any).globalWS = globalWS;
    (window as any).TabRpcClient = TabRpcClient;

    // ensures client/window/workspace are loaded into the cache before rendering
    try {
        // 每步都有硬超时：WS 抖动/后端写争用时这些 RPC 可能永久 pending（E4②），
        // 不能让首屏无限等（超时进 catch，渲染继续走降级路径）
        await withTimeout(loadConnStatus(), InitRpcTimeoutMs, "loadConnStatus");
        // 徽章是装饰性数据，不阻塞首屏
        void loadBadges().catch((e) => {
            console.error("loadBadges failed", e);
        });
        initGlobalWaveEventSubs(initOpts);
        subscribeToConnEvents();
        if (isMacOS()) {
            const macOSVersion = await withTimeout(
                RpcApi.MacOSVersionCommand(TabRpcClient),
                InitRpcTimeoutMs,
                "MacOSVersionCommand"
            );
            setMacOSVersion(macOSVersion);
        }
        const [_client, waveWindow, initialTab] = await withTimeout(
            Promise.all([
                WOS.loadAndPinWaveObject<Client>(WOS.makeORef("client", initOpts.clientId)),
                WOS.loadAndPinWaveObject<WaveWindow>(WOS.makeORef("window", initOpts.windowId)),
                WOS.loadAndPinWaveObject<Tab>(WOS.makeORef("tab", initOpts.tabId)),
            ]),
            InitRpcTimeoutMs,
            "load core objects"
        );
        const [ws, _layoutState] = await withTimeout(
            Promise.all([
                WOS.loadAndPinWaveObject<Workspace>(WOS.makeORef("workspace", waveWindow.workspaceid)),
                WOS.reloadWaveObject<LayoutState>(WOS.makeORef("layout", initialTab.layoutstate)),
            ]),
            InitRpcTimeoutMs,
            "load workspace objects"
        );
        // N-1209-perf-tabswitch Pack 2：冷切一次性批量预热。
        // 旧路径：loadAllWorkspaceTabs 逐个发 N 次 GetObject("tab:*")，随后 root.render
        // 挂载当前页 13~26 个 Block 又逐个发 GetObject("block:*")，40+ 个独立请求
        // 塞满 6 连接池（实测排队 608~643ms）。这里 1 次批量 GetObjects 全部拉齐，
        // 首帧即拥有完整数据；失败静默（单件懒加载仍是兜底）。
        if (WAVE_INIT_BATCH_PRIME_ENABLED) {
            await withTimeout(
                WOS.primeWaveObjects(buildInitWavePrimeORefs(ws, initialTab)),
                InitRpcTimeoutMs,
                "prime workspace tabs and blocks"
            ).catch((e) => {
                console.warn("initWave prime failed", e);
            });
        } else {
            loadAllWorkspaceTabs(ws);
        }
        // 记录首次对账依据：workspaceId / layoutId（reinitWave 单批合并 prime 用）
        if (waveWindow?.workspaceid != null && initialTab?.layoutstate != null) {
            lastReinitCachedIds = { workspaceId: waveWindow.workspaceid, layoutId: initialTab.layoutstate };
        }
        WOS.wpsSubscribeToObject(WOS.makeORef("workspace", waveWindow.workspaceid));
        document.title = `Wave Terminal - ${initialTab.name}`; // TODO update with tab name change
    } catch (e) {
        console.error("Failed initialization error", e);
        getApi().sendLog("Error in initialization (wave.ts, loading required objects) " + e.message + "\n" + e.stack);
    }
    registerGlobalKeys();
    registerElectronReinjectKeyHandler();
    registerControlShiftStateUpdateHandler();
    initOpenedThisLaunchTabIdsSync();
    initCollapsedTabIdsSync();
    // W2-1（性能）：不再在首帧渲染前加载 Monaco（monaco-editor + 语言 contribution +
    // 6 个 worker）。编辑器真正渲染时由 monaco-react 懒加载壳自行拉起；主题由
    // monaco-env 轻量桩记账，首次加载完成后统一应用。
    // 两个配置 RPC 并行 + 各自带超时；单份失败不拦首屏（保持旧值/降级为空配置）
    const [fullConfig, waveaiModeConfig] = await Promise.all([
        withTimeout(RpcApi.GetFullConfigCommand(TabRpcClient), InitRpcTimeoutMs, "GetFullConfigCommand").catch((e) => {
            console.error("GetFullConfigCommand failed", e);
            getApi().sendLog("Error in GetFullConfigCommand " + e.message);
            return null;
        }),
        withTimeout(RpcApi.GetWaveAIModeConfigCommand(TabRpcClient), InitRpcTimeoutMs, "GetWaveAIModeConfigCommand")
            .then((rtn) => rtn?.configs ?? {})
            .catch((e) => {
                console.error("GetWaveAIModeConfigCommand failed", e);
                getApi().sendLog("Error in GetWaveAIModeConfigCommand " + e.message);
                // 空配置：面板端 Object.keys(空对象) 安全；null 会让 aipanel 崩
                return {};
            }),
    ]);
    console.log("fullconfig", fullConfig);
    if (fullConfig != null) {
        globalStore.set(atoms.fullConfigAtom, fullConfig);
        syncAppTheme(fullConfig?.settings?.["app:theme"]);
    }
    globalStore.set(atoms.waveaiModeConfigAtom, waveaiModeConfig);
    console.log("Wave First Render");
    let firstRenderResolveFn: () => void = null;
    const firstRenderPromise = new Promise<void>((resolve) => {
        firstRenderResolveFn = resolve;
    });
    const reactElem = createElement(App, { onFirstRender: firstRenderResolveFn }, null);
    const elem = document.getElementById("main");
    const root = createRoot(elem);
    root.render(reactElem);
    await firstRenderPromise;
    console.log("Wave First Render Done");
    // wave-ready 的发送时机统一交给 initWaveWrap 的生命周期（先恢复可见性 + 等一帧），
    // 否则切屏瞬间还会露 1~2 帧黑底（E3 的另一半）
    scheduleUpdaterStatusSync();
}

async function initBuilderWrap(initOpts: BuilderInitOpts) {
    try {
        await initBuilder(initOpts);
    } catch (e) {
        getApi().sendLog("Error in initBuilder " + e.message + "\n" + e.stack);
        console.error("Error in initBuilder", e);
    } finally {
        document.body.style.visibility = null;
        document.body.style.opacity = null;
        document.body.classList.remove("is-transparent");
    }
}

async function initBuilder(initOpts: BuilderInitOpts) {
    getApi().sendLog("Init Builder " + JSON.stringify(initOpts));
    const globalInitOpts: GlobalInitOptions = {
        clientId: initOpts.clientId,
        windowId: initOpts.windowId,
        platform,
        environment: "renderer",
        builderId: initOpts.builderId,
    };
    console.log("Tsunami Builder Init", globalInitOpts);
    await GlobalModel.getInstance().initialize(globalInitOpts);
    initGlobal(globalInitOpts);
    (window as any).globalAtoms = atoms;

    const globalWS = initWshrpc(makeBuilderRouteId(initOpts.builderId));
    (window as any).globalWS = globalWS;
    (window as any).TabRpcClient = TabRpcClient;
    await loadConnStatus();

    let appIdToUse: string = null;
    try {
        const oref = WOS.makeORef("builder", initOpts.builderId);
        const rtInfo = await RpcApi.GetRTInfoCommand(TabRpcClient, { oref });
        if (rtInfo && rtInfo["builder:appid"]) {
            appIdToUse = rtInfo["builder:appid"];
        }
    } catch (e) {
        console.log("Could not load saved builder appId from rtinfo:", e);
    }

    document.title = appIdToUse ? `WaveApp Builder (${appIdToUse})` : "WaveApp Builder";

    globalStore.set(atoms.builderAppId, appIdToUse);

    const _client = await WOS.loadAndPinWaveObject<Client>(WOS.makeORef("client", initOpts.clientId));

    registerBuilderGlobalKeys();
    registerElectronReinjectKeyHandler();
    // W2-1：Builder 面重度使用代码编辑器，保持启动即加载（与旧行为一致），
    // 只是 API 换成非阻塞语义的 ensureMonacoLoaded。
    await ensureMonacoLoaded();
    const fullConfig = await RpcApi.GetFullConfigCommand(TabRpcClient);
    console.log("fullconfig", fullConfig);
    globalStore.set(atoms.fullConfigAtom, fullConfig);
    syncAppTheme(fullConfig?.settings?.["app:theme"]);
    const waveaiModeConfig = await RpcApi.GetWaveAIModeConfigCommand(TabRpcClient);
    globalStore.set(atoms.waveaiModeConfigAtom, waveaiModeConfig.configs);

    console.log("Tsunami Builder First Render");
    let firstRenderResolveFn: () => void = null;
    const firstRenderPromise = new Promise<void>((resolve) => {
        firstRenderResolveFn = resolve;
    });
    const reactElem = createElement(BuilderApp, { initOpts, onFirstRender: firstRenderResolveFn }, null);
    const elem = document.getElementById("main");
    const root = createRoot(elem);
    root.render(reactElem);
    await firstRenderPromise;
    console.log("Tsunami Builder First Render Done");
}
