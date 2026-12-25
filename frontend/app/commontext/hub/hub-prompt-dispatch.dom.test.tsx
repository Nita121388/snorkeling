// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HubPromptDispatch } from "./hub-prompt-dispatch";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeAll(async () => {
    await initI18n("zh");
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

function rec(partial: Partial<HubRecord> & { id: string }): HubRecord {
    return {
        title: partial.id,
        type: "work_item",
        sourceId: "proj-loop",
        status: "doing",
        sourceUri: "loop/items/" + partial.id + ".md",
        rev: 1,
        ...partial,
    } as HubRecord;
}

const workItem = rec({
    id: "wi-101",
    title: "修复部署冻结判定",
    heroId: "nita",
    project: "snorkeling",
    engineering: {
        itemId: "N-2001",
        itemType: "bug",
        priority: "P0",
        severity: "S1",
        subsystem: "pkg/hub",
        runState: "blocked:g2",
        touch: ["pkg/hub/types.go"],
        trellisTask: ".trellis/tasks/N-2001",
        matchedSpecs: [".trellis/spec/backend/hub-contract.md"],
        proveEvidence: "vitest: 62 pass",
    },
});

function commontextRecord(partial: Partial<HubRecord> & { id: string; title: string; body: string }): HubRecord {
    return {
        type: "text",
        sourceId: "commontext",
        status: "active",
        sourceUri: "db_common_text/" + partial.id,
        rev: 3,
        ...partial,
    } as HubRecord;
}

const approvedG2 = commontextRecord({
    id: "ct-g2-approved",
    title: "G2 取件 SOP",
    body: "请按 {{item.title}}（{{item.id}}）的 G2 判据重跑：prove={{item.proveEvidence}}。",
    tags: ["#g2", "#loop"],
});

const pendingG2 = commontextRecord({
    id: "ct-g2-pending",
    title: "G2 红灯 SOP（agent 草稿）",
    body: "红灯：{{item.severity}} {{item.subsystem}} 未过，等 {{unknownVar}}。",
    tags: ["#g2"],
    pendingReview: true,
});

const approvedG7 = commontextRecord({
    id: "ct-g7-approved",
    title: "G7 验收 SOP",
    body: "G7 验收 {{item.title}}：project={{project}} specs={{trellis.specs}}",
    tags: ["#g7"],
});

const unrelatedNote = rec({ id: "wi-note", sourceId: "proj-snorkeling", type: "note" });

const records = [approvedG7, pendingG2, approvedG2, unrelatedNote];

const heroes: HeroOverviewEntry[] = [
    { hero: { id: "watcher", name: "Watcher", schemaVersion: 1, createdAt: "2026-01-01" }, storage: {} as any, pendingProposals: 0 },
    {
        hero: { id: "nita", name: "Nita", emoji: "🦸", schemaVersion: 1, createdAt: "2026-01-01" },
        storage: {} as any,
        pendingProposals: 0,
    },
];

function makeHarness() {
    const onDispatchToHero = vi.fn(async (_heroId: string, _message: string, _rec: HubRecord) => {});
    return { onDispatchToHero };
}

function renderDispatch(harness: ReturnType<typeof makeHarness>, props?: Partial<Parameters<typeof HubPromptDispatch>[0]>) {
    act(() => {
        root.render(
            <HubPromptDispatch
                rec={workItem}
                records={records}
                heroes={heroes}
                onDispatchToHero={harness.onDispatchToHero}
                {...props}
            />
        );
    });
}

const expectedApprovedRender =
    "请按 修复部署冻结判定（wi-101）的 G2 判据重跑：prove=vitest: 62 pass。";

