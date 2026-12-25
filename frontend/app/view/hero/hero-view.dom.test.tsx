// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A4 roster block — DOM smoke tests (PRD 假设 1: 组件单测断言空态 / 行渲染).
//
// The view itself is a dumb renderer over the pure model, so the fake model here
// wires real jotai atoms (same derivation as HeroViewModel) without touching
// the RPC layer.

// @vitest-environment jsdom

import { RpcApi } from "@/app/store/wshclientapi";
import { i18n, initI18n } from "@/i18n/config";
import { Provider, atom, createStore } from "jotai";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HeroView, type HeroViewModel } from "./hero";
import { HeroCreateCommand, deriveRosterRows } from "./hero-model";

// HeroDetail's resume path needs a live TabRpcClient + a bot session. Stub the
// bot chat panel to report a live session immediately and force TabRpcClient
// non-null so AgentResumeCommand is reachable from jsdom.
vi.mock("@/app/store/wshrpcutil", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return { ...actual, TabRpcClient: {} };
});

vi.mock("@/app/view/hero/hero-bot-chat", async () => {
    const React = await import("react");
    return {
        HeroBotChatPanel: ({
            onSessionChange,
        }: {
            onSessionChange?: (info: { sessionId: string; source: string } | null) => void;
        }) => {
            React.useEffect(() => {
                onSessionChange?.({ sessionId: "sess-live-1", source: "pi" });
            }, [onSessionChange]);
            return React.createElement("div", { "data-testid": "fake-bot-chat" });
        },
    };
});

function makeEntry(overrides: Partial<HeroOverviewEntry> = {}): HeroOverviewEntry {
    return {
        hero: {
            schemaVersion: 1,
            id: "backup-guard",
            name: "备份卫",
            emoji: "🛡️",
            role: "管备份与归档",
            provider: "pi",
            model: "deepseek-v3",
            createdAt: "2026-11-01T00:00:00Z",
        },
        charter: "# 备份卫 — 职责书（CHARTER）\n\n## 职责\n\n- 管备份\n",
        storage: {
            id: "backup-guard",
            archiveBytes: 2048,
            archiveFiles: 3,
            historyBytes: 1024,
            historyFiles: 2,
            workBytes: 512,
            workFiles: 1,
            totalBytes: 3584,
            syncableBytes: 3072,
        },
        pendingProposals: 2,
        lastJournalLine: "- 2026-11-13 归档了一批备份",
        ...overrides,
    };
}

