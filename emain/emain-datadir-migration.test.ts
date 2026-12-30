// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Data-directory migration orchestration tests (task 12-19-datadir-migration, batch 3).
//
// Everything heavy is mocked: no real Electron, no real wavesrv, no real
// ~/.snorkeling. The one-shot migration tool is a fake proc whose stdout lines
// are fed by hand (the exact JSON-lines contract of `wavesrv --migratedatadir`),
// settings.json lives in a per-test directory under the repo tmp/ dir.
//
// Locked contracts:
//  1. success flow: settings.json gains app:datadir (other keys preserved),
//     env keys are applied (fill-if-unset; a user env key is never touched),
//     userData is redirected, wavesrv is relaunched, final event is "migrated".
//  2. tool failure (non-zero exit): nothing is applied, wavesrv is restarted
//     with the old env, final event is "migration-failed" with the reason.
//  3. self-check failure: settings.json restored to the ORIGINAL BYTES, env
//     restored, userData restored, every <root>.old renamed back, wavesrv
//     restarted — the app ends up byte-identical to before the attempt.
//  4. in-flight guard: a second begin() while running is refused.
//  5. computeMigrationEnvAssignments: user env wins; boot-injected values from
//     a previous dataDir are moved (re-migration support).
//  6. datadir:status shape.

import * as fsSync from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock is hoisted above these static imports by vitest, so no top-level
// await is needed (tsc disallows it here). The mocked getWaveDataDir can be
// re-targeted per test (mirrors the real implementation's env-override behavior).
import {
    beginDataDirMigration,
    computeMigrationEnvAssignments,
    getDataDirStatus,
    setSelfCheckTimeoutMsForTest,
} from "./emain-datadir-migration";
import { getWaveDataDir } from "./emain-platform";

const RepoTmpRoot = path.resolve(__dirname, "..", "tmp");

const EnvKeys = [
    "WAVETERM_AI_SESSIONS_INDEX",
    "WAVETERM_AI_SESSIONS_SQLITE_INDEX",
    "WAVETERM_AI_SESSIONS_META",
    "WAVETERM_AI_SESSIONS_DELETED_DIR",
    "WAVETERM_SNORKELING_HOME",
    "HERO_ROOT",
    "WAVETERM_DATA_HOME",
    "WAVETERM_ELECTRON_USER_DATA_HOME",
] as const;

const H = vi.hoisted(() => ({
    appPath: "/fake/user/data",
    setPathCalls: [] as [string, string][],
    migrationModeCalls: [] as boolean[],
    relaunchCalls: 0,
    reloadCalls: 0,
    srvProc: null as any,
    toolProcs: [] as any[],
    spawnCalls: [] as any[][],
    rlRecords: [] as { input: any; handlers: Record<string, (...args: any[]) => void> }[],
    progressEvents: [] as DataDirProgressEvent[],
    settingsDir: "",
    fetchImpl: null as ((...args: any[]) => Promise<any>) | null,
}));

vi.mock("electron", () => ({
    app: {
        getPath: vi.fn((_name: string) => H.appPath),
        setPath: vi.fn((name: string, p: string) => H.setPathCalls.push([name, p])),
        relaunch: vi.fn(),
        exit: vi.fn(),
    },
}));
vi.mock("./emain-platform", () => ({
    getWaveConfigDir: vi.fn(() => H.settingsDir),
    getWaveSrvPath: vi.fn(() => "/fake/wavesrv"),
    getWaveDataDir: vi.fn(() => "/fake/data/home"),
    WaveDataHomeVarName: "WAVETERM_DATA_HOME",
}));
vi.mock("./emain-wavesrv", () => ({
    getWaveSrvProc: vi.fn(() => H.srvProc),
    setSrvMigrationMode: vi.fn((on: boolean) => H.migrationModeCalls.push(on)),
    relaunchWaveSrv: vi.fn(async () => {
        H.relaunchCalls++;
        return true;
    }),
    reloadAllWaveWindows: vi.fn(() => H.reloadCalls++),
}));
vi.mock("./emain-window", () => ({
    getAllWaveWindows: vi.fn(() => [
        {
            isDestroyed: () => false,
            allLoadedTabViews: new Map([
                ["tab1", { webContents: { isDestroyed: () => false, send: (_ch: string, evt: DataDirProgressEvent) => H.progressEvents.push(evt) } }],
            ]),
        },
    ]),
}));
vi.mock("../frontend/util/endpoints", () => ({
    getWebServerEndpoint: vi.fn(() => "http://127.0.0.1:50999"),
}));
vi.mock("../frontend/util/fetchutil", () => ({
    fetch: vi.fn((...args: any[]) => {
        if (H.fetchImpl == null) return Promise.reject(new Error("no fetchImpl configured"));
        return H.fetchImpl(...args);
    }),
}));

