// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// ChatComposer 能力门控（agent-plugins P1 / B3）DOM 测试：
//   1. 切到 antigravity 后，挂载效应绝不发 get_commands / get_available_models
//      （调用次数 == 0）；pi 保持原有拉取。
//   2. 不支持的控件不渲染（附件按钮 / 思考深度）；模型芯片保留（startup model）。
//   3. 新会话的模型预选：静态模型列表可选，选中后随 POST body 的 model 字段发送。

// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetChatProvidersCacheForTest } from "./chat-capabilities";
import { ChatComposer } from "./chat-composer";
import type { ChatRequestBody, ChatStreamStatus } from "./use-chat-stream";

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
    onSend: (body: ChatRequestBody) => void,
    opts?: {
        streamStatus?: ChatStreamStatus;
        onSteer?: (body: ChatRequestBody) => void;
        onAbort?: () => void;
        contextUsagePercent?: number;
        prefill?: { text: string; nonce: number } | null;
    }
): Root {
    const root = createRoot(container);
    act(() => {
        root.render(
            <ChatComposer
                source={source}
                sessionId=""
                availableSources={new Set(["pi", "codex", "claude", "opencode", "antigravity"])}
                streamStatus={opts?.streamStatus ?? "idle"}
                onSend={onSend}
                onQueue={() => {}}
                onAbort={opts?.onAbort ?? (() => {})}
                onSteer={opts?.onSteer}
                contextUsagePercent={opts?.contextUsagePercent}
                prefill={opts?.prefill}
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
        window.localStorage.clear();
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
        const commandNames = commandCalls.map((b) => b.command.name as string);
        // B3 契约：antigravity 仍不得发 get_commands / get_available_models。
        expect(commandNames.filter((n) => n === "get_commands" || n === "get_available_models")).toHaveLength(0);
        // 除 get_local_skills 外不允许任何其他控制 RPC。
        expect(commandCalls.filter((b) => b.command.name !== "get_local_skills")).toEqual([]);
        // B3-C：get_local_skills 是无副作用的本地文件扫描，所有 source（含
        // antigravity）挂载时都会拉取一次。
        expect(commandNames.filter((n) => n === "get_local_skills")).toHaveLength(1);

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
        const modelChip = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Select model"));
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

    it("antigravity：仍允许附加非图片文本文件并渲染引用芯片", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => ({ ok: true, json: async () => antigravityDescriptorBody }) as unknown as Response)
        );
        const sent: ChatRequestBody[] = [];
        root = mountComposer(container!, "antigravity", (body) => sent.push(body));
        await flushAsync();

        const fileInput = container!.querySelector('input[type="file"]') as HTMLInputElement;
        expect(fileInput).not.toBeNull();
        const file = new File(["console.log('hi')"], "demo.ts", { type: "text/plain" });
        Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
        await act(async () => {
            fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        });
        await flushAsync();
        expect(container!.textContent).toContain("demo.ts");

        const sendButton = [...document.querySelectorAll("button")].find(
            (b) => b.getAttribute("aria-label") === "Send message"
        );
        await act(async () => {
            sendButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        await flushAsync();
        expect(sent).toHaveLength(1);
        expect(sent[0].message).toContain("<attached_files>");
        expect(sent[0].message).toContain("demo.ts");
    });

    it("@ 提及：无 projectPath 时显示提示且不崩；IME Enter 不误发消息", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => ({ ok: true, json: async () => antigravityDescriptorBody }) as unknown as Response)
        );
        const sent: ChatRequestBody[] = [];
        root = mountComposer(container!, "antigravity", (body) => sent.push(body));
        await flushAsync();

        const textarea = container!.querySelector("textarea")!;
        await act(async () => {
            setNativeValue(textarea, "@");
            textarea.setSelectionRange(1, 1);
            textarea.dispatchEvent(new Event("select", { bubbles: true }));
        });
        await flushAsync();
        expect(container!.textContent?.toLowerCase()).toContain("project");

        await act(async () => {
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true }));
        });
        expect(sent).toHaveLength(0);
    });

    it("草稿持久化与 ↑/↓ 历史回溯（保留未发草稿）", async () => {
        window.localStorage.setItem("aisessions.draft.new.antigravity", "saved draft");
        window.localStorage.setItem("aisessions.history.global", JSON.stringify(["old prompt 1", "old prompt 2"]));
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => ({ ok: true, json: async () => antigravityDescriptorBody }) as unknown as Response)
        );
        root = mountComposer(container!, "antigravity", () => {});
        await flushAsync();

        const textarea = container!.querySelector("textarea")!;
        expect(textarea.value).toBe("saved draft");

        await act(async () => {
            setNativeValue(textarea, "");
            textarea.setSelectionRange(0, 0);
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
        });
        expect(textarea.value).toBe("old prompt 2");

        await act(async () => {
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
        });
        expect(textarea.value).toBe("old prompt 1");

        await act(async () => {
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        });
        expect(textarea.value).toBe("old prompt 2");

        await act(async () => {
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        });
        expect(textarea.value).toBe("");
    });

    it("pi 运行态有内容时显示 Steer 按钮，点击调 onSteer 并清空输入", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                if (init?.method === "POST") {
                    return sseResponse([
                        `{"type":"command_result","command":"stub","data":{"commands":[],"models":[]}}`,
                    ]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );
        const steered: ChatRequestBody[] = [];
        root = mountComposer(container!, "pi", () => {}, {
            streamStatus: "streaming",
            onSteer: (body) => steered.push(body),
        });
        await flushAsync();

        const textarea = container!.querySelector("textarea")!;
        await act(async () => {
            setNativeValue(textarea, "change direction now");
        });
        await flushAsync();

        const buttons = [...document.querySelectorAll("button")];
        // 原有停止按钮保留（title/aria 现带 Esc 提示）。
        expect(buttons.find((b) => b.getAttribute("aria-label")?.startsWith("Stop"))).toBeDefined();
        const steerButton = buttons.find((b) => b.getAttribute("aria-label") === "Steer now");
        expect(steerButton).toBeDefined();
        expect(steerButton!.getAttribute("title")).toContain("Ctrl+Enter");

        await act(async () => {
            steerButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        await flushAsync();

        expect(steered).toHaveLength(1);
        expect(steered[0].message).toBe("change direction now");
        expect(textarea.value).toBe("");
    });

    it("antigravity 运行态不渲染 Steer 按钮（不支持 steer）", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                if (init?.method === "POST") {
                    return sseResponse([`{"type":"command_result","command":"stub"}`]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );
        const steered: ChatRequestBody[] = [];
        root = mountComposer(container!, "antigravity", () => {}, {
            streamStatus: "streaming",
            onSteer: (body) => steered.push(body),
        });
        await flushAsync();

        const textarea = container!.querySelector("textarea")!;
        await act(async () => {
            setNativeValue(textarea, "try steer");
        });
        await flushAsync();

        const buttons = [...document.querySelectorAll("button")];
        expect(buttons.find((b) => b.getAttribute("aria-label") === "Steer now")).toBeUndefined();
        expect(document.querySelector(".fa-bolt")).toBeNull();
        expect(steered).toHaveLength(0);
    });

    it("get_local_skills 返回的 skill 可在 / 面板中检索到（antigravity 也可用）", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                if (init?.method === "POST") {
                    return sseResponse([
                        `{"type":"command_result","command":"get_local_skills","data":{"commands":[{"name":"obsidian-vault","description":"Vault helpers","source":"skill"}]}}`,
                    ]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );
        root = mountComposer(container!, "antigravity", () => {});
        await flushAsync();

        const textarea = container!.querySelector("textarea")!;
        await act(async () => {
            setNativeValue(textarea, "/obsid");
        });
        await flushAsync();

        const text = container!.textContent ?? "";
        expect(text).toContain("obsidian-vault");
        expect(text).toContain("Skill");
    });

    // ── B5-A：>=80% 一键 /compact 提示条 + Esc 中止 ──

    it("pi：context >= 80% 时显示 /compact 提示条，点击发 compact 命令", async () => {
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

        root = mountComposer(container!, "pi", () => {}, { contextUsagePercent: 85 });
        await flushAsync();

        const hint = container!.querySelector('[data-testid="compact-hint"]');
        expect(hint).not.toBeNull();
        expect(hint!.textContent).toContain("85");

        const compactButton = container!.querySelector<HTMLButtonElement>('[data-testid="compact-hint-button"]');
        expect(compactButton).not.toBeNull();
        await act(async () => {
            compactButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        await flushAsync();

        const commandNames = calls
            .filter((c) => c.body != null)
            .map((c) => JSON.parse(c.body!).command?.name)
            .filter(Boolean);
        expect(commandNames).toContain("compact");
    });

    it("pi：context < 80% 时不显示 /compact 提示条", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                if (init?.method === "POST") {
                    return sseResponse([
                        `{"type":"command_result","command":"stub","data":{"commands":[],"models":[]}}`,
                    ]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );
        root = mountComposer(container!, "pi", () => {}, { contextUsagePercent: 42 });
        await flushAsync();
        expect(container!.querySelector('[data-testid="compact-hint"]')).toBeNull();
    });

    it("antigravity：即使 context >= 80% 也不显示 /compact 提示（不支持 slash commands）", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                if (init?.method === "POST") {
                    return sseResponse([`{"type":"command_result","command":"stub"}`]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );
        root = mountComposer(container!, "antigravity", () => {}, { contextUsagePercent: 95 });
        await flushAsync();
        expect(container!.querySelector('[data-testid="compact-hint"]')).toBeNull();
        expect(container!.querySelector('[data-testid="compact-hint-button"]')).toBeNull();
    });

    it("运行态无弹层时按 Esc 触发 onAbort；IME 组合期不触发", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                if (init?.method === "POST") {
                    return sseResponse([
                        `{"type":"command_result","command":"stub","data":{"commands":[],"models":[]}}`,
                    ]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );
        const aborted: number[] = [];
        root = mountComposer(container!, "pi", () => {}, {
            streamStatus: "streaming",
            onAbort: () => aborted.push(1),
        });
        await flushAsync();

        const textarea = container!.querySelector("textarea")!;
        // 无弹层 + 运行态：Esc 中止
        await act(async () => {
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        expect(aborted).toHaveLength(1);

        // IME 组合期（keyCode 229）：不中止
        await act(async () => {
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 229, bubbles: true }));
        });
        expect(aborted).toHaveLength(1);

        // 停止按钮 title 带 Esc 快捷键提示（i18n）
        const stopButton = [...document.querySelectorAll("button")].find((b) =>
            b.getAttribute("aria-label")?.startsWith("Stop")
        );
        expect(stopButton).toBeDefined();
        expect(stopButton!.getAttribute("title")).toContain("Esc");
    });

    // ── B5-B：编辑并重发 prefill（nonce 驱动的一次性填充）──

    it("prefill：填入文本并聚焦；同 nonce 不覆盖手动输入，新 nonce 重新填入", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(
                async (url: string, init?: RequestInit) =>
                    ({ ok: true, json: async () => antigravityDescriptorBody }) as unknown as Response
            )
        );
        const sent: ChatRequestBody[] = [];
        root = mountComposer(container!, "antigravity", (body) => sent.push(body), {
            prefill: { text: "first draft", nonce: 101 },
        });
        await flushAsync();

        const textarea = container!.querySelector("textarea")!;
        expect(textarea.value).toBe("first draft");
        // 填充后聚焦输入框（光标交由 pendingSelection 落到末尾）
        expect(document.activeElement).toBe(textarea);
        expect(textarea.selectionStart).toBe("first draft".length);

        // 同 nonce 重渲染（新对象引用）：不覆盖手动编辑
        await act(async () => {
            setNativeValue(textarea, "manual edit");
        });
        root.render(
            <ChatComposer
                source="antigravity"
                sessionId=""
                availableSources={new Set(["pi", "antigravity"])}
                streamStatus="idle"
                onSend={(body) => sent.push(body)}
                onQueue={() => {}}
                onAbort={() => {}}
                prefill={{ text: "first draft", nonce: 101 }}
            />
        );
        await flushAsync();
        expect(textarea.value).toBe("manual edit");

        // 新 nonce：重新填入新文本
        root.render(
            <ChatComposer
                source="antigravity"
                sessionId=""
                availableSources={new Set(["pi", "antigravity"])}
                streamStatus="idle"
                onSend={(body) => sent.push(body)}
                onQueue={() => {}}
                onAbort={() => {}}
                prefill={{ text: "second draft", nonce: 202 }}
            />
        );
        await flushAsync();
        expect(textarea.value).toBe("second draft");
        expect(document.activeElement).toBe(textarea);
    });

    it("prefill 为 null / 未传时零行为", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => ({ ok: true, json: async () => antigravityDescriptorBody }) as unknown as Response)
        );
        window.localStorage.setItem("aisessions.draft.new.antigravity", "saved draft");
        root = mountComposer(container!, "antigravity", () => {}, { prefill: null });
        await flushAsync();
        const textarea = container!.querySelector("textarea")!;
        // 不传 prefill 时草稿照常恢复，prefill 不干扰
        expect(textarea.value).toBe("saved draft");
    });

    it("运行态弹层打开时按 Esc 只关弹层，不触发 onAbort", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                if (init?.method === "POST") {
                    return sseResponse([
                        `{"type":"command_result","command":"stub","data":{"commands":[],"models":[]}}`,
                    ]);
                }
                return { ok: true, json: async () => antigravityDescriptorBody } as unknown as Response;
            })
        );
        const aborted: number[] = [];
        root = mountComposer(container!, "pi", () => {}, {
            streamStatus: "streaming",
            onAbort: () => aborted.push(1),
        });
        await flushAsync();

        const textarea = container!.querySelector("textarea")!;
        // 输入 / 打开命令面板：Esc 只关面板 + 清空输入
        await act(async () => {
            setNativeValue(textarea, "/mod");
        });
        await act(async () => {
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        expect(aborted).toHaveLength(0);
        expect(textarea.value).toBe("");
    });
});
