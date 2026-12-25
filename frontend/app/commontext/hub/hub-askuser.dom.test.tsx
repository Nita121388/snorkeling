// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

// Pack P6a: AskUser permission requests synced from chat sessions render on
// the CommonText approval deck as ask_user cards (agent/session badges) and
// approve/reject writes back through HubActCommand (confirm=true).

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
    askUserSessionFromTags,
    hubTypeBadgeLabel,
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

function makeAskUserRecord(risk = "medium"): HubRecord {
    return {
        id: "hub-askuser:echo-acp:sess-1:perm-1",
        title: "Allow echo-acp to complete this guarded echo?",
        type: "ask_user",
        sourceId: "hub-askuser",
        project: "echo-acp",
        status: "pending",
        risk,
        sourceUri: "askuser://echo-acp/sess-1/perm-1",
        rev: 1,
        summary: "command",
        body: "kind: command\noptions:\n  - allow (Allow)\n  - deny (Deny)\nsession: sess-1\nagent: echo-acp",
        tags: ["agent:echo-acp", "session:sess-1"],
        actions: [
            { key: "approve", label: "Allow", primary: true, nextStatus: "done" },
            { key: "reject", label: "Deny", danger: true, nextStatus: "rejected" },
        ],
    };
}

function makeStubClient(record: HubRecord): {
    client: HubClient;
    applyMock: ReturnType<typeof vi.fn>;
} {
    const applyMock = vi.fn(async (req: HubApplyRequest): Promise<HubApplyResult> => ({
        recordId: req.recordId,
        sourceId: "hub-askuser",
        actionKey: req.actionKey,
        dryRun: !req.confirm,
        changed: true,
        status: req.actionKey === "reject" ? "rejected" : "done",
        sourceUri: record.sourceUri,
    }));
    const client: HubClient = {
        listSources: vi.fn(async () => []),
        listRecords: vi.fn(async () => [record]),
        applyAction: applyMock,
        proposeMount: vi.fn(async () => record),
        approveCommonText: vi.fn(async () => undefined),
        rejectCommonText: vi.fn(async () => undefined),
        listHeroes: vi.fn(async () => []),
        openHeroBot: vi.fn(),
    };
    return { client, applyMock };
}

describe("AskUser approval deck cards (Pack P6a)", () => {
    it("classifies ask_user records as pending approvals with approve/deny action keys", () => {
        const record = makeAskUserRecord();
        expect(isPendingApprovalRecord(record)).toBe(true);
        expect(primaryApproveActionKey(record)).toBe("approve");
        expect(rejectActionKey(record)).toBe("reject");
        expect(hubTypeBadgeLabel("ask_user")).toBe("🔐 权限请求");
        expect(askUserSessionFromTags(record)).toBe("sess-1");
        // resolved ask_user cards are not pending
        expect(isPendingApprovalRecord({ ...record, status: "done" })).toBe(false);
    });

    it("renders the ask_user card on the deck with agent/session badges and approves via HubActCommand confirm payload", async () => {
        const record = makeAskUserRecord("medium");
        const { client, applyMock } = makeStubClient(record);

        await act(async () => {
            root.render(<HubWorkspace view="deck" client={client} />);
            await flush();
        });

        expect(container.textContent).toContain("Allow echo-acp to complete this guarded echo?");
        expect(container.textContent).toContain("🔐 权限请求");
        const meta = container.querySelector('[data-testid="hub-deck-askuser-meta"]');
        expect(meta).not.toBeNull();
        expect(meta?.textContent).toContain("Agent: echo-acp");
        expect(meta?.textContent).toContain("会话: sess-1");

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
                recordId: "hub-askuser:echo-acp:sess-1:perm-1",
                actionKey: "approve",
                actor: "human",
                confirm: true,
            })
        );
    });

    it("rejects the ask_user card on the deck with actionKey=reject and confirm=true", async () => {
        const record = makeAskUserRecord("medium");
        const { client, applyMock } = makeStubClient(record);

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

        expect(applyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                recordId: "hub-askuser:echo-acp:sess-1:perm-1",
                actionKey: "reject",
                confirm: true,
            })
        );
    });

    it("keeps high-risk ask_user requests behind the double-confirm gate on the deck", async () => {
        const record = makeAskUserRecord("high");
        const { client, applyMock } = makeStubClient(record);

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
        // First click only arms the confirmation; nothing is applied yet.
        expect(applyMock).not.toHaveBeenCalled();
        expect(container.textContent).toContain("确认盖印准了");

        const confirmBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("确认盖印准了")
        );
        expect(confirmBtn).toBeDefined();
        await act(async () => {
            confirmBtn.click();
            await flush();
        });
        expect(applyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                recordId: "hub-askuser:echo-acp:sess-1:perm-1",
                actionKey: "approve",
                confirm: true,
            })
        );
    });

    it("renders the ask_user card in the approval list view and approves via HubActCommand", async () => {
        const record = makeAskUserRecord("medium");
        const { client, applyMock } = makeStubClient(record);

        await act(async () => {
            root.render(<HubWorkspace view="approval" client={client} />);
            await flush();
        });

        // List row is selected by default (single card); detail shows badge +
        // agent/session meta + body.
        expect(container.textContent).toContain("🔐 权限请求");
        const meta = container.querySelector('[data-testid="hub-detail-askuser-meta"]');
        expect(meta).not.toBeNull();
        expect(meta?.textContent).toContain("Agent: echo-acp");
        expect(meta?.textContent).toContain("会话: sess-1");
        expect(container.textContent).toContain("allow (Allow)");

        const confirmBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("✓ 确认放行")
        );
        expect(confirmBtn).toBeDefined();
        await act(async () => {
            confirmBtn.click();
            await flush();
        });

        expect(applyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                recordId: "hub-askuser:echo-acp:sess-1:perm-1",
                actionKey: "approve",
                actor: "human",
                confirm: true,
            })
        );
    });
});