function makeToolProcStub() {
    const handlers: Record<string, (...args: any[]) => void> = {};
    const proc: any = {
        handlers,
        stdout: { __kind: "stdout" },
        stderr: { __kind: "stderr" },
        on: vi.fn((ev: string, cb: (...args: any[]) => void) => {
            handlers[ev] = cb;
            return proc;
        }),
        kill: vi.fn(),
    };
    H.toolProcs.push(proc);
    return proc;
}

vi.mock("node:child_process", () => ({
    spawn: vi.fn((...args: any[]) => {
        H.spawnCalls.push(args);
        return makeToolProcStub();
    }),
}));

// The real wavesrv proc: kill() must lead to an async exit event, exactly like
// stopWaveSrvGracefully() expects.
function makeSrvProcStub() {
    const handlers: Record<string, (...args: any[]) => void> = {};
    const proc: any = {
        handlers,
        once: vi.fn((ev: string, cb: (...args: any[]) => void) => {
            handlers[ev] = cb;
            return proc;
        }),
        on: vi.fn((ev: string, cb: (...args: any[]) => void) => {
            handlers[ev] = cb;
            return proc;
        }),
        kill: vi.fn(() => {
            setTimeout(() => handlers["exit"]?.(null, "SIGINT"), 0);
        }),
    };
    H.srvProc = proc;
    return proc;
}

// readline mock: record the interface so tests can feed stdout lines by hand.
vi.mock("readline", () => ({
    createInterface: (opts: any) => {
        const rec = { input: opts?.input, handlers: {} as Record<string, (...args: any[]) => void> };
        H.rlRecords.push(rec);
        const api: any = {
            on: (ev: string, cb: (...args: any[]) => void) => {
                rec.handlers[ev] = cb;
                return api;
            },
        };
        return api;
    },
}));

// The mocked getWaveDataDir can be re-targeted per test (mirrors the real
// implementation's env-override behavior). vi.mock is hoisted above these static
// imports by vitest, so no top-level await is needed (tsc disallows it here).

// ── helpers ─────────────────────────────────────────────────────────────────

function makeTmpDir(prefix: string): string {
    fsSync.mkdirSync(RepoTmpRoot, { recursive: true });
    return fsSync.mkdtempSync(path.join(RepoTmpRoot, `${prefix}-`));
}

function toolRlRecord(): { input: any; handlers: Record<string, (...args: any[]) => void> } {
    const proc = H.toolProcs[H.toolProcs.length - 1];
    const rec = H.rlRecords.find((r) => r.input === proc.stdout);
    if (rec == null) throw new Error("no readline record for the tool proc");
    return rec;
}

function feedToolLine(obj: unknown): void {
    toolRlRecord().handlers["line"](JSON.stringify(obj));
}

async function completeToolSuccess(sessionCount = 3, renamedOld: string[] = []): Promise<void> {
    await vi.waitFor(() => expect(H.toolProcs.length).toBeGreaterThan(0));
    feedToolLine({ phase: "migrate", file: "index-v2.sqlite", bytesDone: 5, bytesTotal: 10 });
    feedToolLine({ phase: "done", result: { sessionCount, fileCount: 42, totalBytes: 1234, renamedOld, warnings: [] } });
    const proc = H.toolProcs[H.toolProcs.length - 1];
    proc.handlers["exit"](0);
}

