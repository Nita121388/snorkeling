// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// SessionDetailInfoCard 的 agent card 同构化回归测试（jsdom）。
//
// 契约（task 12-03-agent-card-sessiondetailinfocard-agent-card-chip）：
//   · 卡片骨架与 AgentHoverCard 同构（.agent-card），标题只出现一次、无 marquee；
//   · 头部：来源名 + 副行（消息数 · 相对时间 + titleSource 标记），右上角星标 / 放大；
//     无状态 chip（会话详情不表达运行态）；
//   · 追加行：Connection 仅在 connection 非空时渲染；Path 值 shortenPathForChip、
//     title 全路径，有 onOpen 时整行可点；
//   · 空态：summary 未就绪 → loading 占位、无属性行；newchat（未绑定会话）→ 副行提示。
//
// note/tags 主体用真实 SessionNoteSection（锁 loading 占位与标题块是真实行为），
// 只把 RPC / 全局 store 依赖替换成替身；路径截断与相对时间用真实 utils（相对时间
// 换成固定句子，避免 i18n / fake-timer 串味）。

// @vitest-environment jsdom

import type { SessionNoteState } from "@/app/store/session-note-hook";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const SESSION_ID = "0e0b108c-3149-408c-805b-3493af6b2cdc";
const LONG_PATH = "E:\\code\\snorkeling\\frontend\\app\\view\\aisessions\\property\\property-list.scss";

const h = vi.hoisted(() => ({
    state: null as SessionNoteState | null,
    pushModal: vi.fn(),
}));

vi.mock("@/app/agent-persona/use-agent-personas", () => ({
    useAgentPersonas: vi.fn(() => null),
}));
vi.mock("@/app/agent-persona/use-session-personas", () => ({
    useSessionEmojis: vi.fn(() => null),
}));
vi.mock("@/app/view/term/agent-logo", () => ({
    getAgentIcon: vi.fn(() => null),
}));
vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { pushModal: h.pushModal },
}));
vi.mock("@/app/store/session-note-hook", () => ({
    useSessionNoteState: vi.fn(() => h.state),
}));

// 主体（SessionNoteSection）依赖的 RPC / 全局 store 替身（与 session-note-section.test 同套）。
vi.mock("@/app/view/aisessions/property/property-list", () => ({
    // 渲染 footer（footerExtra 的 session id / copy 在里面），否则 sid 断言测不到。
    PropertyList: (props: any) => <div data-testid="property-list">{props.footer ?? null}</div>,
}));
vi.mock("@/app/view/aisessions/property/property-store", () => ({
    setSessionProperty: vi.fn(async () => ({ ok: true })),
    patchSessionProperty: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/app/store/session-note-cache", () => ({
    saveSessionProps: vi.fn(async () => ({ status: "ok", summary: {} })),
}));
vi.mock("@/app/view/aisessions/undo-toast", () => ({
    useNoteUndo: () => ({ pending: null, error: "", capture: vi.fn(), undo: vi.fn(), dismiss: vi.fn() }),
    UndoNoteBar: () => null,
}));
vi.mock("@/app/view/aisessions/property/property-schema", () => ({
    usePropertySchema: () => [],
    setPropertySchema: vi.fn(async () => undefined),
    upsertSchemaDef: (schema: any[], def: any) => [...(schema ?? []), def],
    removeSchemaDef: (schema: any[], key: string) => (schema ?? []).filter((d: any) => d.key !== key),
}));
vi.mock("@/app/store/use-available-session-tags", () => ({
    useAvailableSessionTags: () => [],
}));
vi.mock("@/app/store/global", () => ({
    createBlock: vi.fn(async () => "block"),
}));
vi.mock("@/app/view/aisessions/gen-action-button", () => ({
    GenActionButton: () => null,
}));
vi.mock("@/app/view/aisessions/property/property-ai", () => ({
    AIPropertiesButton: () => null,
}));
vi.mock("@/app/view/aisessions/title-source-badge", () => ({
    TitleSourceBadge: () => null,
}));
vi.mock("@/app/element/info-card/editable-title", () => ({
    // 标题块的关键断言是「渲染在 SessionNoteSection 里、全文只出现一次」，
    // EditableTitle 内部的编辑交互不属于本包（详见 editable-title 自身的测试）。
    EditableTitle: ({ title }: { title: string }) => <span data-testid="editable-title">{title}</span>,
}));

