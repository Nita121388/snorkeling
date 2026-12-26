// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { inferSkeletonLayout } from "./tab-skeleton-layout";

describe("inferSkeletonLayout", () => {
    it("follows rootnode flexDirection and proportional child sizes (capped at 3 panes)", () => {
        const res = inferSkeletonLayout(
            {
                rootnode: {
                    flexDirection: "row",
                    children: [{ size: 30 }, { size: 70 }],
                },
            },
            2
        );
        expect(res).toEqual({
            direction: "row",
            panes: [{ flexGrow: 30 }, { flexGrow: 70 }],
        });
    });

    it("supports vertical column splits and caps pane count at 3", () => {
        const res = inferSkeletonLayout(
            {
                rootnode: {
                    flexDirection: "column",
                    children: [{ size: 4 }, { size: 6 }, { size: 5 }, { size: 5 }],
                },
            },
            4
        );
        expect(res).toEqual({
            direction: "column",
            panes: [{ flexGrow: 4 }, { flexGrow: 6 }, { flexGrow: 5 }],
        });
    });

    it("renders a single full pane when a node is magnified", () => {
        const res = inferSkeletonLayout(
            {
                magnifiednodeid: "node-1",
                rootnode: {
                    flexDirection: "row",
                    children: [{ size: 5 }, { size: 5 }],
                },
            },
            2
        );
        expect(res).toEqual({
            direction: "row",
            panes: [{ flexGrow: 1 }],
        });
    });

    it("falls back to blockCount (clamped 1..3) when layoutData is missing", () => {
        expect(inferSkeletonLayout(null, 0)).toEqual({
            direction: "row",
            panes: [{ flexGrow: 1 }],
        });
        expect(inferSkeletonLayout(undefined, 2)).toEqual({
            direction: "row",
            panes: [{ flexGrow: 1 }, { flexGrow: 1 }],
        });
        expect(inferSkeletonLayout({}, 8)).toEqual({
            direction: "row",
            panes: [{ flexGrow: 1 }, { flexGrow: 1 }, { flexGrow: 1 }],
        });
    });
});
