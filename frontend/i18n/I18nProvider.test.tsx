// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// cold-tab-switch-perf Pack 2：I18nProvider 首帧契约测试。
//
// 锁定三件事：
// 1. 首次渲染直接输出 children（旧的 ready=false → return null → useEffect
//    setReady(true) 会造成整树二次启动，冷切首屏白等一轮，已移除）。
// 2. 首帧时 i18next 已同步初始化（静态语言包 + initAsync:false），
//    t() 立即可用，无空翻译帧。
// 3. 运行期 ui:locale 变化仍走 I18nModel.setActiveLocale（i18next + 主进程
//    原生菜单跟随），首次挂载不触发（initI18nSync 已应用，主进程启动时
//    本来就带着该 locale）。
//
// Run: npx vitest run frontend/i18n/I18nProvider.test.tsx

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "./config";
import { I18nProvider } from "./I18nProvider";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 可变测试状态：ui:locale 当前原子（模拟 fullConfig 就位后的真实缓存 settings atom）
const mockStore = vi.hoisted(() => ({
    localeAtom: null as any,
    setLocale: (_next: string) => {},
}));

// 隔离真实 global store：每个 key 返回稳定的缓存 atom（同真实 getSettingsKeyAtom），
// 避免每次 render 构造新 atom 实例触发 Jotai useAtomValue 无限重渲染。
vi.mock("@/app/store/global", async () => {
    const { atom, getDefaultStore } = await import("jotai");
    const store = getDefaultStore();
    mockStore.localeAtom = atom("en");
    mockStore.setLocale = (next: string) => {
        store.set(mockStore.localeAtom, next);
    };
    return {
        getSettingsKeyAtom: (_key: string) => mockStore.localeAtom,
    };
});

// 捕获运行期 locale 切换的出口（I18nModel 是真实单例，隔离其副作用）
const setActiveLocaleMock = vi.hoisted(() => vi.fn());
vi.mock("./i18nmodel", () => ({
    I18nModel: { getInstance: () => ({ setActiveLocale: setActiveLocaleMock }) },
}));

let container: HTMLElement;
let root: Root;

function renderProvider(children: React.ReactNode) {
    act(() => {
        root.render(<I18nProvider>{children}</I18nProvider>);
    });
}

beforeEach(() => {
    mockStore.setLocale("en");
    setActiveLocaleMock.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => {
        root.unmount();
    });
    container.remove();
});

describe("I18nProvider（cold-tab-switch-perf Pack 2：首帧即就绪）", () => {
    it("首次渲染直接输出 children，不再有 ready=false → null 的空渲染轮", () => {
        renderProvider(<span>hello-i18n</span>);
        // 不 flush 任何异步：首帧本身就必须有内容
        expect(container.textContent).toBe("hello-i18n");
    });

    it("首帧时 i18next 已同步初始化且应用了 resolved locale", () => {
        mockStore.setLocale("zh");
        renderProvider(<span>x</span>);
        expect(i18n.isInitialized).toBe(true);
        expect(i18n.language).toBe("zh");
    });

    it("首次挂载不触发 I18nModel.setActiveLocale（initI18nSync 已应用）", () => {
        renderProvider(<span>x</span>);
        expect(setActiveLocaleMock).not.toHaveBeenCalled();
    });

    it("运行期 ui:locale 变化 → 经 I18nModel.setActiveLocale 同步到 i18next 与主进程", async () => {
        renderProvider(<span>x</span>);
        act(() => {
            mockStore.setLocale("zh");
        });
        expect(setActiveLocaleMock).toHaveBeenCalledTimes(1);
        expect(setActiveLocaleMock).toHaveBeenCalledWith("zh");
    });

    it("locale 未变时重复渲染不重复触发 setActiveLocale", () => {
        renderProvider(<span>a</span>);
        renderProvider(<span>b</span>);
        renderProvider(<span>c</span>);
        expect(setActiveLocaleMock).not.toHaveBeenCalled();
    });
});