async function completeToolFailure(reason: string): Promise<void> {
    await vi.waitFor(() => expect(H.toolProcs.length).toBeGreaterThan(0));
    feedToolLine({ phase: "error", err: reason });
    const proc = H.toolProcs[H.toolProcs.length - 1];
    proc.handlers["exit"](1);
}

async function waitForFinalPhase(): Promise<DataDirProgressEvent> {
    await vi.waitFor(() => {
        const last = H.progressEvents[H.progressEvents.length - 1];
        expect(last?.phase === "migrated" || last?.phase === "migration-failed").toBe(true);
    });
    return H.progressEvents[H.progressEvents.length - 1];
}

function readSettingsJson(): any {
    return JSON.parse(fsSync.readFileSync(path.join(H.settingsDir, "settings.json"), "utf8"));
}

function writeSettingsJson(obj: any): void {
    fsSync.writeFileSync(path.join(H.settingsDir, "settings.json"), JSON.stringify(obj, null, 2), "utf8");
}

// A fetch stub that makes the backend look "ready" and (side effect) materializes
// the migrated sqlite file the self-check stats.
function readyFetchCreatingSqlite(sqlitePath: string): () => Promise<any> {
    return () => {
        fsSync.mkdirSync(path.dirname(sqlitePath), { recursive: true });
        if (!fsSync.existsSync(sqlitePath)) fsSync.writeFileSync(sqlitePath, "0123456789");
        return Promise.resolve({
            ok: true,
            json: async () => ({ success: true, data: { sessions: [], total: 0 } }),
        });
    };
}

// ── setup / teardown ─────────────────────────────────────────────────────────

let envBackup: Record<string, { had: boolean; value?: string }> = {};
let tmpDirs: string[] = [];

beforeEach(() => {
    envBackup = {};
    for (const key of EnvKeys) {
        envBackup[key] = key in process.env ? { had: true, value: process.env[key] } : { had: false };
        delete process.env[key];
    }
    H.setPathCalls.length = 0;
    H.migrationModeCalls.length = 0;
    H.relaunchCalls = 0;
    H.reloadCalls = 0;
    H.srvProc = null;
    H.toolProcs.length = 0;
    H.spawnCalls.length = 0;
    H.rlRecords.length = 0;
    H.progressEvents.length = 0;
    H.fetchImpl = null;
    H.settingsDir = makeTmpDir("datadir-migration");
    tmpDirs.push(H.settingsDir);
    makeSrvProcStub();
    setSelfCheckTimeoutMsForTest(60_000);
});

afterEach(() => {
    for (const key of EnvKeys) {
        const prev = envBackup[key];
        if (prev.had) process.env[key] = prev.value;
        else delete process.env[key];
    }
    // 乱序安全（N-1230-vitest-shuffle-order-fix）：configured 用例会把
    // getWaveDataDir 重指向 configured-home；每个用例后还原 mock 工厂的默认值。
    (getWaveDataDir as any).mockImplementation(() => "/fake/data/home");
    for (const dir of tmpDirs) {
        fsSync.rmSync(dir, { recursive: true, force: true });
    }
    tmpDirs = [];
    H.srvProc = null;
});

// ── 1. success flow ──────────────────────────────────────────────────────────

