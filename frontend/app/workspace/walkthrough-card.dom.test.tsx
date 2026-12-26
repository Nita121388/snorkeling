// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const wpsMock = vi.hoisted(() => ({
    subscribe: vi.fn(() => () => {}),
}));

const globalMocks = vi.hoisted(() => ({
    openInVSCode: vi.fn(async () => true),
    createBlock: vi.fn(async () => "blk-1"),
}));

vi.mock("@/app/store/wps", () => ({
    waveEventSubscribeSingle: wpsMock.subscribe,
}));

vi.mock("@/app/store/global", () => ({
    createBlock: globalMocks.createBlock,
    getApi: () => ({ openInVSCode: globalMocks.openInVSCode }),
}));

vi.mock("@/app/store/services", () => ({
    ObjectService: { UpdateObjectMeta: vi.fn(async () => {}) },
}));

vi.mock("@/store/global", () => ({
    atoms: { staticTabId: { toString: () => "staticTabId" } },
}));

vi.mock("@/store/wos", () => ({
    makeORef: (otype: string, oid: string) => `${otype}:${oid}`,
    getObjectValue: () => null,
}));

vi.mock("@/app/store/jotaiStore", async () => {
    const jotai = await import("jotai");
    return { globalStore: jotai.getDefaultStore() };
});

vi.mock("react-i18next", () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

import { WalkthroughCard } from "./walkthrough-card";
import { applyWalkthroughEvent, clearWalkthrough } from "./walkthrough-store";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    globalMocks.openInVSCode.mockClear();
    globalMocks.createBlock.mockClear();
    clearWalkthrough();
});

afterEach(async () => {
    clearWalkthrough();
    await act(async () => {
        root.unmount();
    });
    container.remove();
});

describe("WalkthroughCard (app-wide draggable overlay)", () => {
    it("renders nothing when no walkthrough session is active", async () => {
        await act(async () => {
            root.render(<WalkthroughCard />);
        });
        expect(container.querySelector("[data-testid='walkthrough-card']")).toBeNull();
    });

    it("renders steps, variable transitions, replay badge, minimize pill, and close", async () => {
        await act(async () => {
            root.render(<WalkthroughCard />);
            applyWalkthroughEvent(
                {
                    action: "show",
                    sessionId: "wt1",
                    steps: [
                        { id: "s1", title: "Entry", file: "E:/code/a.go", line: 10, explanation: "Start here." },
                        {
                            id: "s2",
                            title: "Check",
                            file: "E:/code/b.go",
                            line: 42,
                            explanation: "Checks binary flag.",
                            vars: [{ name: "isBin", prev: "false", value: "true" }],
                        },
                    ],
                    index: 1,
                },
                false
            );
        });

        expect(container.querySelector("[data-testid='walkthrough-explanation']")?.textContent).toBe("Checks binary flag.");
        expect(container.querySelector("[data-testid='walkthrough-vars']")?.textContent).toContain("isBin =false→true");
        expect(container.querySelector("[data-testid='walkthrough-replay-badge']")).toBeNull();

        // Step back via crumb -> replay badge appears
        const crumb0 = container.querySelector<HTMLButtonElement>("[data-testid='walkthrough-crumb-0']");
        await act(async () => {
            crumb0!.click();
        });
        expect(container.querySelector("[data-testid='walkthrough-replay-badge']")).not.toBeNull();
        expect(container.querySelector("[data-testid='walkthrough-explanation']")?.textContent).toBe("Start here.");

        // Minimize -> compact pill, then expand back
        const minBtn = container.querySelector<HTMLButtonElement>("[data-testid='walkthrough-minimize-btn']");
        await act(async () => {
            minBtn!.click();
        });
        expect(container.querySelector("[data-testid='walkthrough-card-pill']")).not.toBeNull();
        const expandBtn = container.querySelector<HTMLButtonElement>("[data-testid='walkthrough-expand-btn']");
        await act(async () => {
            expandBtn!.click();
        });
        expect(container.querySelector("[data-testid='walkthrough-card']")).not.toBeNull();

        // Close clears card
        const closeBtn = container.querySelector<HTMLButtonElement>("[data-testid='walkthrough-close-btn']");
        await act(async () => {
            closeBtn!.click();
        });
        expect(container.querySelector("[data-testid='walkthrough-card']")).toBeNull();
    });
});
