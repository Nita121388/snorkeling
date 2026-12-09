// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { RpcApi } from "@/app/store/wshclientapi";
import * as electron from "electron";
import { focusedBuilderWindow, getAllBuilderWindows } from "emain/emain-builder";
import { globalEvents } from "emain/emain-events";
import * as path from "node:path";
import { sprintf } from "sprintf-js";
import * as services from "../frontend/app/store/services";
import { initElectronWshrpc, shutdownWshrpc } from "../frontend/app/store/wshrpcutil-base";
import { fireAndForget, sleep } from "../frontend/util/util";
import { AuthKey, configureAuthKeyRequestInjection } from "./authkey";
import {
    getActivityState,
    getAndClearTermCommandsDurable,
    getAndClearTermCommandsRemote,
    getAndClearTermCommandsRun,
    getAndClearTermCommandsWsl,
    getForceQuit,
    getGlobalIsRelaunching,
    getUserConfirmedQuit,
    setForceQuit,
    setGlobalIsQuitting,
    setGlobalIsStarting,
    setUserConfirmedQuit,
    setWasActive,
    setWasInFg,
} from "./emain-activity";
import { initI18nMain, resolveMainLocale, tmew } from "./emain-i18n";
import { initIpcHandlers } from "./emain-ipc";
import { log } from "./emain-log";
import { initMenuEventSubscriptions, makeAndSetAppMenu, makeDockTaskbar } from "./emain-menu";
import {
    extractOpenPathsFromArgv,
    flushPendingExternalOpenPaths,
    openExternalPathsAtStartup,
    sendExternalOpenPathsToFocusedWindow,
} from "./emain-open";
import {
    checkIfRunningUnderARM64Translation,
    getElectronAppBasePath,
    getElectronAppUnpackedBasePath,
    getWaveConfigDir,
    getWaveDataDir,
    isDev,
    unameArch,
    unamePlatform,
} from "./emain-platform";
import {
    ensureHotSpareTab,
    getWaveTabViewByWebContentsId,
    handleTabViewRendererGone,
    setMaxTabCacheSize,
} from "./emain-tabview";
import {
    getIsWaveSrvDead,
    getWaveSrvProc,
    getWaveSrvReady,
    reloadAllWaveWindows,
    runWaveSrv,
    setRespawnReloadHook,
} from "./emain-wavesrv";
import {
    createBrowserWindow,
    createNewWaveWindow,
    focusedWaveWindow,
    getAllWaveWindows,
    getQuakeWindow,
    getWaveWindowById,
    getWaveWindowByWorkspaceId,
    initCollapsedTabIdsStore,
    initGlobalHotkeyEventSubscription,
    primeFullConfigCache,
    registerGlobalHotkey,
    relaunchBrowserWindows,
    WaveBrowserWindow,
} from "./emain-window";
import { ElectronWshClient, initElectronWshClient } from "./emain-wsh";
import { getLaunchSettings } from "./launchsettings";
import { configureAutoUpdater, isQuittingForUpdate, updater } from "./updater";

const electronApp = electron.app;

if (isDev && process.env.SNORKELING_CDP_PORT) {
    electronApp.commandLine.appendSwitch("remote-debugging-port", process.env.SNORKELING_CDP_PORT);
}
if (unamePlatform === "win32") {
    // 禁用 Windows 原生窗口遮挡追踪：多 WebContentsView 架构下 Chromium 易误判视图被遮挡，
    // 导致视图恢复聚焦或切 Tab 时出现短暂黑屏/空帧
    electronApp.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
}
// N-1209-perf-tabswitch Pack 1：本地回环绕过系统代理探测。
// 只追加 <-loopback>（Chromium 含义：跳过 localhost/127.0.0.1），绝不可全局禁用代理 ——
// <webview> 外网与渲染进程的外部 URL 必须保持系统/Clash 代理行为不变。
// 背景：系统代理/TUN/WPAD 抖动时 ProxyResolutionService 会把本地回环请求阻塞到 30s。
{
    const existingProxyBypass = electronApp.commandLine.getSwitchValue("proxy-bypass-list");
    if (!existingProxyBypass) {
        electronApp.commandLine.appendSwitch("proxy-bypass-list", "<-loopback>");
    } else if (!existingProxyBypass.includes("<-loopback>")) {
        electronApp.commandLine.appendSwitch("proxy-bypass-list", `${existingProxyBypass};<-loopback>`);
    }
}

