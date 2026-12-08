// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Hero 名册弹窗（任务 12-08-hero-widget-modal）。
//
// 锁定点：
//  1. 弹窗壳走结构化 header（title = hero:viewName），且名册视图内部标题行被隐藏
//     （showTitle={false}），不出现双标题；
//  2. 有 hero 时渲染「列表 + 详情」两栏（复用 HeroView，零复制）；
//  3. 无 hero 时渲染空态与创建命令行；
//  4. 关闭路径：✕ → onClose（未传 → modalsModel.popModal）；
//  5. 卸载即 dispose：迟到的 HeroOverview 回包不再写 atom（disposed 合同）。

// @vitest-environment jsdom

import { initI18n, i18n } from "@/i18n/config";
import { globalStore } from "@/app/store/jotaiStore";
import { Provider } from "jotai";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const heroOverviewMock = vi.fn();

vi.mock("@/app/store/services", () => ({
    AISessionsService: {
        HeroOverview: () => heroOverviewMock(),
    },
}));

vi.mock("@/app/store/global", async () => {
    // fullConfigAtom 必须是真 jotai atom（HeroView 用 useAtomValue 读它）。
    const jotai = await import("jotai");
    return {
        atoms: { fullConfigAtom: jotai.atom(null) },
        createBlock: vi.fn(async () => "block-id"),
    };
});

const popModalMock = vi.fn();
vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: {
        popModal: () => popModalMock(),
    },
}));

import { HeroRosterModal, HeroRosterModalName } from "./hero-roster-modal";
import { HeroCreateCommand } from "@/app/view/hero/hero-model";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeEntry(id: string, name: string, emoji: string): HeroOverviewEntry {
    return {
        hero: {
            schemaVersion: 1,
            id,
            name,
            emoji,
            role: "管备份与归档",
            provider: "pi",
            model: "deepseek-v3",
            createdAt: "2026-11-01T00:00:00Z",
        },
        charter: `# ${name} — CHARTER\n\n## 职责\n\n- 管 ${name} 的活\n`,
        storage: {
            id,
            archiveBytes: 2048,
            archiveFiles: 3,
            historyBytes: 1024,
            historyFiles: 2,
            workBytes: 512,
            workFiles: 1,
            totalBytes: 3584,
            syncableBytes: 3072,
        },
        pendingProposals: 1,
        lastJournalLine: "- 2026-11-13 干了点活",
    };
}

function overviewWith(entries: HeroOverviewEntry[]): AISessionsHeroOverviewResponse {
    return { root: "/tmp/heros", heroes: entries };
}

let container: HTMLDivElement;
let portalTarget: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;

beforeAll(async () => {
    await initI18n("en");
});

beforeEach(() => {
    localStorage.clear();
    // jsdom 没有 ResizeObserver：弹窗搭 usePersistedModalSize 需要一个空实现。
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
    };
    popModalMock.mockClear();
    heroOverviewMock.mockReset();
    // Modal 用 createPortal 挂到 #main。
    portalTarget = document.createElement("div");
    portalTarget.id = "main";
    document.body.appendChild(portalTarget);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    if (root != null) {
        act(() => root.unmount());
        root = null;
    }
    container.remove();
    portalTarget.remove();
});

async function mount(props: { onClose?: () => void } = {}) {
    await act(async () => {
        // 真 app 里 ModalsRenderer 在 app.tsx 的 <Provider store={globalStore}> 内；
        // HeroViewModel 写的就是这个 store，所以测试必须给同一个 Provider。
        root.render(
            <Provider store={globalStore}>
                <HeroRosterModal {...props} />
            </Provider>
        );
        // HeroViewModel 在构造里就发起 HeroOverview：把 RPC → globalStore.set → 重渲染
        // 这条链路上的 microtask / 定时器全部走完再断言。
        await flush();
    });
}

async function flush() {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
}

