// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// agent Block 悬浮卡（AgentHoverCard）的会话方块条契约（F-1203）。
//
// 为什么单独一个测试文件：悬浮卡是「瞬态 + 高频」表面（pointerenter 即开卡，
// blockframe-header 没有 dwell），方块条挂进去最大的风险不是画错，而是把
// hover 风暴变成 RPC 风暴。本文件把性能护栏写成断言，不是靠人工观察：
//   · 缓存命中 → 同步出方块且 Detail RPC = 0；
//   · 卡开 < 250ms 就卸载（快速划过）→ Detail RPC = 0；
//   · 到点（≥250ms）→ 恰好 1 次 Detail；
//   · 无 sessionId / 无消息 / embedded（整卡弹窗内）→ 整段不渲染、不取数；
//   · 方块点击 → push AISessionMessageDetailModal（点的是那条消息）；
//   · 溢出 → 上限 8 条 + `+n`（悬浮卡比看板 10 条更窄）；
//   · 位置 → 在卡底（备注/属性之后），不钉在卡顶（用户 2026-12-10 截图反馈）。
//
// 断言锚点一律是共用组件的类名（SessionMessageSquares），不是复刻版。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const noteStateHolder = vi.hoisted(() => {
    const summary: SessionSummary | null = {
        key: "sess-1",
        id: "sess-1",
        source: "wave",
        messageCount: 12,
        size: 4096,
        createdAt: 1_700_000_000,
        updatedAt: 1_700_000_600,
    };
    return { summary };
});

vi.mock("@/app/agent-status/agent-status-ack", () => ({
    ackAgentStatus: vi.fn(),
}));
vi.mock("@/app/agent-status/agent-runtime-metadata-store", () => ({
    ensureAgentRuntimeMetadata: vi.fn(),
    getAgentRuntimeMetadataSnapshot: vi.fn(() => null),
    subscribeAgentRuntimeMetadata: vi.fn(() => () => {}),
}));
vi.mock("@/app/agent-persona/picker-host", () => ({
    openAgentEmojiPicker: vi.fn(),
}));
vi.mock("@/app/agent-persona/use-agent-personas", () => ({
    useAgentPersonas: vi.fn(() => null),
}));
vi.mock("@/app/agent-persona/use-session-personas", () => ({
    useSessionEmojis: vi.fn(() => null),
}));
vi.mock("@/app/block/block-info-card-meta", () => ({
    resolveBlockSessionId: vi.fn((meta: Record<string, unknown>) =>
        typeof meta["agent:sessionid"] === "string" ? meta["agent:sessionid"] : ""
    ),
}));
vi.mock("@/app/element/info-card/editable-title", () => ({
    EditableTitle: () => <span data-testid="editable-title" />,
}));
// 备注/属性区与身份/状态可视件都不是本包的被测对象，但它们各自拖进 store/global、
// persona-store、aisessions controls 等重链（测试环境没有 initGlobalStore）。
// 这里只保留「能不能把方块条挂上去」这条链，其余一律替身。
vi.mock("@/app/element/info-card/session-note-section", () => ({
    SessionNoteSection: ({ beforeFooter, footerExtra }: { beforeFooter?: React.ReactNode; footerExtra?: React.ReactNode }) => (
        <div data-testid="note-section">
            <div data-testid="mock-props-rows" />
            {beforeFooter}
            <div data-testid="mock-footer">{footerExtra}</div>
        </div>
    ),
}));
vi.mock("@/app/view/term/agent-logo", () => ({
    getAgentIcon: vi.fn(() => null),
}));
vi.mock("@/app/agent-status/use-agent-status-view", () => ({
    useAgentStatusView: vi.fn(() => null),
}));
vi.mock("@/app/session-overview/agent-status-chip", () => ({
    AgentStatusChip: () => null,
}));
vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { pushModal: vi.fn(), popModal: vi.fn() },
}));
vi.mock("@/app/store/session-note-hook", () => ({
    useAgentStatusForCard: vi.fn(() => null),
    useSessionNoteState: vi.fn(() => ({
        title: "pi agent",
        summary: noteStateHolder.summary,
        dirty: false,
        isEditing: false,
        noteDraft: "",
        status: "saved",
        marked: false,
        renameTitle: vi.fn(async () => null),
        toggleMarked: vi.fn(async () => null),
        saveNote: vi.fn(async () => null),
    })),
}));

const getCachedSessionDetail = vi.fn<(sessionId: string) => SessionDetail | null>(() => null);
const loadCachedSessionDetail = vi.fn<
    (service: unknown, sessionId: string, opts?: { forceRefresh?: boolean; tail?: number }) => Promise<SessionDetail>
