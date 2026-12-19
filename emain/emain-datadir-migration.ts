// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Data-directory migration orchestration (task 12-19-datadir-migration, batch 3).
//
// The pure path-resolution half lives in emain-datadir.ts (no electron imports);
// this module owns the runtime flow (design §6):
//
//   stop wavesrv → spawn the one-shot migration tool (wavesrv --migratedatadir)
//   → apply the new setting/env/userData → relaunch wavesrv → self-check
//   → "migrated" | "migration-failed" (+ full rollback) broadcast to renderers.
//
// Progress is broadcast to every loaded tab view as "datadir:progress" events
// (the backend is stopped mid-flight, so this deliberately does NOT go through
// the wsh RPC/websocket channels). The Go side of the contract lives in
// pkg/datamigrate (Event{phase,file,bytesDone,bytesTotal,err}, final
// {"phase":"done","result":...} or {"phase":"error","err":...}).
//
// Rollback semantics: any failure before the self-check restores the original
// settings.json bytes, the previous process.env values, the userData path, and
// renames every <root>.old back, then relaunches wavesrv with the old env —
// the app ends up byte-identical to before the attempt.

import * as electron from "electron";
import * as child_process from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "fs";
import * as fsPromises from "fs/promises";
import * as readline from "readline";
import path from "path";
import { getWebServerEndpoint } from "../frontend/util/endpoints";
import { fetch as waveFetch } from "../frontend/util/fetchutil";
import {
    AiSessionsSqliteIndexEnvVar,
    DataDirSettingKey,
    SnorkelingHomeEnvVar,
    WaveDataHomeEnvVar,
    WaveElectronUserDataHomeEnvVar,
    resolveDataDirLaunch,
} from "./emain-datadir";
import { getAllWaveWindows } from "./emain-window";
import { getWaveConfigDir, getWaveDataDir, getWaveSrvPath } from "./emain-platform";
import { getWaveSrvProc, reloadAllWaveWindows, relaunchWaveSrv, setSrvMigrationMode } from "./emain-wavesrv";

const SettingsFileTempSuffix = ".datadir-tmp";
const WaveSrvStopTimeoutMs = 10_000;
const WaveSrvKillTimeoutMs = 5_000;
const SelfCheckPollIntervalMs = 750;
const SelfCheckTimeoutMsDefault = 60_000;
const FinalReloadDelayMs = 10_000;
const DirSizeCacheTtlMs = 30_000;
const SessionCountProbeLimit = 500;

/** @internal testing hook: shorten the self-check deadline. */
export function setSelfCheckTimeoutMsForTest(ms: number): void {
    selfCheckTimeoutMs = ms;
}
let selfCheckTimeoutMs = SelfCheckTimeoutMsDefault;

let migrationInFlight = false;
let migrationToolProc: child_process.ChildProcess | null = null;

interface ToolResult {
    sessionCount: number;
    fileCount: number;
    totalBytes: number;
    renamedOld?: string[];
    warnings?: string[];
}

interface EnvSlotBackup {
    had: boolean;
    value?: string;
}

interface MigrationRollbackState {
    settingsBackup: { path: string; original: Buffer | null } | null;
    envBackup: Record<string, EnvSlotBackup> | null;
    userDataBackup: string | null;
    renamedOld: string[];
    /** True once the backend has been relaunched with the NEW env during this
     * attempt — rollback must stop it before relaunching the old-env backend,
     * or it becomes an orphan still writing to the new location. */
    backendRelaunched: boolean;
}

// ── public API ───────────────────────────────────────────────────────────────

/**
 * Snapshot of the current data locations and their disk usage, for the
 * settings panel. Sizes are computed asynchronously in the main process
 * (with a short-lived cache) so the renderer never blocks.
 */
