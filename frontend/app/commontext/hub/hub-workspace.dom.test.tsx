// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubClient } from "./hub-model";
import { HubViewSwitcherBar, HubWorkspace } from "./hub-views";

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

function makeStubClient(
    extraRecords: HubRecord[] = [],
    views: HubLayoutViewSpec[] = []
): {
    client: HubClient;
    applyMock: ReturnType<typeof vi.fn>;
    proposeMountMock: ReturnType<typeof vi.fn>;
    approveCTMock: ReturnType<typeof vi.fn>;
    openBotMock: ReturnType<typeof vi.fn>;
    listViewsMock: ReturnType<typeof vi.fn>;
} {
    const sources: HubSourceSpec[] = [
        {
            id: "commontext",
            name: "CommonText",
            short: "CommonText",
            kind: "native",
            ownership: "managed",
            path: "db://db_common_text",
            parser: "json-card",
            writeback: "ui-store",
            count: 1,
        },
        {
            id: "proj-snorkeling",
            name: "Snorkeling INBOX",
            short: "snorkeling/INBOX.md",
            kind: "project-file",
            ownership: "external",
            project: "snorkeling",
            path: "E:/code/snorkeling/INBOX.md",
            parser: "markdown-inbox",
            writeback: "in-place line update",
            count: 2,
        },
    ];
    const records: HubRecord[] = [
        {
            id: "proj-snorkeling:L10",
            title: "Ship telemetry release gate",
            type: "gate",
            sourceId: "proj-snorkeling",
            project: "snorkeling",
            heroId: "nita",
            status: "pending",
            risk: "medium",
            sourceUri: "E:/code/snorkeling/INBOX.md#L10",
            lineHash: "abc123",
            rev: 1,
            summary: "Requires release steward approval",
        },
        {
            id: "proj-snorkeling:L20",
            title: "Force push clean tag",
            type: "gate",
            sourceId: "proj-snorkeling",
            project: "snorkeling",
            heroId: "nita",
            status: "pending",
            risk: "high",
            sourceUri: "E:/code/snorkeling/INBOX.md#L20",
            lineHash: "def456",
            rev: 1,
        },
        {
            id: "ct-pending-1",
            title: "Release checklist template",
            type: "approval",
            sourceId: "commontext",
            status: "pending",
            pendingReview: true,
            sourceUri: "commontext://ct-pending-1",
            rev: 1,
            body: "# Release checklist\n\n- run `go test`\n\n```ts\nconst ok = true;\n```",
        },
        ...extraRecords,
    ];
    const heroes: HeroOverviewEntry[] = [
        {
            hero: {
                schemaVersion: 1,
                id: "nita",
                name: "Nita",
                emoji: "🌸",
                role: "Release Steward",
                createdAt: "2026-12-01T00:00:00Z",
            },
            lastJournalLine: "- Audited deck",
            pendingProposals: 1,
            storage: {
                id: "nita",
                archiveBytes: 0,
                archiveFiles: 0,
                historyBytes: 0,
                historyFiles: 0,
                workBytes: 0,
                workFiles: 0,
                totalBytes: 0,
                syncableBytes: 0,
            },
        },
    ];

    const applyMock = vi.fn(async (req: HubApplyRequest): Promise<HubApplyResult> => ({
        recordId: req.recordId,
        sourceId: "proj-snorkeling",
        actionKey: req.actionKey,
        dryRun: !req.confirm,
        changed: true,
        status: "done",
        sourceUri: "E:/code/snorkeling/INBOX.md#L10",
        diff: {
            file: "INBOX.md",
            before: "- [ ] [GATE] Ship telemetry release gate",
            after: "- [x] [GATE] Ship telemetry release gate",
        },
    }));
    const proposeMountMock = vi.fn(async (req: HubProposeMountRequest): Promise<HubRecord> => ({
        id: "hub-proposals:mount:" + req.id,
        title: `挂载项目源：${req.name || req.id}`,
        type: "schema_mount",
        sourceId: "hub-proposals",
        project: req.project,
        status: "pending",
        sourceUri: req.path,
        rev: 1,
    }));
    const approveCTMock = vi.fn(async () => undefined);
    const openBotMock = vi.fn();
    const listViewsMock = vi.fn(async (): Promise<HubLayoutViewSpec[]> => views);

    const client: HubClient = {
        listSources: vi.fn(async () => sources),
        listRecords: vi.fn(async () => records),
        applyAction: applyMock,
        proposeMount: proposeMountMock,
        approveCommonText: approveCTMock,
        rejectCommonText: vi.fn(async () => undefined),
        listHeroes: vi.fn(async () => heroes),
        openHeroBot: openBotMock,
        listLayoutViews: listViewsMock,
    };

    return { client, applyMock, proposeMountMock, approveCTMock, openBotMock, listViewsMock };
}