describe("beginDataDirMigration success flow", () => {
    it("applies setting + env + userData, relaunches, and emits migrated", async () => {
        writeSettingsJson({ "some:other": true });
        // A user-provided env key must survive the migration untouched.
        process.env.HERO_ROOT = "/user/heroes";
        const target = path.join(H.settingsDir, "new-home");
        // fetch creates the migrated sqlite the self-check stats.
        H.fetchImpl = readyFetchCreatingSqlite(path.join(target, "ai-sessions", "index-v2.sqlite"));

        const res = beginDataDirMigration(target);
        expect(res.started).toBe(true);

        await completeToolSuccess(3);
        const final = await waitForFinalPhase();

        expect(final.phase).toBe("migrated");
        if (final.phase !== "migrated") throw new Error("unreachable");
        expect(final.result.sessionCount).toBe(3);
        expect(final.result.fileCount).toBe(42);
        expect(final.result.totalBytes).toBe(1234);

        // settings.json gained app:datadir; the unrelated key survived.
        const parsed = readSettingsJson();
        expect(parsed["app:datadir"]).toBe(target);
        expect(parsed["some:other"]).toBe(true);

        // env applied (fill-if-unset): six of the seven keys were unset, HERO_ROOT was user-owned.
        expect(process.env.WAVETERM_SNORKELING_HOME).toBe(target);
        expect(process.env.WAVETERM_AI_SESSIONS_INDEX).toBe(path.join(target, "ai-sessions", "index.json"));
        expect(process.env.WAVETERM_AI_SESSIONS_SQLITE_INDEX).toBe(path.join(target, "ai-sessions", "index-v2.sqlite"));
        expect(process.env.WAVETERM_AI_SESSIONS_META).toBe(path.join(target, "ai-sessions", "meta.json"));
        expect(process.env.WAVETERM_AI_SESSIONS_DELETED_DIR).toBe(path.join(target, "ai-sessions", "deleted"));
        expect(process.env.WAVETERM_DATA_HOME).toBe(path.join(target, "data"));
        expect(process.env.HERO_ROOT).toBe("/user/heroes");

        // userData redirected under the new dataDir
        expect(H.setPathCalls).toContainEqual(["userData", path.join(target, "electron")]);

        // wavesrv was stopped (SIGINT), then relaunched after the switch
        expect(H.srvProc.kill).toHaveBeenCalledWith("SIGINT");
        expect(H.relaunchCalls).toBe(1);
        // migration mode bracketed the whole run
        expect(H.migrationModeCalls).toEqual([true, false]);

        // the one-shot tool was spawned with the documented flags
        const spawnCall = H.spawnCalls[0];
        expect(spawnCall[0]).toBe("/fake/wavesrv");
        expect(spawnCall[1]).toEqual(["--migratedatadir", target, "--electron-userdata", H.appPath]);
        // tool env carries the effective wavesrv data home (source-root resolution parity)
        expect(spawnCall[2].env.WAVETERM_DATA_HOME).toBe("/fake/data/home");
    });

    it("forwards tool progress events to every renderer", async () => {
        writeSettingsJson({});
        const target = path.join(H.settingsDir, "new-home");
        H.fetchImpl = readyFetchCreatingSqlite(path.join(target, "ai-sessions", "index-v2.sqlite"));

        beginDataDirMigration(target);
        await completeToolSuccess(0);

        await waitForFinalPhase();
        const phases = H.progressEvents.map((e) => e.phase);
        expect(phases).toContain("stopping");
        expect(phases).toContain("restarting");
        expect(phases).toContain("selfcheck");
        const migrating = H.progressEvents.find((e) => e.phase === "migrating");
        expect(migrating).toBeTruthy();
        if (migrating?.phase !== "migrating") throw new Error("unreachable");
        expect(migrating.toolPhase).toBe("migrate");
        expect(migrating.bytesTotal).toBe(10);
    });
});

// ── 2. tool failure ──────────────────────────────────────────────────────────

describe("tool failure", () => {
    it("restarts wavesrv with the old env and reports the reason verbatim", async () => {
        const original = JSON.stringify({ "some:other": true }, null, 2) + "\n";
        fsSync.writeFileSync(path.join(H.settingsDir, "settings.json"), original, "utf8");

        beginDataDirMigration(path.join(H.settingsDir, "bad-target"));
        await completeToolFailure("precheck failed: target is inside the source");
        const final = await waitForFinalPhase();

        expect(final.phase).toBe("migration-failed");
        if (final.phase !== "migration-failed") throw new Error("unreachable");
        expect(final.err).toContain("precheck failed: target is inside the source");

        // nothing was applied
        expect(fsSync.readFileSync(path.join(H.settingsDir, "settings.json"), "utf8")).toBe(original);
        expect(process.env.WAVETERM_SNORKELING_HOME).toBeUndefined();
        expect(process.env.WAVETERM_DATA_HOME).toBeUndefined();
        expect(H.setPathCalls).toEqual([]);
        // wavesrv is restarted with the untouched env
        expect(H.relaunchCalls).toBe(1);
        expect(H.migrationModeCalls).toEqual([true, false]);
    });
});