describe("HubPromptDispatch", () => {
    it("recommends stage-matching CommonText templates and shows the live interpolated preview", () => {
        const h = makeHarness();
        renderDispatch(h);

        // sourceId === "commontext" only; stage (#g2 + #loop) first, approved before pending.
        const templateButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="prompt-template"]'));
        expect(templateButtons.map((b) => b.getAttribute("data-template-id"))).toEqual([
            "ct-g2-approved",
            "ct-g2-pending",
            "ct-g7-approved",
        ]);

        // default selection = first recommended (approved G2 card), interpolated against the work item.
        const preview = container.querySelector('[data-testid="prompt-preview"]');
        expect(preview?.textContent).toBe(expectedApprovedRender);
        expect(container.querySelector('[data-testid="prompt-missing"]')).toBeNull();
    });

    it("keeps an explicit pendingReview warning badge on agent cards (never auto-approving them)", () => {
        const h = makeHarness();
        renderDispatch(h);

        const pending = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="prompt-template"]')).find(
            (b) => b.getAttribute("data-template-id") === "ct-g2-pending"
        );
        expect(pending).toBeDefined();
        const badge = pending.querySelector('[data-testid="prompt-pending-badge"]');
        expect(badge).not.toBeNull();
        expect(badge.textContent).toContain("待审批");
        // the badge surfaces the human-approval invariant as a tooltip
        expect(badge.getAttribute("title")).toContain("批准");

        // approved cards do NOT carry the badge
        const approved = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="prompt-template"]')).find(
            (b) => b.getAttribute("data-template-id") === "ct-g2-approved"
        );
        expect(approved.querySelector('[data-testid="prompt-pending-badge"]')).toBeNull();
    });

    it("updates the preview when selecting another template and hints unresolved variables", async () => {
        const h = makeHarness();
        renderDispatch(h);

        const pending = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="prompt-template"]')).find(
            (b) => b.getAttribute("data-template-id") === "ct-g2-pending"
        );
        await act(async () => {
            pending.click();
            await flush();
        });

        const preview = container.querySelector('[data-testid="prompt-preview"]');
        // {{item.severity}} / {{item.subsystem}} interpolate; {{unknownVar}} stays verbatim
        expect(preview?.textContent).toBe("红灯：S1 pkg/hub 未过，等 {{unknownVar}}。");
        const missing = container.querySelector('[data-testid="prompt-missing"]');
        expect(missing?.textContent).toContain("unknownVar");
    });

    it("defaults the hero target to rec.heroId and dispatches the exact interpolated payload", async () => {
        const h = makeHarness();
        renderDispatch(h);

        const select = container.querySelector<HTMLSelectElement>('[data-testid="prompt-hero-select"]');
        expect(select?.value).toBe("nita");

        const dispatch = container.querySelector<HTMLButtonElement>('[data-testid="prompt-dispatch"]');
        expect(dispatch).not.toBeNull();
        await act(async () => {
            dispatch.click();
            await flush();
        });

        expect(h.onDispatchToHero).toHaveBeenCalledTimes(1);
        expect(h.onDispatchToHero).toHaveBeenCalledWith("nita", expectedApprovedRender, workItem);
        // success status is surfaced
        const status = container.querySelector('[data-testid="prompt-status"]');
        expect(status?.textContent).toContain("nita");
    });

    it("dispatches to the hero picked in the selector", async () => {
        const h = makeHarness();
        renderDispatch(h);

        const select = container.querySelector<HTMLSelectElement>('[data-testid="prompt-hero-select"]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
        act(() => {
            setter?.call(select, "watcher");
            select.dispatchEvent(new Event("change", { bubbles: true }));
        });

        const dispatch = container.querySelector<HTMLButtonElement>('[data-testid="prompt-dispatch"]');
        await act(async () => {
            dispatch.click();
            await flush();
        });

        expect(h.onDispatchToHero).toHaveBeenCalledWith("watcher", expectedApprovedRender, workItem);
    });

    it("surfaces dispatch failures without losing the payload", async () => {
        const h = makeHarness();
        const fail = vi.fn(async () => {
            throw new Error("rpc down");
        });
        act(() => {
            root.render(
                <HubPromptDispatch rec={workItem} records={records} heroes={heroes} onDispatchToHero={fail} />
            );
        });
        const dispatch = container.querySelector<HTMLButtonElement>('[data-testid="prompt-dispatch"]');
        await act(async () => {
            dispatch.click();
            await flush();
        });
        expect(fail).toHaveBeenCalledWith("nita", expectedApprovedRender, workItem);
        const status = container.querySelector('[data-testid="prompt-status"]');
        expect(status?.textContent).toContain("rpc down");
    });

    it("copies the exact interpolated payload to the clipboard", async () => {
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText },
            configurable: true,
        });
        const h = makeHarness();
        renderDispatch(h);

        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="prompt-copy"]').click();
            await flush();
        });
        expect(writeText).toHaveBeenCalledWith(expectedApprovedRender);
        const status = container.querySelector('[data-testid="prompt-status"]');
        expect(status?.textContent).toContain("复制");
    });

    it("renders the empty state when no CommonText templates exist", () => {
        const h = makeHarness();
        renderDispatch(h, { records: [workItem, unrelatedNote] });
        expect(container.querySelector('[data-testid="prompt-template"]')).toBeNull();
        expect(container.querySelector('[data-testid="prompt-preview"]')).toBeNull();
        expect(container.textContent).toContain("还没有常用文本模板");
    });

    it("falls back to the first hero when the record carries no heroId", async () => {
        const h = makeHarness();
        const noHero = { ...workItem, id: "wi-nohero", heroId: undefined } as HubRecord;
        act(() => {
            root.render(
                <HubPromptDispatch rec={noHero} records={records} heroes={heroes} onDispatchToHero={h.onDispatchToHero} />
            );
        });
        const select = container.querySelector<HTMLSelectElement>('[data-testid="prompt-hero-select"]');
        expect(select?.value).toBe("watcher");
    });
});
