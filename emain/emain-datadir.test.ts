// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import path from "path";
import { describe, expect, it } from "vitest";
import { DataDirSettingKey, resolveDataDirLaunch } from "./emain-datadir";

const DATA_DIR = path.join(path.sep, "migrated", "data-root");

describe("resolveDataDirLaunch", () => {
    it("returns null when app:datadir is missing (default behavior byte-identical)", () => {
        expect(resolveDataDirLaunch(undefined, {})).toBeNull();
        expect(resolveDataDirLaunch(null, {})).toBeNull();
        expect(resolveDataDirLaunch({}, {})).toBeNull();
    });

    it("returns null when app:datadir is blank", () => {
        expect(resolveDataDirLaunch({ [DataDirSettingKey]: "" } as any, {})).toBeNull();
        expect(resolveDataDirLaunch({ [DataDirSettingKey]: "   " } as any, {})).toBeNull();
    });

    it("injects the seven env keys and userData under <dataDir> when set", () => {
        const res = resolveDataDirLaunch({ [DataDirSettingKey]: DATA_DIR } as any, {});
        expect(res).not.toBeNull();
        expect(res.dataDir).toBe(DATA_DIR);
        expect(res.userDataDir).toBe(path.join(DATA_DIR, "electron"));
        expect(res.env).toEqual({
            WAVETERM_AI_SESSIONS_INDEX: path.join(DATA_DIR, "ai-sessions", "index.json"),
            WAVETERM_AI_SESSIONS_SQLITE_INDEX: path.join(DATA_DIR, "ai-sessions", "index-v2.sqlite"),
            WAVETERM_AI_SESSIONS_META: path.join(DATA_DIR, "ai-sessions", "meta.json"),
            WAVETERM_AI_SESSIONS_DELETED_DIR: path.join(DATA_DIR, "ai-sessions", "deleted"),
            WAVETERM_SNORKELING_HOME: DATA_DIR,
            HERO_ROOT: path.join(DATA_DIR, "heroes"),
            WAVETERM_DATA_HOME: path.join(DATA_DIR, "data"),
        });
    });

    it("never overwrites a user-provided env key (each key independent)", () => {
        const userEnv = {
            WAVETERM_AI_SESSIONS_INDEX: "/user/index.json",
            WAVETERM_AI_SESSIONS_SQLITE_INDEX: "/user/index-v2.sqlite",
            WAVETERM_AI_SESSIONS_META: "/user/meta.json",
            WAVETERM_AI_SESSIONS_DELETED_DIR: "/user/deleted",
            WAVETERM_SNORKELING_HOME: "/user/home",
            HERO_ROOT: "/user/heroes",
            WAVETERM_DATA_HOME: "/user/data",
        };
        const res = resolveDataDirLaunch({ [DataDirSettingKey]: DATA_DIR } as any, userEnv);
        expect(res).not.toBeNull();
        expect(res.env).toEqual({});
    });

    it("fills only the unset keys when some env vars are pre-set", () => {
        const res = resolveDataDirLaunch({ [DataDirSettingKey]: DATA_DIR } as any, {
            HERO_ROOT: "/user/heroes",
            WAVETERM_DATA_HOME: "/user/data",
        });
        expect(res.env).not.toHaveProperty("HERO_ROOT");
        expect(res.env).not.toHaveProperty("WAVETERM_DATA_HOME");
        expect(res.env.WAVETERM_SNORKELING_HOME).toBe(DATA_DIR);
        expect(res.env.WAVETERM_AI_SESSIONS_INDEX).toBe(path.join(DATA_DIR, "ai-sessions", "index.json"));
    });

    it("WAVETERM_ELECTRON_USER_DATA_HOME beats dataDir for userData", () => {
        const res = resolveDataDirLaunch({ [DataDirSettingKey]: DATA_DIR } as any, {
            WAVETERM_ELECTRON_USER_DATA_HOME: "/user/electron",
        });
        expect(res).not.toBeNull();
        expect(res.userDataDir).toBeNull();
        // env injection still applies (independent keys)
        expect(res.env.WAVETERM_SNORKELING_HOME).toBe(DATA_DIR);
    });

    it("trims whitespace and normalizes trailing slashes", () => {
        const withSlash = DATA_DIR + path.sep;
        const res = resolveDataDirLaunch({ [DataDirSettingKey]: `  ${withSlash}  ` } as any, {});
        expect(res).not.toBeNull();
        expect(res.dataDir).toBe(path.normalize(DATA_DIR));
        expect(res.env.WAVETERM_SNORKELING_HOME).toBe(path.normalize(DATA_DIR));
        expect(res.userDataDir).toBe(path.join(DATA_DIR, "electron"));
        expect(res.env.WAVETERM_AI_SESSIONS_INDEX).toBe(path.join(DATA_DIR, "ai-sessions", "index.json"));
    });

    it("treats an empty-string env var as unset (fills it)", () => {
        const res = resolveDataDirLaunch({ [DataDirSettingKey]: DATA_DIR } as any, {
            HERO_ROOT: "",
        });
        expect(res.env.HERO_ROOT).toBe(path.join(DATA_DIR, "heroes"));
    });
});
