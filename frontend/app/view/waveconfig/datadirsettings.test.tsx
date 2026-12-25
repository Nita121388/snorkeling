// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Data-location settings panel — jsdom component test (task 12-19-datadir-migration, batch 3).
//
// Locked contracts:
//  1. the three location rows render from the datadir:status payload (path + size).
//  2. 「更改数据位置」: picks a directory and persists app:datadir through the same
//     settings write path sibling sections use (RpcApi.SetConfigCommand), then shows
//     the "restart required" notice.
//  3. the migration wizard state machine: idle → confirming (picked target) →
//     migrating (progress driven by datadir:progress events) → done / failed.
//  4. the failure reason is shown verbatim.
//  5. a refused begin() (e.g. already in flight) lands on the failed view.
//
// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";
// vi.mock is hoisted above static imports by vitest, so a plain import suffices
// (top-level await is rejected by the repo's tsc config).
import { DataDirSettingsContent } from "./datadirsettings";

const H = vi.hoisted(() => ({
    progressListeners: [] as ((evt: DataDirProgressEvent) => void)[],
    pickResult: null as string | null,
    beginResult: { started: true } as { started: boolean; error?: string },
    beginCalls: [] as string[],
    cancelCalls: 0,
    restartCalls: 0,
    setConfigCalls: [] as any[][],
    statusPromise: null as Promise<DataDirStatus> | null,
    // P6c vacuum mocks
    indexStatsPromise: null as Promise<any> | null,
    vacuumResult: { beforefilebytes: 3500000, afterfilebytes: 2000000, reclaimedbytes: 1500000, elapsedms: 58 } as any,
    vacuumCalls: [] as any[],
    vacuumError: null as string | null,
}));

vi.mock("@/app/store/global", () => ({
    getApi: () => ({
        getDataDirStatus: () => H.statusPromise,
        pickDataDir: () => Promise.resolve(H.pickResult),
        beginDataDirMigration: (target: string) => {
            H.beginCalls.push(target);
            return Promise.resolve(H.beginResult);
        },
        cancelDataDirMigration: () => {
            H.cancelCalls++;
            return Promise.resolve(true);
        },
        restartAppAfterMigration: () => {
            H.restartCalls++;
            return Promise.resolve(true);
        },
        onDataDirProgress: (callback: (evt: DataDirProgressEvent) => void) => {
            H.progressListeners.push(callback);
            return () => {};
        },
    }),
}));
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        SetConfigCommand: vi.fn((...args: any[]) => {
            H.setConfigCalls.push(args);
            return Promise.resolve();
        }),
        SessionIndexStatsCommand: vi.fn(() => H.indexStatsPromise),
        SessionIndexVacuumCommand: vi.fn((_client: any, data: any) => {
            H.vacuumCalls.push(data);
            if (H.vacuumError != null) return Promise.reject(new Error(H.vacuumError));
            return Promise.resolve(H.vacuumResult);
        }),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: { __mockTabRpc: true } }));
// formatBytes has its own tests in herosettings.test.ts; a deterministic stub keeps
// these assertions about structure, not rounding.
vi.mock("./herosettings", () => ({ formatBytes: (n: number) => `${n}B` }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
    await initI18n("en");
});

function fakeStatus(over: Partial<DataDirStatus> = {}): DataDirStatus {
    return {
        datadirSet: false,
        configuredDataDir: null,
        paths: {
            aiSessions: "/home/u/.snorkeling/ai-sessions",
            data: "C:/Users/u/AppData/Local/snorkeling/Data",
            userData: "C:/Users/u/AppData/Local/snorkeling/electron",
            defaults: [true, true, true],
        },
        sizes: { aiSessions: 1024, data: 2048, userData: undefined },
        ...over,
    };
}

const containers: HTMLDivElement[] = [];
const roots: ReturnType<typeof createRoot>[] = [];

function mountPanel(): HTMLDivElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(<DataDirSettingsContent model={null as any} />);
    });
    containers.push(container);
    roots.push(root);
    return container;
}

