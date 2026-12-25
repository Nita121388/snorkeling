// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HubCockpit } from "./hub-cockpit";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeAll(async () => {
    await initI18n("zh");
});

async function flush() {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
}

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function rec(partial: Partial<HubRecord> & { id: string }): HubRecord {
    return {
        title: partial.id,
        type: "work_item",
        sourceId: "proj-loop",
        status: "doing",
        sourceUri: "loop/items/" + partial.id + ".md",
        rev: 1,
        ...partial,
    } as HubRecord;
}

const humanWall = rec({
    id: "wi-human",
    title: "Decide rollback path",
    status: "pending",
    heroId: "nita",
    sourceUri: "proj/INBOX.md#L10",
    lineHash: "abc123",
    engineering: {
        itemId: "N-2001",
        priority: "P0",
        severity: "S1",
        subsystem: "pkg/hub",
        mappedBy: "touch:path-heuristic",
        runState: "parked",
        parkReason: "human-wall",
        gates: { g1: "pass", g2: "pass", g3: "human", g4: "na", g5: "na", g6: "na", g7: "na" },
        ask: "Roll back or patch forward?",
        options: ["Roll back", "Patch forward"],
        touch: ["pkg/hub/types.go"],
        trellisTask: ".trellis/tasks/N-2001",
        matchedSpecs: [".trellis/spec/backend/hub-contract.md"],
        proveEvidence: "vitest: 62 pass",
    },
});

const driftGate = rec({
    id: "wi-drift",
    title: "Re-sign G1 after PRD edit",
    status: "pending",
    engineering: {
        itemId: "N-2002",
        priority: "P1",
        subsystem: "pkg/hub",
        mappedBy: "touch:trellis-spec",
        runState: "idle",
        prdDrift: true,
        gates: { g1: "drift", g2: "auto", g3: "na" },
        touch: ["pkg/hub/adapter_loop.go"],
    },
});

const inboxItem = rec({
    id: "inbox-L39",
    title: "Mount the loop repo",
    type: "inbox",
    status: "unread",
    sourceId: "proj-snorkeling",
});

const records = [humanWall, driftGate, inboxItem];

function makeHarness() {
    const onAct = vi.fn(
        async (
            r: HubRecord,
            _actionKey: string,
            _confirm: boolean,
            _editText?: string
        ): Promise<HubWritebackDiff | undefined> => ({
            file: "INBOX.md",
            before: `TODO ${r.title}`,
            after: `DONE ${r.title}`,
        })
    );
    const onOpenHeroBot = vi.fn();
    return { onAct, onOpenHeroBot };
}

function renderCockpit(
    harness: ReturnType<typeof makeHarness>,
    props?: Partial<Parameters<typeof HubCockpit>[0]>
) {
    act(() => {
        root.render(
            <HubCockpit
                records={records}
                onAct={harness.onAct}
                onOpenHeroBot={harness.onOpenHeroBot}
                {...props}
            />
        );
    });
}

