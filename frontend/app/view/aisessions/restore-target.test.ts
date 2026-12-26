// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { buildRestoreBlockOpenRequest } from "./utils";

describe("buildRestoreBlockOpenRequest (TB-2 / L40)", () => {
    const meta: MetaType = { view: "term", "cmd:cwd": "E:/code/snorkeling" };

    it("returns null for default current-tab restore", () => {
        expect(buildRestoreBlockOpenRequest(meta)).toBeNull();
        expect(buildRestoreBlockOpenRequest(meta, {})).toBeNull();
    });

    it("builds tab, newTab, and join requests", () => {
        expect(buildRestoreBlockOpenRequest(meta, { tabId: "tab-2" })).toEqual({
            view: "term",
            tab: "tab-2",
            meta,
        });
        expect(buildRestoreBlockOpenRequest(meta, { newTab: true })).toEqual({
            view: "term",
            tab: "new",
            meta,
        });
        expect(buildRestoreBlockOpenRequest(meta, { tabId: "tab-2", joinBlockId: "blk-1" })).toEqual({
            view: "term",
            tab: "tab-2",
            join: "blk-1",
            meta,
        });
    });
});