// ── 3. self-check failure → full rollback ────────────────────────────────────

describe("self-check failure rollback", () => {
    it("restores settings bytes, env, userData, and renames .old roots back", async () => {
        const original = JSON.stringify({ "some:other": true, "app:other": 7 }, null, 2) + "\n";
        fsSync.writeFileSync(path.join(H.settingsDir, "settings.json"), original, "utf8");

        const target = path.join(H.settingsDir, "new-home");
        const oldRoot = path.join(H.settingsDir, "legacy-root");
        fsSync.mkdirSync(oldRoot + ".old", { recursive: true });
        fsSync.writeFileSync(path.join(oldRoot + ".old", "keep.txt"), "data", "utf8");

        // backend never comes back
        H.fetchImpl = () => Promise.reject(new Error("connection refused"));
        setSelfCheckTimeoutMsForTest(120);

        beginDataDirMigration(target);
        await completeToolSuccess(3, [oldRoot + ".old"]);
        const final = await waitForFinalPhase();

        expect(final.phase).toBe("migration-failed");
        if (final.phase !== "migration-failed") throw new Error("unreachable");
        expect(final.err).toContain("self-check");

        // settings.json restored to the original bytes
        expect(fsSync.readFileSync(path.join(H.settingsDir, "settings.json"), "utf8")).toBe(original);

        // env restored (all injected keys were unset before → deleted again)
        expect(process.env.WAVETERM_SNORKELING_HOME).toBeUndefined();
        expect(process.env.WAVETERM_AI_SESSIONS_SQLITE_INDEX).toBeUndefined();
        expect(process.env.WAVETERM_DATA_HOME).toBeUndefined();

        // userData restored to the pre-migration path
        expect(H.setPathCalls[H.setPathCalls.length - 1]).toEqual(["userData", H.appPath]);

        // .old root renamed back to its live name, content intact
        expect(fsSync.existsSync(oldRoot)).toBe(true);
        expect(fsSync.existsSync(oldRoot + ".old")).toBe(false);
        expect(fsSync.readFileSync(path.join(oldRoot, "keep.txt"), "utf8")).toBe("data");

        // wavesrv was started once on the new env (the self-check needs a live
        // backend), then restarted on the restored old env during rollback.
        expect(H.relaunchCalls).toBe(2);
        expect(H.migrationModeCalls).toEqual([true, false]);
    });

    it("stops the new-env backend before relaunching the old-env one (no orphan wavesrv)", async () => {
        // The backend DOES come back on the new env (fetch ready), but the
        // self-check still fails (the migrated index db is missing on disk).
        // Rollback must kill the new-env backend — otherwise it lives on as an
        // orphan still pointing at the new data dir.
        writeSettingsJson({});
        const target = path.join(H.settingsDir, "new-home");
        fsSync.mkdirSync(target, { recursive: true });
        setSelfCheckTimeoutMsForTest(120);
        H.srvProc = makeSrvProcStub();
        H.fetchImpl = () =>
            Promise.resolve({
                ok: true,
                json: async () => ({ success: true, data: { sessions: [], total: 0 } }),
            });

        beginDataDirMigration(target);
        await completeToolSuccess(3);
        const final = await waitForFinalPhase();

        expect(final.phase).toBe("migration-failed");
        if (final.phase !== "migration-failed") throw new Error("unreachable");
        expect(final.err).toContain("self-check failed: migrated index db not found");

        // Two SIGINT kills: the initial stop, then the rollback stop of the
        // new-env backend. Without the fix the second kill never happens and
        // the old-env relaunch leaves an orphan backend.
        const sigintKills = H.srvProc.kill.mock.calls.filter((c: any[]) => c[0] === "SIGINT");
        expect(sigintKills.length).toBe(2);
        expect(H.relaunchCalls).toBe(2);
    });
});

// ── 4. in-flight guard ───────────────────────────────────────────────────────

