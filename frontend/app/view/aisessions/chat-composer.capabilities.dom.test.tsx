// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// ChatComposer 能力门控（agent-plugins P1 / B3）DOM 测试：
//   1. 切到 antigravity 后，挂载效应绝不发 get_commands / get_available_models
//      （调用次数 == 0）；pi 保持原有拉取。
//   2. 不支持的控件不渲染（附件按钮 / 思考深度）；模型芯片保留（startup model）。
//   3. 新会话的模型预选：静态模型列表可选，选中后随 POST body 的 model 字段发送。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";
import { ChatComposer } from "./chat-composer";
import { resetChatProvidersCacheForTest } from "./chat-capabilities";
import type { ChatRequestBody } from "./use-chat-stream";

// GitStatusBar 拉取真实 git RPC，与本测试无关，直接打桩。
vi.mock("./git-status-bar", () => ({ GitStatusBar: () => null }));
// jsdom 无 Electron preload：端点 getter 走环境变量回退（任意可解析字串）。
vi.mock("@/util/endpoints", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/util/endpoints")>();
    return {
        ...actual,
        getWebServerEndpoint: () => "http://127.0.0.1:16666",
        getWSServerEndpoint: () => "ws://127.0.0.1:16666",
    };
});
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setNativeValue(el: HTMLTextAreaElement, value: string): void {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
}

const antigravityDescriptorBody = {
    sources: [
        {
            source: "antigravity",
            capabilities: {
                supportsStreaming: true,
                supportsAbort: true,
                supportsSetModel: false,
                supportsSetThinking: false,
                supportsAskUser: false,
                protocolStability: "beta",
                supportsStartupModel: true,
                supportsSlashCommands: false,
                supportsImages: false,
                supportsSteer: false,
                supportsResume: true,
                persistedTranscriptMode: "local-mirror",
                staticModels: [
                    { id: "gemini-3.1-pro", name: "Gemini 3.1 Pro" },
                    { id: "gemini-3.0-flash", name: "Gemini 3.0 Flash" },
                ],
                cliBinary: "agy",
                cliAvailable: true,
            },
        },
        {
            source: "pi",
            capabilities: {
                supportsStreaming: true,
                supportsAbort: true,
                supportsSetModel: true,
                supportsSetThinking: true,
                supportsAskUser: true,
                supportsSlashCommands: true,
                supportsImages: true,
                supportsSteer: true,
                supportsResume: true,
                persistedTranscriptMode: "native",
                cliBinary: "pi",
                cliAvailable: true,
            },
        },
    ],
};

function sseResponse(frames: string[]): Response {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const frame of frames) {
                controller.enqueue(encoder.encode(`data: ${frame}\n\n`));
            }
            controller.close();
        },
    });
    return { ok: true, body: stream } as unknown as Response;
}

type RecordedCall = { url: string; body?: string };

function mountComposer(
    container: HTMLElement,
    source: string,
    onSend: (body: ChatRequestBody) => void
): Root {
    const root = createRoot(container);
    act(() => {
        root.render(
            <ChatComposer
                source={source}
                sessionId=""
                availableSources={new Set(["pi", "codex", "claude", "opencode", "antigravity"])}
                streamStatus="idle"
                onSend={onSend}
                onQueue={() => {}}
                onAbort={() => {}}
            />
        );
    });
    return root;
}

async function flushAsync() {
    for (let i = 0; i < 6; i++) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
    }
}

describe("ChatComposer capability gating (B3)", () => {
    let container: HTMLElement | null;
    let root: Root | null;

    beforeEach(async () => {
        await initI18n();
        resetChatProvidersCacheForTest();
        vi.unstubAllGlobals();
        container = document.createElement("div");
        document.body.appendChild(container);
    });

    afterEach(() => {
        act(() => root?.unmount());
        container?.remove();
        resetChatProvidersCacheForTest();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("antigravity：get_commands / get_available_models 调用次数 == 0，隐藏附件与思考控件", async () => {
        const calls: RecordedCall[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                calls.push({ url: String(url), body: init?.body as string | undefined });
                if (init?.method === "POST") {
                    return sseResponse([`{"type":"command_result","command":"stub"}`]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );

        const sent: ChatRequestBody[] = [];
        root = mountComposer(container!, "antigravity", (body) => sent.push(body));
        await flushAsync();

        const commandCalls = calls
            .filter((c) => c.body != null)
            .map((c) => JSON.parse(c.body!))
            .filter((b) => b.command != null);
        expect(commandCalls).toEqual([]); // zero control RPCs for antigravity

        // 附件（aria-label "Attach images"）与思考深度按钮不渲染。
        expect(document.querySelector('input[type="file"][accept="image/*"]')).toBeNull();
        expect(
            [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Thinking"))
        ).toBeUndefined();
    });

    it("pi：保持原有 get_commands / get_available_models 拉取各一次", async () => {
        const calls: RecordedCall[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                calls.push({ url: String(url), body: init?.body as string | undefined });
                if (init?.method === "POST") {
                    return sseResponse([
                        `{"type":"command_result","command":"stub","data":{"commands":[],"models":[]}}`,
                    ]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );

        root = mountComposer(container!, "pi", () => {});
        await flushAsync();

        const commandNames = calls
            .filter((c) => c.body != null)
            .map((c) => JSON.parse(c.body!).command?.name)
            .filter(Boolean);
        expect(commandNames.filter((n) => n === "get_commands")).toHaveLength(1);
        expect(commandNames.filter((n) => n === "get_available_models")).toHaveLength(1);
    });

    it("antigravity 新会话：静态模型预选可用，选中后随 model 字段发送", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                if (init?.method === "POST") {
                    return sseResponse([`{"type":"turn_end"}`]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );

        const sent: ChatRequestBody[] = [];
        root = mountComposer(container!, "antigravity", (body) => sent.push(body));
        await flushAsync();

        // 模型芯片可点（startup model）：点击打开静态模型面板。
        const modelChip = [...document.querySelectorAll("button")].find((b) =>
            b.textContent?.includes("Select model")
        );
        expect(modelChip).toBeDefined();
        await act(async () => {
            modelChip!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        await flushAsync();

        const presetRow = [...document.querySelectorAll("button")].find((b) =>
            b.textContent?.includes("Gemini 3.1 Pro")
        );
        expect(presetRow).toBeDefined();
        await act(async () => {
            presetRow!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        await flushAsync();

        // 输入并发送：POST body 携带预选的 model 字段。
        const textarea = container!.querySelector("textarea")!;
        await act(async () => {
            setNativeValue(textarea, "hello agy");
        });
        const sendButton = [...document.querySelectorAll("button")].find(
            (b) => b.getAttribute("aria-label") === "Send message"
        );
        expect(sendButton).toBeDefined();
        await act(async () => {
            sendButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        await flushAsync();

        expect(sent).toHaveLength(1);
        expect(sent[0].model).toBe("gemini-3.1-pro");
        expect(sent[0].message).toBe("hello agy");
    });
});