let confirmQuit = true;

const waveDataDir = getWaveDataDir();
const waveConfigDir = getWaveConfigDir();

// Will be updated after config loads; default to dark for splash
electron.nativeTheme.themeSource = "dark";

console.log = log;
console.log(
    sprintf(
        "snorkeling-app starting, data_dir=%s, config_dir=%s electronpath=%s gopath=%s arch=%s/%s electron=%s",
        waveDataDir,
        waveConfigDir,
        getElectronAppBasePath(),
        getElectronAppUnpackedBasePath(),
        unamePlatform,
        unameArch,
        process.versions.electron
    )
);
if (isDev) {
    console.log("snorkeling-app WAVETERM_DEV set");
}

function handleWSEvent(evtMsg: WSEventType) {
    fireAndForget(async () => {
        console.log("handleWSEvent", evtMsg?.eventtype);
        if (evtMsg.eventtype == "electron:newwindow") {
            console.log("electron:newwindow", evtMsg.data);
            const windowId: string = evtMsg.data;
            const windowData: WaveWindow = (await services.ObjectService.GetObject("window:" + windowId)) as WaveWindow;
            if (windowData == null) {
                return;
            }
            const fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient);
            const newWin = await createBrowserWindow(windowData, fullConfig, {
                unamePlatform,
                isPrimaryStartupWindow: false,
            });
            newWin.show();
        } else if (evtMsg.eventtype == "electron:closewindow") {
            console.log("electron:closewindow", evtMsg.data);
            if (evtMsg.data === undefined) return;
            const ww = getWaveWindowById(evtMsg.data);
            if (ww != null) {
                ww.destroy(); // bypass the "are you sure?" dialog
            }
        } else if (evtMsg.eventtype == "electron:updateactivetab") {
            const activeTabUpdate: { workspaceid: string; newactivetabid: string } = evtMsg.data;
            console.log("electron:updateactivetab", activeTabUpdate);
            const ww = getWaveWindowByWorkspaceId(activeTabUpdate.workspaceid);
            if (ww == null) {
                return;
            }
            // R9.2: 点击路径已经入过同目标的 switchtab（或在执行中）→ 不再重复入队。
            // 动作队列是串行的，同目标重复入队只会白占 [1] 槽位，放大其他点击的排队。
            if (ww.isTabSwitchInFlight(activeTabUpdate.newactivetabid)) {
                return;
            }
            await ww.setActiveTab(activeTabUpdate.newactivetabid, false);
        } else {
            console.log("unhandled electron ws eventtype", evtMsg.eventtype);
        }
    });
}

// we try to set the primary display as index [0]
function getActivityDisplays(): ActivityDisplayType[] {
    const displays = electron.screen.getAllDisplays();
    const primaryDisplay = electron.screen.getPrimaryDisplay();
    const rtn: ActivityDisplayType[] = [];
    for (const display of displays) {
        const adt = {
            width: display.size.width,
            height: display.size.height,
            dpr: display.scaleFactor,
            internal: display.internal,
        };
        if (display.id === primaryDisplay?.id) {
            rtn.unshift(adt);
        } else {
            rtn.push(adt);
        }
    }
    return rtn;
}

async function sendDisplaysTDataEvent() {
    const displays = getActivityDisplays();
    if (displays.length === 0) {
        return;
    }
    const props: TEventProps = {};
    props["display:count"] = displays.length;
    props["display:height"] = displays[0].height;
    props["display:width"] = displays[0].width;
    props["display:dpr"] = displays[0].dpr;
    props["display:all"] = displays;
    try {
        await RpcApi.RecordTEventCommand(
            ElectronWshClient,
            {
                event: "app:display",
                props,
            },
            { noresponse: true }
        );
    } catch (e) {
        console.log("error sending display tdata event", e);
    }
}