export async function getDataDirStatus(): Promise<DataDirStatus> {
    const legacyHome = path.join(electron.app.getPath("home"), ".snorkeling");
    const configuredDataDir = readConfiguredDataDir();
    const snorkelingHome = process.env[SnorkelingHomeEnvVar] || legacyHome;
    const sqliteEnvPath = process.env[AiSessionsSqliteIndexEnvVar];
    const aiSessionsDir = sqliteEnvPath
        ? path.dirname(path.normalize(sqliteEnvPath))
        : path.join(snorkelingHome, "ai-sessions");
    const dataDir = getWaveDataDir();
    const userDataDir = electron.app.getPath("userData");
    const [aiSessionsSize, dataSize, userDataSize] = await Promise.all([
        getDirSize(aiSessionsDir),
        getDirSize(dataDir),
        getDirSize(userDataDir),
    ]);
    return {
        datadirSet: configuredDataDir != null,
        configuredDataDir,
        paths: {
            aiSessions: aiSessionsDir,
            data: dataDir,
            userData: userDataDir,
            // [aiSessions, data, userData] — true while the path sits at its
            // default location (no env override, no app:datadir).
            defaults: [
                !sqliteEnvPath,
                !process.env[WaveDataHomeEnvVar] && configuredDataDir == null,
                !process.env[WaveElectronUserDataHomeEnvVar] && configuredDataDir == null,
            ],
        },
        sizes: {
            aiSessions: aiSessionsSize,
            data: dataSize,
            userData: userDataSize,
        },
    };
}

/**
 * Start a migration into targetDir. Returns immediately; progress flows to the
 * renderers via "datadir:progress" events. A refused start returns the reason.
 */
export function beginDataDirMigration(targetDir: string): { started: boolean; error?: string } {
    if (migrationInFlight) {
        return { started: false, error: "a data migration is already in progress" };
    }
    const target = (targetDir ?? "").trim();
    if (target === "") {
        return { started: false, error: "target directory is empty" };
    }
    migrationInFlight = true;
    void runMigration(path.normalize(target)).finally(() => {
        migrationInFlight = false;
        migrationToolProc = null;
    });
    return { started: true };
}

/**
 * Best-effort cancel: kill the one-shot tool. The tool's own signal handling
 * cleans the staging dir (on Windows the kill is a hard terminate; the staging
 * dir is tolerated and cleaned by an idempotent re-run). The orchestrator then
 * takes the normal failure path.
 */
export function cancelDataDirMigration(): boolean {
    const proc = migrationToolProc;
    if (proc == null) return false;
    try {
        proc.kill("SIGINT");
        return true;
    } catch (e) {
        console.log("datadir migration: failed to cancel the migration tool", e);
        return false;
    }
}

/** Relaunch the whole app (the done panel's primary action). */
export function restartAppAfterMigration(): boolean {
    electron.app.relaunch();
    electron.app.exit(0);
    return true;
}

/**
 * Env-assignment policy for the migration switch (design §3 priority: user env
 * > app:datadir > system default, per key):
 *   - unset/blank slot → assign the dataDir-derived value;
 *   - a slot whose current value is exactly what a *previous* dataDir would
 *     have injected (i.e. our own boot injection) → move it to the new dataDir
 *     (re-migration support);
 *   - anything else is a user-provided env value → never touch it.
 */
export function computeMigrationEnvAssignments(
    target: string,
    env: Record<string, string | undefined>,
    oldDataDir: string | null
): { assignments: Record<string, string>; userDataDir: string | null } {
    // blank env → resolveDataDirLaunch returns the full desired map
    const desired = resolveDataDirLaunch({ [DataDirSettingKey]: target }, {});
    const assignments: Record<string, string> = {};
    if (desired != null) {
        const oldDesired = oldDataDir != null ? resolveDataDirLaunch({ [DataDirSettingKey]: oldDataDir }, {}) : null;
        for (const [key, value] of Object.entries(desired.env)) {
            const current = env[key];
            if (current == null || current === "") {
                assignments[key] = value;
                continue;
            }
            if (oldDesired != null && oldDesired.env[key] === current) {
                assignments[key] = value;
            }
        }
    }
    const userDataDir = env[WaveElectronUserDataHomeEnvVar] ? null : path.join(path.normalize(target), "electron");
    return { assignments, userDataDir };
}

