import { afterEach, beforeEach, beforeAll, describe, expect, it, vi } from "vitest";
import { initI18nMain } from "./emain-i18n";
import * as child_process from "node:child_process";
import {
    getRespawnLimitsForTest,
    getRespawnStatsForTest,
    relaunchWaveSrv,
    reloadAllWaveWindows,
    resetRespawnStateForTest,
    runWaveSrv,
    setRespawnReloadHook,
    setSrvMigrationMode,
    triggerSrvExitForTest,
} from "./emain-wavesrv";
import { getWaveDataDir } from "./emain-platform";

// emain-wavesrv at import time wires child_process/readline/electron; stub all
// side-effectful modules so the module under test stays pure for respawn logic.
// Respawn-cap path builds a native dialog whose strings go through the
// main-process i18n instance (tmew), so initialize it once (electron-free).
beforeAll(() => {
    initI18nMain("en");
});
const hoisted = vi.hoisted(() => ({
    procs: [] as any[],
    rlHandlers: [] as any[],
    windows: [] as any[],
    cachedTabViews: [] as any[],
    callOrder: [] as string[],
    defaultSession: { id: "default-session" },
    refreshSessions: null as any,
    authKeyReload: null as any,
}));

vi.mock("electron", () => ({
    app: { quit: vi.fn() },
    dialog: { showMessageBox: vi.fn().mockResolvedValue({ response: 0 }) },
    session: { defaultSession: hoisted.defaultSession },
}));
// proc stub with the event wiring launchWaveSrv needs; kept in a factory so
// each spawn gets a fresh object (respawn tests spawn repeatedly).
function makeProcStub() {
    const handlers: Record<string, (...args: any[]) => void> = {};
    const proc: any = {
        handlers,
        stdout: { __kind: "stdout" },
        stderr: { __kind: "stderr" },
        on: vi.fn((ev: string, cb: (...args: any[]) => void) => {
            handlers[ev] = cb;
            return proc;
        }),
    };
    hoisted.procs.push(proc);
    return proc;
}
vi.mock("node:child_process", () => ({
    spawn: vi.fn(() => makeProcStub()),
}));
vi.mock("readline", () => ({
    createInterface: (opts: any) => {
        const rec: any = { input: opts?.input, handlers: {} };
        hoisted.rlHandlers.push(rec);
        const api: any = {
            on: (ev: string, cb: (...args: any[]) => void) => {
                rec.handlers[ev] = cb;
                return api;
            },
        };
        return api;
    },
}));
vi.mock("../frontend/util/endpoints", () => ({
    WebServerEndpointVarName: "WAVE_SERVER_WEB_ENDPOINT",
    WSServerEndpointVarName: "WAVE_SERVER_WS_ENDPOINT",
    resetEndpointCache: vi.fn(() => hoisted.callOrder.push("resetEndpointCache")),
}));
vi.mock("./authkey", () => ({
    AuthKey: "test-auth-key",
    WaveAuthKeyEnv: "WAVE_AUTH_KEY",
    refreshAuthKeyRequestInjection: vi.fn((sessions: any) => {
        hoisted.callOrder.push("refreshAuthKey");
        hoisted.refreshSessions = sessions;
    }),
}));
vi.mock("../frontend/app/store/wshrpcutil-base", () => ({
    reconnectElectronWshrpc: vi.fn(() => hoisted.callOrder.push("reconnectElectronWshrpc")),
}));
vi.mock("./emain-tabview", () => ({
    resetTabViewsForBackendRespawn: vi.fn(() => {
        hoisted.callOrder.push("resetTabViews");
        return hoisted.cachedTabViews;
    }),
}));
vi.mock("./emain-activity", () => ({
    getForceQuit: vi.fn(() => false),
    getGlobalIsQuitting: vi.fn(() => false),
    getUserConfirmedQuit: vi.fn(() => false),
    setForceQuit: vi.fn(),
    setUserConfirmedQuit: vi.fn(),
}));
vi.mock("./emain-window", () => ({ getAllWaveWindows: vi.fn(() => hoisted.windows) }));
vi.mock("./emain-platform", () => ({
    getElectronAppResourcesPath: vi.fn(),
    getElectronAppUnpackedBasePath: vi.fn(),
    getWaveConfigDir: vi.fn(),
    getWaveDataDir: vi.fn(),
    getWaveSrvCwd: vi.fn(),
    getWaveSrvPath: vi.fn(),
    getXdgCurrentDesktop: vi.fn(),
    WaveConfigHomeVarName: "WAVE_CONFIG_HOME",
    WaveDataHomeVarName: "WAVE_DATA_HOME",
}));
vi.mock("./emain-util", () => ({
    getElectronExecPath: vi.fn(),
    WaveAppElectronExecPath: "WAVE_APP_ELECTRON_EXEC",
    WaveAppPathVarName: "WAVE_APP_PATH",
    WaveAppResourcesPathVarName: "WAVE_APP_RESOURCES",
}));
vi.mock("./updater", () => ({
    updater: { status: "ok" },
    isQuittingForUpdate: vi.fn(() => false),
}));

