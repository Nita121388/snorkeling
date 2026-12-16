// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// SessionNoteSection 备注 textarea 的 IME 合成守卫契约（jsdom）。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. 搜索/备注框以外的这处漏配：备注编辑态 textarea 的 onKeyDown 只有
//     `if (event.key === "Escape") event.currentTarget.blur()` —— 中文输入法打拼音按 Esc
//     取消候选时，旧实现直接 blur() 退出编辑态（detail 变体 → finishEditing 落盘退出；
//     hover 变体 → flushSave + setIsEditing(false) 立刻落盘退出）。
//  2. 合成期 Escape（isComposing=true）：不得 blur / 不得退出编辑。
//  3. 合成期 Escape（keyCode=229，Safari/Windows 口径）：同上。
//  4. 非合成 Escape 行为不变：blur → 详情变体 finishEditing 一次；hover 变体 flushSave + 退出编辑。
//
// 守卫三口径与仓内既定约定一致（editable-title:135 / tag-editor:145 / inline-rename-input:70 /
// markdown-inline-edit:1744 / modal:138 / overview-new-tab-modal:102）。

// @vitest-environment jsdom

import type { SessionNoteState } from "@/app/store/session-note-hook";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RAW_ID = "0e0b108c-3149-408c-805b-3493af6b2cdc";
const FULL_KEY = `pi:${RAW_ID}:/Users/nita/.pi/agent/sessions/x.jsonl`;

vi.mock("@/app/view/aisessions/property/property-list", () => ({
    PropertyList: () => null,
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

vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { pushModal: vi.fn() },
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

vi.mock("./editable-title", () => ({
    EditableTitle: ({ title }: { title: string }) => <span>{title}</span>,
}));

vi.mock("./marquee", () => ({
    InfoCardMarquee: ({ children }: { children?: unknown }) => <div>{children as any}</div>,
}));

// 真实 InfoCardInput 就是 `<textarea {...rest} />`；这里给回真 textarea 才能压到 keydown。
vi.mock("./info-card", async () => {
    const React = await import("react");
    const Box = ({ children }: { children?: unknown }) =>
        React.createElement("div", null, children as React.ReactNode);
    return {
        InfoCardHead: Box,
        InfoCardError: Box,
        InfoCardIcon: () => null,
        InfoCardSection: Box,
        InfoCardInput: React.forwardRef(function InfoCardInput(
            { className, ...rest }: { className?: string } & Record<string, unknown>,
            ref: React.Ref<HTMLTextAreaElement>
        ) {
            return React.createElement("textarea", { ref, className, ...rest });
        }),
    };
});

import { SessionNoteSection } from "./session-note-section";

const summary = {
    key: FULL_KEY,
    id: RAW_ID,
    source: "pi",
    title: "测试会话",
    note: "note body",
    tags: [],
    props: {},
    origin: "",
    titleSource: "first_user_message",
} as any;

type Spies = {
    setNoteDraft: ReturnType<typeof vi.fn>;
    setIsEditing: ReturnType<typeof vi.fn>;
    finishEditing: ReturnType<typeof vi.fn>;
    flushSave: ReturnType<typeof vi.fn>;
};

function makeState(): { state: SessionNoteState; spies: Spies } {
    const spies: Spies = {
        setNoteDraft: vi.fn(),
        setIsEditing: vi.fn(),
        finishEditing: vi.fn(),
        flushSave: vi.fn(),
    };
    const state = {
        sessionId: RAW_ID,
        connection: "",
        service: {},
        summary,
        noteDraft: "note body",
        dirty: true,
        setNoteDraft: spies.setNoteDraft,
        isEditing: true,
        setIsEditing: spies.setIsEditing,
        saveStatus: "idle",
        error: "",
        inputRef: { current: null },
        finishEditing: spies.finishEditing,
        flushSave: spies.flushSave,
        trimmedDraft: "note body",
        title: "测试会话",
        previewText: "note body",
        metadataStatus: "idle",
        metadataError: "",
        metadataNote: "",
        metadataTags: [],
        setMetadataNote: vi.fn(),
        setMetadataStatus: vi.fn(),
    } as unknown as SessionNoteState;
    return { state, spies };
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(variant: "detail" | "hover" = "detail"): Spies {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const { state, spies } = makeState();
    act(() => {
        root!.render(<SessionNoteSection state={state} canEditProperties variant={variant} />);
    });
    return spies;
}

function noteTextarea(): HTMLTextAreaElement {
    const el = container?.querySelector<HTMLTextAreaElement>("textarea");
    if (el == null) {
        throw new Error("note textarea not rendered");
    }
    return el;
}

function key(el: HTMLElement, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
    act(() => {
        el.dispatchEvent(event);
    });
    return event;
}

beforeAll(async () => {
    await initI18n("en");
});

afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    container = null;
    root = null;
});

describe("SessionNoteSection 备注 textarea — IME 合成守卫", () => {
    it("合成期 Escape（isComposing=true）不退出编辑、不落盘", () => {
        const spies = mount();
        const el = noteTextarea();
        act(() => el.focus());
        expect(document.activeElement).toBe(el);

        key(el, "Escape", { isComposing: true } as KeyboardEventInit);

        expect(document.activeElement).toBe(el);
        expect(spies.finishEditing).not.toHaveBeenCalled();
        expect(spies.setIsEditing).not.toHaveBeenCalled();
        expect(spies.flushSave).not.toHaveBeenCalled();
    });

    it("合成期 Escape（keyCode=229）不退出编辑、不落盘", () => {
        const spies = mount();
        const el = noteTextarea();
        act(() => el.focus());

        key(el, "Escape", { keyCode: 229 } as KeyboardEventInit);

        expect(document.activeElement).toBe(el);
        expect(spies.finishEditing).not.toHaveBeenCalled();
        expect(spies.setIsEditing).not.toHaveBeenCalled();
        expect(spies.flushSave).not.toHaveBeenCalled();
    });

    it("合成期 Escape（key=Process）不退出编辑", () => {
        const spies = mount();
        const el = noteTextarea();
        act(() => el.focus());

        key(el, "Process", { isComposing: true } as KeyboardEventInit);

        expect(document.activeElement).toBe(el);
        expect(spies.finishEditing).not.toHaveBeenCalled();
    });

    it("hover 变体合成期 Escape 不立刻落盘、不退出编辑", () => {
        const spies = mount("hover");
        const el = noteTextarea();
        act(() => el.focus());

        key(el, "Escape", { isComposing: true } as KeyboardEventInit);

        expect(document.activeElement).toBe(el);
        expect(spies.flushSave).not.toHaveBeenCalled();
        expect(spies.setIsEditing).not.toHaveBeenCalled();
    });

    it("非合成 Escape 行为不变：blur → 详情变体 finishEditing 一次", () => {
        const spies = mount();
        const el = noteTextarea();
        act(() => el.focus());
        const seen: string[] = [];
        el.addEventListener("blur", () => seen.push("blur"));

        key(el, "Escape");

        expect(seen).toEqual(["blur"]);
        expect(document.activeElement).not.toBe(el);
        expect(spies.finishEditing).toHaveBeenCalledTimes(1);
    });

    it("hover 变体非合成 Escape 行为不变：blur → flushSave + 退出编辑", () => {
        const spies = mount("hover");
        const el = noteTextarea();
        act(() => el.focus());

        key(el, "Escape");

        expect(document.activeElement).not.toBe(el);
        expect(spies.flushSave).toHaveBeenCalledTimes(1);
        expect(spies.setIsEditing).toHaveBeenCalledWith(false);
    });
});