// ── orchestration ────────────────────────────────────────────────────────────

async function runMigration(target: string): Promise<void> {
    setSrvMigrationMode(true);
    const rollbackState: MigrationRollbackState = {
        settingsBackup: null,
        envBackup: null,
        userDataBackup: null,
        renamedOld: [],
        backendRelaunched: false,
    };
    try {
        broadcastProgress({ phase: "stopping" });
        await stopWaveSrvGracefully();

        const result = await runMigrationTool(target);

        // commit the switch: settings first (next boot re-reads it), then the
        // live env/userData for this session's relaunch
        const oldDataDir = readConfiguredDataDir(); // null unless this is a re-migration
        rollbackState.settingsBackup = writeAppDataDirSetting(target);
        applyEnvAndUserData(target, oldDataDir, rollbackState);
        rollbackState.renamedOld = result.renamedOld ?? [];

        broadcastProgress({ phase: "restarting" });
        try {
            await relaunchWaveSrv();
            rollbackState.backendRelaunched = true;
        } catch (e) {
            throw new Error(`wavesrv restart failed after migration: ${e}`);
        }

        broadcastProgress({ phase: "selfcheck" });
        await selfCheck(result);

        console.log("datadir migration committed", target);
        broadcastProgress({
            phase: "migrated",
            result: {
                sessionCount: result.sessionCount,
                fileCount: result.fileCount,
                totalBytes: result.totalBytes,
                warnings: result.warnings,
            },
        });
        scheduleFinalReload();
    } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        console.error("datadir migration failed:", reason);
        try {
            await rollbackMigration(rollbackState);
        } catch (rbErr) {
            console.error("datadir migration rollback error:", rbErr);
        }
        broadcastProgress({ phase: "migration-failed", err: reason });
        scheduleFinalReload();
    } finally {
        setSrvMigrationMode(false);
    }
}

/**
 * After either terminal outcome the renderers still point at the dead wavesrv
 * port (endpoint is cached per page load). Reload every window after a grace
 * period so a user who walks away still gets a working app back; the overlay
 * panels stay readable in the meantime.
 */
function scheduleFinalReload(): void {
    setTimeout(() => {
        try {
            reloadAllWaveWindows();
        } catch (e) {
            console.log("datadir migration: final window reload failed", e);
        }
    }, FinalReloadDelayMs);
}

function applyEnvAndUserData(target: string, oldDataDir: string | null, rollbackState: MigrationRollbackState): void {
    const { assignments, userDataDir } = computeMigrationEnvAssignments(target, process.env, oldDataDir);
    const envBackup: Record<string, EnvSlotBackup> = {};
    for (const key of Object.keys(assignments)) {
        envBackup[key] = key in process.env ? { had: true, value: process.env[key] } : { had: false };
        process.env[key] = assignments[key];
    }
    rollbackState.envBackup = envBackup;
    if (userDataDir != null) {
        rollbackState.userDataBackup = electron.app.getPath("userData");
        try {
            if (!existsSync(userDataDir)) {
                mkdirSync(userDataDir, { recursive: true });
            }
        } catch (e) {
            console.log("datadir migration: userData dir creation failed (continuing)", e);
        }
        electron.app.setPath("userData", userDataDir);
    }
}

