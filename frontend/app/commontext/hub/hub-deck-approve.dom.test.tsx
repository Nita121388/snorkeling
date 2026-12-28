// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

// Regression: the backend CommonText bridge (pkg/hub/adapter_commontext.go)
// emits records with sourceId "src-commontext" and ids "ct:<cardId>". The deck
// used to compare sourceId === "commontext", so pending CommonText cards fell
// through to the generic HubActCommand path, where the server-side bridge is
// patch-locked and always errors with "commontext pending cards must be
// approved from the desktop UI". These tests pin the real backend record
// shape so approve/reject route through the desktop UI save path with the
// raw card id (prefix stripped).

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
    executeHubRecordAction,
    isNoteRecord,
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

// Mirrors CommonTextBridge.List output for a PendingReview agent card.
function makeBackendCommontextRecord(risk = "low"): HubRecord {
    return {
        id: "ct:card-1",
        title: "Agent draft card",
        type: "text",
        sourceId: "src-commontext",
        project: "全局",
        status: "pending",
        risk,
        pendingReview: true,
        sourceUri: "db_common_text#card-1",
        rev: 2,
        summary: "draft from agent",
        body: "draft from agent",
        actions: [
            { key: "approve_text", label: "Approve Card", primary: true, nextStatus: "done" },
            { key: "reject", label: "Reject", danger: true, nextStatus: "rejected" },
        ],
    };
}

// Reproduces the exact backend failure the deck used to hit when the
// pendingReview gate was bypassed and the card reached HubActCommand.
function makeStubClient(record: HubRecord): {
    client: HubClient;
    applyMock: ReturnType<typeof vi.fn>;
    approveCTMock: ReturnType<typeof vi.fn>;
    rejectCTMock: ReturnType<typeof vi.fn>;
} {
    const applyMock = vi.fn(async (): Promise<HubApplyResult> => {
        throw new Error("commontext pending cards must be approved from the desktop UI");
    });
    const approveCTMock = vi.fn(async () => undefined);
    const rejectCTMock = vi.fn(async () => undefined);
    const client: HubClient = {
        listSources: vi.fn(async () => []),
        listRecords: vi.fn(async () => [record]),
        applyAction: applyMock,
        proposeMount: vi.fn(async () => record),
        approveCommonText: approveCTMock,
        rejectCommonText: rejectCTMock,
        listHeroes: vi.fn(async () => []),
        openHeroBot: vi.fn(),
    };
    return { client, applyMock, approveCTMock, rejectCTMock };
}

describe("Hub deck CommonText approval regression (src-commontext sourceId)", () => {
    it("derives commontext approve/reject action keys for the backend sourceId", () => {
        const record = makeBackendCommontextRecord();
        expect(isPendingApprovalRecord(record)).toBe(true);
        expect(isNoteRecord(record)).toBe(true);
        expect(primaryApproveActionKey(record)).toBe("approve");
        expect(rejectActionKey(record)).toBe("reject");
    });

    it("approves via the desktop UI path with the raw card id, never HubActCommand", async () => {
        const record = makeBackendCommontextRecord();
        const { client, applyMock, approveCTMock } = makeStubClient(record);

        const res = await executeHubRecordAction(client, record, "approve", { confirm: true });

        expect(approveCTMock).toHaveBeenCalledTimes(1);
        expect(approveCTMock).toHaveBeenCalledWith("card-1");
        expect(applyMock).not.toHaveBeenCalled();
        expect(res.message).toContain("Agent draft card");
    });

    it("rejects via the desktop UI path with the raw card id, never HubActCommand", async () => {
        const record = makeBackendCommontextRecord();
        const { client, applyMock, rejectCTMock } = makeStubClient(record);

        await executeHubRecordAction(client, record, "reject", { confirm: true });

        expect(rejectCTMock).toHaveBeenCalledTimes(1);
        expect(rejectCTMock).toHaveBeenCalledWith("card-1");
        expect(applyMock).not.toHaveBeenCalled();
    });

    it("deck approve on a backend commontext card shows success instead of the patch-lock error", async () => {
        const record = makeBackendCommontextRecord();
        const { client, applyMock, approveCTMock } = makeStubClient(record);

        await act(async () => {
            root.render(<HubWorkspace view="deck" client={client} />);
            await flush();
        });

        const approveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("✓ 准了")
        );
        expect(approveBtn).toBeDefined();
        await act(async () => {
            approveBtn.click();
            await flush();
        });

        expect(approveCTMock).toHaveBeenCalledWith("card-1");
        expect(applyMock).not.toHaveBeenCalled();
        expect(container.textContent).toContain("已批准录入 CommonText");
        expect(container.textContent).not.toContain("must be approved from the desktop UI");
    });

    it("deck reject on a backend commontext card shows success instead of the patch-lock error", async () => {
        const record = makeBackendCommontextRecord();
        const { client, applyMock, rejectCTMock } = makeStubClient(record);

        await act(async () => {
            root.render(<HubWorkspace view="deck" client={client} />);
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

        expect(rejectCTMock).toHaveBeenCalledWith("card-1");
        expect(applyMock).not.toHaveBeenCalled();
        expect(container.textContent).toContain("已驳回");
        expect(container.textContent).not.toContain("must be dismissed from the desktop UI");
    });
});