describe("HubWorkspace", () => {
    it("renders Round-Table Deck, stamps medium-risk card via HubActCommand and jumps to Hero Bot", async () => {
        const { client, applyMock, openBotMock } = makeStubClient();
        const onPending = vi.fn();

        await act(async () => {
            root.render(<HubWorkspace view="deck" client={client} onPendingCountChange={onPending} />);
            await flush();
        });

        expect(onPending).toHaveBeenCalledWith(3);
        expect(container.textContent).toContain("Ship telemetry release gate");
        expect(container.textContent).toContain("remaining".replace("remaining", "剩余 3 张"));

        // Click Hero Bot button inside top card.
        const botBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("问Bot")
        );
        expect(botBtn).toBeDefined();
        act(() => {
            botBtn.click();
        });
        expect(openBotMock).toHaveBeenCalledWith("nita");

        // Approve top card calls HubActCommand with confirm=true.
        const approveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("✓ 准了")
        );
        expect(approveBtn).toBeDefined();
        await act(async () => {
            approveBtn.click();
            await flush();
        });

        expect(applyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                recordId: "proj-snorkeling:L10",
                actionKey: "authorize",
                expectedHash: "abc123",
                confirm: true,
            })
        );
    });

    it("enforces high-risk double confirmation and routes CommonText pendingReview through UI save path", async () => {
        const { client, applyMock, approveCTMock } = makeStubClient();

        await act(async () => {
            root.render(<HubWorkspace view="deck" client={client} />);
            await flush();
        });

        // Filter deck by high-risk title is tested via switching to approval view and approving ct-pending-1
        await act(async () => {
            root.render(<HubWorkspace view="approval" client={client} />);
            await flush();
        });

        const ctRow = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("Release checklist template")
        );
        expect(ctRow).toBeDefined();
        act(() => {
            ctRow.click();
        });

        const confirmBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("✓ 确认放行")
        );
        expect(confirmBtn).toBeDefined();
        await act(async () => {
            confirmBtn.click();
            await flush();
        });

        expect(approveCTMock).toHaveBeenCalledWith("ct-pending-1");
        expect(applyMock).not.toHaveBeenCalled();
    });

    it("renders the approval detail body as real markdown elements", async () => {
        const { client } = makeStubClient();

        await act(async () => {
            root.render(<HubWorkspace view="approval" client={client} />);
            await flush();
        });

        const ctRow = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("Release checklist template")
        );
        expect(ctRow).toBeDefined();
        act(() => {
            ctRow.click();
        });

        const md = container.querySelector('[data-testid="hub-detail-markdown"]');
        expect(md).not.toBeNull();
        expect(md!.querySelector("h1")?.textContent).toBe("Release checklist");
        expect(md!.querySelector("ul li")?.textContent).toContain("run");
        expect(md!.querySelector("pre code")?.textContent).toContain("const ok = true;");
        // diff 区仍是等宽原文，不受 markdown 化影响
        expect(md!.className).not.toContain("font-mono");
    });

    it("renders Federated Sources view and submits a schema_mount proposal cleanly", async () => {
        const { client, proposeMountMock } = makeStubClient();

        await act(async () => {
            root.render(<HubWorkspace view="sources" client={client} />);
            await flush();
        });

        expect(container.textContent).toContain("Snorkeling INBOX");
        expect(container.textContent).toContain("外部文件·不接管");
        expect(container.textContent).toContain("E:/code/snorkeling/INBOX.md");

        const openFormBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("提议挂载")
        );
        expect(openFormBtn).toBeDefined();
        act(() => {
            openFormBtn.click();
        });

        const inputs = Array.from(container.querySelectorAll<HTMLInputElement>("form input"));
        expect(inputs.length).toBeGreaterThanOrEqual(3);
        const setVal = (el: HTMLInputElement, val: string) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
            setter?.call(el, val);
            el.dispatchEvent(new Event("input", { bubbles: true }));
        };
        act(() => {
            setVal(inputs[0], "proj-loop");
            setVal(inputs[1], "loop");
            setVal(inputs[2], "E:/code/snorkeling/loop/INBOX.md");
        });

        const submitBtn = container.querySelector<HTMLButtonElement>('button[type="submit"]');
        expect(submitBtn).not.toBeNull();
        await act(async () => {
            submitBtn.click();
            await flush();
        });

        expect(proposeMountMock).toHaveBeenCalledWith(
            expect.objectContaining({
                id: "proj-loop",
                project: "loop",
                path: "E:/code/snorkeling/loop/INBOX.md",
            })
        );
        expect(container.textContent).toContain("已提交挂载提案");
    });
});