async function rollbackMigration(state: MigrationRollbackState): Promise<void> {
    // 1. settings.json back to the original bytes (delete if we created it)
    try {
        if (state.settingsBackup != null) {
            if (state.settingsBackup.original == null) {
                rmSync(state.settingsBackup.path, { force: true });
            } else {
                const tmpPath = state.settingsBackup.path + SettingsFileTempSuffix;
                writeFileSync(tmpPath, state.settingsBackup.original);
                renameSync(tmpPath, state.settingsBackup.path);
            }
        }
    } catch (e) {
        console.error("datadir rollback: failed to restore settings.json", e);
    }
    // 2. env back to the pre-migration slots
    if (state.envBackup != null) {
        for (const [key, prev] of Object.entries(state.envBackup)) {
            if (prev.had) process.env[key] = prev.value;
            else delete process.env[key];
        }
    }
    // 3. userData back to the pre-migration path
    if (state.userDataBackup != null) {
        try {
            electron.app.setPath("userData", state.userDataBackup);
        } catch (e) {
            console.error("datadir rollback: failed to restore the userData path", e);
        }
    }
    // 4. every <root>.old back to its live name
    for (const oldPath of state.renamedOld) {
        try {
            if (!existsSync(oldPath)) continue;
            renameSync(oldPath, oldPath.slice(0, -".old".length));
        } catch (e) {
            console.error(`datadir rollback: could not restore ${oldPath}`, e);
        }
    }
    // 5. stop the backend that was relaunched with the NEW env during the failed
    // attempt (self-check ran against it) — without this, the old-env relaunch
    // below would leave an orphan wavesrv still writing to the new location.
    if (state.backendRelaunched) {
        try {
            await stopWaveSrvGracefully();
        } catch (e) {
            console.error("datadir rollback: failed to stop the new-env backend", e);
        }
    }
    // 6. backend back with the restored (old) env
    try {
        await relaunchWaveSrv();
    } catch (e) {
        console.error("datadir rollback: wavesrv restart failed", e);
    }
}

// ── wavesrv lifecycle ─────────────────────────────────────────────────────────

async function stopWaveSrvGracefully(): Promise<void> {
    const proc = getWaveSrvProc();
    if (proc == null) {
        // Nothing to stop (tests / an already-dead backend). The intentional
        // relaunch below still goes through the normal path.
        return;
    }
    await new Promise<void>((resolve) => {
        let settled = false;
        let stopTimer: NodeJS.Timeout | null = null;
        let killTimer: NodeJS.Timeout | null = null;
        const finish = () => {
            if (settled) return;
            settled = true;
            if (stopTimer != null) clearTimeout(stopTimer);
            if (killTimer != null) clearTimeout(killTimer);
            resolve();
        };
        proc.once("exit", finish);
        proc.once("error", finish);
        try {
            // POSIX: graceful SIGINT (the same signal the before-quit path sends).
            // Windows: Node maps this to a hard terminate; SQLite WAL tolerates it.
            proc.kill("SIGINT");
        } catch (e) {
            console.log("datadir migration: failed to signal wavesrv", e);
            finish();
            return;
        }
        stopTimer = setTimeout(() => {
            console.log("datadir migration: wavesrv did not exit in time, killing");
            try {
                proc.kill("SIGKILL");
            } catch (e) {
                console.log("datadir migration: kill failed", e);
                finish();
                return;
            }
            killTimer = setTimeout(finish, WaveSrvKillTimeoutMs);
        }, WaveSrvStopTimeoutMs);
    });
}

// ── one-shot migration tool ──────────────────────────────────────────────────

