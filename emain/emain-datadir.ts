// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Data-directory relocation (task 12-19-datadir-migration, batch 1).
//
// Pure resolution logic only: no electron imports, no process.env mutation, no
// fs — everything is unit-testable. The wiring (read settings.json at boot,
// apply env, app.setPath) lives in emain-platform.ts next to the existing
// WAVETERM_ELECTRON_USER_DATA_HOME handling; the migration orchestration
// (batch 3) will live in this module too.
//
// Semantics (design §3):
// - `app:datadir` empty/whitespace/absent → no injection at all: default-path
//   behavior stays byte-identical.
// - Non-empty → fill (never overwrite) the seven derived env vars, and point
//   Electron userData at <dataDir>/electron unless WAVETERM_ELECTRON_USER_DATA_HOME
//   is already set (user env always wins).
// - Priority per key, independently: user env > app:datadir > system default.

import path from "path";

// Env key names re-exported for the migration orchestrator (same source of
// truth as the boot injection above — never duplicate the literals).
export {
    AiSessionsDeletedDirEnvVar,
    AiSessionsIndexEnvVar,
    AiSessionsMetaEnvVar,
    AiSessionsSqliteIndexEnvVar,
    HeroRootEnvVar,
    SnorkelingHomeEnvVar,
    WaveDataHomeEnvVar,
    WaveElectronUserDataHomeEnvVar,
};
export const DataDirSettingKey = "app:datadir";

const AiSessionsIndexEnvVar = "WAVETERM_AI_SESSIONS_INDEX";
const AiSessionsSqliteIndexEnvVar = "WAVETERM_AI_SESSIONS_SQLITE_INDEX";
const AiSessionsMetaEnvVar = "WAVETERM_AI_SESSIONS_META";
const AiSessionsDeletedDirEnvVar = "WAVETERM_AI_SESSIONS_DELETED_DIR";
const SnorkelingHomeEnvVar = "WAVETERM_SNORKELING_HOME";
const HeroRootEnvVar = "HERO_ROOT";
const WaveDataHomeEnvVar = "WAVETERM_DATA_HOME";
const WaveElectronUserDataHomeEnvVar = "WAVETERM_ELECTRON_USER_DATA_HOME";
export interface DataDirLaunch {
    /** Normalized dataDir root (trim + path.normalize). */
    dataDir: string;
    /** Env assignments to apply: only keys that are unset/blank in the passed env. */
    env: Record<string, string>;
    /** userData dir derived from dataDir, or null when WAVETERM_ELECTRON_USER_DATA_HOME already covers it. */
    userDataDir: string | null;
}

export type DataDirLaunchSettings = { [DataDirSettingKey]?: string } | null | undefined;

// path.normalize keeps a trailing separator on Windows ("C:\\data\\" stays
// "C:\\data\\"), so strip it explicitly while preserving filesystem roots
// ("C:\\", "/").
function normalizeDataDir(raw: string): string {
    let cleaned = path.normalize(raw.trim());
    while (cleaned.length > 1 && cleaned.endsWith(path.sep) && path.dirname(cleaned) !== cleaned) {
        cleaned = cleaned.slice(0, -1);
    }
    return cleaned;
}

/**
 * Resolve the boot-time effect of the `app:datadir` setting against the given
 * environment. Returns null when the setting is absent/blank (caller must be a
 * no-op). The returned `env` only contains keys whose target env slot is
 * empty, so an explicit user-provided value always wins, key by key.
 */
export function resolveDataDirLaunch(launchSettings: DataDirLaunchSettings, env: Record<string, string | undefined>): DataDirLaunch | null {
    const rawDataDir = launchSettings?.[DataDirSettingKey];
    if (typeof rawDataDir !== "string" || rawDataDir.trim() === "") {
        return null;
    }
    const dataDir = normalizeDataDir(rawDataDir.trim());
    if (dataDir === "" || dataDir === ".") {
        return null;
    }

    const desired: Record<string, string> = {
        [AiSessionsIndexEnvVar]: path.join(dataDir, "ai-sessions", "index.json"),
        [AiSessionsSqliteIndexEnvVar]: path.join(dataDir, "ai-sessions", "index-v2.sqlite"),
        [AiSessionsMetaEnvVar]: path.join(dataDir, "ai-sessions", "meta.json"),
        [AiSessionsDeletedDirEnvVar]: path.join(dataDir, "ai-sessions", "deleted"),
        [SnorkelingHomeEnvVar]: dataDir,
        [HeroRootEnvVar]: path.join(dataDir, "heroes"),
        [WaveDataHomeEnvVar]: path.join(dataDir, "data"),
    };
    const envToSet: Record<string, string> = {};
    for (const [key, value] of Object.entries(desired)) {
        const current = env[key];
        if (current === undefined || current === "") {
            envToSet[key] = value;
        }
    }

    // userData: WAVETERM_ELECTRON_USER_DATA_HOME (handled by the pre-existing
    // block in emain-platform.ts) beats dataDir. Null means "leave userData alone".
    const userDataDir = env[WaveElectronUserDataHomeEnvVar] ? null : path.join(dataDir, "electron");

    return { dataDir, env: envToSet, userDataDir };
}
