// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { i18n, initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HeroBotChatPanel, type HeroBotClient, type HeroBotSessionInfo } from "./hero-bot-chat";

// WaveStreamdown 依赖 app theme store，jsdom 下未初始化会抛 undefined（同
// session-message.dom.test 先例）；用纯文本替身，流式 markdown 行为由其自身链路覆盖。
vi.mock("@/app/element/streamdown", () => ({
    WaveStreamdown: ({ text }: { text: string }) => <span data-testid="hero-bot-live-stream">{text}</span>,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

async function flush() {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
}

beforeAll(async () => {
    await initI18n("zh");
});

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("HeroBotChatPanel", () => {
    it("loads turns, propagates session info, sends, aborts and resets cleanly", async () => {
        const getMock = vi.fn(async () => ({
            heroId: "nita",
            lastSessionId: "sess-1234",
            source: "pi",
            continued: "resumed-session",
            turns: [
                { role: "user", text: "status?", timestamp: 100 },
                { role: "assistant", text: "all green", timestamp: 200 },
            ],
        }));
        const sendMock = vi.fn(async (req: HeroChatSendRequest) => ({
            heroId: "nita",
            lastSessionId: "sess-1234",
            source: "pi",
            continued: "warm-run",
            activeRun: {
                runId: "run-99",
                source: "pi",
                sessionId: "sess-1234",
                heroId: "nita",
                state: "streaming",
                phase: "tool",
                toolName: "read_file",
                lastAssistantText: "checking files...",
            } as AgentRunSnapshot,
            turns: [
                { role: "user", text: "status?", timestamp: 100 },
                { role: "assistant", text: "all green", timestamp: 200 },
                { role: "user", text: req.message, timestamp: 300 },
            ],
        }));
        const abortMock = vi.fn(async () => ({}));
        const resetMock = vi.fn(async () => ({
            heroId: "nita",
            continued: "reset",
            turns: [],
        }));
        const client: HeroBotClient = {
            get: getMock,
            send: sendMock,
            abortRun: abortMock,
            reset: resetMock,
        };
        const onSessionChange = vi.fn<(info: HeroBotSessionInfo | null) => void>();

        await act(async () => {
            root.render(
                <HeroBotChatPanel
                    heroId="nita"
                    heroName="Nita"
                    heroEmoji="🌸"
                    client={client}
                    onSessionChange={onSessionChange}
                />
            );
            await flush();
        });

        expect(getMock).toHaveBeenCalledWith("nita");
        expect(container.textContent).toContain("status?");
        expect(container.textContent).toContain("all green");
        const strip = container.querySelector('[data-testid="hero-bot-session-strip"]');
        expect(strip).not.toBeNull();
        expect(strip!.textContent).toContain("#sess-123");
        expect(onSessionChange).toHaveBeenCalledWith({
            sessionId: "sess-1234",
            source: "pi",
            runId: undefined,
        });

        // Type into textarea and click send.
        const textarea = container.querySelector("textarea");
        expect(textarea).not.toBeNull();
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
            setter?.call(textarea, "inspect gate");
            textarea.dispatchEvent(new Event("input", { bubbles: true }));
        });
        const sendBtn = Array.from(container.querySelectorAll("button")).find(
            (b) => b.textContent === i18n.t("hero:bot.send")
        );
        expect(sendBtn).toBeDefined();
        await act(async () => {
            sendBtn.click();
            await flush();
        });

        expect(sendMock).toHaveBeenCalledWith({ heroId: "nita", message: "inspect gate" });
        expect(container.textContent).toContain("checking files...");
        expect(container.textContent).toContain(i18n.t("hero:bot.statusWarm"));

        // Abort button appears while streaming.
        const stopBtn = Array.from(container.querySelectorAll("button")).find(
            (b) => b.textContent === i18n.t("hero:bot.stop")
        );
        expect(stopBtn).toBeDefined();
        await act(async () => {
            stopBtn.click();
            await flush();
        });
        expect(abortMock).toHaveBeenCalledWith("run-99");

        // Reset clears thread cleanly.
        const resetBtn = Array.from(container.querySelectorAll("button")).find(
            (b) => b.textContent === i18n.t("hero:bot.reset")
        );
        expect(resetBtn).toBeDefined();
        await act(async () => {
            resetBtn.click();
            await flush();
        });
        expect(resetMock).toHaveBeenCalledWith("nita");
        expect(container.textContent).toContain(i18n.t("hero:bot.empty"));
    });

    it("renders assistant turns as markdown but keeps user turns as raw text", async () => {
        const assistantText = "# Status\n\n- ok\n\n```ts\nconst ok = true;\n```";
        const userText = "# raw user text";
        const client: HeroBotClient = {
            get: vi.fn(async () => ({
                heroId: "nita",
                turns: [
                    { role: "user", text: userText, timestamp: 100 },
                    { role: "assistant", text: assistantText, timestamp: 200 },
                ],
            })),
            send: vi.fn(),
            abortRun: vi.fn(),
            reset: vi.fn(),
        };

        await act(async () => {
            root.render(<HeroBotChatPanel heroId="nita" heroName="Nita" client={client} />);
            await flush();
        });

        // assistant 气泡：真实 markdown 标签（h1 / ul / code）
        const md = container.querySelector('[data-testid="hero-bot-turn-markdown"]');
        expect(md).not.toBeNull();
        expect(md!.querySelector("h1")?.textContent).toBe("Status");
        expect(md!.querySelector("ul li")).not.toBeNull();
        expect(md!.querySelector("code")?.textContent).toContain("const ok = true;");

        // user 气泡：按原文显示，不产生 markdown 元素
        expect(container.textContent).toContain(userText);
        const userBubble = Array.from(container.querySelectorAll("div")).find(
            (d) => d.textContent === userText && d.children.length === 0
        );
        expect(userBubble).toBeDefined();
    });
});