// 相对时间固定成可断言的句子：不让 i18n / 时钟进本测试的判定面。
vi.mock("@/app/view/aisessions/utils", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/app/view/aisessions/utils")>();
    return {
        ...actual,
        formatSessionRelativeTime: vi.fn(() => "3m ago"),
    };
});

import { shortenPathForChip, shortSessionId } from "@/app/view/aisessions/utils";
import { initI18n } from "@/i18n/config";
import { SessionDetailInfoCard } from "./session-detail-info-card";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
    // 副行文案（msgs / 未绑定会话）走翻译键：不初始化 i18n 时 t() 返回键名本身，
    // 断言会变成在测 i18next 的未初始化行为。
    await initI18n("en");
});

function makeSummary(overrides: Partial<SessionSummary> = {}): SessionSummary {
    return {
        key: `pi:${SESSION_ID}:E:\\s\\a.jsonl`,
        id: SESSION_ID,
        source: "pi",
        title: "测试会话",
        note: "note body",
        tags: [],
        props: {},
        messageCount: 7,
        updatedAt: Date.now() - 180_000,
        projectPath: LONG_PATH,
        ...overrides,
    } as SessionSummary;
}

function makeState(summary: SessionSummary | null): SessionNoteState {
    return {
        sessionId: summary?.id ?? "",
        connection: "",
        service: {},
        summary,
        noteDraft: summary?.note ?? "",
        dirty: false,
        setNoteDraft: () => undefined,
        isEditing: false,
        setIsEditing: () => undefined,
        saveStatus: "idle",
        error: "",
        inputRef: { current: null },
        finishEditing: () => undefined,
        flushSave: () => undefined,
        title: summary?.title ?? "",
        renameTitle: vi.fn(async () => summary),
        toggleStarred: vi.fn(async () => undefined),
        starPending: false,
    } as unknown as SessionNoteState;
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactNode) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
        root.render(node);
    });
}

afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    container = null;
    root = null;
    h.state = null;
    h.pushModal.mockClear();
});

describe("SessionDetailInfoCard 头部（agent card 同构）", () => {
    it("summary 就绪：渲染来源名、副行（消息数 + 相对时间）、星标与放大按钮；无 marquee、无裸 meta 行", () => {
        h.state = makeState(makeSummary());
        mount(
            <SessionDetailInfoCard
                blockId="blk-1"
                blockData={{ oid: "blk-1", meta: { "aisessions:sessionid": SESSION_ID } } as any}
            />
        );

        const card = container!.querySelector(".info-card")!;
        // 同构骨架：同一套类名（agent-card），标题交给主体区的 EditableTitle。
        expect(card.classList.contains("agent-card")).toBe(true);
        expect(card.classList.contains("session-detail-card")).toBe(true);
        // A1：标题不再渲染 marquee（第一段 marquee + detail 头行的两遍标题已删）。
        expect(container!.querySelector(".info-card-marquee")).toBeNull();
        expect(container!.querySelector(".session-detail-card-meta")).toBeNull();
        // 标题全文在卡片里只出现一次（header 的名称槽是来源名，不是标题）。
        expect(container!.querySelectorAll("[data-testid='editable-title']")).toHaveLength(1);
        expect(container!.textContent!.match(/测试会话/g)).toHaveLength(1);

        expect(container!.querySelector(".agent-card-name")!.textContent).toBe("Pi");
        // footer 的 session id 走 utils 的 shortSessionId（同一套省略规则）。
        expect(container!.querySelector(".agent-card-sid")!.textContent).toBe(shortSessionId(SESSION_ID));
        const sub = container!.querySelector(".agent-card-sub")!;
        expect(sub.textContent).toContain("7 msgs");
        expect(sub.textContent).toContain("3m ago");

        // 右上角：星标 + 放大（会话详情没有状态 chip）。
        expect(container!.querySelector(".agent-card-icon-btn.is-star")).not.toBeNull();
        expect(container!.querySelector(".agent-card-expand-btn")).not.toBeNull();
        expect(container!.querySelector(".agent-card-actions")!.childElementCount).toBe(2);
    });

    it("放大按钮打开 AgentCardModal（blockId + blockData 透传）", () => {
        const blockData = { oid: "blk-1", meta: { "aisessions:sessionid": SESSION_ID } } as any;
        h.state = makeState(makeSummary());
        mount(<SessionDetailInfoCard blockId="blk-1" blockData={blockData} />);

        act(() => {
            container!.querySelector<HTMLButtonElement>(".agent-card-expand-btn")!.click();
        });
        expect(h.pushModal).toHaveBeenCalledWith("AgentCardModal", { blockId: "blk-1", blockData });
    });

    it("无 blockId 时不渲染放大按钮（向后兼容的调用面）", () => {
        h.state = makeState(makeSummary());
        mount(<SessionDetailInfoCard blockData={{ oid: "b", meta: { "aisessions:sessionid": SESSION_ID } } as any} />);

        expect(container!.querySelector(".agent-card-expand-btn")).toBeNull();
    });
});

