// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Modal（全仓唯一弹窗壳）的 DOM 行为契约测试（jsdom）。
//
// 锁定的回归点：
//  1. 不传 onClose 时不渲染 ✕（修掉「✕ 渲染出来但点了没反应」）。
//  2. 不传 title 的老弹窗保留绝对定位 ✕（20+ 既有弹窗版式不变）。
//  3. 传 title 时走结构化 header，✕ 在 header 流内，aria-labelledby 指向标题。
//  4. padding={false} / scrollBody={false} 分别落到 modal--flush / modal--no-scroll。
//  5. 点 backdrop 默认不关闭；closeOnBackdrop 时调 onClose。
//  6. 点 ✕ 调 onClose。
//  7. Esc 关弹窗：外壳当唯一仲裁点（只关最顶层那个壳）。✕ 的 tooltip 一直写着
//     「关闭 (ESC)」，但直接渲染的 <Modal onClose>（40+ 处，不走 modalsModel 栈）在旧实现里
//     按 Esc 什么都不做；两层叠放时 Esc 也只许关最上面那一层。
//
// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Modal, ModalStackManagedContext, type ModalProps } from "./modal";
import { bindModalOpenSink, modalOpenAny, resetModalOpenRegistryForTest } from "./modal-open-registry";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let portalTarget: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

function mount(props: Partial<ModalProps> & { children?: React.ReactNode }) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
        root.render(
            <Modal {...(props as ModalProps)}>
                <div data-testid="body">content</div>
            </Modal>
        );
    });
}

const modalEl = () => document.querySelector<HTMLDivElement>(".modal");
const backdropEl = () => document.querySelector<HTMLDivElement>(".modal-backdrop");