describe("HubCockpit", () => {
    it("renders pulse buttons, subsystem rail and the fixed 7-gate chain incl. human and drift", () => {
        const h = makeHarness();
        renderCockpit(h);

        expect(container.querySelector('[data-testid="cockpit-pulse-human"]')?.textContent).toContain("待人签 2");
        expect(container.querySelector('[data-testid="cockpit-pulse-inbox"]')?.textContent).toContain("收件 1");

        // subsystem rail: All + pkg/hub entries
        expect(container.querySelector('[data-testid="cockpit-subsystem-all"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="cockpit-subsystem-pkg/hub"]')?.textContent).toContain("pkg/hub");

        // every card carries exactly 7 gate pills
        const cards = Array.from(container.querySelectorAll('[data-testid="cockpit-card"]'));
        expect(cards.length).toBe(3);
        for (const card of cards) {
            expect(card.querySelectorAll('[data-testid="cockpit-gate"]').length).toBe(7);
        }
        // drift + human states are represented (not collapsed into a single dot)
        const states = new Set(
            Array.from(container.querySelectorAll('[data-testid="cockpit-gate"]')).map((el) =>
                el.getAttribute("data-state")
            )
        );
        expect(states).toContain("drift");
        expect(states).toContain("human");
        expect(states).toContain("pass");
        // inspector defaults to the gates tab and shows the first record's chain
        const inspectorPills = container.querySelectorAll(
            '[data-testid="hub-cockpit"] [data-testid="cockpit-gate"][data-state="human"]'
        );
        expect(inspectorPills.length).toBeGreaterThan(0);
        expect(container.textContent).toContain("Roll back or patch forward?");
    });

    it("Dry-Run (confirm=false) and Confirm (confirm=true) route through onAct with the decide key", async () => {
        const h = makeHarness();
        renderCockpit(h);

        const buttons = Array.from(container.querySelectorAll("button"));
        const dryRun = buttons.find((b) => b.textContent?.includes("Dry-Run"));
        const confirm = buttons.find((b) => b.textContent?.includes("✓"));
        const reject = buttons.find((b) => b.textContent?.includes("✗"));
        expect(dryRun).toBeDefined();
        expect(confirm).toBeDefined();
        expect(reject).toBeDefined();

        await act(async () => {
            dryRun.click();
            await flush();
        });
        expect(h.onAct).toHaveBeenCalledWith(humanWall, "decide", false, undefined);

        await act(async () => {
            confirm.click();
            await flush();
        });
        expect(h.onAct).toHaveBeenCalledWith(humanWall, "decide", true, undefined);

        // dry-run diff lands in the inspector
        expect(container.textContent).toContain("TODO Decide rollback path");
        expect(container.textContent).toContain("DONE Decide rollback path");
    });

    it("clicking human-wall option #2 signs the decision with editText '2'", async () => {
        const h = makeHarness();
        renderCockpit(h);

        const opt2 = container.querySelector<HTMLButtonElement>('[data-testid="cockpit-option-2"]');
        expect(opt2).not.toBeNull();
        expect(opt2.textContent).toContain("Patch forward");

        await act(async () => {
            opt2.click();
            await flush();
        });
        expect(h.onAct).toHaveBeenCalledWith(humanWall, "decide", true, "2");
    });

    it("guards the search input against IME composition commits", async () => {
        const h = makeHarness();
        renderCockpit(h);
        expect(container.querySelectorAll('[data-testid="cockpit-card"]').length).toBe(3);

        const search = container.querySelector<HTMLInputElement>('[data-testid="cockpit-search"]');
        expect(search).not.toBeNull();

        const setVal = (val: string) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
            setter?.call(search, val);
            search.dispatchEvent(new Event("input", { bubbles: true }));
        };

        act(() => setVal("rollback"));

        // Enter during composition must NOT apply the filter
        const composingEnter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true });
        Object.defineProperty(composingEnter, "isComposing", { value: true });
        act(() => {
            search.dispatchEvent(composingEnter);
        });
        expect(container.querySelectorAll('[data-testid="cockpit-card"]').length).toBe(3);

        // plain Enter applies it
        await act(async () => {
            search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            await flush();
        });
        const cards = container.querySelectorAll('[data-testid="cockpit-card"]');
        expect(cards.length).toBe(1);
        expect(cards[0].textContent).toContain("Decide rollback path");
    });

    it("inbox pulse cards expose inline dispatch/mark-done actions", async () => {
        const h = makeHarness();
        renderCockpit(h);

        act(() => {
            container
                .querySelector<HTMLButtonElement>('[data-testid="cockpit-pulse-inbox"]')
                .click();
        });
        expect(container.querySelectorAll('[data-testid="cockpit-card"]').length).toBe(1);

        const dispatch = container.querySelector<HTMLButtonElement>('[data-testid="inbox-dispatch-hero"]');
        const markDone = container.querySelector<HTMLButtonElement>('[data-testid="inbox-mark-done"]');
        expect(dispatch).not.toBeNull();
        expect(markDone).not.toBeNull();

        await act(async () => {
            markDone.click();
            await flush();
        });
        expect(h.onAct).toHaveBeenCalledWith(inboxItem, "mark_done", true, undefined);
    });
});