>(() => Promise.reject(new Error("no session")));
vi.mock("@/app/session-overview/session-overview-session-cache", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/app/session-overview/session-overview-session-cache")>();
    return {
        ...actual,
        getCachedSessionDetail: (...args: Parameters<typeof actual.getCachedSessionDetail>) =>
            getCachedSessionDetail(...args),
        loadCachedSessionDetail: (...args: Parameters<typeof actual.loadCachedSessionDetail>) =>
            loadCachedSessionDetail(...args),
    };
});

import { modalsModel } from "@/app/store/modalmodel";
import { AgentHoverCard } from "@/app/view/term/agent-hover-card";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** 悬浮卡停留门限（与实现同一常量语义：卡开 < 该值不发请求）。 */
const HoverSquaresDwellMs = 250;

function msg(seq: number, role: string, text: string): Message {
    return { seq, role, text, charCount: text.length };
}

function makeDetail(messages: Message[]): SessionDetail {
    return {
        summary: { key: "sess-1", id: "sess-1", source: "wave", messageCount: messages.length },
        messages,
        hasMore: false,
    };
}

function makeBlock(sessionId: string, connection = ""): Block {
    return {
        blockId: "block-1",
        tabId: "tab-1",
        view: "agent",
        meta: {
            "agent:sessionid": sessionId,
            ...(connection !== "" ? { connection } : {}),
        },
    } as unknown as Block;
}

type Mounted = { container: HTMLDivElement; root: Root };
const mounted: Mounted[] = [];

afterEach(() => {
    for (const { container, root } of mounted.splice(0)) {
        act(() => root.unmount());
        container.remove();
    }
    vi.useRealTimers();
    vi.clearAllMocks();
});

beforeEach(() => {
    getCachedSessionDetail.mockReset().mockReturnValue(null);
    loadCachedSessionDetail.mockReset().mockImplementation(() => Promise.reject(new Error("no session")));
    noteStateHolder.summary = {
        key: "sess-1",
        id: "sess-1",
        source: "wave",
        messageCount: 12,
        size: 4096,
        createdAt: 1_700_000_000,
        updatedAt: 1_700_000_600,
    };
});

function mountCard(block: Block, embedded = false): HTMLDivElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ container, root });
    act(() => {
        root.render(
            <AgentHoverCard blockId="block-1" blockData={block} mode="gui" embedded={embedded} />
        );
    });
    return container;
}

async function flushAsync(): Promise<void> {
    await act(async () => {
        await Promise.resolve();
    });
}

function squares(container: HTMLElement): NodeListOf<HTMLElement> {
    return container.querySelectorAll<HTMLElement>(".session-overview-message-square");
}