function click(el: Element | null): void {
    expect(el, "click target missing").not.toBeNull();
    act(() => {
        el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
}

function fireProgress(evt: DataDirProgressEvent): void {
    act(() => {
        for (const listener of [...H.progressListeners]) listener(evt);
    });
}

async function flushAsync(): Promise<void> {
    await act(async () => {
        await Promise.resolve();
    });
}

function wizardState(container: HTMLElement): string {
    return container.querySelector<HTMLElement>("[data-datadir-wizard]")?.dataset.datadirWizard ?? "";
}

beforeEach(() => {
    H.progressListeners.length = 0;
    H.pickResult = null;
    H.beginResult = { started: true };
    H.beginCalls.length = 0;
    H.cancelCalls = 0;
    H.restartCalls = 0;
    H.setConfigCalls.length = 0;
    H.statusPromise = Promise.resolve(fakeStatus());
    H.indexStatsPromise = Promise.resolve({
        version: 1,
        path: "/home/u/.snorkeling/ai-sessions/index-v2.sqlite",
        filebytes: 3728519168,
        walbytes: 0,
        pagebytes: 4096,
        pagecount: 910283,
        freelistpages: 589000,
        freelistbytes: 589000 * 4096,
    });
    H.vacuumCalls.length = 0;
    H.vacuumError = null;
    H.vacuumResult = { beforefilebytes: 3500000, afterfilebytes: 2000000, reclaimedbytes: 1500000, elapsedms: 58 };
});

afterEach(() => {
    while (roots.length > 0) {
        const root = roots.pop();
        act(() => root?.unmount());
    }
    while (containers.length > 0) {
        containers.pop()?.remove();
    }
});

describe("DataDirSettingsContent rows", () => {
    it("renders the three location rows with path and size from datadir:status", async () => {
        const container = mountPanel();
        await flushAsync();
        const rows = Array.from(container.querySelectorAll<HTMLElement>("[data-datadir-row]"));
        expect(rows.map((r) => r.dataset.datadirRow)).toEqual(["aiSessions", "data", "userData"]);
        expect(rows[0].textContent).toContain("/home/u/.snorkeling/ai-sessions");
        expect(rows[0].textContent).toContain("1024B");
        expect(rows[1].textContent).toContain("C:/Users/u/AppData/Local/snorkeling/Data");
        expect(rows[2].textContent).toContain("C:/Users/u/AppData/Local/snorkeling/electron");
        // an unknown size renders the placeholder, never "undefined"/"NaN"
        expect(rows[2].textContent).not.toContain("NaN");
        expect(rows[2].textContent).not.toContain("undefined");
    });

    it("marks a configured dataDir as non-default", async () => {
        H.statusPromise = Promise.resolve(
            fakeStatus({
                datadirSet: true,
                configuredDataDir: "E:/migrated-root",
                paths: {
                    aiSessions: "E:/migrated-root/ai-sessions",
                    data: "E:/migrated-root/data",
                    userData: "E:/migrated-root/electron",
                    defaults: [false, false, false],
                },
            })
        );
        const container = mountPanel();
        await flushAsync();
        expect(container.querySelector("[data-datadir-row='aiSessions']")?.textContent).toContain("E:/migrated-root/ai-sessions");
        expect(container.querySelectorAll("[data-datadir-default-chip]")).toHaveLength(0);
    });
});

describe("change data location", () => {
    it("persists app:datadir via the settings RPC and shows the restart notice", async () => {
        H.pickResult = "E:/new-root";
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector("[data-datadir-change-btn]"));
        await flushAsync();
        expect(H.setConfigCalls).toHaveLength(1);
        const [client, patch] = H.setConfigCalls[0];
        expect(client).toEqual({ __mockTabRpc: true });
        expect(patch).toEqual({ "app:datadir": "E:/new-root" });
        expect(container.querySelector("[data-datadir-change-notice]")).not.toBeNull();
    });

    it("does nothing when the picker is canceled", async () => {
        H.pickResult = null;
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector("[data-datadir-change-btn]"));
        await flushAsync();
        expect(H.setConfigCalls).toHaveLength(0);
        expect(container.querySelector("[data-datadir-change-notice]")).toBeNull();
    });
});

describe("index maintenance (P6c vacuum)", () => {
    it("renders the index size and reclaimable estimate from sessionindexstats", async () => {
        const container = mountPanel();
        await flushAsync();
        const row = container.querySelector("[data-datadir-maintenance-row]");
        expect(row).not.toBeNull();
        expect(container.querySelector("[data-datadir-index-size]")?.textContent).toContain("3728519168B");
        expect(container.querySelector("[data-datadir-index-size]")?.textContent).toContain(`${589000 * 4096}B`);
    });

    it("renders the unknown placeholder when the stats probe fails", async () => {
        H.indexStatsPromise = Promise.reject(new Error("E_NOT_FOUND"));
        const container = mountPanel();
        await flushAsync();
        expect(container.querySelector("[data-datadir-index-size]")?.textContent).not.toContain("NaN");
    });

    it("walks idle → confirming → running → done and sends confirm:true", async () => {
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector("[data-datadir-vacuum-btn]"));
        await flushAsync();
        expect(container.querySelector<HTMLElement>("[data-datadir-vacuum-state]")?.dataset.datadirVacuumState).toBe("confirming");
        expect(container.querySelector("[data-datadir-vacuum-confirm]")?.textContent).toContain("sluggish");
        click(container.querySelector("[data-datadir-vacuum-confirm-btn]"));
        await flushAsync();
        expect(H.vacuumCalls).toEqual([{ confirm: true }]);
        expect(container.querySelector<HTMLElement>("[data-datadir-vacuum-state]")?.dataset.datadirVacuumState).toBe("done");
        const done = container.querySelector("[data-datadir-vacuum-done]");
        expect(done?.textContent).toContain("3500000B");
        expect(done?.textContent).toContain("2000000B");
        expect(done?.textContent).toContain("1500000B");
        // the size row refreshes to the post-vacuum numbers
        expect(container.querySelector("[data-datadir-index-size]")?.textContent).toContain("2000000B");
        click(container.querySelector("[data-datadir-vacuum-done-btn]"));
        await flushAsync();
        expect(container.querySelector("[data-datadir-vacuum-state]")).toBeNull();
    });

    it("canceling the confirmation never calls the vacuum command", async () => {
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector("[data-datadir-vacuum-btn]"));
        await flushAsync();
        click(container.querySelectorAll("[data-datadir-vacuum-confirm] button")[0]);
        await flushAsync();
        expect(H.vacuumCalls).toHaveLength(0);
        expect(container.querySelector("[data-datadir-vacuum-state]")).toBeNull();
    });

    it("shows a failed vacuum (e.g. E_BUSY) with the reason verbatim", async () => {
        H.vacuumError = "E_BUSY: sqlite AI session index is locked by concurrent access";
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector("[data-datadir-vacuum-btn]"));
        await flushAsync();
        click(container.querySelector("[data-datadir-vacuum-confirm-btn]"));
        await flushAsync();
        expect(container.querySelector<HTMLElement>("[data-datadir-vacuum-state]")?.dataset.datadirVacuumState).toBe("failed");
        expect(container.querySelector("[data-datadir-vacuum-fail-reason]")?.textContent).toContain("E_BUSY");
        expect(container.querySelector("[data-datadir-vacuum-retry-btn]")).not.toBeNull();
    });
});