function click(el: Element | null) {
    expect(el).not.toBeNull();
    act(() => {
        el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
}

describe("Modal shell contract", () => {
    beforeEach(() => {
        // Modal 用 createPortal 挂到 #main。
        portalTarget = document.createElement("div");
        portalTarget.id = "main";
        document.body.appendChild(portalTarget);
    });
    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        portalTarget.remove();
    });

    it("不传 onClose 时不渲染任何关闭按钮", () => {
        mount({});
        expect(document.querySelector(".modal-close")).toBeNull();
        expect(document.querySelector(".modal-close-btn")).toBeNull();
        expect(document.querySelector('[aria-label="Close"]')).toBeNull();
    });

    it("传 onClose 但没有 title 时，退回老形状的绝对定位 ✕", () => {
        const onClose = vi.fn();
        mount({ onClose });
        expect(document.querySelector(".modal-close-btn")).not.toBeNull();
        expect(document.querySelector(".modal-header")).toBeNull();
        click(document.querySelector(".modal-close-btn"));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("传 title 时使用结构化 header，✕ 在 header 内，aria-labelledby 指向标题", () => {
        const onClose = vi.fn();
        mount({ title: "Session Note", subtitle: "codex", onClose });

        const modal = modalEl()!;
        expect(modal.getAttribute("role")).toBe("dialog");
        expect(modal.getAttribute("aria-modal")).toBe("true");

        const header = modal.querySelector(".modal-header");
        expect(header).not.toBeNull();
        expect(header!.querySelector(".modal-header__title")!.textContent).toBe("Session Note");
        expect(header!.querySelector(".modal-header__subtitle")!.textContent).toBe("codex");

        const labelledBy = modal.getAttribute("aria-labelledby");
        expect(labelledBy).toBeTruthy();
        expect(document.getElementById(labelledBy!)!.textContent).toBe("Session Note");

        // ✕ 必须在 header 流内，不是绝对定位的老按钮。
        const inlineClose = header!.querySelector(".modal-close--inline");
        expect(inlineClose).not.toBeNull();
        expect(modal.querySelector(".modal-close-btn")).toBeNull();
        click(inlineClose);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("三段落：header / content-wrapper / 可选 footer", () => {
        mount({ title: "T", onClose: () => {}, onOk: () => {}, okLabel: "OK" });
        const modal = modalEl()!;
        const children = Array.from(modal.children).map((c) => c.className.split(" ")[0]);
        expect(children).toEqual(["modal-header", "content-wrapper", "modal-footer"]);
    });

    it("待 padding / scrollBody 分别落到 flush / no-scroll 修饰类", () => {
        mount({ padding: false, scrollBody: false });
        const modal = modalEl()!;
        expect(modal.classList.contains("modal--flush")).toBe(true);
        expect(modal.classList.contains("modal--no-scroll")).toBe(true);
    });

    it("默认不做 flush / no-scroll", () => {
        mount({});
        const modal = modalEl()!;
        expect(modal.classList.contains("modal--flush")).toBe(false);
        expect(modal.classList.contains("modal--no-scroll")).toBe(false);
    });

    it("挂载期间登记为「有弹窗打开」，卸载后释放（modalOpen 仲裁）", () => {
        // 直接渲染 <Modal> 的弹窗以前完全不写 atoms.modalOpen，导致焦点掉到 body 时
        // 按键被派发给背后聚焦块（终端会把字符写进 shell）。外壳统一登记才能根治。
        resetModalOpenRegistryForTest();
        const sink = vi.fn();
        bindModalOpenSink(sink);

        mount({ title: "T" });
        expect(modalOpenAny()).toBe(true);
        expect(sink).toHaveBeenLastCalledWith(true);

        act(() => root.unmount());
        expect(modalOpenAny()).toBe(false);
        expect(sink).toHaveBeenLastCalledWith(false);

        bindModalOpenSink(null);
        // afterEach 会再 unmount 一次：已卸载的 root 不再重复卸载。
        root = createRoot(document.createElement("div"));
    });

    it("点 backdrop 默认不关闭", () => {
        const onClose = vi.fn();
        mount({ onClose });
        click(backdropEl());
        expect(onClose).not.toHaveBeenCalled();
    });

    it("closeOnBackdrop 时点 backdrop 调 onClose", () => {
        const onClose = vi.fn();
        mount({ onClose, closeOnBackdrop: true });
        click(backdropEl());
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("onClickBackdrop 优先于 closeOnBackdrop", () => {
        const onClose = vi.fn();
        const onClickBackdrop = vi.fn();
        mount({ onClose, closeOnBackdrop: true, onClickBackdrop });
        click(backdropEl());
        expect(onClickBackdrop).toHaveBeenCalledTimes(1);
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe("Modal shell Esc close (顶层仲裁)", () => {
    const roots: Array<{ root: ReturnType<typeof createRoot>; container: HTMLDivElement }> = [];

    function mountModal(props: Partial<ModalProps> = {}, stackManaged = false) {
        const el = document.createElement("div");
        document.body.appendChild(el);
        const r = createRoot(el);
        act(() => {
            const tree = (
                <Modal {...(props as ModalProps)}>
                    <div data-testid="body">content</div>
                </Modal>
            );
            r.render(
                stackManaged ? (
                    <ModalStackManagedContext.Provider value={true}>{tree}</ModalStackManagedContext.Provider>
                ) : (
                    tree
                )
            );
        });
        roots.push({ root: r, container: el });
        return {
            unmount: () => {
                act(() => r.unmount());
                el.remove();
            },
        };
    }

    function pressEscape(target: EventTarget = document) {
        act(() => {
            target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        });
    }

    beforeEach(() => {
        resetModalOpenRegistryForTest();
        portalTarget = document.createElement("div");
        portalTarget.id = "main";
        document.body.appendChild(portalTarget);
    });

    afterEach(() => {
        while (roots.length > 0) {
            const { root: r, container: el } = roots.pop()!;
            try {
                act(() => r.unmount());
            } catch {
                // 已卸载（用例里自己 unmount 过）
            }
            el.remove();
        }
        portalTarget.remove();
    });

    it("直接渲染的 Modal 按 Esc 调 onClose（✕ tooltip 承诺的行为）", () => {
        const onClose = vi.fn();
        mountModal({ title: "T", onClose });
        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("两层 Modal：Esc 只关最顶层，卸掉顶层后才轮到下层", () => {
        const bottomClose = vi.fn();
        const topClose = vi.fn();
        mountModal({ title: "bottom", onClose: bottomClose });
        const top = mountModal({ title: "top", onClose: topClose });

        pressEscape();
        expect(topClose).toHaveBeenCalledTimes(1);
        expect(bottomClose).not.toHaveBeenCalled();

        top.unmount();
        pressEscape();
        expect(bottomClose).toHaveBeenCalledTimes(1);
    });

    it("内层已 preventDefault 的 Esc 不再触发外层 onClose（外壳不越层）", () => {
        const onClose = vi.fn();
        const el = document.createElement("div");
        document.body.appendChild(el);
        const r = createRoot(el);
        act(() => {
            r.render(
                <Modal title="T" onClose={onClose}>
                    <input
                        data-testid="inner-input"
                        onKeyDown={(e) => {
                            // 模拟 editable-title / tag-editor / CommonText compose：内层抢走 Esc。
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                    />
                </Modal>
            );
        });
        roots.push({ root: r, container: el });
        const inner = document.querySelector('[data-testid="inner-input"]')!;
        pressEscape(inner);
        expect(onClose).not.toHaveBeenCalled();
    });

    it("没有 onClose 的 Modal 不响应 Esc，且挡住下层弹窗被越级关闭", () => {
        const below = vi.fn();
        mountModal({ title: "below", onClose: below });
        mountModal({ title: "onboarding" });
        pressEscape();
        expect(below).not.toHaveBeenCalled();
    });


    it("组件树内嵌套的两层直接渲染 Modal：内层在上，Esc 只关内层（渲染序 ≠ effect 序）", () => {
        const outerClose = vi.fn();
        const innerClose = vi.fn();
        const el = document.createElement("div");
        document.body.appendChild(el);
        const r = createRoot(el);
        act(() => {
            r.render(
                <Modal title="outer" onClose={outerClose}>
                    <Modal title="inner" onClose={innerClose}>
                        <div data-testid="inner-body">inner</div>
                    </Modal>
                </Modal>
            );
        });
        roots.push({ root: r, container: el });

        pressEscape();
        expect(innerClose).toHaveBeenCalledTimes(1);
        expect(outerClose).not.toHaveBeenCalled();

        // 内层关掉后（重渲染去掉内层），Esc 才轮到外层。
        act(() => {
            r.render(
                <Modal title="outer" onClose={outerClose}>
                    <div>outer body</div>
                </Modal>
            );
        });
        pressEscape();
        expect(outerClose).toHaveBeenCalledTimes(1);
    });

    it("栈弹窗（stackManaged）内嵌直接渲染的弹窗（详情弹窗↔批注编辑器）：Esc 关内层，不越级关外层", () => {
        const outerClose = vi.fn();
        const innerClose = vi.fn();
        const el = document.createElement("div");
        document.body.appendChild(el);
        const r = createRoot(el);
        act(() => {
            r.render(
                <ModalStackManagedContext.Provider value={true}>
                    <Modal title="detail" onClose={outerClose}>
                        <Modal title="annotation" onClose={innerClose}>
                            <div data-testid="annotation-body">annotation</div>
                        </Modal>
                    </Modal>
                </ModalStackManagedContext.Provider>
            );
        });
        roots.push({ root: r, container: el });

        pressEscape();
        expect(innerClose).toHaveBeenCalledTimes(1);
        expect(outerClose).not.toHaveBeenCalled();
    });

    it("modalsModel 栈里的弹窗（stackManaged）外壳不抢 Esc：留给 keymodel 的 cancelTopModal", () => {
        const onClose = vi.fn();
        mountModal({ title: "stack", onClose }, true);
        pressEscape();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("IME 合成期 Esc（isComposing=true）不关弹窗：取消候选不是关弹窗", () => {
        const onClose = vi.fn();
        mountModal({ title: "T", onClose });
        const event = new KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
            cancelable: true,
            isComposing: true,
        });
        act(() => {
            document.dispatchEvent(event);
        });
        expect(onClose).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it("IME 合成期 Esc（keyCode=229）不关弹窗", () => {
        const onClose = vi.fn();
        mountModal({ title: "T", onClose });
        const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
        Object.defineProperty(event, "keyCode", { value: 229, configurable: true });
        act(() => {
            document.dispatchEvent(event);
        });
        expect(onClose).not.toHaveBeenCalled();
    });
});
