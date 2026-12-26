// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

// Pack P6b hub:views: agent-built data views land pending on the approval
// board (approve/reject routes through the human-only HubViewReviewCommand),
// and only approved views render as tables in the Views tab.

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
    hubTypeBadgeLabel,
    hubViewIdFromRecord,
    isPendingApprovalRecord,
    primaryApproveActionKey,
    rejectActionKey,
    type HubClient,
} from "./hub-model";
import { HubWorkspace } from "./hub-views";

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

function makePendingViewRecord(): HubRecord {
    return {
        id: "hub-views:view:deploy-pulse",
        title: "Deploy pulse",
        type: "hub_view",
        sourceId: "hub-views",
        project: "全局",
        status: "pending",
        risk: "low",
        pendingReview: true,
        sourceUri: ".snorkeling/hub-views.json#deploy-pulse",
        rev: 1,
        summary: "2 列 × 2 行 · deploy-watcher",
        body: "columns: repo, state\nsnorkeling | green\nwave | red",
        tags: ["deploy"],
        actions: [
            { key: "approve", label: "Approve View", primary: true, nextStatus: "done" },
            { key: "reject", label: "Reject", danger: true, nextStatus: "rejected" },
        ],
    };
}

function makeViews(): HubViewSpec[] {
    return [
        {
            id: "deploy-pulse",
            title: "Deploy pulse",
            summary: "nightly deploy status",
            columns: ["repo", "state"],
            rows: [
                ["snorkeling", "green"],
                ["wave", "red"],
            ],
            sourceAgent: "deploy-watcher",
            status: "approved",
            rev: 2,
            createdAt: "2026-12-26T00:00:00Z",
            updatedAt: "2026-12-26T01:00:00Z",
        },
        {
            id: "draft-one",
            title: "Draft view",
            columns: ["a"],
            rows: [["1"]],
            status: "pending",
            rev: 1,
            createdAt: "2026-12-26T00:00:00Z",
            updatedAt: "2026-12-26T00:00:00Z",
        },
        {
            id: "rejected-one",
            title: "Rejected view",
            columns: ["a"],
            rows: [["1"]],
            status: "rejected",
            rev: 2,
            createdAt: "2026-12-26T00:00:00Z",
            updatedAt: "2026-12-26T01:00:00Z",
        },
    ];
}

function makeStubClient(opts: {
    records: HubRecord[];
    views: HubViewSpec[];
}): {
    client: HubClient;
    reviewViewMock: ReturnType<typeof vi.fn>;
    listViewsMock: ReturnType<typeof vi.fn>;
} {
    const reviewViewMock = vi.fn(async () => undefined);
    const listViewsMock = vi.fn(async () => opts.views);
    const client: HubClient = {
        listSources: vi.fn(async () => []),
        listRecords: vi.fn(async () => opts.records),
        applyAction: vi.fn(async (req: HubApplyRequest): Promise<HubApplyResult> => {
            throw new Error(`unexpected hub apply: ${req.actionKey}`);
        }),
        proposeMount: vi.fn(async () => opts.records[0]),
        approveCommonText: vi.fn(async () => undefined),
        rejectCommonText: vi.fn(async () => undefined),
        listViews: listViewsMock,
        reviewView: reviewViewMock,
        listHeroes: vi.fn(async () => []),
        openHeroBot: vi.fn(),
    };
    return { client, reviewViewMock, listViewsMock };
}

describe("hub:views (Pack P6b)", () => {
    it("classifies hub_view records as pending approvals and maps record ids to view ids", () => {
        const record = makePendingViewRecord();
        expect(isPendingApprovalRecord(record)).toBe(true);
        expect(primaryApproveActionKey(record)).toBe("approve");
        expect(rejectActionKey(record)).toBe("reject");
        expect(hubTypeBadgeLabel("hub_view")).toBe("📊 数据视图");
        expect(hubViewIdFromRecord(record)).toBe("deploy-pulse");
        // approved views are not pending
        expect(isPendingApprovalRecord({ ...record, status: "done", pendingReview: false })).toBe(false);
    });

    it("approves a pending view on the approval list through HubViewReviewCommand", async () => {
        const records = [makePendingViewRecord()];
        const { client, reviewViewMock } = makeStubClient({ records, views: [] });

        await act(async () => {
            root.render(<HubWorkspace view="approval" client={client} />);
            await flush();
        });

        expect(container.textContent).toContain("Deploy pulse");
        expect(container.textContent).toContain("📊 数据视图");
        // The pending view is selected by default; approve writes back via reviewView.
        const approveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("✓ 确认放行 / 完成")
        );
        expect(approveBtn).toBeDefined();
        await act(async () => {
            approveBtn.click();
            await flush();
        });

        expect(reviewViewMock).toHaveBeenCalledWith("deploy-pulse", true);
    });

    it("rejects a pending view on the approval list through HubViewReviewCommand(approve=false)", async () => {
        const records = [makePendingViewRecord()];
        const { client, reviewViewMock } = makeStubClient({ records, views: [] });

        await act(async () => {
            root.render(<HubWorkspace view="approval" client={client} />);
            await flush();
        });

        const rejectBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("✗ 驳回")
        );
        expect(rejectBtn).toBeDefined();
        await act(async () => {
            rejectBtn.click();
            await flush();
        });

        expect(reviewViewMock).toHaveBeenCalledWith("deploy-pulse", false);
    });

    it("renders only approved views as tables in the Views tab", async () => {
        const { client, listViewsMock } = makeStubClient({ records: [], views: makeViews() });

        await act(async () => {
            root.render(<HubWorkspace view="views" client={client} />);
            await flush();
        });

        expect(listViewsMock).toHaveBeenCalled();
        const cards = container.querySelectorAll('[data-testid="hub-view-card"]');
        expect(cards.length).toBe(1);
        expect(container.querySelector('[data-view-id="deploy-pulse"]')).not.toBeNull();
        // pending and rejected views never render
        expect(container.querySelector('[data-view-id="draft-one"]')).toBeNull();
        expect(container.querySelector('[data-view-id="rejected-one"]')).toBeNull();

        const table = container.querySelector('[data-testid="hub-view-table"] table');
        expect(table).not.toBeNull();
        const headers = Array.from(table!.querySelectorAll("thead th")).map((th) => th.textContent);
        expect(headers).toEqual(["repo", "state"]);
        const cells = Array.from(table!.querySelectorAll("tbody tr")).map((tr) =>
            Array.from(tr.querySelectorAll("td")).map((td) => td.textContent)
        );
        expect(cells).toEqual([
            ["snorkeling", "green"],
            ["wave", "red"],
        ]);
        expect(container.textContent).toContain("🤖 deploy-watcher");
        expect(container.textContent).toContain("2 行");
    });

    it("shows the empty state when no view is approved", async () => {
        const views = makeViews().filter((v) => v.status !== "approved");
        const { client } = makeStubClient({ records: [], views });

        await act(async () => {
            root.render(<HubWorkspace view="views" client={client} />);
            await flush();
        });

        expect(container.querySelector('[data-testid="hub-view-card"]')).toBeNull();
        expect(container.textContent).toContain("暂无已批准的视图");
    });
});
