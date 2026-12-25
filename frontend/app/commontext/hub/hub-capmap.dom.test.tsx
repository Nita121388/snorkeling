// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HubCapMap } from "./hub-capmap";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeAll(async () => {
    await initI18n("zh");
});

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
        updatedAt: "2026-12-20T10:00:00Z",
        ...partial,
    } as HubRecord;
}

const records: HubRecord[] = [
    rec({
        id: "wi-1",
        title: "Human wall in hub adapter",
        status: "pending",
        engineering: {
            priority: "P0",
            severity: "S1",
            subsystem: "pkg/hub",
            runState: "parked",
            parkReason: "human-wall",
            matchedSpecs: [".trellis/spec/backend/hub-contract.md"],
        },
    }),
    rec({
        id: "wi-2",
        title: "Cockpit view wiring",
        engineering: {
            priority: "P2",
            subsystem: "frontend/hub",
            runState: "running",
        },
    }),
    rec({
        id: "wi-3",
        title: "Shipped docs",
        status: "done",
        updatedAt: "2026-09-01T00:00:00Z",
        engineering: {
            subsystem: "docs",
            runState: "released",
        },
    }),
];

function renderMap() {
    const onFocusInCockpit = vi.fn();
    const onSelectRecord = vi.fn();
    act(() => {
        root.render(
            <HubCapMap records={records} onFocusInCockpit={onFocusInCockpit} onSelectRecord={onSelectRecord} />
        );
    });
    return { onFocusInCockpit, onSelectRecord };
}

describe("HubCapMap", () => {
    it("renders the subsystem heatmap grid with health, counts and specs", () => {
        renderMap();

        expect(container.querySelector('[data-testid="hub-capmap"]')).not.toBeNull();
        expect(container.textContent).toContain("能力地图");
        expect(container.textContent).toContain("3 个子系统");

        const hubCard = container.querySelector('[data-testid="capmap-card-pkg/hub"]');
        expect(hubCard).not.toBeNull();
        expect(hubCard.textContent).toContain("pkg/hub");
        expect(hubCard.textContent).toContain("1 条规格");

        const frontendCard = container.querySelector('[data-testid="capmap-card-frontend/hub"]');
        expect(frontendCard).not.toBeNull();
        expect(frontendCard.textContent).toContain("frontend/hub");

        // grid mode is the default: no timeline rows yet
        expect(container.querySelectorAll('[data-testid="capmap-timeline-row"]').length).toBe(0);
    });

    it("switches the drilldown drawer when clicking a subsystem card", () => {
        const { onSelectRecord } = renderMap();

        const drawer = container.querySelector('[data-testid="capmap-drilldown"]');
        expect(drawer.textContent).toContain("选择一个子系统查看其记录");

        act(() => {
            container.querySelector<HTMLButtonElement>('[data-testid="capmap-card-pkg/hub"]').click();
        });

        expect(container.textContent).toContain("Human wall in hub adapter");
        expect(container.textContent).not.toContain("Cockpit view wiring");

        const row = container.querySelector<HTMLButtonElement>('[data-testid="capmap-drilldown-record"]');
        expect(row).not.toBeNull();
        act(() => {
            row.click();
        });
        expect(onSelectRecord).toHaveBeenCalledWith(expect.objectContaining({ id: "wi-1" }));
    });

    it("toggles into the evolution timeline mode and renders entries newest first", () => {
        renderMap();

        act(() => {
            container.querySelector<HTMLButtonElement>('[data-testid="capmap-mode-timeline"]').click();
        });

        const rows = Array.from(container.querySelectorAll('[data-testid="capmap-timeline-row"]'));
        // wi-3 (docs) is done/released in September: outside the 30-day window
        expect(rows.map((r) => r.textContent)).not.toContain(expect.stringContaining("Shipped docs"));
        expect(rows.length).toBe(2);
        expect(rows[0].textContent).toContain("Human wall in hub adapter");
        expect(rows[0].textContent).toContain("pkg/hub");
        expect(rows[1].textContent).toContain("Cockpit view wiring");

        // back to grid mode
        act(() => {
            container.querySelector<HTMLButtonElement>('[data-testid="capmap-mode-grid"]').click();
        });
        expect(container.querySelectorAll('[data-testid="capmap-timeline-row"]').length).toBe(0);
        expect(container.querySelector('[data-testid="capmap-card-frontend/hub"]')).not.toBeNull();
    });

    it("focus in cockpit propagates the subsystem id", () => {
        const { onFocusInCockpit } = renderMap();

        act(() => {
            container.querySelector<HTMLButtonElement>('[data-testid="capmap-card-frontend/hub"]').click();
        });
        act(() => {
            container.querySelector<HTMLButtonElement>('[data-testid="capmap-focus-cockpit"]').click();
        });
        expect(onFocusInCockpit).toHaveBeenCalledWith("frontend/hub");
    });
});
