// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Regression test for bottom-right WidgetsBar Settings/Apps popup rendering off-screen
// at translate(-138px, 12px) in 0.0.164.
//
// Root cause (verified live via CDP against 0.0.164):
//   1. `Widgets` used `useRef` (`settingsButtonRef` / `appsButtonRef`) across two mutually
//      exclusive `mode` branches (`supercompact` vs `normal|compact`).
//   2. `SettingsFloatingWindow` / `AppsFloatingWindow` stayed mounted while closed.
//   3. `@floating-ui/react`'s `useFloatingRootContext` initializes `positionReference` via
//      `useState(elementsProp.reference)` once on mount and never updates when
//      `elements.reference` changes on later renders.
//   4. After a `mode` swap detached the initial button node (0x0 rect), clicking the live
//      button positioned the popup against the detached 0x0 node → off-screen at x=-138px.
//
// @vitest-environment jsdom

import { autoUpdate, FloatingPortal, offset, shift, useFloating } from "@floating-ui/react";
import { act, useLayoutEffect, useState } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mockRect(el: HTMLElement, rect: { left: number; top: number; width: number; height: number }) {
    const domRect = {
        x: rect.left,
        y: rect.top,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
        toJSON: () => rect,
    } as DOMRect;
    Object.defineProperty(el, "getBoundingClientRect", {
        configurable: true,
        value: () => domRect,
    });
    Object.defineProperty(el, "getClientRects", {
        configurable: true,
        value: () => [domRect],
    });
}

function FixedFloatingPopup({
    isOpen,
    referenceElement,
}: {
    isOpen: boolean;
    referenceElement: HTMLElement;
}) {
    const { refs, floatingStyles } = useFloating({
        open: isOpen,
        placement: "left-start",
        middleware: [offset(8), shift({ padding: 12 })],
        whileElementsMounted: autoUpdate,
        elements: { reference: referenceElement },
    });

    useLayoutEffect(() => {
        if (refs.reference.current !== referenceElement) {
            refs.setPositionReference(referenceElement);
        }
    }, [referenceElement, refs]);

    if (!isOpen) return null;
    return (
        <FloatingPortal>
            <div data-testid="settings-popup" ref={refs.setFloating} style={floatingStyles}>
                settings
            </div>
        </FloatingPortal>
    );
}

describe("WidgetsBar popup anchor sync", () => {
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

    it("tracks the new connected button node when mode swaps while mounted", async () => {
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);

        let setModeExternal!: (m: "normal" | "supercompact") => void;
        let setOpenExternal!: (o: boolean) => void;

        function Harness() {
            const [mode, setMode] = useState<"normal" | "supercompact">("normal");
            const [open, setOpen] = useState(true);
            const [btnEl, setBtnEl] = useState<HTMLDivElement | null>(null);
            setModeExternal = setMode;
            setOpenExternal = setOpen;

            const attach = (el: HTMLDivElement | null) => {
                if (el) {
                    if (mode === "supercompact") {
                        mockRect(el, { left: 1773, top: 870, width: 24, height: 32 });
                    } else {
                        mockRect(el, { left: 1773, top: 870, width: 48, height: 57 });
                    }
                }
                setBtnEl(el);
            };

            return (
                <>
                    {mode === "supercompact" ? (
                        <div key="sc" ref={attach} data-testid="btn-sc" />
                    ) : (
                        <div key="nm" ref={attach} data-testid="btn-nm" />
                    )}
                    {open && btnEl != null && <FixedFloatingPopup isOpen={open} referenceElement={btnEl} />}
                </>
            );
        }

        await act(async () => {
            root!.render(<Harness />);
            await new Promise((r) => setTimeout(r, 20));
        });

        // Swap mode while open: previous DOM node detaches (0x0 rect), new node sits at x=1773.
        await act(async () => {
            setModeExternal("supercompact");
            await new Promise((r) => setTimeout(r, 30));
        });

        const popup = document.querySelector<HTMLElement>('[data-testid="settings-popup"]');
        expect(popup).not.toBeNull();
        // With width=0 in jsdom, left-start + offset(8) places x at 1773 - 0 - 8 = 1765 (never -8 / -138).
        expect(popup!.style.transform).toContain("1765px");

        // Close and reopen after another mode swap.
        await act(async () => {
            setOpenExternal(false);
        });
        await act(async () => {
            setModeExternal("normal");
        });
        await act(async () => {
            setOpenExternal(true);
            await new Promise((r) => setTimeout(r, 30));
        });
        const popup2 = document.querySelector<HTMLElement>('[data-testid="settings-popup"]');
        expect(popup2).not.toBeNull();
        expect(popup2!.style.transform).toContain("1765px");
    });
});

describe("widgets.tsx Settings/Apps floating anchor contract", () => {
    const src = readFileSync(join(__dirname, "widgets.tsx"), "utf8");

    it("stores settings and apps anchor elements in state instead of mutable refs", () => {
        expect(src).not.toContain("settingsButtonRef");
        expect(src).not.toContain("appsButtonRef");
        expect(src).toContain("const [settingsButtonEl, setSettingsButtonEl] = useState<HTMLDivElement | null>(null)");
        expect(src).toContain("const [appsButtonEl, setAppsButtonEl] = useState<HTMLDivElement | null>(null)");
        expect(src).toMatch(/ref=\{setSettingsButtonEl\}/);
        expect(src).toMatch(/ref=\{setAppsButtonEl\}/);
    });

    it("mounts SettingsFloatingWindow and AppsFloatingWindow only when open and anchored", () => {
        expect(src).toContain("isSettingsOpen && settingsButtonEl != null && (");
        expect(src).toContain("isAppsOpen && appsButtonEl != null && (");
    });

    it("syncs refs.setPositionReference when referenceElement changes", () => {
        const matches = src.match(/refs\.setPositionReference\(referenceElement\)/g) ?? [];
        expect(matches.length).toBeGreaterThanOrEqual(2);
    });
});
