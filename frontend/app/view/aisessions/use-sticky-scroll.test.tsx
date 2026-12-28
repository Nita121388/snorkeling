// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { isUpwardScrollKey, shouldUnlockOnPointerDown, useStickyScroll } from "./use-sticky-scroll";

describe("useStickyScroll helpers", () => {
    it("identifies upward scroll keys", () => {
        expect(isUpwardScrollKey("ArrowUp")).toBe(true);
        expect(isUpwardScrollKey("PageUp")).toBe(true);
        expect(isUpwardScrollKey("Home")).toBe(true);
        expect(isUpwardScrollKey("ArrowDown")).toBe(false);
        expect(isUpwardScrollKey("a")).toBe(false);
    });

    it("detects pointerdown on the scrollbar track", () => {
        expect(shouldUnlockOnPointerDown(398, 0, 400)).toBe(true);
        expect(shouldUnlockOnPointerDown(200, 0, 400)).toBe(false);
    });
});

describe("useStickyScroll hook", () => {
    let container: HTMLDivElement | null = null;
    let root: Root | null = null;

    afterEach(() => {
        if (root) {
            act(() => root!.unmount());
            root = null;
        }
        container?.remove();
        container = null;
    });

    it("unlocks only on upward wheel intent and re-locks on jumpToBottom", () => {
        let api: ReturnType<typeof useStickyScroll> | null = null;
        function Harness() {
            const ref = useRef<HTMLDivElement | null>(null);
            const sticky = useStickyScroll({ scrollRef: ref, active: true });
            api = sticky;
            return (
                <div ref={ref} data-testid="scroller" tabIndex={0}>
                    <div data-testid="inner" />
                </div>
            );
        }

        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
        act(() => root!.render(<Harness />));

        const scroller = container.querySelector('[data-testid="scroller"]') as HTMLDivElement;
        Object.defineProperty(scroller, "scrollHeight", { value: 1200, configurable: true });
        Object.defineProperty(scroller, "clientHeight", { value: 400, configurable: true });

        expect(api?.pinned).toBe(true);

        // Downward wheel keeps follow locked.
        act(() => {
            scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 120 }));
        });
        expect(api?.pinned).toBe(true);

        // Upward wheel unlocks follow.
        act(() => {
            scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -80 }));
        });
        expect(api?.pinned).toBe(false);

        // Jump to bottom snaps scrollTop and re-locks follow.
        act(() => {
            api?.jumpToBottom();
        });
        expect(api?.pinned).toBe(true);
        expect(scroller.scrollTop).toBe(1200);
    });
});
