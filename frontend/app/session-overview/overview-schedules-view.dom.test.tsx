// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMocks = vi.hoisted(() => ({
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    del: vi.fn(),
}));

const heroMocks = vi.hoisted(() => ({
    loadHeroRoster: vi.fn(),
}));

const modalMocks = vi.hoisted(() => ({
    pushModal: vi.fn(),
}));

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        ScheduledTaskListCommand: rpcMocks.list,
        ScheduledTaskCreateCommand: rpcMocks.create,
        ScheduledTaskUpdateCommand: rpcMocks.update,
        ScheduledTaskDeleteCommand: rpcMocks.del,
    },
}));

vi.mock("@/app/store/wshrpcutil", () => ({
    TabRpcClient: {},
}));

vi.mock("@/app/store/hero-roster", () => ({
    loadHeroRoster: heroMocks.loadHeroRoster,
}));

vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { pushModal: modalMocks.pushModal },
}));

vi.mock("@/i18n/config", () => ({
    i18n: { t: (k: string) => k },
}));

vi.mock("react-i18next", () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

import { OverviewSchedulesView } from "./overview-scheduled-tasks-panel";

function makeTask(overrides: Partial<ScheduledTaskType> = {}): ScheduledTaskType {
    return {
        id: "t1",
        name: "Daily Audit",
        enabled: true,
        prompt: "run",
        workdir: "",
        connection: "local",
        schedule: { type: "daily", timeOfDay: "09:00", timezone: "Asia/Shanghai" },
        notifyOnComplete: true,
        notifyOnError: true,
        notificationMode: "os",
        createdBy: "user",
        ...overrides,
    };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    rpcMocks.list.mockReset();
    rpcMocks.create.mockReset();
    rpcMocks.update.mockReset();
    rpcMocks.del.mockReset();
    heroMocks.loadHeroRoster.mockReset().mockResolvedValue({ heroes: [] });
    modalMocks.pushModal.mockReset();
});

afterEach(async () => {
    await act(async () => {
        root.unmount();
    });
    container.remove();
});

describe("OverviewSchedulesView (Scheme D)", () => {
    it("renders empty state with create CTA when there are no tasks", async () => {
        rpcMocks.list.mockResolvedValue([]);
        await act(async () => {
            root.render(<OverviewSchedulesView />);
        });
        expect(container.querySelector("[data-overview-schedules-empty]")).not.toBeNull();
        const createBtn = container.querySelector<HTMLButtonElement>("[data-overview-schedules-create='empty']");
        expect(createBtn).not.toBeNull();
        await act(async () => {
            createBtn!.click();
        });
        expect(modalMocks.pushModal).toHaveBeenCalledWith(
            "ScheduledTaskEditorModal",
            expect.objectContaining({ isNew: true })
        );
    });

    it("renders KPIs, filters errors, toggles task, and emits summary", async () => {
        const onSummaryChange = vi.fn();
        rpcMocks.list.mockResolvedValue([
            makeTask({ id: "t1", name: "Daily OK", enabled: true, lastRunStatus: "success" }),
            makeTask({ id: "t2", name: "Sync Broken", enabled: true, lastRunStatus: "error" }),
            makeTask({ id: "t3", name: "Paused Task", enabled: false, lastRunStatus: "success" }),
        ]);
        rpcMocks.update.mockResolvedValue(undefined);

        await act(async () => {
            root.render(<OverviewSchedulesView onSummaryChange={onSummaryChange} />);
        });

        expect(container.querySelector("[data-sched-kpi='total'] .session-overview-schedules-kpi-value")?.textContent).toBe("3");
        expect(container.querySelector("[data-sched-kpi='enabled'] .session-overview-schedules-kpi-value")?.textContent).toBe("2");
        expect(container.querySelector("[data-sched-kpi='errors'] .session-overview-schedules-kpi-value")?.textContent).toBe("1");
        expect(onSummaryChange).toHaveBeenCalledWith(
            expect.objectContaining({ total: 3, enabled: 2, errors: 1 })
        );

        const errFilter = container.querySelector<HTMLButtonElement>("[data-sched-filter='error']");
        await act(async () => {
            errFilter!.click();
        });
        expect(container.querySelectorAll("[data-schedtask-row]").length).toBe(1);
        expect(container.querySelector("[data-schedtask-row='t2']")).not.toBeNull();

        const toggle = container.querySelector<HTMLButtonElement>("[data-schedtask-row='t2'] [data-schedtask-toggle]");
        await act(async () => {
            toggle!.click();
        });
        expect(rpcMocks.update).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ id: "t2", enabled: false })
        );
        expect(container.querySelector("[data-sched-kpi='errors'] .session-overview-schedules-kpi-value")?.textContent).toBe("0");
    });

    it("supports inline delete confirmation without window.confirm", async () => {
        rpcMocks.list.mockResolvedValue([makeTask({ id: "t1", name: "Delete Me" })]);
        rpcMocks.del.mockResolvedValue(undefined);

        await act(async () => {
            root.render(<OverviewSchedulesView />);
        });

        const delBtn = container.querySelector<HTMLButtonElement>("[data-schedtask-delete]");
        await act(async () => {
            delBtn!.click();
        });
        const confirmBtn = container.querySelector<HTMLButtonElement>("[data-schedtask-delete-confirm]");
        expect(confirmBtn).not.toBeNull();
        await act(async () => {
            confirmBtn!.click();
        });
        expect(rpcMocks.del).toHaveBeenCalledWith(expect.anything(), "t1");
        expect(container.querySelector("[data-overview-schedules-empty]")).not.toBeNull();
    });
});