describe("AgentHoverCard 会话方块条（F-1203）", () => {
    it("缓存命中 → 同步渲染方块，Detail RPC = 0（零请求）", () => {
        getCachedSessionDetail.mockReturnValue(makeDetail([msg(1, "user", "hello"), msg(2, "assistant", "world")]));
        const container = mountCard(makeBlock("sess-1"));
        expect(squares(container)).toHaveLength(2);
        expect(loadCachedSessionDetail).not.toHaveBeenCalled();
        // hover 表面探针锚点（board 用 data-board-message-square，hover 有自己的一枚）
        expect(container.querySelectorAll("[data-hover-message-square]")).toHaveLength(2);
        expect(container.querySelectorAll("[data-board-message-square]")).toHaveLength(0);
    });

    it("无 sessionId → 整段不渲染，也不取数", () => {
        const container = mountCard(makeBlock(""));
        expect(container.querySelector(".session-overview-message-strip")).toBeNull();
        expect(loadCachedSessionDetail).not.toHaveBeenCalled();
        expect(getCachedSessionDetail).not.toHaveBeenCalled();
    });

    it("缓存 miss + 卡开 < 250ms 就卸载（快速划过）→ Detail RPC = 0", async () => {
        vi.useFakeTimers();
        const container = mountCard(makeBlock("sess-1"));
        expect(squares(container)).toHaveLength(0);
        // 假装只停留了 100ms 就被划过（卸载）
        await act(async () => {
            vi.advanceTimersByTime(100);
        });
        act(() => {
            mounted.splice(0).forEach(({ root, container: el }) => {
                root.unmount();
                el.remove();
            });
        });
        await act(async () => {
            vi.advanceTimersByTime(1000);
        });
        expect(loadCachedSessionDetail).not.toHaveBeenCalled();
    });

    it("缓存 miss + 停留超过门限 → 恰好 1 次 Detail，数据到达后补上方块", async () => {
        vi.useFakeTimers();
        loadCachedSessionDetail.mockResolvedValue(makeDetail([msg(1, "user", "hello")]));
        const container = mountCard(makeBlock("sess-1"));
        expect(squares(container)).toHaveLength(0);
        await act(async () => {
            vi.advanceTimersByTime(HoverSquaresDwellMs);
        });
        await flushAsync();
        await flushAsync();
        expect(loadCachedSessionDetail).toHaveBeenCalledTimes(1);
        expect(loadCachedSessionDetail).toHaveBeenCalledWith(expect.anything(), "sess-1", { tail: 100 });
        expect(squares(container)).toHaveLength(1);
    });

    it("溢出 → 悬浮卡上限 8 条 + `+n`", () => {
        const messages = Array.from({ length: 13 }, (_, i) => msg(i + 1, "user", `m${i + 1}`));
        getCachedSessionDetail.mockReturnValue(makeDetail(messages));
        const container = mountCard(makeBlock("sess-1"));
        expect(squares(container)).toHaveLength(8);
        expect(container.querySelector(".session-overview-more")?.textContent).toBe("+5");
    });

    // 用户 2026-12-10 截图反馈：方块条钉在卡顶（头部正下方），与整卡放大弹窗
    //（AgentCardModal 把方块区放在属性行下面）顺序相反。锁死：方块条在卡底。
    it("位置：方块条在最后一行属性之后、footer 之前（INBOX L81）", () => {
        getCachedSessionDetail.mockReturnValue(makeDetail([msg(1, "user", "hello")]));
        const container = mountCard(makeBlock("sess-1"));
        const propsRows = container.querySelector('[data-testid="mock-props-rows"]');
        const footer = container.querySelector('[data-testid="mock-footer"]');
        const strip = container.querySelector(".session-overview-message-strip");
        expect(propsRows).not.toBeNull();
        expect(footer).not.toBeNull();
        expect(strip).not.toBeNull();
        expect(
            (propsRows!.compareDocumentPosition(strip!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        ).toBe(true);
        expect(
            (strip!.compareDocumentPosition(footer!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        ).toBe(true);
        // Header (title) is NOT where the strip lives; it sits between properties and footer.
        const head = container.querySelector(".info-card-head");
        if (head != null) {
            expect(head.contains(strip!)).toBe(false);
        }
    });

    it("embedded（整卡弹窗内）→ 不在卡内渲染方块，避免与弹窗自己的方块区重复", () => {
        getCachedSessionDetail.mockReturnValue(makeDetail([msg(1, "user", "hello")]));
        const container = mountCard(makeBlock("sess-1"), true);
        expect(squares(container)).toHaveLength(0);
        expect(loadCachedSessionDetail).not.toHaveBeenCalled();
    });

    it("点击方块 → push AISessionMessageDetailModal（点中的那条消息）", () => {
        getCachedSessionDetail.mockReturnValue(
            makeDetail([msg(1, "user", "hello"), msg(2, "assistant", "world")])
        );
        const container = mountCard(makeBlock("sess-1", "remote-1"));
        act(() => {
            squares(container)[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(modalsModel.pushModal).toHaveBeenCalledTimes(1);
        const [modalName, props] = vi.mocked(modalsModel.pushModal).mock.calls[0];
        expect(modalName).toBe("AISessionMessageDetailModal");
        expect(props.sessionId).toBe("sess-1");
        expect(props.connection).toBe("remote-1");
        expect(props.message).toMatchObject({ seq: 2, role: "assistant", text: "world" });
    });

    it("缓存里找不到那条消息（滚出窗口）→ 退回 AISessionDetailModal，不留死点击", () => {
        // 先有缓存（���块出得来），点击前缓存被换空（模拟 TTL 过期 / 滚出窗口）。
        getCachedSessionDetail.mockReturnValue(makeDetail([msg(1, "user", "hello")]));
        const container = mountCard(makeBlock("sess-1", "remote-1"));
        expect(squares(container)).toHaveLength(1);
        getCachedSessionDetail.mockReturnValue(null);
        act(() => {
            squares(container)[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(modalsModel.pushModal).toHaveBeenCalledWith("AISessionDetailModal", {
            sessionId: "sess-1",
            connection: "remote-1",
        });
    });

    it("无消息（只有 tool/空文本）→ 方块行不渲染（不留空行）", async () => {
        vi.useFakeTimers();
        getCachedSessionDetail.mockReturnValue(makeDetail([msg(1, "tool", "[Tool: bash]"), msg(2, "assistant", "")]));
        const container = mountCard(makeBlock("sess-1"));
        await act(async () => {
            vi.advanceTimersByTime(HoverSquaresDwellMs);
        });
        expect(container.querySelector(".session-overview-message-strip")).toBeNull();
    });
});
