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
    enableHeavyHydration,
    hideBodyForInit,
    notifyFontsReadyNonBlocking,
    revealBody,
    runTwoPhaseInitWaveLifecycle,
    waitForPaint,
    waitForShellPaint,
} from "@/app/wave/init-boot";
import {
    executeBatchedWorkspaceTabReloads,
    executeCoalescedReinitReloads,
    executeReinitReloads,
    executeWorkspaceTabReloads,
} from "@/app/wave/reinit-wave-executor";
import {
    buildColdInitBatchORefs,
    didReinitObjectsChange,
    planReinitWave,
    planWorkspaceTabReload,
    REINITWAVE_COALESCE_ENABLED,
    shouldSkipReinitRpc,
    splitInitWavePrimeORefs,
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
const pendingExternalOpenPaths: string[] = [];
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

interface HeavyHydrationContext {
    ws: Workspace;
    initialTab: Tab;
    waveWindow: WaveWindow;
    /** 阶段 1 结束时挂上：重型树提交回执的 Promise（App 的 HeavyHydrationSignal 触发） */
    awaitHeavyRender?: () => Promise<void>;
}

/** 重型树提交信号的上限：极端情况下丢了信号也不许把后置补齐（deferred prime）永久卡住 */
const HeavyRenderSignalTimeoutMs = 10_000;

async function initWaveWrap(initOpts: WaveInitOpts) {
    if (savedInitOpts) {
        await reinitWave();
        return;
    }
    savedInitOpts = initOpts;
    const heavyCtx: HeavyHydrationContext = {
        ws: null,
        initialTab: null,
        waveWindow: null,
    };
    // Pack 3（cold-tab-switch-perf）两阶段首屏：
    //   阶段 1（轻壳）：核心对象 + fullConfig + App 轻壳（主题底色 + Tab 框架，
    //     不挂载 TileLayout/Block/TermWrap/WebglAddon）→ reveal → paint → wave-ready；
    //     主进程随即 finalizePositioning 把视图切到 (0,0)，退出 Chromium 后台节流。
    //   阶段 2（水合）：布局 + 首屏块预热 → 打开闸门，下一帧全速挂载重型树。
    // 任何异常路径仍必须 reveal → paint → wave-ready（init-boot 契约，主进程绝不无限等）。
    await runTwoPhaseInitWaveLifecycle(
        () => initWaveShell(initOpts, heavyCtx),
        {
            reveal: () => revealBody(document.body),
            waitForPaint: () => {
                // cold-tab-switch-perf：离屏视图用 waitForShellPaint（rAF 与两拍
                // MessageChannel 竞速），避免 Chromium 1Hz 后台定时器把 100ms 兜底拉成
                // 424~1351ms 空等；视图上屏到 (0,0) 后即刻全速绘制与水合。
                const tPaint = Date.now();
                return waitForShellPaint({
                    flushStyle: () => {
                        void document.body.offsetHeight;
                    },
                }).finally(() => {
                    initLog(`[wave-init-stats] tabId=${initOpts.tabId} paintMs=${Date.now() - tPaint}`);
                });
            },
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
        },
        { hydrateHeavy: () => hydrateWaveHeavy(initOpts, heavyCtx) }
    );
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

/**
 * Pack 3（cold-tab-switch-perf）阶段 1：轻壳首屏。
 *
 * 只做「主题底色 + Tab 框架」需要的事：全局初始化、核心对象（client/window/
 * tab/workspace）、fullConfig；然后把 App 以轻壳形态提交（重块水合闸门此时关闭，
 * 不挂载 TileLayout/Block/TermWrap/WebglAddon），等轻壳提交完成即返回。
 * 调用方随即 reveal → paint → wave-ready，主进程 finalizePositioning 把视图切到
 * (0,0) 退出 Chromium 后台节流，阶段 2（hydrateWaveHeavy）才开始全速水合。
 *
 * 兼容性：primaryStartupTab 与普通冷切走同一条两阶段路径；需要终端内容的测试
 * 场景等闸门打开后的重型树提交（heavyCtx.notifyHeavyRender）即可。
 */
async function initWaveShell(initOpts: WaveInitOpts, heavyCtx: HeavyHydrationContext) {
    // Pack 2（cold-tab-switch-perf）：initOpts 可能携带主进程透传的 fullConfig，
    // 不能再整体 JSON.stringify（会把整份配置打进日志）。
    initLog(
        `Init Wave tabId=${initOpts.tabId} windowId=${initOpts.windowId} fullConfigPassthrough=${initOpts.fullConfig != null} workspaceIdPassthrough=${initOpts.workspaceId != null}`
    );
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

    // Pack 2（cold-tab-switch-perf）阶段耗时打点：waveapp.log 检索 [wave-init-stats]。
    // 各段均为毫秒整数；Pack 3 起阶段 1 只含 coreObjectsMs / firstRenderMs（轻壳），
    // primeMs / heavyHydrationMs 由阶段 2（hydrateWaveHeavy）补上，
    // paintMs 由 initWaveWrap 的 waitForPaint 钩子补上。
    const t0 = Date.now();
    // Pack 2：主进程透传的 fullConfig 直接入 atom + 应用主题（免等
    // GetFullConfigCommand；运行期配置变化仍由 config 事件保持同步）。
    let fullConfigReady = false;
    if (initOpts.fullConfig != null) {
        globalStore.set(atoms.fullConfigAtom, initOpts.fullConfig);
        syncAppTheme(initOpts.fullConfig?.settings?.["app:theme"]);
        fullConfigReady = true;
    }

    // ensures client/window/workspace are loaded into the cache before rendering
    try {
        // 每步都有硬超时：WS 抖动/后端写争用时这些 RPC 可能永久 pending（E4②），
        // 不能让首屏无限等（超时进 catch，渲染继续走降级路径）。
        // Pack 2：连接状态与 AI 模式配置不再是首屏前置阻塞项 —— 尽早并行触发，
        // 返回后写 atom（订阅组件自动更新），超时/异常仍有兜底。
        void withTimeout(loadConnStatus(), InitRpcTimeoutMs, "loadConnStatus").catch((e) => {
            console.error("loadConnStatus failed", e);
            getApi().sendLog("Error in loadConnStatus " + e.message);
        });
        void withTimeout(
            RpcApi.GetWaveAIModeConfigCommand(TabRpcClient),
            InitRpcTimeoutMs,
            "GetWaveAIModeConfigCommand"
        )
            .then((rtn) => {
                globalStore.set(atoms.waveaiModeConfigAtom, rtn?.configs ?? {});
            })
            .catch((e) => {
                console.error("GetWaveAIModeConfigCommand failed", e);
                getApi().sendLog("Error in GetWaveAIModeConfigCommand " + e.message);
                // 空配置：面板端 Object.keys(空对象) 安全；null 会让 aipanel 崩
                globalStore.set(atoms.waveaiModeConfigAtom, {});
            });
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
        // Pack 2：workspaceId 已知时并入同一批 Promise.all（省一轮串行 RPC）；
        // 未知时保持旧路径（等 waveWindow.workspaceid 后再拉 workspace）。
        // Pack 3：workspace 是轻壳首屏必需项（TabBar 列表），留在阶段 1；
        // layout / 首屏块预热只服务重型树，推迟到阶段 2。
        const workspaceIdKnown = initOpts.workspaceId ?? null;
        const coreLoads: Promise<unknown>[] = [
            WOS.loadAndPinWaveObject<Client>(WOS.makeORef("client", initOpts.clientId)),
            WOS.loadAndPinWaveObject<WaveWindow>(WOS.makeORef("window", initOpts.windowId)),
            WOS.loadAndPinWaveObject<Tab>(WOS.makeORef("tab", initOpts.tabId)),
        ];
        if (workspaceIdKnown != null) {
            coreLoads.push(WOS.loadAndPinWaveObject<Workspace>(WOS.makeORef("workspace", workspaceIdKnown)));
        }
        const coreResults = await withTimeout(Promise.all(coreLoads), InitRpcTimeoutMs, "load core objects");
        const [_client, waveWindow, initialTab] = coreResults as [Client, WaveWindow, Tab];
        // 透传的 workspaceId 与 window 对象不一致（理论不该发生）时退回旧路径重拉
        let ws: Workspace = null;
        if (workspaceIdKnown != null && coreResults.length > 3 && waveWindow?.workspaceid === workspaceIdKnown) {
            ws = coreResults[3] as Workspace;
        }
        if (ws == null && waveWindow?.workspaceid != null) {
            ws = await withTimeout(
                WOS.loadAndPinWaveObject<Workspace>(WOS.makeORef("workspace", waveWindow.workspaceid)),
                InitRpcTimeoutMs,
                "load workspace object"
            );
        }
        initLog(`[wave-init-stats] tabId=${initOpts.tabId} coreObjectsMs=${Date.now() - t0}`);
        // cold-tab-switch-perf：在 root.render 挂载 <TabBar> 之前，把 layout + 当前 Tab 块 +
        // Workspace 全部 tab:* 合并为单次 ObjectService.GetObjects 批量 RPC（~10ms）。
        // 避免 <TabBar> 首帧挂载时瞬间打出 22+ 个散装 GetObject("tab:*") 塞爆 6 连接池，
        // 反手把 Stage 2 的 layout 加载堵死 773~1395ms；同时骨架可直接读 layout 贴合真实分栏。
        if (WAVE_INIT_BATCH_PRIME_ENABLED) {
            const tShellPrime = Date.now();
            const batchORefs = buildColdInitBatchORefs(ws, initialTab);
            if (batchORefs.length > 0) {
                await withTimeout(
                    WOS.primeWaveObjects(batchORefs),
                    InitRpcTimeoutMs,
                    "prime cold init batch"
                ).catch((e) => {
                    console.warn("initWaveShell batch prime failed", e);
                });
            }
            initLog(`[wave-init-stats] tabId=${initOpts.tabId} shellPrimeMs=${Date.now() - tShellPrime}`);
        }
        heavyCtx.ws = ws;
        heavyCtx.initialTab = initialTab;
        heavyCtx.waveWindow = waveWindow;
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
    // Pack 2：透传 fullConfig 已就位时直接渲染；无透传（降级/test）再 RPC 兜底。
    // Pack 3：轻壳首屏必须拿到主题（背景色占位的一部分），仍保持首帧前阻塞。
    if (!fullConfigReady) {
        const fullConfig = await withTimeout(
            RpcApi.GetFullConfigCommand(TabRpcClient),
            InitRpcTimeoutMs,
            "GetFullConfigCommand"
        ).catch((e) => {
            console.error("GetFullConfigCommand failed", e);
            getApi().sendLog("Error in GetFullConfigCommand " + e.message);
            return null;
        });
        console.log("fullconfig", fullConfig);
        if (fullConfig != null) {
            globalStore.set(atoms.fullConfigAtom, fullConfig);
            syncAppTheme(fullConfig?.settings?.["app:theme"]);
        }
    }
    initLog("Wave First Render");
    const tRender = Date.now();
    let firstRenderResolveFn: () => void = null;
    const firstRenderPromise = new Promise<void>((resolve) => {
        firstRenderResolveFn = resolve;
    });
    // Pack 3：重型树提交回执（App 的 HeavyHydrationSignal 在闸门打开后触发）。
    // Promise 在阶段 1 创建，经 heavyCtx.awaitHeavyRender 交给阶段 2 等待。
    let heavyRenderResolveFn: () => void = null;
    const heavyRenderPromise = new Promise<void>((resolve) => {
        heavyRenderResolveFn = resolve;
    });
    heavyCtx.awaitHeavyRender = () => heavyRenderPromise;
    const reactElem = createElement(
        App,
        { onFirstRender: firstRenderResolveFn, onHeavyRender: () => heavyRenderResolveFn() },
        null
    );
    const elem = document.getElementById("main");
    const root = createRoot(elem);
    root.render(reactElem);
    // 轻壳提交完成（此时重块闸门仍关闭，TileLayout/Block/TermWrap 未挂载）。
    await firstRenderPromise;
    initLog(`[wave-init-stats] tabId=${initOpts.tabId} firstRenderMs=${Date.now() - tRender}`);
    console.log("Wave First Render Done");
}

/**
 * Pack 3（cold-tab-switch-perf）阶段 2：重块水合（wave-ready 之后、视图已在 (0,0)）。
 *
 * 顺序：layout（TileLayout 需要）→ 首屏块预热 → enableHeavyHydration 打开闸门 →
 * 等重型树提交回执 → workspace 其他 Tab 的后置补齐。
 * 本阶段任何异常只记日志降级，绝不影响已发出的 wave-ready。
 */
async function hydrateWaveHeavy(initOpts: WaveInitOpts, heavyCtx: HeavyHydrationContext) {
    const { ws, initialTab } = heavyCtx;
    const tHeavy = Date.now();
    initLog("Wave Heavy Hydration");
    // layout 已在阶段 1 批量预热命中时直接复用（0ms，不再二次 RPC）；
    // 若预热失败/关闭开关导致缓存未命中，再走 reloadWaveObject 兜底。
    if (initialTab?.layoutstate != null) {
        const layoutORef = WOS.makeORef("layout", initialTab.layoutstate);
        if (WOS.getObjectValue<LayoutState>(layoutORef) == null) {
            await withTimeout(
                WOS.reloadWaveObject<LayoutState>(layoutORef),
                InitRpcTimeoutMs,
                "load layout object"
            ).catch((e) => {
                console.warn("hydrateWaveHeavy layout load failed", e);
            });
        }
    }
    // 兜底检查：阶段 1 已批量预热时 primeWaveObjects 命中缓存直接跳过（0 次 RPC）；
    // 阶段 1 预热失败时在这里补拉首屏块。
    const tPrime = Date.now();
    let deferredPrimeORefs: string[] = null;
    if (WAVE_INIT_BATCH_PRIME_ENABLED) {
        const primePlan = splitInitWavePrimeORefs(ws, initialTab);
        await withTimeout(
            WOS.primeWaveObjects(primePlan.firstScreenORefs),
            InitRpcTimeoutMs,
            "prime initial tab blocks"
        ).catch((e) => {
            console.warn("initWave prime failed", e);
        });
        deferredPrimeORefs = primePlan.deferredORefs;
    } else {
        loadAllWorkspaceTabs(ws);
    }
    initLog(`[wave-init-stats] tabId=${initOpts.tabId} primeMs=${Date.now() - tPrime}`);
    // 视图刚通过 wave-ready 被主进程切到 (0,0)：让出一帧（上限 50ms），确保前台先完整绘出
    // 一帧带动画的骨架并脱离 Chromium 后台节流，随后全速水合 TileLayout/Block/TermWrap。
    await waitForPaint({ timeoutMs: 50 });
    enableHeavyHydration();
    // 等重型树提交回执（HeavyHydrationSignal 的 onHeavyRender）。带硬上限：
    // 信号丢失（理论不会：闸门开着时 App 一定挂载信号组件）也不许把后置补齐永久卡住。
    await withTimeout(
        heavyCtx.awaitHeavyRender?.() ?? Promise.resolve(),
        HeavyRenderSignalTimeoutMs,
        "heavy render signal"
    ).catch((e) => {
        console.warn("heavy render signal not observed", e);
        getApi().sendLog("Error waiting heavy render signal " + (e?.message ?? e));
    });
    initLog(`[wave-init-stats] tabId=${initOpts.tabId} heavyHydrationMs=${Date.now() - tHeavy}`);
    // Pack 2：重型树已提交，补齐 workspace 其他 Tab 的 tab:*（不阻塞）
    if (deferredPrimeORefs != null && deferredPrimeORefs.length > 0) {
        void withTimeout(WOS.primeWaveObjects(deferredPrimeORefs), InitRpcTimeoutMs, "deferred prime").catch((e) => {
            console.warn("initWave deferred prime failed", e);
        });
    }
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