describe("migration wizard", () => {
    it("walks idle → confirming → migrating on confirm, driven by datadir:progress", async () => {
        H.pickResult = "E:/migration-target";
        const container = mountPanel();
        await flushAsync();
        expect(wizardState(container)).toBe("idle");

        click(container.querySelector("[data-datadir-migrate-btn]"));
        await flushAsync();
        expect(wizardState(container)).toBe("confirming");
        expect(container.querySelector("[data-datadir-confirm]")?.textContent).toContain("E:/migration-target");

        click(container.querySelector("[data-datadir-confirm-btn]"));
        await flushAsync();
        expect(H.beginCalls).toEqual(["E:/migration-target"]);
        expect(wizardState(container)).toBe("migrating");
        // the overlay must say the app is unavailable during migration
        expect(container.querySelector("[data-datadir-wizard]")?.textContent).toContain("unavailable");

        fireProgress({ phase: "stopping" });
        fireProgress({ phase: "migrating", toolPhase: "migrate", bytesDone: 50, bytesTotal: 100 });
        expect(container.querySelector<HTMLElement>("[data-datadir-progress]")?.dataset.datadirProgress).toBe("50/100");
        const bar = container.querySelector<HTMLElement>("[data-datadir-progress-bar-fill]");
        expect(bar?.style.width).toBe("50%");

        fireProgress({ phase: "restarting" });
        fireProgress({ phase: "selfcheck" });
        fireProgress({ phase: "migrated", result: { sessionCount: 3, fileCount: 9, totalBytes: 4096 } });
        expect(wizardState(container)).toBe("done");
        expect(container.querySelector("[data-datadir-done]")?.textContent).toContain("3");
        expect(container.querySelector("[data-datadir-done]")?.textContent).toContain("4096B");
    });

    it("can be canceled from the migrating overlay", async () => {
        H.pickResult = "E:/migration-target";
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector("[data-datadir-migrate-btn]"));
        await flushAsync();
        click(container.querySelector("[data-datadir-confirm-btn]"));
        await flushAsync();
        click(container.querySelector("[data-datadir-cancel-btn]"));
        expect(H.cancelCalls).toBe(1);
    });

    it("shows the failure reason verbatim and offers a retry", async () => {
        const container = mountPanel();
        await flushAsync();
        fireProgress({ phase: "migration-failed", err: "precheck failed: target is inside the source" });
        expect(wizardState(container)).toBe("failed");
        const reason = container.querySelector<HTMLElement>("[data-datadir-fail-reason]")?.textContent ?? "";
        expect(reason).toContain("precheck failed: target is inside the source");
        expect(container.querySelector("[data-datadir-retry-btn]")).not.toBeNull();
    });

    it("lands on the failed view when begin() refuses to start", async () => {
        H.pickResult = "E:/migration-target";
        H.beginResult = { started: false, error: "a data migration is already in progress" };
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector("[data-datadir-migrate-btn]"));
        await flushAsync();
        click(container.querySelector("[data-datadir-confirm-btn]"));
        await flushAsync();
        expect(wizardState(container)).toBe("failed");
        expect(container.querySelector<HTMLElement>("[data-datadir-fail-reason]")?.textContent).toContain(
            "a data migration is already in progress"
        );
    });

    it("offers an app restart on the done panel", async () => {
        const container = mountPanel();
        await flushAsync();
        fireProgress({ phase: "migrated", result: { sessionCount: 1, fileCount: 2, totalBytes: 3 } });
        expect(wizardState(container)).toBe("done");
        click(container.querySelector("[data-datadir-restart-btn]"));
        expect(H.restartCalls).toBe(1);
    });
});
