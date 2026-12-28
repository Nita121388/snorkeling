// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SchedTaskHistoryPanel, type SchedTaskHistoryClient } from "./schedtask-history-panel";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;

async function flush() {
    await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
    });
}

async function mount(client: SchedTaskHistoryClient, onBack?: () => void) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
        root!.render(<SchedTaskHistoryPanel task={{ id: "t-1", name: "daily-brief" }} client={client} onBack={onBack} />);
    });
    await flush();
}

async function click(el: Element | null) {
    expect(el).not.toBeNull();
    await act(async () => {
        el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await flush();
}

beforeAll(async () => {
    await initI18n("en");
});

afterEach(() => {
    if (root != null) {
        act(() => root!.unmount());
        root = null;
    }
    container?.remove();
    vi.clearAllMocks();
});

describe("SchedTaskHistoryPanel", () => {
    it("renders history list and opens JSONL event timeline detail", async () => {
        const client: SchedTaskHistoryClient = {
            getHistory: vi.fn(async () => [
                {
                    taskId: "t-1",
                    runAt: "2026-12-27T12:00:00Z",
                    status: "success",
                    durationMs: 1500,
                    mode: "headless",
                    trigger: "schedule",
                    runId: "run-abc",
                    outputPath: "/home/u/.snorkeling/agent-runs/run-abc.jsonl",
                    output: "done",
                },
            ]),
            getRunLog: vi.fn(async () => ({
                kind: "jsonl",
                outputPath: "/home/u/.snorkeling/agent-runs/run-abc.jsonl",
                events: [
                    { seq: 1, type: "tool_call", toolName: "bash", detail: "echo hi" },
                    { seq: 2, type: "assistant_text", text: "all good" },
                ],
            })),
        };
        const onBack = vi.fn();
        await mount(client, onBack);

        const row = container.querySelector('[data-schedtask-history-row="0"]');
        expect(row).not.toBeNull();
        expect(row!.textContent).toContain("success");
        expect(row!.textContent).toContain("Schedule");
        expect(row!.textContent).toContain("run-abc");

        await click(row);
        expect(client.getRunLog).toHaveBeenCalledWith({
            outputPath: "/home/u/.snorkeling/agent-runs/run-abc.jsonl",
            limit: 200,
            maxBytes: 128 * 1024,
        });
        const events = container.querySelector("[data-schedtask-history-events]");
        expect(events).not.toBeNull();
        expect(events!.textContent).toContain("echo hi");
        expect(events!.textContent).toContain("all good");

        await click(container.querySelector("[data-schedtask-history-back]"));
        expect(onBack).toHaveBeenCalledTimes(1);
    });

    it("falls back to saved output snapshot when log read fails", async () => {
        const client: SchedTaskHistoryClient = {
            getHistory: vi.fn(async () => [
                {
                    taskId: "t-1",
                    runAt: "2026-12-27T12:00:00Z",
                    status: "error",
                    durationMs: 300,
                    mode: "headless",
                    trigger: "manual",
                    outputPath: "/home/u/.snorkeling/scheduledtask-runs/t-1.log",
                    error: "exit status 1",
                    output: "fallback stdout line",
                },
            ]),
            getRunLog: vi.fn(async () => {
                throw new Error("ENOENT");
            }),
        };
        await mount(client);
        await click(container.querySelector('[data-schedtask-history-row="0"]'));
        const detail = container.querySelector("[data-schedtask-history-detail]");
        expect(detail).not.toBeNull();
        expect(detail!.textContent).toContain("exit status 1");
        expect(detail!.textContent).toContain("fallback stdout line");
        expect(detail!.textContent).toContain("ENOENT");
    });
});
