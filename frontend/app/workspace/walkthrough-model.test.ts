// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    applySnapBounds,
    clampWalkthroughBounds,
    defaultWalkthroughBounds,
    detectSnapEdge,
    formatWalkthroughAskContext,
    readWalkthroughBounds,
    stepLocationLabel,
    upsertWalkthroughSession,
    WALKTHROUGH_STORAGE_KEY,
    writeWalkthroughBounds,
    type StorageLike,
} from "./walkthrough-model";

function makeStorage(seed: Record<string, string> = {}): StorageLike {
    const data = new Map(Object.entries(seed));
    return {
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => {
            data.set(k, v);
        },
    };
}

describe("walkthrough-model (L65 Option 2 Step 1)", () => {
    const vp = { width: 1280, height: 800 };

    it("clamps dragged bounds inside viewport and respects min/max size", () => {
        const clamped = clampWalkthroughBounds(
            { x: -200, y: 9999, width: 100, height: 900, minimized: false, snappedEdge: null },
            vp
        );
        expect(clamped.x).toBe(12);
        expect(clamped.width).toBe(320);
        expect(clamped.height).toBe(520);
        expect(clamped.y).toBe(800 - 520 - 12);
    });

    it("detects and applies edge snapping near viewport edges", () => {
        const base = defaultWalkthroughBounds(vp);
        expect(detectSnapEdge({ ...base, x: 8, y: 200 }, vp)).toBe("left");
        expect(detectSnapEdge({ ...base, x: 1280 - base.width - 10, y: 200 }, vp)).toBe("right");
        expect(detectSnapEdge({ ...base, x: 400, y: 10 }, vp)).toBe("top");
        expect(detectSnapEdge({ ...base, x: 400, y: 800 - base.height - 8 }, vp)).toBe("bottom");
        expect(detectSnapEdge({ ...base, x: 400, y: 300 }, vp)).toBeNull();

        const snapped = applySnapBounds({ ...base, x: 8, y: 200 }, "left", vp);
        expect(snapped.x).toBe(12);
        expect(snapped.snappedEdge).toBe("left");
    });

    it("round-trips bounds via storage and ignores corrupt data", () => {
        const store = makeStorage();
        const bounds = { x: 120, y: 90, width: 450, height: 280, minimized: true, snappedEdge: "right" as const };
        writeWalkthroughBounds(store, bounds);
        expect(readWalkthroughBounds(store, vp)).toMatchObject({ x: 120, y: 90, width: 450, height: 280, minimized: true, snappedEdge: "right" });

        const corrupt = makeStorage({ [WALKTHROUGH_STORAGE_KEY]: "{bad-json" });
        expect(readWalkthroughBounds(corrupt, vp).minimized).toBe(false);
    });

    it("manages steps, updates matching step ids, replays, and clears", () => {
        const r1 = upsertWalkthroughSession(null, {
            action: "show",
            sessionId: "s1",
            step: { id: "a", file: "E:\\code\\fileutil.go", line: 150, explanation: "Check binary sample" },
        });
        expect(r1.session?.steps).toHaveLength(1);
        expect(r1.viewIndex).toBe(0);
        expect(stepLocationLabel(r1.session!.steps[0])).toBe("fileutil.go:150");

        const r2 = upsertWalkthroughSession(r1.session, {
            action: "show",
            sessionId: "s1",
            step: { id: "b", file: "pkg/b.go", line: 20, explanation: "Second step", vars: [{ name: "flag", prev: "false", value: "true" }] },
        });
        expect(r2.session?.steps).toHaveLength(2);
        expect(r2.viewIndex).toBe(1);

        // Update step a in place (same id)
        const r3 = upsertWalkthroughSession(r2.session, {
            action: "show",
            sessionId: "s1",
            step: { id: "a", file: "E:\\code\\fileutil.go", line: 151, explanation: "Updated" },
        });
        expect(r3.session?.steps).toHaveLength(2);
        expect(r3.session?.steps[0].line).toBe(151);

        // Replay jump
        const r4 = upsertWalkthroughSession(r2.session, { action: "goto", index: 0 });
        expect(r4.viewIndex).toBe(0);
        expect(r4.session?.currentIndex).toBe(1);

        // Clear
        const r5 = upsertWalkthroughSession(r2.session, { action: "clear" });
        expect(r5.session).toBeNull();
    });

    it("formats concise ask-AI context with variable transitions", () => {
        const ctx = formatWalkthroughAskContext(
            {
                id: "s1",
                title: "Binary guard",
                file: "pkg/util/fileutil/fileutil.go",
                line: 150,
                explanation: "Checks NUL bytes in first 4KB.",
                vars: [{ name: "isBin", prev: "false", value: "true" }],
            },
            1,
            3
        );
        expect(ctx).toContain("[2/3] pkg/util/fileutil/fileutil.go:150 — Binary guard");
        expect(ctx).toContain("isBin: false -> true");
    });
});