describe("in-flight guard", () => {
    it("refuses a second migration while one is running", async () => {
        writeSettingsJson({});
        const target = path.join(H.settingsDir, "new-home");
        expect(beginDataDirMigration(target).started).toBe(true);
        expect(beginDataDirMigration(path.join(H.settingsDir, "other"))).toMatchObject({ started: false });
        await completeToolFailure("tool error");
        await waitForFinalPhase();
    });
});

// ── 5. env assignment policy (pure) ──────────────────────────────────────────

describe("computeMigrationEnvAssignments", () => {
    const OLD = path.join(path.sep, "old", "data");
    const NEW = path.join(path.sep, "new", "data");

    it("assigns everything when the env is blank", () => {
        const res = computeMigrationEnvAssignments(NEW, {}, null);
        expect(Object.keys(res.assignments)).toHaveLength(7);
        expect(res.assignments.WAVETERM_SNORKELING_HOME).toBe(NEW);
        expect(res.userDataDir).toBe(path.join(NEW, "electron"));
    });

    it("never overwrites a user-provided env key", () => {
        const res = computeMigrationEnvAssignments(NEW, { HERO_ROOT: "/user/heroes", WAVETERM_DATA_HOME: "/user/data" }, null);
        expect(res.assignments.HERO_ROOT).toBeUndefined();
        expect(res.assignments.WAVETERM_DATA_HOME).toBeUndefined();
        expect(res.assignments.WAVETERM_SNORKELING_HOME).toBe(NEW);
    });

    it("moves boot-injected values from a previous dataDir (re-migration)", () => {
        const injected = computeMigrationEnvAssignments(OLD, {}, null).assignments;
        const res = computeMigrationEnvAssignments(NEW, injected, OLD);
        expect(Object.keys(res.assignments)).toHaveLength(7);
        expect(res.assignments.WAVETERM_SNORKELING_HOME).toBe(NEW);
        expect(res.assignments.WAVETERM_DATA_HOME).toBe(path.join(NEW, "data"));
    });

    it("leaves userData alone when the user env var owns it", () => {
        const res = computeMigrationEnvAssignments(NEW, { WAVETERM_ELECTRON_USER_DATA_HOME: "/user/electron" }, null);
        expect(res.userDataDir).toBeNull();
    });
});

// ── 6. status ───────────────────────────────────────────────────────────────

describe("getDataDirStatus", () => {
    it("reports default locations and sizes without app:datadir", async () => {
        const aiSessionsDir = path.join(H.settingsDir, "ai-sessions");
        fsSync.mkdirSync(aiSessionsDir, { recursive: true });
        fsSync.writeFileSync(path.join(aiSessionsDir, "index.json"), "0123456789", "utf8");
        process.env.WAVETERM_SNORKELING_HOME = H.settingsDir;

        const status = await getDataDirStatus();
        expect(status.datadirSet).toBe(false);
        expect(status.configuredDataDir).toBeNull();
        expect(status.paths.aiSessions).toBe(aiSessionsDir);
        expect(status.paths.data).toBe("/fake/data/home");
        expect(status.paths.userData).toBe(H.appPath);
        expect(status.paths.defaults).toEqual([true, true, true]);
        expect(status.sizes.aiSessions).toBe(10);
    });

    it("reports the configured dataDir and non-default flags", async () => {
        const target = path.join(H.settingsDir, "configured-home");
        writeSettingsJson({ "app:datadir": target });
        process.env.WAVETERM_SNORKELING_HOME = target;
        process.env.WAVETERM_AI_SESSIONS_SQLITE_INDEX = path.join(target, "ai-sessions", "index-v2.sqlite");
        process.env.WAVETERM_DATA_HOME = path.join(target, "data");
        // the real getWaveDataDir honors the env override; mirror that here
        (getWaveDataDir as any).mockImplementation(() => path.join(target, "data"));

        const status = await getDataDirStatus();
        expect(status.datadirSet).toBe(true);
        expect(status.configuredDataDir).toBe(target);
        expect(status.paths.aiSessions).toBe(path.join(target, "ai-sessions"));
        expect(status.paths.data).toBe(path.join(target, "data"));
        expect(status.paths.defaults).toEqual([false, false, false]);
    });
});