beforeAll(async () => {
    // Pattern I: 断言用 i18n 复算，不写死英文/中文文案。
    await initI18n("en");
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

async function flush() {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
}

function makeModel(overview: AISessionsHeroOverviewResponse) {
    const store = createStore();
    const overviewAtom = atom(overview);
    const selectedIdAtom = atom("");
    const rowsAtom = atom((get) => deriveRosterRows(get(overviewAtom)));
    const selectedRowAtom = atom((get) => {
        const rows = get(rowsAtom);
        return rows.find((row) => row.id === get(selectedIdAtom)) ?? rows[0] ?? null;
    });
    const model = {
        overviewAtom,
        loadingAtom: atom(false),
        errorAtom: atom(""),
        selectedIdAtom,
        rowsAtom,
        selectedRowAtom,
        env: { atoms: { fullConfigAtom: atom({}) } },
        select: (id: string) => store.set(selectedIdAtom, id),
        refresh: vi.fn(),
        launch: vi.fn(async () => "block-id"),
    } as unknown as HeroViewModel;
    return { model, store };
}

function render(model: HeroViewModel, store: ReturnType<typeof createStore>) {
    act(() => {
        root.render(
            <Provider store={store}>
                <HeroView blockId="block-1" model={model} />
            </Provider>
        );
    });
}

function rowButtons(): HTMLButtonElement[] {
    return Array.from(container.querySelectorAll("button")).filter((button) =>
        (button.textContent ?? "").includes("🛡️")
    ) as HTMLButtonElement[];
}

describe("HeroView", () => {
    it("shows the CLI create guidance when the roster is empty", () => {
        const { model, store } = makeModel({ root: "/home/me/.snorkeling/heroes", heroes: [] });
        render(model, store);
        expect(container.textContent).toContain(HeroCreateCommand);
        expect(container.textContent).toContain(i18n.t("hero:roster.total", { count: 0 }));
    });

    it("renders one list row per hero with role, provider/model, journal line and ⚡ count", () => {
        const { model, store } = makeModel({
            root: "/home/me/.snorkeling/heroes",
            heroes: [makeEntry()],
        });
        render(model, store);
        const rows = rowButtons();
        expect(rows).toHaveLength(1);
        const text = rows[0].textContent ?? "";
        expect(text).toContain("备份卫");
        expect(text).toContain("管备份与归档");
        expect(text).toContain("pi / deepseek-v3");
        expect(text).toContain("归档了一批备份");
        expect(text).toContain("⚡2");
        expect(container.textContent).toContain(i18n.t("hero:roster.total", { count: 1 }));
    });

    it("shows the CHARTER body and the copyable approval commands in the detail pane", () => {
        const { model, store } = makeModel({
            root: "/home/me/.snorkeling/heroes",
            heroes: [makeEntry()],
        });
        render(model, store);
        expect(container.textContent).toContain(i18n.t("hero:detail.charter"));
        expect(container.textContent).toContain("管备份");
        expect(container.textContent).toContain("wsh hero memory inbox backup-guard");
        expect(container.textContent).toContain("wsh hero memory approve backup-guard <stamp> --yes");
        expect(container.textContent).toContain(i18n.t("hero:detail.confirm"));
    });

    it("renders the charter body as real markdown elements (h1/ul) in the detail pane", () => {
        const { model, store } = makeModel({
            root: "/home/me/.snorkeling/heroes",
            heroes: [makeEntry()],
        });
        render(model, store);
        const md = container.querySelector('[data-testid="hero-charter-markdown"]');
        expect(md).not.toBeNull();
        expect(md!.querySelector("h1")).not.toBeNull();
        expect(md!.querySelector("h1")!.textContent).toContain("职责书");
        expect(md!.querySelector("ul")).not.toBeNull();
        expect(md!.querySelector("li")!.textContent).toContain("管备份");
    });

    it("strips leading YAML frontmatter from the charter before rendering", () => {
        const { model, store } = makeModel({
            root: "/home/me/.snorkeling/heroes",
            heroes: [
                makeEntry({
                    charter: "---\nid: charter-meta\n---\n# 守则\n\n- 第一条\n",
                }),
            ],
        });
        render(model, store);
        const md = container.querySelector('[data-testid="hero-charter-markdown"]');
        expect(md).not.toBeNull();
        expect(md!.querySelector("h1")!.textContent).toContain("守则");
        expect(md!.textContent).not.toContain("charter-meta");
    });

    it("switches the detail pane when another row is selected", () => {
        const { model, store } = makeModel({
            root: "/home/me/.snorkeling/heroes",
            heroes: [
                makeEntry(),
                makeEntry({
                    hero: {
                        schemaVersion: 1,
                        id: "night-watch",
                        name: "守夜人",
                        emoji: "🌙",
                        role: "盯夜间任务",
                        createdAt: "2026-11-02T00:00:00Z",
                    },
                    pendingProposals: 0,
                    charter: "# 守夜人 — 职责书\n",
                }),
            ],
        });
        render(model, store);
        const target = Array.from(container.querySelectorAll("button")).find((button) =>
            (button.textContent ?? "").includes("守夜人")
        ) as HTMLButtonElement;
        expect(target).toBeTruthy();
        act(() => {
            target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(container.textContent).toContain("night-watch");
        expect(container.textContent).toContain(i18n.t("hero:detail.noPendingProposals"));
    });

    it("surfaces a resume-to-TUI failure with explicit retry / new-TUI choices instead of auto-launching", async () => {
        const { model, store } = makeModel({
            root: "/home/me/.snorkeling/heroes",
            heroes: [makeEntry()],
        });
        const resumeMock = vi.spyOn(RpcApi, "AgentResumeCommand").mockRejectedValue(new Error("resume pipe broke"));
        render(model, store);

        // The fake bot panel reported a live session, so the resume button renders.
        const resumeBtn = Array.from(container.querySelectorAll("button")).find((button) =>
            (button.textContent ?? "").includes("🖥")
        ) as HTMLButtonElement;
        expect(resumeBtn).toBeTruthy();
        expect(resumeBtn.disabled).toBe(false);
        expect(model.launch).not.toHaveBeenCalled();

        await act(async () => {
            resumeBtn.click();
            await flush();
        });

        // Failure shows the error bar; it must NOT silently fall back to a fresh launch.
        const errorBar = container.querySelector('[data-testid="hero-detail-resume-error"]');
        expect(errorBar).not.toBeNull();
        expect(errorBar!.textContent).toContain("resume pipe broke");
        expect(model.launch).not.toHaveBeenCalled();

        // Retry re-attempts the resume (and fails again) without launching.
        const retryBtn = container.querySelector('[data-testid="hero-detail-resume-retry"]') as HTMLButtonElement;
        await act(async () => {
            retryBtn.click();
            await flush();
        });
        expect(resumeMock).toHaveBeenCalledTimes(2);
        expect(model.launch).not.toHaveBeenCalled();

        // Only the explicit "Launch new TUI" button launches.
        const newTuiBtn = container.querySelector('[data-testid="hero-detail-resume-launch-new"]') as HTMLButtonElement;
        await act(async () => {
            newTuiBtn.click();
            await flush();
        });
        expect(model.launch).toHaveBeenCalledTimes(1);
        expect(resumeMock).toHaveBeenCalledTimes(2);
    });
});