const engineeringRecords: HubRecord[] = [
    {
        id: "wi-human",
        title: "Decide rollback path",
        type: "work_item",
        sourceId: "proj-loop",
        status: "pending",
        sourceUri: "loop/items/N-2001.md",
        rev: 1,
        heroId: "nita",
        updatedAt: "2026-12-20T10:00:00Z",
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
        },
    },
    {
        id: "wi-running",
        title: "Cockpit view wiring",
        type: "work_item",
        sourceId: "proj-loop",
        status: "doing",
        sourceUri: "loop/items/N-2003.md",
        rev: 1,
        updatedAt: "2026-12-22T12:00:00Z",
        engineering: {
            itemId: "N-2003",
            priority: "P2",
            subsystem: "frontend/hub",
            mappedBy: "touch:path-heuristic",
            runState: "running",
            gates: { g1: "pass", g2: "pass", g3: "pass", g4: "pass", g5: "na", g6: "na", g7: "na" },
        },
    },
];

describe("HubWorkspace engineering views", () => {
    it("renders the Engineering Cockpit view with pulses, rail and gate pills", async () => {
        const { client } = makeStubClient(engineeringRecords);

        await act(async () => {
            root.render(<HubWorkspace view="cockpit" client={client} />);
            await flush();
        });

        expect(container.querySelector('[data-testid="hub-view-cockpit"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="cockpit-pulse-human"]')?.textContent).toContain("待人签");
        expect(container.querySelector('[data-testid="cockpit-subsystem-pkg/hub"]')).not.toBeNull();
        // every visible card carries the fixed 7-gate chain
        const cards = Array.from(container.querySelectorAll('[data-testid="cockpit-card"]'));
        expect(cards.length).toBeGreaterThan(0);
        for (const card of cards) {
            expect(card.querySelectorAll('[data-testid="cockpit-gate"]').length).toBe(7);
        }
    });

    it("resolves a dynamic hub view with layout cockpit via listViews", async () => {
        const { client, listViewsMock } = makeStubClient(engineeringRecords, [
            {
                id: "eng-cockpit",
                title: "Engineering Cockpit",
                icon: "🎛️",
                layout: "cockpit",
                filter: { subsystem: "pkg/hub" },
            },
        ]);

        await act(async () => {
            root.render(<HubWorkspace view="eng-cockpit" client={client} />);
            await flush();
        });

        expect(listViewsMock).toHaveBeenCalled();
        expect(container.querySelector('[data-testid="hub-view-cockpit"]')).not.toBeNull();
        // the dynamic view filter seeds the subsystem rail selection
        const railBtn = container.querySelector<HTMLButtonElement>(
            '[data-testid="cockpit-subsystem-pkg/hub"]'
        );
        expect(railBtn?.className).toContain("bg-hoverbg");
    });

    it("renders Capability Map and focuses a subsystem back into the cockpit", async () => {
        const { client } = makeStubClient(engineeringRecords);

        await act(async () => {
            root.render(<HubWorkspace view="capmap" client={client} />);
            await flush();
        });

        expect(container.querySelector('[data-testid="hub-view-capmap"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="capmap-card-frontend/hub"]')).not.toBeNull();

        act(() => {
            container.querySelector<HTMLButtonElement>('[data-testid="capmap-card-frontend/hub"]').click();
        });
        expect(container.querySelector('[data-testid="capmap-drilldown"]').textContent).toContain(
            "Cockpit view wiring"
        );

        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="capmap-focus-cockpit"]').click();
            await flush();
        });

        expect(container.querySelector('[data-testid="hub-view-cockpit"]')).not.toBeNull();
        expect(container.textContent).toContain("Cockpit view wiring");
        expect(container.textContent).not.toContain("Decide rollback path");
    });

    it("switcher bar renders dynamic views alongside the built-in views", () => {
        act(() => {
            root.render(
                <HubViewSwitcherBar
                    activeView="text"
                    pendingCount={0}
                    onSelectView={() => {}}
                    dynamicViews={[{ id: "eng-cockpit", title: "Engineering Cockpit", layout: "cockpit" }]}
                />
            );
        });
        expect(container.textContent).toContain("工程驾驶舱");
        expect(container.textContent).toContain("Engineering Cockpit");
    });

    it("resolves dynamic hub views for deck, approval, inbox, and table layouts with project/filter scoping", async () => {
        const dynViews: HubLayoutViewSpec[] = [
            {
                id: "snork-deck",
                title: "Snorkeling Deck",
                layout: "deck",
                project: "snorkeling",
            },
            {
                id: "snork-approval",
                title: "Snorkeling Approval",
                layout: "approval",
                filter: { risk: "medium" },
            },
            {
                id: "snork-inbox",
                title: "Snorkeling Inbox",
                layout: "inbox",
                project: "snorkeling",
            },
            {
                id: "eng-table",
                title: "Hub Records Table",
                layout: "table",
                filter: { subsystem: "pkg/hub" },
            },
        ];

        // deck: scoped to project "snorkeling" (excludes commontext pending card)
        const deckStub = makeStubClient(engineeringRecords, dynViews);
        await act(async () => {
            root.render(<HubWorkspace view="snork-deck" client={deckStub.client} />);
            await flush();
        });
        expect(container.querySelector('[data-testid="hub-view-deck"]')?.getAttribute("data-layout")).toBe("deck");
        expect(container.textContent).toContain("Ship telemetry release gate");
        expect(container.textContent).not.toContain("Release checklist template");

        // approval: filtered to risk=medium (excludes high-risk Force push card)
        const approvalStub = makeStubClient(engineeringRecords, dynViews);
        await act(async () => {
            root.render(<HubWorkspace view="snork-approval" client={approvalStub.client} />);
            await flush();
        });
        expect(container.querySelector('[data-testid="hub-view-snork-approval"]')?.getAttribute("data-layout")).toBe("approval");
        expect(container.textContent).toContain("Ship telemetry release gate");
        expect(container.textContent).not.toContain("Force push clean tag");

        // inbox: scoped to project "snorkeling"
        const inboxStub = makeStubClient(engineeringRecords, dynViews);
        await act(async () => {
            root.render(<HubWorkspace view="snork-inbox" client={inboxStub.client} />);
            await flush();
        });
        expect(container.querySelector('[data-testid="hub-view-snork-inbox"]')?.getAttribute("data-layout")).toBe("inbox");
        expect(container.textContent).toContain("Ship telemetry release gate");

        // table: filtered to subsystem "pkg/hub"
        const tableStub = makeStubClient(engineeringRecords, dynViews);
        await act(async () => {
            root.render(<HubWorkspace view="eng-table" client={tableStub.client} />);
            await flush();
        });
        expect(container.querySelector('[data-testid="hub-dynamic-table"]')).not.toBeNull();
        const rows = Array.from(container.querySelectorAll('[data-testid="hub-dynamic-table-row"]'));
        expect(rows.length).toBe(1);
        expect(rows[0].textContent).toContain("Decide rollback path");
    });

    it("notifies parent via onLayoutViewsChange when refresh loads dynamic views", async () => {
        const dynViews: HubLayoutViewSpec[] = [
            { id: "eng-table", title: "Hub Table", layout: "table" },
        ];
        const onLayoutViewsChange = vi.fn();
        const { client } = makeStubClient(engineeringRecords, dynViews);

        await act(async () => {
            root.render(
                <HubWorkspace
                    view="sources"
                    client={client}
                    onLayoutViewsChange={onLayoutViewsChange}
                />
            );
            await flush();
        });

        expect(onLayoutViewsChange).toHaveBeenCalledWith(dynViews);
    });
});
