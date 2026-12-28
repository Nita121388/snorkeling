// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { __clearHeroDraftStoreForTests } from "@/app/view/hero/hero-bot-chat";
import type { HeroHoverCompanionClient } from "@/app/workspace/hero-hover-companion";
import type { HeroRoster } from "@/app/workspace/hero-launch";
import { HeroLaunchFloatingWindow } from "@/app/workspace/hero-launch-window";
import { i18n, initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let anchor: HTMLButtonElement;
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
    __clearHeroDraftStoreForTests();
    window.localStorage.clear();
    container = document.createElement("div");
    anchor = document.createElement("button");
    document.body.appendChild(anchor);
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    anchor.remove();
    vi.useRealTimers();
});

function makeRoster(): HeroRoster {
    return {
        root: "E:/heroes",
        heroes: [
            {
                id: "steward",
                name: "Release Steward",
                emoji: "🌸",
                role: "Release gate keeper",
                provider: "antigravity",
                model: "gemini-3.1-pro",
            },
            {
                id: "coder",
                name: "Codex Craftsman",
                emoji: "🛠️",
                role: "Go engineer",
                provider: "codex",
                model: "gpt-5.2-codex",
            },
        ],
    };
}

describe("HeroLaunchFloatingWindow — Plan A direct chat companion", () => {
    it("opens panel-a immediately, stays unpinned on focus/draft/send, preserves draft on close/reopen, approves Hub ask and upgrades to TUI", async () => {
        const records: HubRecord[] = [
            {
                id: "hero-memory:steward:L12",
                title: "升级本机 Codex Hook 到 v25",
                type: "proposal",
                sourceId: "hero-memory",
                project: "steward",
                heroId: "steward",
                status: "pending",
                risk: "medium",
                sourceUri: "E:/heroes/steward/MEMORY/inbox.md#L12",
                rev: 3,
                body: "自动备份 ~/.codex/config.toml 后升级",
            },
        ];

        const botSendMock = vi.fn(
            async (req: HeroChatSendRequest): Promise<HeroChatState> => ({
                heroId: req.heroId,
                lastSessionId: "agy-sess-88",
                source: req.source || "antigravity",
                model: req.model || "gemini-3.1-pro",
                continued: "fresh",
                turns: [
                    { role: "user", text: req.message, timestamp: 1000 },
                    { role: "assistant", text: "已收到，正在检查发版状态", timestamp: 1100 },
                ],
            })
        );
        const botGetMock = vi.fn(
            async (heroId: string): Promise<HeroChatState> => ({
                heroId,
                lastSessionId: "agy-sess-88",
                source: "antigravity",
                turns: [],
            })
        );
        const applyMock = vi.fn(async (req: HubApplyRequest): Promise<HubApplyResult> => {
            const idx = records.findIndex((r) => r.id === req.recordId);
            if (idx >= 0) records.splice(idx, 1);
            return {
                recordId: req.recordId,
                sourceId: "hero-memory",
                actionKey: req.actionKey,
                dryRun: false,
                changed: true,
                status: "done",
                sourceUri: "E:/heroes/steward/MEMORY/inbox.md#L12",
            };
        });
        const resumeMock = vi.fn(async () => ({}));
        const onClose = vi.fn();
        const onLaunch = vi.fn();

        const companionClient: HeroHoverCompanionClient = {
            listRecords: vi.fn(async () => [...records]),
            applyAction: applyMock,
            resumeTui: resumeMock,
            bot: {
                get: botGetMock,
                send: botSendMock,
                reset: vi.fn(async (heroId: string) => ({ heroId, turns: [] })),
                abortRun: vi.fn(async () => ({})),
            },
        };

        await act(async () => {
            root.render(
                <HeroLaunchFloatingWindow
                    isOpen={true}
                    onClose={onClose}
                    referenceElement={anchor}
                    profileOptions={[
                        { name: "antigravity", label: "Antigravity", cmd: "agy", isDefault: true },
                        { name: "codex", label: "Codex", cmd: "codex", isDefault: false },
                    ]}
                    fetchRoster={async () => makeRoster()}
                    getMainWorkdir={() => "E:/code/snorkeling"}
                    onLaunch={onLaunch}
                    companionClient={companionClient}
                />
            );
            await flush();
        });

        // 1. Companion panel renders side-by-side immediately + pending badge shows on Hero row.
        const companion = document.body.querySelector('[data-testid="hero-hover-companion-panel"]');
        expect(companion).not.toBeNull();
        expect(document.body.querySelector('[data-testid="hero-row-pending-steward"]')?.textContent).toContain("⚡1");

        // 2. Focus textarea + type draft -> does NOT auto-pin (user decision A, INBOX L79).
        const textarea = companion!.querySelector("textarea") as HTMLTextAreaElement;
        expect(textarea).not.toBeNull();
        await act(async () => {
            textarea.focus();
            textarea.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
            const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
            setter?.call(textarea, "不用进详情页直接汇报状态");
            textarea.dispatchEvent(new Event("input", { bubbles: true }));
            await flush();
        });

        const pinBtn = document.body.querySelector('[data-testid="hero-hover-pin-btn"]') as HTMLButtonElement;
        expect(pinBtn?.getAttribute("aria-pressed")).toBe("false");

        const shell = document.body.querySelector('[data-testid="hero-launch-floating-shell"]') as HTMLElement;
        vi.useFakeTimers();
        act(() => {
            shell.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
            vi.advanceTimersByTime(1500);
        });
        expect(onClose).toHaveBeenCalledTimes(1);
        vi.useRealTimers();
        onClose.mockClear();

        // Manual pin lights the green thumbtack and blocks pointerleave close.
        await act(async () => {
            pinBtn.click();
            await flush();
        });
        expect(pinBtn.getAttribute("aria-pressed")).toBe("true");
        vi.useFakeTimers();
        act(() => {
            shell.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
            vi.advanceTimersByTime(1500);
        });
        expect(onClose).not.toHaveBeenCalled();
        vi.useRealTimers();

        // 3. Send message directly inside panel-a -> passes source override to HeroChatSendCommand.
        const sendBtn = Array.from(companion!.querySelectorAll("button")).find((b) =>
            (b.textContent ?? "").includes("发送")
        );
        expect(sendBtn).toBeDefined();
        await act(async () => {
            sendBtn!.click();
            await flush();
        });
        expect(botSendMock).toHaveBeenCalledWith(
            expect.objectContaining({
                heroId: "steward",
                message: "不用进详情页直接汇报状态",
                source: "antigravity",
            })
        );
        expect(companion!.textContent).toContain("已收到，正在检查发版状态");

        // 4. Switch to Approvals tab -> Approve proposal -> HubActCommand called & badge clears.
        const askTab = document.body.querySelector('[data-testid="hero-hover-tab-ask"]') as HTMLButtonElement;
        await act(async () => {
            askTab.click();
            await flush();
        });
        expect(companion!.textContent).toContain("升级本机 Codex Hook 到 v25");
        const approveBtn = Array.from(companion!.querySelectorAll("button")).find(
            (b) => b.textContent === "批准"
        ) as HTMLButtonElement;
        await act(async () => {
            approveBtn.click();
            await flush();
        });
        expect(applyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                recordId: "hero-memory:steward:L12",
                actionKey: "approve",
                confirm: true,
                expectedRev: 3,
            })
        );
        expect(document.body.querySelector('[data-testid="hero-row-pending-steward"]')).toBeNull();

        // System confirmation echoed back into Chat tab.
        const chatTab = document.body.querySelector('[data-testid="hero-hover-tab-chat"]') as HTMLButtonElement;
        await act(async () => {
            chatTab.click();
            await flush();
        });
        expect(companion!.textContent).toContain("升级本机 Codex Hook 到 v25");

        // 5. Upgrade to TUI invokes AgentResumeCommand with active bot session and closes popup.
        const upgradeBtn = document.body.querySelector('[data-testid="hero-hover-upgrade-tui"]') as HTMLButtonElement;
        await act(async () => {
            upgradeBtn.click();
            await flush();
        });
        expect(resumeMock).toHaveBeenCalledWith({
            identifier: "antigravity:agy-sess-88",
            cwd: "E:/heroes/steward",
        });
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

describe("HeroLaunchFloatingWindow — pin button & TUI resume failure UX", () => {
    function baseClient(
        botGet: (heroId: string) => Promise<HeroChatState>,
        resumeTui: (req: AgentResumeRequest) => Promise<unknown>
    ): HeroHoverCompanionClient {
        return {
            listRecords: vi.fn(async () => []),
            applyAction: vi.fn(
                async (req: HubApplyRequest): Promise<HubApplyResult> => ({
                    recordId: req.recordId,
                    sourceId: "hero-memory",
                    sourceUri: "",
                    actionKey: req.actionKey,
                    dryRun: false,
                    changed: true,
                    status: "done",
                })
            ),
            resumeTui,
            bot: {
                get: botGet,
                send: vi.fn(
                    async (req: HeroChatSendRequest): Promise<HeroChatState> =>
                        ({
                            heroId: req.heroId,
                            lastSessionId: "agy-sess-88",
                            source: req.source || "antigravity",
                            continued: "fresh",
                            turns: [],
                        }) as HeroChatState
                ),
                reset: vi.fn(
                    async (heroId: string): Promise<HeroChatState> => ({ heroId, turns: [] }) as HeroChatState
                ),
                abortRun: vi.fn(async () => ({})),
            },
        };
    }

    async function renderWindow(client: HeroHoverCompanionClient, onLaunch: () => void, onClose: () => void) {
        await act(async () => {
            root.render(
                <HeroLaunchFloatingWindow
                    isOpen={true}
                    onClose={onClose}
                    referenceElement={anchor}
                    profileOptions={[{ name: "antigravity", label: "Antigravity", cmd: "agy", isDefault: true }]}
                    fetchRoster={async () => makeRoster()}
                    getMainWorkdir={() => "E:/code/snorkeling"}
                    onLaunch={onLaunch}
                    companionClient={client}
                />
            );
            await flush();
        });
    }

    it("renders the pin button as an icon-only toggle with dual-state title", async () => {
        const onLaunch = vi.fn();
        const onClose = vi.fn();
        await renderWindow(
            baseClient(
                async (heroId) => ({ heroId, turns: [] }) as HeroChatState,
                vi.fn(async () => ({}))
            ),
            onLaunch,
            onClose
        );

        const pinBtn = document.body.querySelector('[data-testid="hero-hover-pin-btn"]') as HTMLButtonElement;
        expect(pinBtn).not.toBeNull();
        // Icon-only: no visible text, just the thumbtack glyph.
        expect(pinBtn.textContent?.trim()).toBe("");
        expect(pinBtn.querySelector("i.fa-thumbtack")).not.toBeNull();
        expect(pinBtn.getAttribute("aria-pressed")).toBe("false");
        expect(pinBtn.title).toBe(i18n.t("workspace:heroLaunch.companion.pinTitle"));

        await act(async () => {
            pinBtn.click();
            await flush();
        });
        expect(pinBtn.getAttribute("aria-pressed")).toBe("true");
        expect(pinBtn.title).toBe(i18n.t("workspace:heroLaunch.companion.unpinTitle"));

        await act(async () => {
            pinBtn.click();
            await flush();
        });
        expect(pinBtn.getAttribute("aria-pressed")).toBe("false");
        expect(pinBtn.title).toBe(i18n.t("workspace:heroLaunch.companion.pinTitle"));
    });

    it("disables the TUI upgrade button until a live bot session exists and never silently launches a new TUI", async () => {
        const resumeMock = vi.fn(async () => ({}));
        const onLaunch = vi.fn();
        const onClose = vi.fn();
        await renderWindow(
            baseClient(async (heroId) => ({ heroId, turns: [] }) as HeroChatState, resumeMock),
            onLaunch,
            onClose
        );

        const upgradeBtn = document.body.querySelector('[data-testid="hero-hover-upgrade-tui"]') as HTMLButtonElement;
        expect(upgradeBtn).not.toBeNull();
        expect(upgradeBtn.disabled).toBe(true);
        expect(upgradeBtn.title).toBe(i18n.t("workspace:heroLaunch.companion.upgradeTuiNoSessionTitle"));

        await act(async () => {
            upgradeBtn.click();
            await flush();
        });
        expect(resumeMock).not.toHaveBeenCalled();
        expect(onLaunch).not.toHaveBeenCalled();
        expect(document.body.querySelector('[data-testid="hero-hover-resume-error"]')).toBeNull();
    });

    it("shows explicit retry / launch-new choices when resumeTui fails instead of silently launching", async () => {
        const resumeMock = vi.fn(async () => {
            throw new Error("tui pipe broke");
        });
        const onLaunch = vi.fn();
        const onClose = vi.fn();
        await renderWindow(
            baseClient(
                async (heroId) =>
                    ({ heroId, lastSessionId: "agy-sess-88", source: "antigravity", turns: [] }) as HeroChatState,
                resumeMock
            ),
            onLaunch,
            onClose
        );

        const upgradeBtn = document.body.querySelector('[data-testid="hero-hover-upgrade-tui"]') as HTMLButtonElement;
        // Wait until the bot session lands and the button becomes enabled.
        for (let i = 0; i < 20 && upgradeBtn.disabled; i++) {
            await act(async () => {
                await new Promise((r) => setTimeout(r, 10));
            });
        }
        expect(upgradeBtn.disabled).toBe(false);

        await act(async () => {
            upgradeBtn.click();
            await flush();
        });
        expect(resumeMock).toHaveBeenCalledTimes(1);
        expect(onLaunch).not.toHaveBeenCalled();

        const errorBar = document.body.querySelector('[data-testid="hero-hover-resume-error"]');
        expect(errorBar).not.toBeNull();
        expect(errorBar!.textContent).toContain("tui pipe broke");

        // Retry: resumeTui is attempted again (still failing, still no auto-launch).
        const retryBtn = errorBar!.querySelector('[data-testid="hero-hover-resume-retry"]') as HTMLButtonElement;
        await act(async () => {
            retryBtn.click();
            await flush();
        });
        expect(resumeMock).toHaveBeenCalledTimes(2);
        expect(onLaunch).not.toHaveBeenCalled();

        // Only the explicit "Launch new TUI" button launches.
        const errorBarAfterRetry = document.body.querySelector('[data-testid="hero-hover-resume-error"]');
        expect(errorBarAfterRetry).not.toBeNull();
        const launchNewBtn = errorBarAfterRetry!.querySelector(
            '[data-testid="hero-hover-resume-launch-new"]'
        ) as HTMLButtonElement;
        await act(async () => {
            launchNewBtn.click();
            await flush();
        });
        expect(onLaunch).toHaveBeenCalledTimes(1);
        expect(resumeMock).toHaveBeenCalledTimes(2);
    });

    it("renders running hero tiles, row indicators, active TUI strip, resize handle, usage sort toggle, and Sessions tab (L56/L57/L58/L60/L62)", async () => {
        window.localStorage.setItem("hero.picker.usageCounts.v1", JSON.stringify({ coder: 3, steward: 1 }));
        const liveSessions = [
            {
                blockid: "blk-coder-1",
                tabid: "tab-coder-1",
                view: "term",
                provider: "codex",
                title: "Refactor auth",
                projectpath: "E:/heroes/coder",
                issue: { state: "working", freshness: "fresh" },
                chat: { state: "working", messagecount: 6 },
                card: { props: { hero: { value: "coder" } } },
            },
        ] as SessionLiveRecord[];
        const agentRuns = [
            {
                runId: "run-coder-bg",
                source: "codex",
                provider: "codex",
                heroId: "coder",
                title: "Nightly audit",
                state: "running",
                agentActive: true,
                turnCount: 4,
                createdAt: 1000,
                updatedAt: 2000,
            },
        ] as AgentRunSnapshot[];

        const client: HeroHoverCompanionClient = {
            listRecords: vi.fn(async () => []),
            applyAction: vi.fn(async () => ({}) as HubApplyResult),
            resumeTui: vi.fn(async () => ({})),
            listLiveSessions: vi.fn(async () => liveSessions),
            listAgentRuns: vi.fn(async () => agentRuns),
            bot: {
                get: vi.fn(async (heroId: string) => ({ heroId, turns: [] })),
                send: vi.fn(async (req: HeroChatSendRequest) => ({ heroId: req.heroId, turns: [] })),
                reset: vi.fn(async (heroId: string) => ({ heroId, turns: [] })),
                abortRun: vi.fn(async () => ({})),
            },
        };

        await act(async () => {
            root.render(
                <HeroLaunchFloatingWindow
                    isOpen={true}
                    onClose={vi.fn()}
                    referenceElement={anchor}
                    profileOptions={[{ name: "codex", label: "Codex", cmd: "codex", isDefault: true }]}
                    fetchRoster={async () => makeRoster()}
                    onLaunch={vi.fn()}
                    companionClient={client}
                />
            );
            await flush();
        });

        // Default unpinned (L57)
        const pinBtn = document.body.querySelector('[data-testid="hero-hover-pin-btn"]') as HTMLButtonElement;
        expect(pinBtn.getAttribute("aria-pressed")).toBe("false");

        // Usage sort puts coder first (3 > 1) (L56)
        const rows = Array.from(document.body.querySelectorAll('[data-testid^="hero-picker-row-"]'));
        expect(rows[0].getAttribute("data-testid")).toBe("hero-picker-row-coder");

        // Toggle usage sort off -> returns to roster order (steward first)
        const sortBtn = document.body.querySelector('[data-testid="hero-sort-toggle"]') as HTMLButtonElement;
        await act(async () => {
            sortBtn.click();
            await flush();
        });
        const rowsAfterToggle = Array.from(document.body.querySelectorAll('[data-testid^="hero-picker-row-"]'));
        expect(rowsAfterToggle[0].getAttribute("data-testid")).toBe("hero-picker-row-steward");

        // Running tiles & row running badge visible (L57/L58)
        const coderTile = document.body.querySelector('[data-testid="hero-running-tile-coder"]') as HTMLButtonElement;
        expect(coderTile).not.toBeNull();
        expect(document.body.querySelector('[data-testid="hero-row-running-coder"]')).not.toBeNull();

        // Click running tile -> selects coder & shows active TUI strip (L60)
        await act(async () => {
            coderTile.click();
            await flush();
        });
        expect(document.body.querySelector('[data-testid="hero-hover-active-tui-strip"]')).not.toBeNull();
        expect(document.body.querySelector('[data-testid="hero-hover-jump-block-blk-coder-1"]')).not.toBeNull();

        // Resize handle present (L57)
        expect(document.body.querySelector('[data-testid="hero-hover-resize-handle"]')).not.toBeNull();

        // Switch to Sessions tab -> shows live TUI card + headless run card (L62)
        const sessionsTab = document.body.querySelector('[data-testid="hero-hover-tab-sessions"]') as HTMLButtonElement;
        await act(async () => {
            sessionsTab.click();
            await flush();
        });
        expect(document.body.querySelector('[data-testid="hero-session-card-blk-coder-1"]')).not.toBeNull();
        expect(document.body.querySelector('[data-testid="hero-run-card-run-coder-bg"]')).not.toBeNull();
    });
});
