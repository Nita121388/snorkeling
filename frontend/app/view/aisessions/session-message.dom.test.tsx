// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// MessageCard 在虚拟化时间线里被复用：父级（SessionDetail）会因滚动事件、流式 delta、
// 大纲 active 变化而高频重渲染。它的自定义 memo 比较器会把 onOpenAnnotations 按**引用**
// 比较，因此父级必须传稳定函数，否则每行都会重跑 WaveStreamdown 解析 markdown。
// 这两个用例锁住契约：① 父级重渲染不引起 MessageCard 重渲染；② 批注入口回调带 seq/anchorKey。

// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageCard, messageRowSpacing } from "./session-message";

// WaveStreamdown 依赖 app theme store，无法在 jsdom 里裸渲染；这里用纯文本替身。
vi.mock("@/app/element/streamdown", () => ({
    WaveStreamdown: ({ text }: { text: string }) => <span data-testid="md">{text}</span>,
}));

const Probe = ({ onRender }: { onRender: () => void }) => {
    onRender();
    return <span data-testid="probe" />;
};

function makeMessage(overrides: Partial<Message> = {}): Message {
    return {
        seq: 7,
        itemKey: "e7:t0",
        role: "assistant",
        text: "hello world",
        charCount: 11,
        ...overrides,
    };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
    await initI18n("en");
    // React 19 需要显式声明 act 环境，否则每次 act 都会打一条 stderr 告警。
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("MessageCard memo contract", () => {
    it("does not re-render when the parent re-renders with stable props", () => {
        const message = makeMessage();
        const stableOpen = vi.fn();
        const stableRegisterRef = vi.fn();
        const probeRenders = vi.fn();
        const children = <Probe onRender={probeRenders} />;

        act(() => {
            root.render(
                <MessageCard
                    message={message}
                    registerRef={stableRegisterRef}
                    onOpenAnnotations={stableOpen}
                    contextText="ctx"
                    annotationCount={1}
                >
                    {children}
                </MessageCard>
            );
        });
        expect(probeRenders).toHaveBeenCalledTimes(1);

        // 父级重渲染：props 引用不变（模拟滚动事件里的重渲染）。
        act(() => {
            root.render(
                <MessageCard
                    message={message}
                    registerRef={stableRegisterRef}
                    onOpenAnnotations={stableOpen}
                    contextText="ctx"
                    annotationCount={1}
                >
                    {children}
                </MessageCard>
            );
        });
        expect(probeRenders).toHaveBeenCalledTimes(1);
    });
});

describe("MessageCard annotation entry", () => {
    it("passes its own seq and anchor key to the stable callback", () => {
        const onOpenAnnotations = vi.fn();
        act(() => {
            root.render(
                <MessageCard
                    message={makeMessage({ seq: 42, itemKey: "entry:42" })}
                    registerRef={() => {}}
                    onOpenAnnotations={onOpenAnnotations}
                />
            );
        });
        const button = container.querySelector<HTMLButtonElement>('button[aria-label="Annotations"]');
        expect(button).not.toBeNull();
        act(() => button!.click());
        expect(onOpenAnnotations).toHaveBeenCalledWith(42, "entry:42");
    });

    it("still offers the entry when the cache lost the ItemKey (synthetic anchor)", () => {
        // 回归：会话消息从 SQLite 缓存读出时 ItemKey 为空，之前这里把入口整块隐藏，
        // 用户根本无法手动添加批注。
        const onOpenAnnotations = vi.fn();
        act(() => {
            root.render(
                <MessageCard
                    message={makeMessage({ itemKey: undefined })}
                    registerRef={() => {}}
                    onOpenAnnotations={onOpenAnnotations}
                />
            );
        });
        const button = container.querySelector('button[aria-label="Annotations"]') as HTMLButtonElement;
        expect(button).toBeTruthy();
        act(() => {
            button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(onOpenAnnotations).toHaveBeenCalledTimes(1);
        expect(onOpenAnnotations.mock.calls[0][1]).toBe("seq:7");
    });
});

// ── B5-B：消息级「编辑并重发」与「重新生成」（零假按钮）──
describe("MessageCard edit & resubmit / regenerate (B5-B)", () => {
    it("user 消息渲染「编辑并重发」按钮并回传停整后的文本", () => {
        const onEditResubmit = vi.fn();
        act(() => {
            root.render(
                <MessageCard
                    message={makeMessage({ seq: 9, role: "user", text: "  fix this  " })}
                    registerRef={() => {}}
                    onEditResubmit={onEditResubmit}
                />
            );
        });
        const button = container.querySelector<HTMLButtonElement>('button[aria-label="Edit & resubmit"]');
        expect(button).not.toBeNull();
        act(() => button!.click());
        // 回传的是气泡展示文本（首尾空白已停整），供 composer 预填。
        expect(onEditResubmit).toHaveBeenCalledWith("fix this");
    });

    it("assistant 消息渲染「重新生成」按钮并回传自身 seq", () => {
        const onRegenerate = vi.fn();
        act(() => {
            root.render(
                <MessageCard
                    message={makeMessage({ seq: 33, role: "assistant" })}
                    registerRef={() => {}}
                    onRegenerate={onRegenerate}
                />
            );
        });
        const button = container.querySelector<HTMLButtonElement>('button[aria-label="Regenerate"]');
        expect(button).not.toBeNull();
        act(() => button!.click());
        expect(onRegenerate).toHaveBeenCalledWith(33);
    });

    it("未传回调时不渲染对应按钮，也不串面（user 无 regenerate、assistant 无 edit）", () => {
        act(() => {
            root.render(<MessageCard message={makeMessage({ seq: 8, role: "user" })} registerRef={() => {}} />);
        });
        expect(container.querySelector('button[aria-label="Edit & resubmit"]')).toBeNull();
        expect(container.querySelector('button[aria-label="Regenerate"]')).toBeNull();

        act(() => {
            root.render(
                <MessageCard
                    message={makeMessage({ seq: 7, role: "user" })}
                    registerRef={() => {}}
                    onEditResubmit={() => {}}
                />
            );
        });
        // 提供了 edit 入口但没有 regenerate 回调：仍不出现 regenerate 按钮
        expect(container.querySelector('button[aria-label="Edit & resubmit"]')).not.toBeNull();
        expect(container.querySelector('button[aria-label="Regenerate"]')).toBeNull();

        act(() => {
            root.render(
                <MessageCard
                    message={makeMessage({ seq: 7, role: "assistant" })}
                    registerRef={() => {}}
                    onRegenerate={() => {}}
                />
            );
        });
        // assistant 只出 regenerate，不出 edit（编辑仅限用户消息）
        expect(container.querySelector('button[aria-label="Regenerate"]')).not.toBeNull();
        expect(container.querySelector('button[aria-label="Edit & resubmit"]')).toBeNull();
    });

    it("memo 契约：onEditResubmit / onRegenerate 引用稳定时父级重渲染不穿透", () => {
        const message = makeMessage({ role: "user" });
        const stableEdit = vi.fn();
        const stableRegisterRef = vi.fn();
        const probeRenders = vi.fn();
        const children = <Probe onRender={probeRenders} />;
        const renderOnce = () => (
            <MessageCard message={message} registerRef={stableRegisterRef} onEditResubmit={stableEdit}>
                {children}
            </MessageCard>
        );
        act(() => root.render(renderOnce()));
        expect(probeRenders).toHaveBeenCalledTimes(1);
        act(() => root.render(renderOnce()));
        expect(probeRenders).toHaveBeenCalledTimes(1);
    });
});

// INBOX #28: 工具执行连续段紧凑化 + AI meta 行改 hover 浮层（不占流内高度）。
describe("MessageCard spacing + AI meta overlay", () => {
    it("keeps tool runs tight and leaves regular group gaps unchanged", () => {
        // 连续两条工具消息：4px
        expect(messageRowSpacing(true, true, true)).toBe("mt-1");
        expect(messageRowSpacing(false, true, true)).toBe("mt-1");
        // 工具段的第一条：仍按组头 16px
        expect(messageRowSpacing(true, false, true)).toBe("mt-4");
        // 普通消息之间的组头/组内：与改前一致
        expect(messageRowSpacing(true, false, false)).toBe("mt-4");
        expect(messageRowSpacing(false, false, false)).toBe("mt-1");
        // 工具段之后回到普通消息：组头判定照旧
        expect(messageRowSpacing(false, true, false)).toBe("mt-1");
    });

    it("renders the assistant meta row as an absolute hover overlay", () => {
        const message = makeMessage();
        act(() => {
            root.render(<MessageCard message={message} registerRef={() => {}} />);
        });
        const row = container.querySelector<HTMLElement>('[id="aisession-message-7"]');
        expect(row).not.toBeNull();
        // 浮层需要一个定位祖先
        expect(row.className).toContain("relative");
        const overlays = Array.from(row.querySelectorAll<HTMLElement>("div")).filter((d) =>
            d.className.includes("absolute")
        );
        expect(overlays.length).toBeGreaterThan(0);
        const meta = overlays.find((d) => (d.textContent ?? "").includes("#7"));
        expect(meta).toBeDefined();
        // 不参与布局 + 默认隐藏 + hover/focus 才出现
        expect(meta.className).toContain("opacity-0");
        expect(meta.className).not.toContain("mt-1 ");
        expect(meta.className).toContain("group-hover:opacity-100");
    });

    it("honours spacingClass when the parent computes tool-group spacing", () => {
        const message = makeMessage({ toolName: "bash", text: "" });
        act(() => {
            root.render(<MessageCard message={message} registerRef={() => {}} groupStart spacingClass="mt-1" />);
        });
        const row = container.querySelector<HTMLElement>('[id="aisession-message-7"]');
        expect(row.className).toContain("mt-1");
        expect(row.className).not.toContain("mt-4");
    });
});