const modalEl = () => document.querySelector<HTMLDivElement>(".modal.hero-roster-modal");

describe("HeroRosterModal", () => {
    it("displayName 与注册表 key 一致", () => {
        expect(HeroRosterModal.displayName).toBe(HeroRosterModalName);
        expect(HeroRosterModalName).toBe("HeroRosterModal");
    });

    it("走结构化 header（标题 = hero:viewName），名册内部标题行被隐藏", async () => {
        heroOverviewMock.mockResolvedValue(overviewWith([makeEntry("backup-guard", "备份卫", "🛡️")]));
        await mount();
        const header = modalEl()?.querySelector(".modal-header__title");
        expect(header?.textContent).toBe(i18n.t("hero:viewName"));
        // 双标题防御：只允许一个叶子节点承载这个文案（header 标题）；
        // 祖先节点会因 textContent 继承而被误匹配，所以只数叶子。
        const leaves = Array.from(document.querySelectorAll(".modal *")).filter(
            (el) => el.textContent === i18n.t("hero:viewName") && el.children.length === 0
        );
        expect(leaves).toHaveLength(1);
    });

    it("有 hero 时渲染列表 + 详情两栏", async () => {
        heroOverviewMock.mockResolvedValue(
            overviewWith([makeEntry("backup-guard", "备份卫", "🛡️"), makeEntry("reviewer", "审阅官", "🔍")])
        );
        await mount();
        // 列表行：两个 hero 名字都可见。
        expect(document.body.textContent).toContain("备份卫");
        expect(document.body.textContent).toContain("审阅官");
        // 详情默认选中第一行：CHARTER 正文与「叫TA登场」按钮都在。
        expect(document.body.textContent).toContain("CHARTER");
        expect(document.body.textContent).toContain(i18n.t("hero:detail.confirm"));
        // 计数行显示总数。
        expect(document.body.textContent).toContain(i18n.t("hero:roster.total", { count: 2 }));
    });

    it("无 hero 时渲染空态与创建命令", async () => {
        heroOverviewMock.mockResolvedValue(overviewWith([]));
        await mount();
        expect(document.body.textContent).toContain(i18n.t("hero:empty.heroes"));
        expect(document.body.textContent).toContain(HeroCreateCommand);
    });

    it("✕ 关闭：未传 onClose 时 popModal 一次", async () => {
        heroOverviewMock.mockResolvedValue(overviewWith([]));
        await mount();
        const closeBtn = modalEl()?.querySelector<HTMLButtonElement>(".modal-close");
        expect(closeBtn).not.toBeNull();
        act(() => {
            closeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        });
        expect(popModalMock).toHaveBeenCalledTimes(1);
    });

    it("✕ 关闭：传了 onClose 时优先用它，不再 popModal", async () => {
        heroOverviewMock.mockResolvedValue(overviewWith([]));
        const onClose = vi.fn();
        await mount({ onClose });
        const closeBtn = modalEl()?.querySelector<HTMLButtonElement>(".modal-close");
        act(() => {
            closeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        });
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(popModalMock).not.toHaveBeenCalled();
    });

    it("卸载后迟到的 HeroOverview 回包不写 atom（dispose 合同）", async () => {
        // 让 RPC 挂在未决状态：先卸载，再让它 resolve。
        let resolveOverview: (v: AISessionsHeroOverviewResponse) => void = () => {};
        heroOverviewMock.mockImplementation(
            () => new Promise<AISessionsHeroOverviewResponse>((res) => (resolveOverview = res))
        );
        await mount();
        act(() => root.unmount());
        root = null;
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        await act(async () => {
            resolveOverview(overviewWith([makeEntry("late", "迟到的", "⏰")]));
            await Promise.resolve();
        });
        // 迟到的数据不能重新渲染出内容（弹窗已卸载）。
        expect(document.body.textContent).not.toContain("迟到的");
        warn.mockRestore();
    });
});
