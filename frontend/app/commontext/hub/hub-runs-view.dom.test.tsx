// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

// HubRunsView 行为锁（N71 Pack HR-1）：
//   1. 水合后渲染运行中/空闲/报错/已结束列表与统计角标。
//   2. 状态筛选（全部/运行中/空闲/已结束）只显示匹配行。
//   3. 点击中止/关闭调用对应 client 动作并刷新。
//   4. 「清理全部空闲」只对 idle 状态的 run 调 closeRun。
//   5. 「接管 TUI」失败在面板内显式报错，不崩溃不静默。

import { initI18n } from "@/i18n/config";
import { __resetHeadlessRunsStoreForTest, __setHeadlessRunsClientForTest } from "@/app/store/headless-runs-store";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { HeadlessRunsClient } from "./hub-runs-view";
import { HubRunsView } from "./hub-runs-view";

type Handler = (event: { event: string; data?: unknown }) => void;

const wpsMock = vi.hoisted(() => {
    const handlers: Handler[] = [];
    const subscribe = vi.fn((sub: { eventType: string; handler: Handler }) => {
        handlers.push(sub.handler);
        return () => {};
    });
    return { handlers, subscribe };
});

vi.mock("@/app/store/wps", () => ({
    waveEventSubscribeSingle: wpsMock.subscribe,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Now = 1_700_000_000_000;

function makeRun(overrides: Partial<AgentRunSnapshot> = {}): AgentRunSnapshot {
    return {
        runId: "r-1",
        source: "pi",
        sessionId: "sess-1",
        state: "streaming",
        phase: "thinking",
        agentActive: true,
        turnCount: 1,
        createdAt: Now - 10_000,
        updatedAt: Now - 1_000,
        ...overrides,
    };
}

function seedRuns(): AgentRunSnapshot[] {
    return [
        makeRun({ runId: "run-live", sessionId: "sess-live", state: "streaming", phase: "thinking", title: "Live streaming run" }),
        makeRun({ runId: "run-idle", sessionId: "sess-idle", state: "idle", phase: "none", title: "Idle waiting run", updatedAt: Now - 2_000 }),
        makeRun({ runId: "run-err", sessionId: "sess-err", state: "error", phase: "none", error: "boom", title: "Failed run", updatedAt: Now - 3_000 }),
        makeRun({ runId: "run-dead", sessionId: "sess-dead", state: "closed", phase: "none", title: "Closed run", updatedAt: Now - 4_000 }),
    ];
}

function makeClient(overrides: Partial<HeadlessRunsClient> = {}): HeadlessRunsClient {
    return {
        getLogs: vi.fn(
            async (_req: AgentRunLogsRequest): Promise<AgentRunLogsResult> => ({
                version: 1,
                runId: "r-1",
                events: [],
            })
        ),
        abortRun: vi.fn(async (req: AgentRunAbortRequest) => makeRun({ runId: req.runId, state: "aborted" })),
        closeRun: vi.fn(async (req: AgentRunCloseRequest) => makeRun({ runId: req.runId, state: "closed" })),
        resumeTui: vi.fn(
            async (_req: AgentResumeRequest): Promise<AgentResumeResult> => ({
                version: 1,
                ok: true,
                blockid: "",
                sessionid: "",
                source: "pi",
            })
        ),
        ...overrides,
    };
}

async function flush() {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
}

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
    await initI18n("zh");
});

beforeEach(() => {
    __resetHeadlessRunsStoreForTest();
    wpsMock.handlers.length = 0;
    wpsMock.subscribe.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    __setHeadlessRunsClientForTest(null);
});

function setup(overrides: Partial<HeadlessRunsClient> = {}): HeadlessRunsClient {
    const client = makeClient(overrides);
    __setHeadlessRunsClientForTest({ listRuns: vi.fn(async () => seedRuns()) });
    return client;
}

async function renderView(client: HeadlessRunsClient): Promise<void> {
    await act(async () => {
        root.render(<HubRunsView client={client} />);
        await flush();
    });
}

function visibleRunRows(): string[] {
    return Array.from(container.querySelectorAll('[data-testid^="hub-run-row-"]')).map((el) =>
        el.getAttribute("data-testid")!.replace("hub-run-row-", "")
    );
}

function click(el: Element): void {
    act(() => {
        el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

async function clickAndWait(el: Element): Promise<void> {
    await act(async () => {
        el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await flush();
    });
}

describe("HubRunsView", () => {
    it("水合后渲染运行中/空闲/报错/已结束列表与统计", async () => {
        const client = setup();
        await renderView(client);

        // 统计角标：1 running / 1 idle / 1 error（closed 不进统计）。
        expect(container.querySelector('[data-testid="hub-runs-stat-running"]')?.textContent).toContain("运行中 1");
        expect(container.querySelector('[data-testid="hub-runs-stat-idle"]')?.textContent).toContain("空闲 1");
        expect(container.querySelector('[data-testid="hub-runs-stat-error"]')?.textContent).toContain("报错 1");

        // 默认「全部」：四条 run 都在列表里，运行中排最前。
        expect(visibleRunRows()).toEqual(["run-live", "run-err", "run-idle", "run-dead"]);

        // 详情区默认选中第一条（运行中）。
        expect(container.querySelector('[data-testid="hub-runs-detail"]')?.textContent).toContain("Live streaming run");
    });

    it("状态筛选只显示匹配的运行", async () => {
        const client = setup();
        await renderView(client);

        const getFilter = (id: string) =>
            container.querySelector<HTMLButtonElement>(`[data-testid="hub-runs-filter-${id}"]`);

        await act(async () => {
            getFilter("running")!.click();
            await flush();
        });
        expect(visibleRunRows()).toEqual(["run-live"]);

        await act(async () => {
            getFilter("idle")!.click();
            await flush();
        });
        expect(visibleRunRows()).toEqual(["run-idle"]);

        await act(async () => {
            getFilter("ended")!.click();
            await flush();
        });
        expect(visibleRunRows()).toEqual(["run-dead"]);

        await act(async () => {
            getFilter("all")!.click();
            await flush();
        });
        expect(visibleRunRows()).toHaveLength(4);
    });

    it("点击中止/关闭调用对应 client 动作并显示成功横幅", async () => {
        const client = setup();
        await renderView(client);

        // 默认选中 run-live；点击中止。
        await clickAndWait(container.querySelector('[data-testid="hub-run-abort"]')!);
        expect(client.abortRun).toHaveBeenCalledWith({ runId: "run-live" });
        expect(container.querySelector('[data-testid="hub-runs-banner"]')?.textContent).toContain("已中止运行 run-live");

        // 关闭（选中项仍是刷新后的第一条）。
        await clickAndWait(container.querySelector('[data-testid="hub-run-close"]')!);
        expect(client.closeRun).toHaveBeenCalled();
        expect(container.querySelector('[data-testid="hub-runs-banner"]')?.textContent).toContain("已关闭运行");

        // 动作失败路径：中止抛错 → err 横幅，不崩溃。
        const failClient = setup({ abortRun: vi.fn(async () => { throw new Error("rpc down"); }) });
        await renderView(failClient);
        await clickAndWait(container.querySelector('[data-testid="hub-run-abort"]')!);
        expect(container.querySelector('[data-testid="hub-runs-banner"]')?.textContent).toContain("中止失败：rpc down");
        expect(container.querySelector('[data-testid="hub-view-runs"]')).not.toBeNull();
    });

    it("「清理全部空闲」只关闭 idle 状态的运行", async () => {
        const client = setup();
        await renderView(client);

        await clickAndWait(container.querySelector('[data-testid="hub-runs-clear-idle"]')!);

        const closedIds = (client.closeRun as ReturnType<typeof vi.fn>).mock.calls.map(
            (c: [AgentRunCloseRequest]) => c[0].runId
        );
        expect(closedIds).toEqual(["run-idle"]);
        expect(container.querySelector('[data-testid="hub-runs-banner"]')?.textContent).toContain("已清理 1 个空闲运行");
    });

    it("「接管 TUI」失败在面板内显错，不崩溃", async () => {
        const client = setup({ resumeTui: vi.fn(async () => { throw new Error("no pty"); }) });
        await renderView(client);

        await clickAndWait(container.querySelector('[data-testid="hub-run-resume-tui"]')!);

        expect(client.resumeTui).toHaveBeenCalledWith(
            expect.objectContaining({ identifier: "pi:sess-live", cwd: undefined })
        );
        const banner = container.querySelector('[data-testid="hub-runs-banner"]');
        expect(banner?.textContent).toContain("接管失败：no pty");
        // 视图仍然完整渲染，没有崩溃卸载。
        expect(container.querySelector('[data-testid="hub-view-runs"]')).not.toBeNull();
        expect(visibleRunRows()).toHaveLength(4);
    });

    it("运行无 sessionId 时接管给出明确提示", async () => {
        const client = setup();
        __setHeadlessRunsClientForTest({
            listRuns: vi.fn(async () => [
                makeRun({ runId: "run-nosess", sessionId: "", state: "idle", phase: "none", title: "No session run" }),
            ]),
        });
        await renderView(client);

        await clickAndWait(container.querySelector('[data-testid="hub-run-resume-tui"]')!);
        expect(client.resumeTui).not.toHaveBeenCalled();
        expect(container.querySelector('[data-testid="hub-runs-banner"]')?.textContent).toContain("没有可接管的会话");
    });
});