async function flush() {
    for (let i = 0; i < 8; i++) {
        await Promise.resolve();
    }
}

// feed a WAVESRV-ESTART line to the readline handler wired to this proc's stderr.
function feedEst(proc: any, wsPort: number, webPort: number) {
    const rec = hoisted.rlHandlers.find((r) => r.input === proc.stderr);
    if (rec == null || typeof rec.handlers.line !== "function") {
        throw new Error("no readline line handler registered for this proc");
    }
    rec.handlers.line(
        `WAVESRV-ESTART ws:127.0.0.1:${wsPort} web:127.0.0.1:${webPort} version:v0.0.141 buildtime:1`
    );
}

async function boot(wsPort = 50676, webPort = 50677) {
    const ready = runWaveSrv(vi.fn());
    const proc = hoisted.procs[hoisted.procs.length - 1];
    proc.handlers.spawn();
    await flush();
    feedEst(proc, wsPort, webPort);
    await flush();
    await ready;
    return proc;
}

async function respawnTo(wsPort: number, webPort: number) {
    triggerSrvExitForTest();
    vi.advanceTimersByTime(60_000);
    await flush();
    const proc = hoisted.procs[hoisted.procs.length - 1];
    proc.handlers.spawn();
    await flush();
    feedEst(proc, wsPort, webPort);
    await flush();
    return proc;
}

// 完成一次已调度的 respawn：推进 1s 延迟 → spawn → ESTART，使 respawnInFlight 归零。
// 限流用例必须走完整链路，否则并发的 exit 会被“respawn 进行中”的幂等保护吞掉。
async function completeRespawn(wsPort: number) {
    vi.advanceTimersByTime(1000);
    await flush();
    const proc = hoisted.procs[hoisted.procs.length - 1];
    proc.handlers.spawn();
    await flush();
    feedEst(proc, wsPort, wsPort + 1);
    await flush();
}

function fakeTabView(id: number, sessionId: string) {
    const wc: any = {
        id,
        session: { id: sessionId },
        reload: vi.fn(() => hoisted.callOrder.push(`reload:${id}`)),
        isDestroyed: () => false,
    };
    return { webContents: wc };
}

