// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 弹窗尺寸偏好工具（任务 12-08-hero-widget-modal）。
//
// 锁定点：
//  1. 未存过 / 存了脏数据 → loadModalSize 返回 null（调用方回落到默认尺寸）；
//  2. 存过合法值 → 原样读回；
//  3. localStorage 抛错（隐私模式 / 配额满）→ 静默，不影响本次会话；
//  4. usePersistedModalSize：ResizeObserver 汇报尺寸 → 防抖提交写 localStorage 并更新 state；
//  5. 小于下限的汇报被忽略（布局抖动不能把尺寸写小）；
//  6. 卸载落在防抖窗口内 → 最后一次尺寸仍落盘。

// @vitest-environment jsdom

import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadModalSize, saveModalSize, usePersistedModalSize, type ModalSize } from "./modal-size";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Key = "test:modalSize";
const Fallback: ModalSize = { w: "min(85vw, 900px)", h: "min(78vh, 620px)" };
const Bounds = { minW: 520, minH: 360 };

// ResizeObserver 在 jsdom 里不存在：装一个可手动触发的假实现。
type RoCallback = () => void;
let roCallbacks: RoCallback[] = [];

class FakeResizeObserver {
    constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(() => cb([], this as unknown as ResizeObserver));
    }
    observe() {}
    unobserve() {}
    disconnect() {
        roCallbacks = [];
    }
}

function fireResize() {
    for (const cb of roCallbacks) {
        cb();
    }
}

/** jsdom 不跑布局：手动给节点挂上假尺寸。 */
function setNodeSize(node: HTMLElement, w: number, h: number) {
    Object.defineProperty(node, "offsetWidth", { configurable: true, value: w });
    Object.defineProperty(node, "offsetHeight", { configurable: true, value: h });
}

describe("loadModalSize / saveModalSize", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it("未存过返回 null", () => {
        expect(loadModalSize(Key)).toBeNull();
    });

    it("存过合法值原样读回", () => {
        saveModalSize(Key, { w: "700px", h: "400px" });
        expect(loadModalSize(Key)).toEqual({ w: "700px", h: "400px" });
    });

    it("脏数据（缺字段 / 非字符串）返回 null", () => {
        localStorage.setItem(Key, "{}");
        expect(loadModalSize(Key)).toBeNull();
        localStorage.setItem(Key, JSON.stringify({ w: 700, h: "400px" }));
        expect(loadModalSize(Key)).toBeNull();
        localStorage.setItem(Key, JSON.stringify({ w: "", h: "400px" }));
        expect(loadModalSize(Key)).toBeNull();
        localStorage.setItem(Key, "not-json");
        expect(loadModalSize(Key)).toBeNull();
    });
});

describe("usePersistedModalSize", () => {
    let host: HTMLDivElement;
    let root: ReturnType<typeof createRoot> | null = null;
    let observed: HTMLElement | null = null;

    function Harness({ onState }: { onState: (s: ModalSize) => void }) {
        const { size, modalRef } = usePersistedModalSize(Key, Fallback, Bounds, { commitMs: 20 });
        // ref.current 在 render 阶段还是 null：提交后再取节点交给用例驱动 resize。
        useEffect(() => {
            observed = modalRef.current;
        });
        onState(size);
        return <div ref={modalRef} data-testid="modal" />;
    }

    beforeEach(() => {
        localStorage.clear();
        roCallbacks = [];
        (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeResizeObserver;
        host = document.createElement("div");
        document.body.appendChild(host);
        root = createRoot(host);
        observed = null;
    });

    afterEach(() => {
        if (root != null) {
            act(() => root.unmount());
            root = null;
        }
        host.remove();
        delete (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
    });

    it("首开用默认尺寸", () => {
        const states: ModalSize[] = [];
        act(() => root.render(<Harness onState={(s) => states.push(s)} />));
        expect(states.at(-1)).toEqual(Fallback);
    });

    it("存过尺寸则沿用上次值", () => {
        saveModalSize(Key, { w: "640px", h: "480px" });
        const states: ModalSize[] = [];
        act(() => root.render(<Harness onState={(s) => states.push(s)} />));
        expect(states.at(-1)).toEqual({ w: "640px", h: "480px" });
    });

    it("resize 汇报 → 防抖提交写 localStorage 并更新 state", async () => {
        const states: ModalSize[] = [];
        act(() => root.render(<Harness onState={(s) => states.push(s)} />));
        setNodeSize(observed, 780, 520);
        act(() => fireResize());
        // 拖拽期间只写 inline，还没落盘。
        expect(localStorage.getItem(Key)).toBeNull();
        await act(async () => {
            await new Promise((r) => setTimeout(r, 60));
        });
        expect(loadModalSize(Key)).toEqual({ w: "780px", h: "520px" });
        expect(states.at(-1)).toEqual({ w: "780px", h: "520px" });
    });

    it("小于下限的汇报被忽略（不写小尺寸）", async () => {
        act(() => root.render(<Harness onState={() => {}} />));
        setNodeSize(observed, 100, 100);
        act(() => fireResize());
        await act(async () => {
            await new Promise((r) => setTimeout(r, 60));
        });
        expect(localStorage.getItem(Key)).toBeNull();
    });

    it("卸载落在防抖窗口内：最后一次尺寸仍落盘", async () => {
        act(() => root.render(<Harness onState={() => {}} />));
        setNodeSize(observed, 820, 560);
        act(() => fireResize());
        act(() => root.unmount());
        root = null;
        expect(loadModalSize(Key)).toEqual({ w: "820px", h: "560px" });
    });
});
