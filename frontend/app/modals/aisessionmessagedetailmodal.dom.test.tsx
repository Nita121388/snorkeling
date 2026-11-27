// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// AISessionMessageDetailModal 单条消息详情弹窗的 DOM 契约（2026-11-28）：
//   · header：角色标题（assistant → "AI"）+ 副标题「会话标题 · #seq」；
//   · 正文：.session-overview-message-body（与看板 MessageDialog 同一份视觉），data 探针锚点；
//   · footer：「定位到块」（onJump 存在才渲染；点击 → 先 pop 自己再回调）+
//     「打开完整会话」（点击 → 先 pop 自己再 push AISessionDetailModal，不出三层叠栈）；
//   · 消息数据由调用方从会话缓存取好传入：本弹窗零请求、零订阅。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/modals/modal", () => ({
    Modal: ({
        children,
        footer,
        title,
        subtitle,
        onClose,
    }: {
        children: React.ReactNode;
        footer?: React.ReactNode;
        title?: React.ReactNode;
        subtitle?: React.ReactNode;
        onClose?: () => void;
    }) => (
        <div className="modal">
            <div className="modal-header">
                <div className="modal-title">{title}</div>
                <div className="modal-subtitle">{subtitle}</div>
                <button className="modal-close" onClick={onClose} />
            </div>
            <div className="modal-body">{children}</div>
            <div className="modal-footer">{footer}</div>
        </div>
    ),
}));
vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { pushModal: vi.fn(), popModal: vi.fn() },
}));

import { modalsModel } from "@/app/store/modalmodel";
import { AISessionMessageDetailModal } from "./aisessionmessagedetailmodal";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Mounted = { container: HTMLDivElement; root: Root };
const mounted: Mounted[] = [];

afterEach(() => {
    for (const { container, root } of mounted.splice(0)) {
        act(() => root.unmount());
        container.remove();
    }
    vi.clearAllMocks();
});

function mountModal(props: {
    message: Message;
    onJump?: () => void;
    title?: string;
}): HTMLDivElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ container, root });
    act(() => {
        root.render(
            <AISessionMessageDetailModal
                sessionId="sess-1"
                connection="remote-1"
                message={props.message}
                title={props.title ?? "pi agent"}
                onJump={props.onJump}
            />
        );
    });
    return container;
}

function click(el: HTMLElement | null): void {
    act(() => {
        el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

describe("AISessionMessageDetailModal 单条消息详情（2026-11-28）", () => {
    const message: Message = { seq: 7, role: "assistant", text: "hello world", charCount: 11 };
    const userMessage: Message = { seq: 3, role: "user", text: "ping", charCount: 4 };

    it("header：角色标题（assistant → AI）+ 副标题「会话标题 · #seq」", () => {
        const container = mountModal({ message });
        expect(container.querySelector(".modal-title")?.textContent).toBe("AI");
        expect(container.querySelector(".modal-subtitle")?.textContent).toBe("pi agent · #7");
        expect(container.querySelector("[data-ai-session-message-body]")?.textContent).toBe("hello world");
    });

    it("非 assistant 角色 → 原样显示角色名", () => {
        const container = mountModal({ message: userMessage });
        expect(container.querySelector(".modal-title")?.textContent).toBe("user");
        expect(container.querySelector(".modal-subtitle")?.textContent).toBe("pi agent · #3");
    });

    it("「打开完整会话」→ 先 pop 自己再 push AISessionDetailModal（带 sessionId/connection）", () => {
        const container = mountModal({ message });
        click(container.querySelector<HTMLElement>("[data-ai-session-message-full]"));
        expect(modalsModel.popModal).toHaveBeenCalledTimes(1);
        expect(modalsModel.pushModal).toHaveBeenCalledTimes(1);
        expect(modalsModel.pushModal).toHaveBeenCalledWith("AISessionDetailModal", {
            sessionId: "sess-1",
            connection: "remote-1",
        });
    });

    it("onJump 存在 → 渲染「定位到块」；点击 → 先 pop 自己再回调", () => {
        const onJump = vi.fn();
        const container = mountModal({ message, onJump });
        const jump = container.querySelector<HTMLElement>("[data-ai-session-message-jump]");
        expect(jump).not.toBeNull();
        click(jump);
        expect(modalsModel.popModal).toHaveBeenCalledTimes(1);
        expect(onJump).toHaveBeenCalledTimes(1);
    });

    it("onJump 不传 → 不渲染「定位到块」（其余 footer 按钮不受影响）", () => {
        const container = mountModal({ message });
        expect(container.querySelector("[data-ai-session-message-jump]")).toBeNull();
        expect(container.querySelector("[data-ai-session-message-full]")).not.toBeNull();
    });
});