describe("SessionDetailInfoCard 空态 / newchat", () => {
    it("summary 未就绪：loading 占位、无星标；Connection 行仍渲染（不依赖 summary），Path 行不渲染", () => {
        h.state = makeState(null);
        mount(
            <SessionDetailInfoCard
                blockId="blk-1"
                blockData={{ oid: "blk-1", meta: { "aisessions:sessionid": SESSION_ID, connection: "prod" } } as any}
            />
        );

        // SessionNoteSection 自己渲染 is-loading 占位，卡片不塌。
        expect(container!.querySelector('[data-session-note-loading="true"]')).not.toBeNull();
        expect(container!.querySelector(".agent-card-icon-btn.is-star")).toBeNull();
        // Connection 来自 block meta，不依赖 summary：RPC 未回时也必须能看到远程连接；
        // Path 来自 summary，未就绪时没有。
        expect(container!.querySelector('[data-detail-row="connection"]')!.textContent).toContain("prod");
        expect(container!.querySelector('[data-detail-row="path"]')).toBeNull();
    });

    it("newchat 未绑定会话：头部用新会话兜底名，副行提示「尚未绑定会话」，footer 不渲染 session id", () => {
        h.state = makeState(null);
        mount(
            <SessionDetailInfoCard
                blockId="blk-1"
                blockData={{ oid: "blk-1", meta: { view: "aisessions", "aisessions:newchat": true } } as any}
            />
        );

        expect(container!.querySelector(".agent-card-name")!.textContent).toBe("New Session");
        expect(container!.querySelector(".agent-card-sub")!.textContent).toContain("No session bound yet");
        expect(container!.querySelector(".agent-card-session")).toBeNull();
    });
});