function logActiveState() {
    fireAndForget(async () => {
        const astate = getActivityState();
        const activity: ActivityUpdate = { openminutes: 1 };
        const ww = focusedWaveWindow;
        const activeTabView = ww?.activeTabView;
        const isWaveAIOpen = activeTabView?.isWaveAIOpen ?? false;

        if (astate.wasInFg) {
            activity.fgminutes = 1;
        }
        if (astate.wasActive) {
            activity.activeminutes = 1;
        }
        activity.displays = getActivityDisplays();

        const termCmdCount = getAndClearTermCommandsRun();
        if (termCmdCount > 0) {
            activity.termcommandsrun = termCmdCount;
        }
        const termCmdRemoteCount = getAndClearTermCommandsRemote();
        const termCmdWslCount = getAndClearTermCommandsWsl();
        const termCmdDurableCount = getAndClearTermCommandsDurable();

        const props: TEventProps = {
            "activity:activeminutes": activity.activeminutes,
            "activity:fgminutes": activity.fgminutes,
            "activity:openminutes": activity.openminutes,
        };
        if (termCmdCount > 0) {
            props["activity:termcommandsrun"] = termCmdCount;
        }
        if (termCmdRemoteCount > 0) {
            props["activity:termcommands:remote"] = termCmdRemoteCount;
        }
        if (termCmdWslCount > 0) {
            props["activity:termcommands:wsl"] = termCmdWslCount;
        }
        if (termCmdDurableCount > 0) {
            props["activity:termcommands:durable"] = termCmdDurableCount;
        }
        if (astate.wasActive && isWaveAIOpen) {
            props["activity:waveaiactiveminutes"] = 1;
        }
        if (astate.wasInFg && isWaveAIOpen) {
            props["activity:waveaifgminutes"] = 1;
        }

        try {
            await RpcApi.ActivityCommand(ElectronWshClient, activity, { noresponse: true });
            await RpcApi.RecordTEventCommand(
                ElectronWshClient,
                {
                    event: "app:activity",
                    props,
                },
                { noresponse: true }
            );
        } catch (e) {
            console.log("error logging active state", e);
        } finally {
            setWasInFg(ww?.isFocused() ?? false);
            setWasActive(false);
        }
    });
}

// this isn't perfect, but gets the job done without being complicated
function runActiveTimer() {
    logActiveState();
    setTimeout(runActiveTimer, 60000);
}

function hideWindowWithCatch(window: WaveBrowserWindow) {
    if (window == null) {
        return;
    }
    try {
        if (window.isDestroyed()) {
            return;
        }
        window.hide();
    } catch (e) {
        console.log("error hiding window", e);
    }
}