function runMigrationTool(target: string): Promise<ToolResult> {
    return new Promise<ToolResult>((resolve, reject) => {
        let settled = false;
        const done = (result: ToolResult) => {
            if (settled) return;
            settled = true;
            migrationToolProc = null;
            resolve(result);
        };
        const fail = (reason: string) => {
            if (settled) return;
            settled = true;
            migrationToolProc = null;
            reject(new Error(reason));
        };
        // The tool resolves the *source* roots from its env, exactly like the
        // running server does. The server was spawned with
        // WAVETERM_DATA_HOME = getWaveDataDir() (when the user didn't provide
        // one), so replicate that slot here — the one-shot CLI has no
        // server-side DataHome cache to fall back on.
        const env: Record<string, string> = { ...process.env } as Record<string, string>;
        if (!env[WaveDataHomeEnvVar]) {
            env[WaveDataHomeEnvVar] = getWaveDataDir();
        }
        const electronUserData = electron.app.getPath("userData");
        let proc: child_process.ChildProcessWithoutNullStreams;
        try {
            proc = child_process.spawn(
                getWaveSrvPath(),
                ["--migratedatadir", target, "--electron-userdata", electronUserData],
                { env }
            );
        } catch (e) {
            fail(`failed to spawn the migration tool: ${e}`);
            return;
        }
        migrationToolProc = proc;
        let result: ToolResult | null = null;
        const rlStdout = readline.createInterface({ input: proc.stdout, terminal: false });
        rlStdout.on("line", (line) => {
            let ev: any;
            try {
                ev = JSON.parse(line);
            } catch (_) {
                console.log("[datamigrate]", line);
                return;
            }
            if (ev == null || typeof ev.phase !== "string") return;
            if (ev.phase === "done" && ev.result != null) {
                result = ev.result as ToolResult;
                return;
            }
            if (ev.phase === "error") {
                fail(`migration tool failed: ${ev.err ?? "unknown error"}`);
                return;
            }
            broadcastProgress({
                phase: "migrating",
                toolPhase: ev.phase,
                file: ev.file,
                bytesDone: ev.bytesDone,
                bytesTotal: ev.bytesTotal,
            });
        });
        proc.on("error", (e) => fail(`migration tool error: ${e}`));
        proc.on("exit", (code) => {
            if (settled) return;
            if (code === 0 && result != null) {
                done(result);
            } else if (result != null) {
                fail(`migration tool exited with code ${code} after reporting success`);
            } else {
                fail(`migration tool exited with code ${code ?? "unknown"}${code === 0 ? " without a result" : ""}`);
            }
        });
    });
}

// ── self-check ────────────────────────────────────────────────────────────────

/**
 * Post-restart self-check (design §6.5d): the new backend must answer, and the
 * migrated index db must exist at the effective location.
 *
 * The exact row-count parity was already enforced by the tool's verify phase
 * (source vs target, before commit — that is the authoritative count check);
 * the listed-session count here is a soft/informational probe because the
 * service's scan view and the raw `ai_sessions` table may legitimately differ.
 */
async function selfCheck(result: ToolResult): Promise<void> {
    const deadline = Date.now() + selfCheckTimeoutMs;
    let lastError: unknown = null;
    for (;;) {
        try {
            await callAisessionsList(1);
            lastError = null;
            break;
        } catch (e) {
            lastError = e;
            if (Date.now() >= deadline) break;
            await sleep(SelfCheckPollIntervalMs);
        }
    }
    if (lastError != null) {
        throw new Error(`self-check failed: backend did not come back after restart (${lastError})`);
    }
    const sqlitePath = effectiveSqliteIndexPath();
    if (result.sessionCount > 0) {
        let size = -1;
        try {
            size = statSync(sqlitePath).size;
        } catch (_) {
            throw new Error(`self-check failed: migrated index db not found at ${sqlitePath}`);
        }
        if (size <= 0) {
            throw new Error(`self-check failed: migrated index db is empty (${sqlitePath})`);
        }
    }
    if (result.sessionCount > 0 && result.sessionCount <= SessionCountProbeLimit) {
        try {
            const list = await callAisessionsList(result.sessionCount);
            const listed = Array.isArray(list?.sessions) ? list.sessions.length : 0;
            if (listed !== result.sessionCount) {
                console.log(
                    `datadir self-check: session count mismatch (migrated index ${result.sessionCount}, listed ${listed}) — informational only`
                );
            }
        } catch (e) {
            console.log("datadir self-check: count probe failed (informational)", e);
        }
    }
}

function effectiveSqliteIndexPath(): string {
    const envPath = process.env[AiSessionsSqliteIndexEnvVar];
    if (envPath) return envPath;
    const home = process.env[SnorkelingHomeEnvVar] || path.join(electron.app.getPath("home"), ".snorkeling");
    return path.join(home, "ai-sessions", "index-v2.sqlite");
}

