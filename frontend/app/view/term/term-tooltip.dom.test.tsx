// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TermLinkTooltip } from "./term-tooltip";
import type { TermWrap } from "./termwrap";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("TermLinkTooltip image hover preview (L70 IP-1)", () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.useFakeTimers();
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        vi.useRealTimers();
    });

    it("renders thumbnail preview for local image links and clears on leave", async () => {
        const fakeWrap = { onLinkHover: null as TermWrap["onLinkHover"] } as TermWrap;
        const loader = vi.fn(async () => "data:image/png;base64,iVBORw0KGgo=");

        await act(async () => {
            root.render(<TermLinkTooltip termWrap={fakeWrap} loadImagePreview={loader} />);
        });

        await act(async () => {
            fakeWrap.onLinkHover?.("file:///E:/shots/waveterm_paste_1.png", 100, 120);
            vi.advanceTimersByTime(650);
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(loader).toHaveBeenCalledWith("E:/shots/waveterm_paste_1.png");
        const preview = document.body.querySelector('[data-testid="term-image-hover-preview"]');
        expect(preview).not.toBeNull();
        expect(preview?.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
        expect(preview?.textContent).toContain("waveterm_paste_1.png");

        // Leave clears immediately.
        await act(async () => {
            fakeWrap.onLinkHover?.(null, 0, 0);
        });
        expect(document.body.querySelector('[data-testid="term-image-hover-preview"]')).toBeNull();
    });

    it("falls back to plain hint text when loader returns null or link is not an image", async () => {
        const fakeWrap = { onLinkHover: null as TermWrap["onLinkHover"] } as TermWrap;
        const loader = vi.fn(async () => null);

        await act(async () => {
            root.render(<TermLinkTooltip termWrap={fakeWrap} loadImagePreview={loader} />);
        });

        await act(async () => {
            fakeWrap.onLinkHover?.("file:///E:/code/missing.png", 80, 90);
            vi.advanceTimersByTime(650);
            await Promise.resolve();
        });

        expect(loader).toHaveBeenCalledTimes(1);
        expect(document.body.querySelector('[data-testid="term-image-hover-preview"]')).toBeNull();
        expect(document.body.textContent).toContain("click to open");

        await act(async () => {
            fakeWrap.onLinkHover?.("https://example.com/page", 80, 90);
            vi.advanceTimersByTime(650);
        });
        expect(loader).toHaveBeenCalledTimes(1);
    });
});