describe("wavesrv respawn rate limit", () => {
    beforeEach(() => {
        resetRespawnStateForTest();
        vi.useFakeTimers();
        vi.clearAllMocks();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("allows respawns inside the window up to maxInWindow", async () => {
        const { maxInWindow, windowMs } = getRespawnLimitsForTest();
        for (let i = 0; i < maxInWindow; i++) {
            triggerSrvExitForTest(); // abnormal death path (all quit flags mocked false)
            expect(getRespawnStatsForTest().inWindow).toBe(i + 1);
            await completeRespawn(51000 + i);
        }
        // The respawn timer is scheduled per call; advance so pending timers don't
        // leak into the next assertion.
        vi.advanceTimersByTime(windowMs + 1000);
    });

    it("refuses the (maxInWindow+1)-th respawn inside the window", async () => {
        const { maxInWindow, windowMs } = getRespawnLimitsForTest();
        for (let i = 0; i < maxInWindow; i++) {
            triggerSrvExitForTest();
            await completeRespawn(51000 + i);
        }
        triggerSrvExitForTest(); // one too many
        const { dialog } = await import("electron");
        expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
        // 12-16: native dialog copy comes from main-process i18n (common:wavesrv.*)
        const opts = (dialog.showMessageBox as any).mock.calls[0][0];
        expect(opts.title).toBe("Snorkeling");
        expect(opts.buttons).toEqual(["Quit"]);
        expect(getRespawnStatsForTest().inWindow).toBe(maxInWindow);
        vi.advanceTimersByTime(windowMs + 1000);
    });

    it("slides the window: old respawns expire after windowMs", async () => {
        const { maxInWindow, windowMs } = getRespawnLimitsForTest();
        for (let i = 0; i < maxInWindow; i++) {
            triggerSrvExitForTest();
            await completeRespawn(51000 + i);
        }
        triggerSrvExitForTest(); // refused (window full)
        expect(getRespawnStatsForTest().inWindow).toBe(maxInWindow);
        // Advance past the window: timestamps expire, next respawn allowed again.
        vi.advanceTimersByTime(windowMs + 1);
        // The window is now empty (expired entries pruned on access).
        expect(getRespawnStatsForTest().inWindow).toBe(0);
        triggerSrvExitForTest();
        expect(getRespawnStatsForTest().inWindow).toBe(1);
        vi.advanceTimersByTime(windowMs + 1000);
    });

    it("caps total respawns regardless of window sliding", async () => {
        const { maxInWindow, maxTotal, windowMs } = getRespawnLimitsForTest();
        // Simulate bursts separated by full windows so the sliding window never
        // refuses; only the total cap can trip the dialog here.
        const bursts = Math.ceil(maxTotal / maxInWindow);
        for (let burst = 0; burst < bursts; burst++) {
            for (let i = 0; i < maxInWindow && getRespawnStatsForTest().total < maxTotal; i++) {
                triggerSrvExitForTest();
                await completeRespawn(51000 + i);
            }
            vi.advanceTimersByTime(windowMs + 1); // slide past the window
        }
        // Total cap reached: one more abnormal death must be refused.
        triggerSrvExitForTest();
        const { dialog } = await import("electron");
        expect(getRespawnStatsForTest().total).toBeGreaterThanOrEqual(maxTotal);
        expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(windowMs + 1000);
    });
});

describe("wavesrv respawn recovery chain (缺陷 2/3)", () => {
    beforeEach(() => {
        resetRespawnStateForTest();
        vi.useFakeTimers();
        vi.clearAllMocks();
        hoisted.procs.length = 0;
        hoisted.rlHandlers.length = 0;
        hoisted.windows.length = 0;
        hoisted.cachedTabViews.length = 0;
        hoisted.callOrder.length = 0;
        hoisted.refreshSessions = null;
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("fires the reload hook on every respawn, not just the first (onSrvStartHook is not one-shot)", async () => {
        const hook = vi.fn();
        setRespawnReloadHook(hook);
        await boot(50676, 50677);

        await respawnTo(51000, 51001);
        expect(hook).toHaveBeenCalledTimes(1);

        await respawnTo(52000, 52001);
        // 修复前：第一次 respawn 后 onSrvStartHook = null，第二次永远不触发
        expect(hook).toHaveBeenCalledTimes(2);
        expect(getRespawnStatsForTest().inFlight).toBe(false);
    });

    it("dedupes concurrent exit handling while a respawn is in flight", async () => {
        await boot();
        triggerSrvExitForTest();
        triggerSrvExitForTest(); // 第二个 exit 事件在 respawn 期间到达
        vi.advanceTimersByTime(60_000);
        await flush();
        expect(hoisted.procs.length).toBe(2); // 只 spawn 一次新进程
        expect(getRespawnStatsForTest().total).toBe(1);
    });

    it("ignores a late exit event from the previous (already replaced) wavesrv proc", async () => {
        await boot();
        const oldProc = hoisted.procs[0];
        await respawnTo(51000, 51001);
        expect(hoisted.procs.length).toBe(2);

        oldProc.handlers.exit(); // 旧进程迟到的 exit
        vi.advanceTimersByTime(60_000);
        await flush();
        expect(hoisted.procs.length).toBe(2); // 不允许再拉起第三个
    });

    it("recovers in strict order: endpoint cache → authkey sessions → main-process WS → tab reloads", async () => {
        // 一个窗口里挂着一个已加载 Tab；wcvCache 里再有一个缓存 Tab（不同 webContents）
        const windowTab = fakeTabView(1, "session-window");
        const cachedTab = fakeTabView(2, "session-cache");
        hoisted.windows.push({
            isDestroyed: () => false,
            allLoadedTabViews: new Map([["tab-1", windowTab]]),
        });
        hoisted.cachedTabViews.push(cachedTab);

        reloadAllWaveWindows();

        // 去重后的 session：defaultSession + 窗口 Tab + 缓存 Tab
        expect(hoisted.refreshSessions).toBeInstanceOf(Set);
        const sessions = Array.from(hoisted.refreshSessions as Set<any>);
        expect(sessions.length).toBe(3);
        expect(sessions).toContain(hoisted.defaultSession);
        expect(sessions.some((s: any) => s.id === "session-window")).toBe(true);
        expect(sessions.some((s: any) => s.id === "session-cache")).toBe(true);

        const orderOf = (name: string) => hoisted.callOrder.indexOf(name);
        expect(orderOf("resetEndpointCache")).toBeGreaterThanOrEqual(0);
        expect(orderOf("resetEndpointCache")).toBeLessThan(orderOf("refreshAuthKey"));
        expect(orderOf("refreshAuthKey")).toBeLessThan(orderOf("reconnectElectronWshrpc"));
        expect(orderOf("reconnectElectronWshrpc")).toBeLessThan(orderOf("reload:1"));
        expect(orderOf("reconnectElectronWshrpc")).toBeLessThan(orderOf("reload:2"));

        // 每个未销毁 webContents 只 reload 一次（去重）
        expect(windowTab.webContents.reload).toHaveBeenCalledTimes(1);
        expect(cachedTab.webContents.reload).toHaveBeenCalledTimes(1);
        expect(hoisted.callOrder.filter((c) => c.startsWith("reload:")).length).toBe(2);
    });
});

describe("datadir migration: WAVETERM_DATA_HOME passthrough (task 12-19)", () => {
    // the mocked emain-platform exports WaveDataHomeVarName under this name
    const WaveDataHomeTestVar = "WAVE_DATA_HOME";
    let savedEnv: string | undefined;

    beforeEach(() => {
        resetRespawnStateForTest();
        vi.clearAllMocks();
        savedEnv = process.env[WaveDataHomeTestVar];
        delete process.env[WaveDataHomeTestVar];
    });
    afterEach(() => {
        if (savedEnv !== undefined) process.env[WaveDataHomeTestVar] = savedEnv;
        else delete process.env[WaveDataHomeTestVar];
        vi.useRealTimers();
    });

    function spawnedEnv(): Record<string, string> {
        const calls = (child_process.spawn as any).mock.calls;
        return calls[calls.length - 1][1].env;
    }

    it("keeps a pre-set WAVETERM_DATA_HOME instead of overriding it", async () => {
        process.env[WaveDataHomeTestVar] = "/user/data-home";
        (getWaveDataDir as any).mockReturnValue("/legacy/detected/home");
        await boot();
        expect(spawnedEnv()[WaveDataHomeTestVar]).toBe("/user/data-home");
    });

    it("falls back to getWaveDataDir() when the env slot is unset (legacy behavior)", async () => {
        (getWaveDataDir as any).mockReturnValue("/mock/data/dir");
        await boot();
        expect(spawnedEnv()[WaveDataHomeTestVar]).toBe("/mock/data/dir");
    });

    it("treats an empty-string env slot as unset", async () => {
        process.env[WaveDataHomeTestVar] = "";
        (getWaveDataDir as any).mockReturnValue("/mock/data/dir");
        await boot();
        expect(spawnedEnv()[WaveDataHomeTestVar]).toBe("/mock/data/dir");
    });
});

describe("datadir migration mode (task 12-19)", () => {
    beforeEach(() => {
        resetRespawnStateForTest();
        vi.clearAllMocks();
        // earlier describes share the hoisted proc/rl arrays; start from a
        // clean slate so the spawn counts below are absolute.
        hoisted.procs.length = 0;
        hoisted.rlHandlers.length = 0;
        hoisted.windows.length = 0;
    });
    afterEach(() => {
        setSrvMigrationMode(false);
        vi.useRealTimers();
    });

    it("suppresses respawn, the limit dialog, and app quit while on", async () => {
        await boot();
        setSrvMigrationMode(true);
        triggerSrvExitForTest();
        await flush();
        expect(getRespawnStatsForTest().inWindow).toBe(0);
        const { dialog, app } = await import("electron");
        expect(dialog.showMessageBox).not.toHaveBeenCalled();
        expect(app.quit).not.toHaveBeenCalled();
        expect(hoisted.procs.length).toBe(1);
    });

    it("relaunchWaveSrv spawns a fresh backend and resolves once spawned", async () => {
        await boot();
        const before = hoisted.procs.length;
        setSrvMigrationMode(true);
        const p = relaunchWaveSrv();
        await flush();
        expect(hoisted.procs.length).toBe(before + 1);
        const proc = hoisted.procs[hoisted.procs.length - 1];
        proc.handlers.spawn();
        await expect(p).resolves.toBe(true);
    });
});
