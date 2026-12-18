// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// CommonText 人批闸门（INBOX #18）的 UI 契约锁（jsdom 组件级）。
//
// 锁定三条：
//   1. 外部 agent 经 `wsh data create` 落的待批准卡在列表里带明确「Pending review」标记，
//      正式卡没有；
//   2. 批准动作（approve）把它转成正式卡（pendingreview 清位、标记消失）；
//   3. 拒绝动作（reject）走墓碑删除，卡片从列表消失。
// 后端侧的同语义锁在 pkg/commontextstore/commontext_pending_review_test.go。

// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { Provider } from "jotai";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./commontext-page-icon", () => ({
    PageIconSlot: () => null,
}));

vi.mock("./commontext-send-button", () => ({
    CommontextSendButton: () => null,
}));

// 真实 approve/reject 走 saveCommonTextItems → RpcApi.SetConfigCommand。mock 写回
// fullConfigAtom（与真实后端行为同构），让批准后的列表重渲染可被断言。
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        SetConfigCommand: vi.fn(async (_client: unknown, req: any) => {
            const { globalStore } = await import("@/app/store/jotaiStore");
            const { atoms } = await import("@/app/store/global-atoms");
            const config: any = globalStore.get(atoms.fullConfigAtom) ?? {};
            globalStore.set(atoms.fullConfigAtom, { ...config, settings: req });
            return {};
        }),
    },
}));

vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

import { atoms, initGlobalAtoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import { CommonTextComposeModal } from "./commontext-compose-modal";
import { OpenCommonTextSearchEvent } from "./commontext-events";

if (typeof (globalThis as any).ResizeObserver === "undefined") {
    (globalThis as any).ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
    };
}
if (typeof window.matchMedia !== "function") {
    (window as any).matchMedia = (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
    });
}
if (typeof Element.prototype.scrollTo !== "function") {
    (Element.prototype as any).scrollTo = () => {};
}
if (typeof Element.prototype.scrollIntoView !== "function") {
    (Element.prototype as any).scrollIntoView = () => {};
}

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
    await initI18n("en");
});

const now = Date.now();
const seedItems = [
    {
        id: "ct-formal",
        title: "Formal human card",
        text: "Formal human card body",
        createdat: now - 86_400_000,
        updatedat: now - 3_600_000,
        lastusedat: now - 600_000,
        usagecount: 5,
        createdby: { kind: "human", name: "nita" },
        origin: { deviceid: "dev-1", devicename: "Workstation", platform: "win32" },
    },
    {
        id: "ct-pending",
        title: "Agent prefs card",
        text: "Agent prefs card body",
        createdat: now - 600_000,
        updatedat: now - 600_000,
        usagecount: 0,
        createdby: { kind: "agent", name: "prefs-auditor" },
        origin: { deviceid: "dev-1", devicename: "Workstation", platform: "win32" },
        // `wsh data create` 落的态
        pendingreview: true,
    },
];

let container: HTMLDivElement;
let modalHost: HTMLDivElement;
let root: Root;

beforeEach(() => {
    initGlobalAtoms({
        windowId: "w-test",
        clientId: "c-test",
        platform: "win32",
        environment: "renderer",
    } as any);
    modalHost = document.createElement("div");
    modalHost.id = "main";
    document.body.appendChild(modalHost);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    globalStore.set(atoms.fullConfigAtom, {
        settings: { "commontext:items": seedItems },
    } as any);
});

afterEach(async () => {
    if (root != null) {
        await act(async () => root.unmount());
    }
    container.remove();
    modalHost.remove();
    document.body.innerHTML = "";
    globalStore.set(atoms.fullConfigAtom, null as any);
    localStorage.clear();
});

async function openModal(): Promise<void> {
    await act(async () => {
        root.render(
            <Provider store={globalStore}>
                <CommonTextComposeModal />
            </Provider>
        );
    });
    await act(async () => {
        window.dispatchEvent(new CustomEvent(OpenCommonTextSearchEvent, { detail: {} }));
    });
}

async function click(el: Element | null): Promise<void> {
    expect(el).not.toBeNull();
    await act(async () => {
        el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
}

function pendingBadges(): NodeListOf<Element> {
    return document.querySelectorAll("[data-commontext-pending-badge]");
}

describe("CommonTextComposeModal — agent pending-review gate", () => {
    it("marks agent-created pending cards and only those", async () => {
        await openModal();

        const badges = pendingBadges();
        expect(badges.length).toBe(1);
        expect(badges[0].textContent).toContain("Pending review");

        // 正式卡行上没有任何批准动作，待批准行上批准/拒绝都在
        const approveButtons = document.querySelectorAll("[data-commontext-approve]");
        const rejectButtons = document.querySelectorAll("[data-commontext-reject]");
        expect(approveButtons.length).toBe(1);
        expect(rejectButtons.length).toBe(1);
    });

    it("approve flips the card to a formal card", async () => {
        await openModal();
        expect(pendingBadges().length).toBe(1);

        await click(document.querySelector("[data-commontext-approve]"));

        // 标记与动作都消失：它现在是一张正常卡
        expect(pendingBadges().length).toBe(0);
        expect(document.querySelectorAll("[data-commontext-approve]").length).toBe(0);

        // 数据侧：pendingreview 被清位，条目仍在（不是删除）
        const config: any = globalStore.get(atoms.fullConfigAtom);
        const items: any[] = config.settings["commontext:items"];
        const approved = items.find((item) => item.id === "ct-pending");
        expect(approved).toBeTruthy();
        expect((approved as any).pendingreview).toBeFalsy();
        expect((approved as any).deletedat).toBeFalsy();
    });

    it("reject tombstones the pending card and removes it from the list", async () => {
        await openModal();
        expect(pendingBadges().length).toBe(1);

        await click(document.querySelector("[data-commontext-reject]"));

        expect(pendingBadges().length).toBe(0);
        const config: any = globalStore.get(atoms.fullConfigAtom);
        const items: any[] = config.settings["commontext:items"];
        const rejected = items.find((item) => item.id === "ct-pending");
        expect(rejected).toBeTruthy();
        expect(((rejected as any).deletedat ?? 0) > 0).toBe(true);
        // 正式卡不受牵连
        const formal = items.find((item) => item.id === "ct-formal");
        expect(formal).toBeTruthy();
        expect((formal as any).deletedat).toBeFalsy();
    });
});