electronApp.on("window-all-closed", () => {
    if (getGlobalIsRelaunching()) {
        return;
    }
    if (unamePlatform !== "darwin") {
        setUserConfirmedQuit(true);
        electronApp.quit();
    }
});
electronApp.on("before-quit", (e) => {
    if (isQuittingForUpdate() || updater?.status == "installing") {
        setGlobalIsQuitting(true);
        updater?.stop();
        return;
    }

    const allWindows = getAllWaveWindows();
    const allBuilders = getAllBuilderWindows();
    if (
        confirmQuit &&
        !getForceQuit() &&
        !getUserConfirmedQuit() &&
        (allWindows.length > 0 || allBuilders.length > 0) &&
        !getIsWaveSrvDead() &&
        !process.env.WAVETERM_NOCONFIRMQUIT
    ) {
        e.preventDefault();
        const choice = electron.dialog.showMessageBoxSync(null, {
            type: "question",
            buttons: [tmew("common:common.cancel"), tmew("common:dialog.confirmQuit.quit")],
            title: tmew("common:dialog.confirmQuit.title"),
            message: tmew("common:dialog.confirmQuit.message"),
            defaultId: 0,
            cancelId: 0,
        });
        if (choice === 0) {
            return;
        }
        setUserConfirmedQuit(true);
        electronApp.quit();
        return;
    }
    setGlobalIsQuitting(true);
    updater?.stop();
    if (unamePlatform == "win32") {
        // win32 doesn't have a SIGINT, so we just let electron die, which
        // ends up killing wavesrv via closing it's stdin.
        return;
    }
    getWaveSrvProc()?.kill("SIGINT");
    shutdownWshrpc();
    if (getForceQuit()) {
        return;
    }
    e.preventDefault();
    for (const window of allWindows) {
        hideWindowWithCatch(window);
    }
    for (const builder of allBuilders) {
        builder.hide();
    }
    if (getIsWaveSrvDead()) {
        console.log("wavesrv is dead, quitting immediately");
        setForceQuit(true);
        electronApp.quit();
        return;
    }
    setTimeout(() => {
        console.log("waiting for wavesrv to exit...");
        setForceQuit(true);
        electronApp.quit();
    }, 3000);
});
process.on("SIGINT", () => {
    console.log("Caught SIGINT, shutting down");
    setUserConfirmedQuit(true);
    electronApp.quit();
});
process.on("SIGHUP", () => {
    console.log("Caught SIGHUP, shutting down");
    setUserConfirmedQuit(true);
    electronApp.quit();
});
process.on("SIGTERM", () => {
    console.log("Caught SIGTERM, shutting down");
    setUserConfirmedQuit(true);
    electronApp.quit();
});
let caughtException = false;
process.on("uncaughtException", (error) => {
    if (caughtException) {
        return;
    }

    // Check if the error is related to QUIC protocol, if so, ignore (can happen with the updater)
    if (error?.message?.includes("net::ERR_QUIC_PROTOCOL_ERROR")) {
        console.log("Ignoring QUIC protocol error:", error.message);
        console.log("Stack Trace:", error.stack);
        return;
    }

    // Second line of defense (root fix lives in ws.ts: the Node `ws` socket
    // always carries an 'error' listener): a transient transport error against
    // the local wavesrv loopback (ECONNREFUSED/ECONNRESET/EPIPE on 127.0.0.1)
    // must never translate into a full app quit — wavesrv respawns with a new
    // random port and everything recovers. Without this, a dead backend turned
    // every reconnect attempt into an "Uncaught Exception → quit" window flash.
    const msg = error?.message ?? "";
    const errCode = (error as NodeJS.ErrnoException)?.code;
    if ((errCode === "ECONNREFUSED" || errCode === "ECONNRESET" || errCode === "EPIPE") && msg.includes("127.0.0.1")) {
        console.log("Ignoring transient local-backend connection error:", errCode, msg);
        return;
    }

    caughtException = true;
    console.log("Uncaught Exception, shutting down: ", error);
    console.log("Stack Trace:", error.stack);
    // Optionally, handle cleanup or exit the app
    setUserConfirmedQuit(true);
    electronApp.quit();
});

let lastWaveWindowCount = 0;
let lastIsBuilderWindowActive = false;
globalEvents.on("windows-updated", () => {
    const wwCount = getAllWaveWindows().length;
    const isBuilderActive = focusedBuilderWindow != null;
    if (wwCount == lastWaveWindowCount && isBuilderActive == lastIsBuilderWindowActive) {
        return;
    }
    lastWaveWindowCount = wwCount;
    lastIsBuilderWindowActive = isBuilderActive;
    console.log("windows-updated", wwCount, "builder-active:", isBuilderActive);
    makeAndSetAppMenu();
});