describe("SessionDetailInfoCard 追加行", () => {
    it("Connection 仅在 connection 非空时渲染，值与 title 一致", () => {
        h.state = makeState(makeSummary());
        mount(
            <SessionDetailInfoCard
                blockId="blk-1"
                blockData={{ oid: "blk-1", meta: { "aisessions:sessionid": SESSION_ID } } as any}
            />
        );

        // 本地会话：无 Connection 行，但 Path 行仍在。
        expect(container!.querySelector('[data-detail-row="connection"]')).toBeNull();
        expect(container!.querySelector('[data-detail-row="path"]')).not.toBeNull();
    });

    it("Connection 有值时渲染，值与 title 一致", () => {
        h.state = makeState(makeSummary());
        mount(
            <SessionDetailInfoCard
                blockId="blk-1"
                blockData={
                    { oid: "blk-1", meta: { "aisessions:sessionid": SESSION_ID, connection: "prod-host" } } as any
                }
            />
        );

        const row = container!.querySelector('[data-detail-row="connection"]')!;
        const value = row.querySelector(".property-text")!;
        expect(value.textContent).toBe("prod-host");
        expect(value.getAttribute("title")).toBe("prod-host");
        // 值不是按钮：connection 行无交互语义。
        expect(row.querySelector("button")).toBeNull();
    });

    it("Path 行：shortenPathForChip 截断值 + title 全路径；有 onOpen 时整行可点", () => {
        const onOpen = vi.fn();
        h.state = makeState(makeSummary());
        mount(
            <SessionDetailInfoCard
                blockId="blk-1"
                blockData={{ oid: "blk-1", meta: { "aisessions:sessionid": SESSION_ID } } as any}
                onOpen={onOpen}
            />
        );

        const row = container!.querySelector('[data-detail-row="path"]')!;
        const button = row.querySelector<HTMLButtonElement>("button.property-row__button")!;
        expect(button).not.toBeNull();
        expect(button.querySelector(".property-text")!.textContent).toBe(shortenPathForChip(LONG_PATH, 52));
        expect(button.querySelector(".property-text")!.getAttribute("title")).toBe(LONG_PATH);

        act(() => {
            button.click();
        });
        expect(onOpen).toHaveBeenCalledTimes(1);
    });

    it("无 onOpen 时 Path 行退化为纯展示（无按钮、无操作栏图标）", () => {
        h.state = makeState(makeSummary());
        mount(
            <SessionDetailInfoCard
                blockId="blk-1"
                blockData={{ oid: "blk-1", meta: { "aisessions:sessionid": SESSION_ID } } as any}
            />
        );

        const row = container!.querySelector('[data-detail-row="path"]')!;
        expect(row.querySelector("button")).toBeNull();
        expect(row.querySelector(".property-row__dialog-btn")).toBeNull();
        const value = row.querySelector(".property-text")!;
        expect(value.textContent).toBe(shortenPathForChip(LONG_PATH, 52));
        expect(value.getAttribute("title")).toBe(LONG_PATH);
    });
});

describe("property chip 主题化（A6）", () => {
    it("SCSS 里 .property-chip--* 走 --chip-* 主题变量 + color-mix，不再有 Notion 硬编码底色", async () => {
        const { readFileSync } = await import("node:fs");
        const { resolve } = await import("node:path");
        // vitest 把 import.meta.url 重写成非 file scheme，直接拼仓库相对路径（root = 仓库根）。
        const scss = readFileSync(
            resolve(process.cwd(), "frontend/app/view/aisessions/property/property-list.scss"),
            "utf-8"
        );
        // 旧的 Notion 硬编码浅底必须删干净（暗色卡面上是发光小亮块的根源）。
        expect(scss).not.toContain("#d3e5ef");
        expect(scss).not.toContain("#dbeddb");
        // 色相名固定 + 主题变量取色 + color-mix 三件套都在。
        for (const tone of ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"]) {
            expect(scss).toContain(`.property-chip--${tone}`);
            expect(scss).toContain(`--chip-${tone}:`);
        }
        // 有色调 chip 走 chip-tone mixin（色相 14% 底 / 72% 字 / 26% 描边）；
        // 基础 .property-chip（无 tone 的多值胶囊）保持中性面，不随主题化一起变样。
        expect(scss).toContain("@mixin chip-tone($tone)");
        expect(scss).toMatch(/@include chip-tone\(--chip-blue\)/);
        for (const tone of ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"]) {
            expect(scss).toContain(`.property-chip--${tone} {`);
            expect(scss).toContain(`@include chip-tone(--chip-${tone});`);
        }
        expect(scss).toMatch(/\.property-chip\s*\{[^}]*background:\s*var\(--surface-soft-color/);
        expect(scss).toContain('[data-theme="light"]');
        expect(scss).toContain('[data-theme="monochrome"]');
    });
});