async function callAisessionsList(limit: number): Promise<any> {
    const endpoint = getWebServerEndpoint();
    if (endpoint == null) throw new Error("no web endpoint");
    const resp = await waveFetch(`${endpoint}/wave/service?service=aisessions&method=List`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: "aisessions", method: "List", args: [{ limit }], uicontext: null }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const body = await resp.json();
    if (body == null || body.error != null) throw new Error(String(body?.error ?? "empty response"));
    return body.data ?? {};
}

// ── settings.json write ───────────────────────────────────────────────────────

function readConfiguredDataDir(): string | null {
    try {
        const settingsPath = path.join(getWaveConfigDir(), "settings.json");
        if (!existsSync(settingsPath)) return null;
        const parsed = JSON.parse(readFileSync(settingsPath, "utf8"));
        const raw = parsed?.[DataDirSettingKey];
        if (typeof raw !== "string" || raw.trim() === "") return null;
        return path.normalize(raw.trim());
    } catch (_) {
        return null;
    }
}

/**
 * Read-modify-write app:datadir into settings.json with temp+rename atomicity.
 * The backend is stopped at this point, so there is no concurrent writer.
 * Returns the original bytes for rollback.
 */
function writeAppDataDirSetting(target: string): { path: string; original: Buffer | null } {
    const settingsPath = path.join(getWaveConfigDir(), "settings.json");
    const original = existsSync(settingsPath) ? readFileSync(settingsPath) : null;
    let parsed: any = {};
    if (original != null) {
        parsed = JSON.parse(original.toString("utf8"));
        if (typeof parsed !== "object" || parsed == null || Array.isArray(parsed)) {
            throw new Error("settings.json is not a JSON object; refusing to write app:datadir");
        }
    }
    parsed[DataDirSettingKey] = target;
    const tmpPath = settingsPath + SettingsFileTempSuffix;
    writeFileSync(tmpPath, JSON.stringify(parsed, null, 2) + "\n", "utf8");
    renameSync(tmpPath, settingsPath);
    return { path: settingsPath, original };
}

// ── progress broadcast ────────────────────────────────────────────────────────

function broadcastProgress(evt: DataDirProgressEvent): void {
    for (const waveWindow of getAllWaveWindows()) {
        if (waveWindow == null || waveWindow.isDestroyed()) continue;
        for (const tabView of waveWindow.allLoadedTabViews.values()) {
            if (tabView?.webContents == null || tabView.webContents.isDestroyed()) continue;
            try {
                tabView.webContents.send("datadir:progress", evt);
            } catch (e) {
                console.log("datadir progress send failed", e);
            }
        }
    }
}

// ── size walking ──────────────────────────────────────────────────────────────

const dirSizeCache = new Map<string, { at: number; size?: number }>();

async function getDirSize(dir: string): Promise<number | undefined> {
    const cached = dirSizeCache.get(dir);
    if (cached != null && Date.now() - cached.at < DirSizeCacheTtlMs) {
        return cached.size;
    }
    const size = await walkDirSize(dir);
    dirSizeCache.set(dir, { at: Date.now(), size });
    return size;
}

async function walkDirSize(root: string): Promise<number | undefined> {
    let total = 0;
    async function walk(dir: string): Promise<void> {
        let entries: import("node:fs").Dirent[];
        try {
            entries = await fsPromises.readdir(dir, { withFileTypes: true });
        } catch (_) {
            return; // unreadable (or missing) subdirectory: skip silently
        }
        for (const entry of entries) {
            const full = path.join(dir, entry.name);
            try {
                if (entry.isDirectory()) {
                    await walk(full);
                } else if (entry.isFile()) {
                    total += (await fsPromises.stat(full)).size;
                }
            } catch (_) {
                // raced away / unreadable entry: skip
            }
        }
    }
    try {
        await walk(root);
    } catch (_) {
        return undefined;
    }
    return total;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
