// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeAll, describe, expect, it } from "vitest";
import { i18n, initI18n } from "@/i18n/config";
import { DEFAULT_TTL_SECONDS, TTLS, formatExpiry, scopeSummary, tokenState } from "./agentaccesssettings";

// i18n 资源为 en 真源：迁移后 formatExpiry 由 i18n.t 产出，先把实例初始化到 en（Pattern I）。
beforeAll(async () => {
    await initI18n("en");
});

describe("tokenState", () => {
    it("reports live for an unrevoked, unexpired token", () => {
        expect(tokenState({ revoked: false, expired: false })).toBe("live");
    });

    it("prefers revoked over expired", () => {
        // A revoked token that later expires is still "revoked": that is the
        // reason it stopped working, and saying "expired" would hide the action.
        expect(tokenState({ revoked: true, expired: true })).toBe("revoked");
        expect(tokenState({ revoked: true, expired: false })).toBe("revoked");
    });

    it("reports expired", () => {
        expect(tokenState({ revoked: false, expired: true })).toBe("expired");
    });
});

describe("formatExpiry", () => {
    const now = 1_000_000_000_000;

    it("handles a missing expiry", () => {
        expect(formatExpiry(0, now)).toBe(i18n.t("waveconfig:agentAccess.expiryNone"));
    });

    it("uses minutes below an hour", () => {
        expect(formatExpiry(now + 15 * 60_000, now)).toBe(
            i18n.t("waveconfig:agentAccess.expiryMinutes", { count: 15 })
        );
    });

    it("uses hours below two days", () => {
        expect(formatExpiry(now + 8 * 3_600_000, now)).toBe(
            i18n.t("waveconfig:agentAccess.expiryHours", { count: 8 })
        );
    });

    it("uses days beyond that", () => {
        expect(formatExpiry(now + 72 * 3_600_000, now)).toBe(
            i18n.t("waveconfig:agentAccess.expiryDays", { count: 3 })
        );
    });

    it("says expired for a past timestamp", () => {
        expect(formatExpiry(now - 1, now)).toBe(i18n.t("waveconfig:agentAccess.expiryExpired"));
    });
});

describe("TTLS presets", () => {
    it("keeps the short tiers and adds the N66 long tiers (7d / 30d)", () => {
        // N66-1219 ①: the panel must be able to express the raised server
        // tiers (default 7d, max 30d); otherwise the grant silently falls back
        // to whatever the last short preset was.
        const seconds = TTLS.map((ttl) => ttl.seconds);
        for (const want of [900, 1800, 3600, 28800, 604800, 2592000]) {
            expect(seconds).toContain(want);
        }
    });

    it("defaults the panel selection to the server default (7d)", () => {
        expect(DEFAULT_TTL_SECONDS).toBe(604800);
    });
});

describe("scopeSummary", () => {
    it("joins scopes in the order the token carries them", () => {
        expect(scopeSummary(["observe", "navigate"])).toBe("observe, navigate");
    });

    it("falls back to observe when the list is empty", () => {
        // The backend defaults an empty scope list to observe; the panel must
        // display the effective value, not an empty cell that reads as "no rights".
        expect(scopeSummary([])).toBe("observe");
        expect(scopeSummary(undefined)).toBe("observe");
    });
});
