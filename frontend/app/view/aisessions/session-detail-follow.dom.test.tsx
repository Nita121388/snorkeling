// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 后台无头运行详情页 follow 挂载（F-1213 Pack 5）DOM 测试。
//
// 覆盖 SessionDetailPane 挂 follow 流所用的三个构件的真实行为：
//   1. buildFollowBody / headlessRunFollowable（session-detail 导出的纯函数）
//   2. useChatStreams().follow（真实 hook：回放 + seq 续传 + session_not_live）
//   3. 卸载语义：只 abort fetch，绝不触发后端 Abort

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";
import type { ChatEvent, ChatRequestBody } from "./use-chat-stream";
import { buildFollowBody, headlessRunFollowable } from "./session-detail";
import { useChatStreams } from "./use-chat-stream";

// ---------------------------------------------------------------------------
// 纯函数锁
// ---------------------------------------------------------------------------

describe("buildFollowBody", () => {
    it("无 id / 无 source 返回 null（不挂载）", () => {
        expect(buildFollowBody(null, 0)).toBeNull();
        expect(buildFollowBody({ id: "", source: "pi" }, 0)).toBeNull();
        expect(buildFollowBody({ id: "s1", source: "" }, 0)).toBeNull();
    });

    it("产出 follow 请求体（含 sinceSeq 续传游标）", () => {
        expect(buildFollowBody({ id: "sess-1", source: "pi" }, 0)).toEqual({
            source: "pi",
            sessionId: "sess-1",
            follow: true,
        });
        expect(buildFollowBody({ id: "sess-1", source: "claude" }, 7)).toEqual({
            source: "claude",
            sessionId: "sess-1",
            follow: true,
            sinceSeq: 7,
        });
    });
});

describe("headlessRunFollowable", () => {
    it("active 与后台保活态可挂载，终态不挂载", () => {
        for (const state of ["queued", "sending", "streaming", "idle"]) {
            expect(headlessRunFollowable(state)).toBe(true);
        }
        for (const state of ["aborted", "error", "closed", "", null, undefined]) {
            expect(headlessRunFollowable(state)).toBe(false);
        }
    });
});

// ---------------------------------------------------------------------------
// follow 流挂载（真实 hook + 模拟 SSE）
// ---------------------------------------------------------------------------

type FetchCall = { body: any; signal: AbortSignal };

function sseStream(frames: string[], holdOpen = false): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
        start(controller) {
            for (const frame of frames) {
                controller.enqueue(encoder.encode(`data: ${frame}\n\n`));
            }
            if (!holdOpen) controller.close();
        },
    });
}

/** 事件按序落盘的测试挂载组件：session-detail 的 follow 接线缩影。 */
function FollowHarness({
    endpoint,
    body,
  onConnect,
}: {
    endpoint: string;
    body: ChatRequestBody;
    onConnect?: () => void;
}) {
    const streams = useChatStreams();
    const [events, setEvents] = React.useState<ChatEvent[]>([]);
    React.useEffect(() => {
        onConnect?.();
        streams.follow("sess-1", endpoint, body, (evt) => {
            setEvents((current) => [...current, evt]);
        });
        // 卸载即断流：组件卸载由 useChatStreams 的 cleanup abort 全部 follow fetch。
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return (
        <div>
            <span data-testid="status">{streams.statuses["sess-1"] ?? "idle"}</span>
            <ul>
                {events.map((evt, index) => (
                    <li key={index} data-testid="event">
                        {evt.seq != null ? `${evt.type}#${evt.seq}` : evt.type}
                    </li>
                ))}
            </ul>
        </div>
    );
}

// React 未直接 import 到测试模块：FollowHarness 里用了 JSX + hooks。
import * as React from "react";

describe("follow 挂载（DOM）", () => {
    let container: HTMLDivElement | null = null;
    let root: Root | null = null;
    const fetchCalls: FetchCall[] = [];

    beforeEach(async () => {
        await initI18n();
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
        fetchCalls.length = 0;
    });

    afterEach(() => {
        act(() => {
            root?.unmount();
        });
        container?.remove();
        container = null;
        root = null;
        vi.unstubAllGlobals();
    });

    function mountHarness(body: ChatRequestBody, onConnect?: () => void) {
        const endpoint = "/api/aisessions-chat";
        act(() => {
            root?.render(<FollowHarness endpoint={endpoint} body={body} onConnect={onConnect} />);
        });
    }

    it("回放 + 实时事件按序到达，status 回到 idle", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockImplementation((_endpoint: string, init: RequestInit) => {
                fetchCalls.push({ body: JSON.parse(String(init.body)), signal: init.signal! });
                return Promise.resolve({
                    ok: true,
                    status: 200,
                    statusText: "OK",
                    body: sseStream([
                        '{"type":"turn_start","seq":1}',
                        '{"type":"assistant_delta","text":"hi","seq":2}',
                        '{"type":"turn_end","seq":3}',
                    ]),
                });
            })
        );
        const body = buildFollowBody({ id: "sess-1", source: "pi" }, 0)!;
        mountHarness(body);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 20));
        });

        // 请求体：follow + sessionId。
        expect(fetchCalls).toHaveLength(1);
        expect(fetchCalls[0].body).toEqual({ source: "pi", sessionId: "sess-1", follow: true, sinceSeq: 0 });

        // 事件按序渲染。
        const events = Array.from(container!.querySelectorAll('[data-testid="event"]')).map(
            (node) => node.textContent
        );
        expect(events).toEqual(["turn_start#1", "assistant_delta#2", "turn_end#3"]);

        // 流结束：status 回 idle（挂载组件持续存在，不中断后台）。
        expect(container!.querySelector('[data-testid="status"]')?.textContent).toBe("idle");
    });

    it("session_not_live：干净结束，不报错", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockImplementation((_endpoint: string, init: RequestInit) => {
                fetchCalls.push({ body: JSON.parse(String(init.body)), signal: init.signal! });
                return Promise.resolve({
                    ok: true,
                    status: 200,
                    statusText: "OK",
                    body: sseStream(['{"type":"session_not_live"}']),
                });
            })
        );
        mountHarness(buildFollowBody({ id: "sess-gone", source: "pi" }, 0)!);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 20));
        });
        expect(Array.from(container!.querySelectorAll('[data-testid="event"]')).map((n) => n.textContent)).toEqual([
            "session_not_live",
        ]);
        expect(container!.querySelector('[data-testid="status"]')?.textContent).toBe("idle");
    });

    it("卸载只 abort fetch：不再有第二次请求，也没有任何 Abort RPC", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockImplementation((_endpoint: string, init: RequestInit) => {
                fetchCalls.push({ body: JSON.parse(String(init.body)), signal: init.signal! });
                // 流保持打开：只有 abort 能结束它。
                return Promise.resolve({
                    ok: true,
                    status: 200,
                    statusText: "OK",
                    body: sseStream(['{"type":"turn_start","seq":1}'], true),
                });
            })
        );
        mountHarness(buildFollowBody({ id: "sess-1", source: "pi" }, 0)!);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 20));
        });
        expect(fetchCalls).toHaveLength(1);

        // 卸载：fetch signal 被 abort；整个生命周期只有这一次 fetch。
        act(() => {
            root!.unmount();
        });
        expect(fetchCalls[0].signal.aborted).toBe(true);
        expect(fetchCalls).toHaveLength(1);
    });
});
