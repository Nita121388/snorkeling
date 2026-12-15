// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

// 契约：test/vitest-setup.ts 必须给 jsdom 装一个最小 window.api 桩（initGlobalAtoms 触碰的 7 个方法），
// 让调 initGlobalAtoms 的 DOM 测试不再每用例刷 3 行「failed to initialize ...」stderr。
// 背景：jsdom 没有 preload 注入的 window.api → getApi() 返回 undefined → 三个 atom 各抛 TypeError
// 被 try/catch 兜底成 console.log —— 单跑 commontext 套件实测 93 行噪音（见 prd.md）。
import { describe, expect, it } from "vitest";

const REQUIRED_METHODS = [
    "onFullScreenChange",
    "getZoomFactor",
    "onZoomFactorChange",
    "getUpdaterStatus",
    "onUpdaterStatusChange",
    "getUpdaterManualProgress",
    "onUpdaterManualProgress",
] as const;

describe("vitest 全局 setup：window.api 最小桩", () => {
    it("setup 已安装 window.api（本文件本身不装，只能来自 test/vitest-setup.ts）", () => {
        expect((window as any).api, "test/vitest-setup.ts 应在 window.api 缺失时装最小桩").toBeDefined();
    });

    it("桩提供 initGlobalAtoms 触碰的全部 7 个方法", () => {
        const api = (window as any).api;
        for (const method of REQUIRED_METHODS) {
            expect(typeof api[method], `window.api.${method} 应为函数`).toBe("function");
        }
    });

    it("getter 返回值与 global-atoms 的 atom 默认一致（不改变任何断言可见初值）", () => {
        const api = (window as any).api;
        expect(api.getZoomFactor()).toBe(1.0);
        expect(api.getUpdaterStatus()).toBe("up-to-date");
        expect(api.getUpdaterManualProgress()).toBe(null);
    });

    it("订阅方法可安全调用且不抛（no-op）", () => {
        const api = (window as any).api;
        expect(() => api.onFullScreenChange(() => {})).not.toThrow();
        expect(() => api.onZoomFactorChange(() => {})).not.toThrow();
        expect(() => api.onUpdaterStatusChange(() => {})).not.toThrow();
        expect(() => api.onUpdaterManualProgress(() => {})).not.toThrow();
    });

    it("桩保持最小：不提供 7 个方法以外的成员（不掩盖真实失败）", () => {
        const api = (window as any).api;
        const keys = Object.keys(api).sort();
        expect(keys).toEqual([...REQUIRED_METHODS].sort());
    });

    it("initGlobalAtoms 走桩后不再产出「failed to initialize」console 噪音", async () => {
        // matchMedia / ResizeObserver 是独立的 per-file polyfill（app 既有约定，如
        // commontext-compose-modal.dom.test.tsx 自己装）——本契约只锁 window.api 桩本身，
        // 所以这里按同样方式补齐，再断言 initGlobalAtoms 零兜底日志。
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
        const logs: unknown[][] = [];
        const original = console.log;
        console.log = (...args: unknown[]) => logs.push(args);
        try {
            const { initGlobalAtoms } = await import("../frontend/app/store/global-atoms");
            // 模拟 DOM 测试的惯用法（commontext-compose-modal.dom.test.tsx beforeEach）：
            // 直接调 initGlobalAtoms，不自带任何 window.api 桩。
            initGlobalAtoms({
                windowId: "w-contract",
                clientId: "c-contract",
                platform: "win32",
                environment: "renderer",
            } as any);
        } finally {
            console.log = original;
        }
        const noise = logs.filter((args) => String(args[0]).includes("failed to initialize"));
        expect(noise, `不应再有 initGlobalAtoms 兜底日志，实际：${JSON.stringify(noise)}`).toEqual([]);
    });
});
