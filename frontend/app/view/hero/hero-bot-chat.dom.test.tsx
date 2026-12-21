// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { i18n, initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HeroBotChatPanel, type HeroBotClient, type HeroBotSessionInfo } from "./hero-bot-chat";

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
});
