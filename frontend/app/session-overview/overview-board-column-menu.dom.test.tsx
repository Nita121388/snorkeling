// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 看板 Tab 列头右键菜单 DOM 契约（task 11-28-overview-board-tab-column-menu）。
// 锁定：R1 只有 group=tab 的列头挂右键；R2 复用 buildTabContextMenu（含「收起到更多」）；
//       R3 visibility 由 helper 折算（本文件只验证接线，口径单测见 overview-board-tab-menu.test.ts）。

// @vitest-environment jsdom

import { globalStore } from "@/app/store/jotaiStore";
import { WaveEnvContext } from "@/app/waveenv/waveenv";
import { makeMockWaveEnv } from "@/preview/mock/mockwaveenv";
import { i18n, initI18n } from "@/i18n/config";
import { atom, Provider } from "jotai";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { OverviewBoard } from "./overview-board";
import type { OverviewBoardCard, OverviewBoardGroup } from "./overview-board-model";
import type { ContextMenuItem } from "@/util/util";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// handler 里 getTabsWithUnreadDotsAtom 走全局 WOS（需后端），测试里替成空集；
// 未读点置灰口径由 overview-board-tab-menu.test.ts 单测覆盖。
vi.mock("@/app/agent-status/agent-status-tab-aggregate", async () => {
    const { atom } = await import("jotai");
    return { getTabsWithUnreadDotsAtom: () => atom(new Set<string>()) };
});

// 真源 buildTabContextMenu 的菜单内容由 tabcontextmenu.test.ts 锁定；
// 这里 mock 它只验证「接线 + visibility 折算」，避免 DOM 层重复搭全局 WOS meta 骨架。
const menuSpy = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock("@/app/tab/tabcontextmenu", async () => {
    const { i18n } = await import("@/i18n/config");
    return {
        buildTabContextMenu: (tabId: string, renameRef: any, onClose: any, env: any, visibility: any) => {
            menuSpy.calls.push({ tabId, renameRef, onClose, env, visibility });
            return [
                { label: i18n.t("tab:contextMenu.renameTab"), enabled: visibility?.renameAvailable !== false },
                {
                    label: i18n.t("tab:contextMenu.collapseToMore"),
                    enabled: !(visibility?.active && !visibility?.switchTargetTabId) && !visibility?.hasUnreadDot,
                },
            ];
        },
    };
});

beforeAll(async () => {
    await initI18n("en");
});

const NowMs = 1_700_000_000_000;

function makeCard(overrides: Partial<OverviewBoardCard> = {}): OverviewBoardCard {
    return {
        blockId: "block-1",
        tabId: "tab-1",
        sessionId: "session-1",
        tabName: "Tab One",
        isAgentLike: true,
        title: "agent",
        avatar: { kind: "emoji", emoji: "🤖" },
        providerLabel: "pi",
        projectName: "",
        tags: [],
        kindLabel: "",
        preview: "",
        note: "",
        updatedAt: 0,
        propRows: { visible: [], hiddenCount: 0 },
        recentMessages: [],
        messagesOverflow: 0,
        ...overrides,
    };
}

const mounted: { container: HTMLDivElement; root: Root }[] = [];
afterEach(() => {
    menuSpy.calls.length = 0;
    for (const { container, root } of mounted.splice(0)) {
        act(() => root.unmount());
        container.remove();
    }
});

function renderBoard(group: OverviewBoardGroup, showContextMenu: ReturnType<typeof vi.fn>) {
    const env = makeMockWaveEnv({
        tabId: "tab-1",
        atoms: {
            staticTabId: atom("tab-1"),
            workspace: atom({ oid: "ws-1", tabids: ["tab-1", "tab-2"] }),
        } as Partial<GlobalAtomsType>,
        showContextMenu,
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ container, root });
    act(() => {
        root.render(
            <Provider store={globalStore}>
                <WaveEnvContext.Provider value={env}>
                    <OverviewBoard
                        cards={[
                            makeCard({ blockId: "b1", tabId: "tab-1", tabName: "Tab One" }),
                            makeCard({ blockId: "b2", tabId: "tab-2", tabName: "Tab Two" }),
                        ]}
                        presentedStatuses={{}}
                        group={group}
                        now={NowMs}
                        onOpenCard={vi.fn()}
                    />
                </WaveEnvContext.Provider>
            </Provider>
        );
    });
    return container;
}

function menuLabels(menu: ContextMenuItem[]): string[] {
    const out: string[] = [];
    const walk = (items: ContextMenuItem[]) => {
        for (const item of items) {
            if ("label" in item && typeof item.label === "string" && item.label !== "") out.push(item.label);
            if (item.type === "submenu" && item.submenu) walk(item.submenu);
        }
    };
    walk(menu);
    return out;
}

describe("OverviewBoard Tab 列头右键菜单", () => {
    it("group=tab：右键列头弹出含「收起到更多」的菜单（与 Tab 栏同一真源）", () => {
        const showContextMenu = vi.fn();
        const container = renderBoard("tab", showContextMenu);
        const head = container.querySelector<HTMLElement>('[data-board-tab-column-menu="tab-2"]');
        expect(head).not.toBeNull();
        act(() => {
            head!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        });
        expect(showContextMenu).toHaveBeenCalledTimes(1);
        const menu = showContextMenu.mock.calls[0][0] as ContextMenuItem[];
        expect(menuLabels(menu)).toContain(i18n.t("tab:contextMenu.collapseToMore"));
        // 接线口径：tabId 来自列 key 解析；激活列带切走目标；renameAvailable 透出。
        expect(menuSpy.calls[0].tabId).toBe("tab-2");
        expect(menuSpy.calls[0].visibility.active).toBe(false);
    });

    it("status 分组：列头不挂右键菜单", () => {
        const showContextMenu = vi.fn();
        const container = renderBoard("status", showContextMenu);
        expect(container.querySelector("[data-board-tab-column-menu]")).toBeNull();
        const head = container.querySelector<HTMLElement>(".session-overview-board-column-head");
        expect(head).not.toBeNull();
        act(() => {
            head!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        });
        expect(showContextMenu).not.toHaveBeenCalled();
    });

    it("provider / project / tags 分组：同样不挂右键菜单", () => {
        for (const group of ["provider", "project", "tags"] as const) {
            const showContextMenu = vi.fn();
            const container = renderBoard(group, showContextMenu);
            expect(container.querySelector("[data-board-tab-column-menu]")).toBeNull();
            showContextMenu.mockClear();
        }
    });

    it("激活列：visibility.active=true 且带切走目标（口径透出给真源菜单）", () => {
        const showContextMenu = vi.fn();
        const container = renderBoard("tab", showContextMenu);
        // tab-1 是激活列：点右键
        const activeHead = container.querySelector<HTMLElement>('[data-board-tab-column-menu="tab-1"]');
        act(() => {
            activeHead!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        });
        expect(menuSpy.calls[0].tabId).toBe("tab-1");
        expect(menuSpy.calls[0].visibility.active).toBe(true);
        expect(showContextMenu).toHaveBeenCalledTimes(1);
    });
});