async function appMain() {
    // Local-only Crashpad dumps: without this, a main-process native crash
    // leaves no trace at all (two of the three 2026-11-30 OOM crashes vanished
    // with zero logs and zero dumps). No upload; reports land under
    // <userData>/Crashpad/reports for post-mortem debugging.
    try {
        electron.crashReporter.start({ uploadToServer: false, compress: false });
    } catch (e) {
        console.log("crashReporter.start failed", e);
    }
    // Log renderer/child process deaths into waveapp.log so a vanishing
    // window or helper process is diagnosable from the log alone.
    electronApp.on("render-process-gone", (_event, webContents, details) => {
        console.log("render-process-gone", {
            webContentsId: webContents?.id,
            reason: details?.reason,
            exitCode: details?.exitCode,
        });
        // 渲染进程 OOM/崩溃不会销毁 WebContents：不清理的话这具僵尸会被当成
        // 热备或缓存 Tab 交给用户（永久黑屏 + 整窗切 Tab 死锁，见 E1/E2）
        try {
            const tabView = getWaveTabViewByWebContentsId(webContents?.id);
            if (tabView != null) {
                handleTabViewRendererGone(tabView, details);
            }
        } catch (e) {
            console.log("error handling render-process-gone", e);
        }
    });
    electronApp.on("child-process-gone", (_event, details) => {
        console.log("child-process-gone", {
            type: details?.type,
            reason: details?.reason,
            exitCode: details?.exitCode,
            name: details?.name,
        });
        if (details?.type === "GPU") {
            // GPU 进程崩溃重启后，合成器可能留下一帧黑屏：延迟给所有活跃 Tab
            // 触发一次轻量重绘（绝不能因为一个窗口异常拖砸其它窗口）
            setTimeout(() => {
                for (const waveWindow of getAllWaveWindows()) {
                    try {
                        const tabView = waveWindow.activeTabView;
                        if (tabView?.webContents != null && !tabView.webContents.isDestroyed()) {
                            tabView.webContents.invalidate();
                        }
                    } catch (e) {
                        console.log("error invalidating tab view after GPU crash", e);
                    }
                }
            }, 300);
        }
    });
    // Set disableHardwareAcceleration as early as possible, if required.
    const launchSettings = getLaunchSettings();
    // Initialize main-process i18n before any menu construction — `makeAndSetAppMenu()`
    // reads translated strings via `getI18nMain()/tmew()`. See `emain/emain-i18n.ts`.
    initI18nMain(resolveMainLocale(launchSettings?.["ui:locale"], electronApp.getLocale()));
    if (launchSettings?.["window:disablehardwareacceleration"]) {
        console.log("disabling hardware acceleration, per launch settings");
        electronApp.disableHardwareAcceleration();
    }
    const startTs = Date.now();
    const instanceLock = electronApp.requestSingleInstanceLock();
    if (!instanceLock) {
        console.log("snorkeling-app could not get single-instance-lock, shutting down");
        setUserConfirmedQuit(true);
        electronApp.quit();
        return;
    }
    const bootArgv = process.argv.slice();
    electronApp.on("open-file", (event, filePath) => {
        event.preventDefault();
        console.log("open-file event:", filePath);
        sendExternalOpenPathsToFocusedWindow([filePath]);
    });
    electronApp.on("second-instance", (_event, argv, workingDirectory) => {
        console.log("second-instance event, argv:", argv, "workingDirectory:", workingDirectory);
        const paths = extractOpenPathsFromArgv(argv);
        if (paths.length > 0) {
            sendExternalOpenPathsToFocusedWindow(paths);
            const win = focusedWaveWindow ?? getAllWaveWindows()[0];
            if (win != null && !win.isDestroyed()) {
                win.show();
                win.focus();
            }
            return;
        }
        fireAndForget(createNewWaveWindow);
    });
    try {
        await runWaveSrv(handleWSEvent);
    } catch (e) {
        console.log(e.toString());
    }
    // D-A (wavesrv OOM 修复): wavesrv 异常死亡后主进程自动 respawn 新后端，
    // 端口是随机的，新端点写入 process.env 后 reload 所有窗口让渲染进程的
    // lazy 端点缓存失效重连；Tab/Workspace 状态由 wavesrv db 持久化自动恢复。
    setRespawnReloadHook(reloadAllWaveWindows);
    const ready = await getWaveSrvReady();
    console.log("wavesrv ready signal received", ready, Date.now() - startTs, "ms");
    await electronApp.whenReady();
    configureAuthKeyRequestInjection(electron.session.defaultSession);
    initIpcHandlers();
    // 「收起到更多」跨重启保留：必须在任何窗口/Tab renderer 创建之前读回落盘集合，
    // 否则首个 Tab 栏通过同步 IPC `get-collapsed-tab-ids` 读到空集合，收起状态白丢。
    initCollapsedTabIdsStore(path.join(electronApp.getPath("userData"), "tab-collapse.json"));

    await sleep(10); // wait a bit for wavesrv to be ready
    try {
        initElectronWshClient();
        initElectronWshrpc(ElectronWshClient, { authKey: AuthKey });
        initMenuEventSubscriptions();
    } catch (e) {
        console.log("error initializing wshrpc", e);
    }
    const fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient);
    // W2-1（启动去重）：把启动期这一份 fullConfig 缓存给主进程内其它启动路径
    // （relaunchBrowserWindows / getOrCreateWebViewForTab / configureAutoUpdater），
    // 避免同一次启动里重复发 GetFullConfigCommand。
    primeFullConfigCache(fullConfig);
    checkIfRunningUnderARM64Translation(fullConfig);
    if (fullConfig?.settings?.["app:confirmquit"] != null) {
        confirmQuit = fullConfig.settings["app:confirmquit"];
    }
    // Sync Electron native theme with app theme setting so native menus match
    const appThemeSetting = fullConfig?.settings?.["app:theme"];
    if (appThemeSetting === "light") {
        electron.nativeTheme.themeSource = "light";
    } else if (appThemeSetting === "dark") {
        electron.nativeTheme.themeSource = "dark";
    } else if (appThemeSetting === "monochrome") {
        // Electron has no monochrome native theme; use light to match the white-dominant chrome.
        electron.nativeTheme.themeSource = "light";
    } else {
        electron.nativeTheme.themeSource = "system";
    }
    ensureHotSpareTab(fullConfig);
    await relaunchBrowserWindows(fullConfig);
    openExternalPathsAtStartup(bootArgv);
    flushPendingExternalOpenPaths();
    setTimeout(runActiveTimer, 5000); // start active timer, wait 5s just to be safe
    setTimeout(sendDisplaysTDataEvent, 5000);

    makeAndSetAppMenu();
    makeDockTaskbar();
    // W2-1（性能）：自动更新配置不再阻塞启动收尾 —— configureAutoUpdater 内部会
    // await 首次 checkForUpdates（网络 / codesign 检测），之前卡在
    // setGlobalIsStarting(false) 与后续全局快捷键注册前面。现改为后台执行，错误
    // 仍由它自己的 catch 记日志；settings 直接传入，省掉一次 GetFullConfigCommand。
    fireAndForget(() => configureAutoUpdater(fullConfig?.settings));
    setGlobalIsStarting(false);
    if (fullConfig?.settings?.["window:maxtabcachesize"] != null) {
        setMaxTabCacheSize(fullConfig.settings["window:maxtabcachesize"]);
    }

    electronApp.on("activate", () => {
        const allWindows = getAllWaveWindows();
        const anyVisible = allWindows.some((w) => !w.isDestroyed() && w.isVisible());
        if (anyVisible) {
            return;
        }
        const qw = getQuakeWindow();
        if (qw != null && !qw.isDestroyed()) {
            qw.show();
            qw.focus();
            return;
        }
        if (allWindows.length === 0) {
            fireAndForget(createNewWaveWindow);
        }
    });
    electron.powerMonitor.on("resume", () => {
        console.log("system resumed from sleep, notifying server");
        fireAndForget(async () => {
            try {
                await RpcApi.NotifySystemResumeCommand(ElectronWshClient, { noresponse: true });
            } catch (e) {
                console.log("error calling NotifySystemResumeCommand", e);
            }
        });
    });
    const rawGlobalHotKey = launchSettings?.["app:globalhotkey"];
    if (rawGlobalHotKey) {
        registerGlobalHotkey(rawGlobalHotKey);
    }
    initGlobalHotkeyEventSubscription();
}

appMain().catch((e) => {
    console.log("appMain error", e);
    setUserConfirmedQuit(true);
    electronApp.quit();
});
