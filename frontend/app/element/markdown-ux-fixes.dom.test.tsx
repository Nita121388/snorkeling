// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Regression tests for markdown UX / performance / correctness fixes
// (from markdown-ux-scout-agy-20270103.md).
//
// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CodeEditorHandle } from "./content-editable-code-editor";
import { Markdown, resolveWysiwygSlashLiveKind } from "./markdown";
import { InlineEditOverlay, makeInlineEditKeydown } from "./markdown-inline-edit";
import { WysiwygEditor, type WysiwygEditorHandle } from "./wysiwyg-editor";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
    await initI18n("en");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("Report #1: switching directly between two code blocks remounts ContentEditableCodeEditor", () => {
    it("displays block B content instead of stale block A content and commits B on blur", () => {
        const codeEditorRef = createRef<CodeEditorHandle | null>();
        const textareaRef = createRef<HTMLTextAreaElement | null>();
        const onBlur = vi.fn();
        const rect = { top: 40, left: 20, width: 400, height: 80 };

        act(() => {
            root.render(
                <InlineEditOverlay
                    overlayRect={rect}
                    blockKind="code"
                    sessionKey="code:1:3"
                    draftText="const a = 1;"
                    textareaRef={textareaRef}
                    codeEditorRef={codeEditorRef}
                    codeLanguage="typescript"
                    onTextChange={() => {}}
                    onKeyDown={() => {}}
                    onBlur={onBlur}
                />
            );
        });
        expect(codeEditorRef.current?.getContent()).toBe("const a = 1;");

        // Switch directly to code block B without unmounting InlineEditOverlay (React 18 batched commit + beginEdit).
        act(() => {
            root.render(
                <InlineEditOverlay
                    overlayRect={{ ...rect, top: 180 }}
                    blockKind="code"
                    sessionKey="code:5:7"
                    draftText="const b = 2;"
                    textareaRef={textareaRef}
                    codeEditorRef={codeEditorRef}
                    codeLanguage="typescript"
                    onTextChange={() => {}}
                    onKeyDown={() => {}}
                    onBlur={onBlur}
                />
            );
        });

        expect(codeEditorRef.current?.getContent()).toBe("const b = 2;");
        const codeEl = document.body.querySelector<HTMLElement>(".inline-edit-overlay code");
        expect(codeEl?.textContent).toBe("const b = 2;");

        act(() => {
            codeEl?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
        });
        expect(onBlur).toHaveBeenCalledWith("const b = 2;");
    });
});

describe("Report #2: WYSIWYG slash commands & emoji insertion", () => {
    it("routes structural slash commands (code-block, table, callout-*, emoji) away from applyLiveKind", () => {
        expect(resolveWysiwygSlashLiveKind("code-block")).toBeNull();
        expect(resolveWysiwygSlashLiveKind("table")).toBeNull();
        expect(resolveWysiwygSlashLiveKind("callout-note")).toBeNull();
        expect(resolveWysiwygSlashLiveKind("callout-warning")).toBeNull();
        expect(resolveWysiwygSlashLiveKind("callout-tip")).toBeNull();
        expect(resolveWysiwygSlashLiveKind("emoji")).toBeNull();
        expect(resolveWysiwygSlashLiveKind("heading-2")).toBe("heading2");
        expect(resolveWysiwygSlashLiveKind("bulleted-list")).toBe("bulleted");
    });

    it("insertTextAtCaret replaces ::query in WYSIWYG DOM and persists across blur", () => {
        const ref = createRef<WysiwygEditorHandle | null>();
        const onInput = vi.fn();
        const onBlur = vi.fn();

        act(() => {
            root.render(
                <WysiwygEditor
                    ref={ref}
                    initialHtml="hello ::smi"
                    blockKind="p"
                    onInput={onInput}
                    onBlur={onBlur}
                    onKeyDown={() => {}}
                />
            );
        });

        act(() => {
            ref.current!.focus(11);
            ref.current!.insertTextAtCaret("😀", 5); // replaces "::smi"
        });

        expect(ref.current!.getMarkdown()).toBe("hello 😀");
        expect(onInput).toHaveBeenLastCalledWith("hello 😀", "hello 😀".length);

        // Also supports direct insertion with deleteCharsBefore=0 (the /emoji path).
        act(() => {
            ref.current!.insertTextAtCaret("🔥", 0);
        });
        expect(ref.current!.getMarkdown()).toBe("hello 😀🔥");

        const editorEl = container.querySelector<HTMLElement>(".wysiwyg-editor")!;
        act(() => {
            editorEl.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
        });
        expect(onBlur).toHaveBeenCalledWith("hello 😀🔥");
    });
});

describe("Report #3: opening a markdown file with 1./1. ordered list does not silently dirty or autosave", () => {
    it("does not invoke onInlineEditCommit or onInlineEditSave on mount", () => {
        vi.useFakeTimers();
        try {
            const onCommit = vi.fn();
            const onSave = vi.fn();
            act(() => {
                root.render(
                    <Markdown
                        text={"1. first\n1. second\n1. third"}
                        scrollable={false}
                        onInlineEditCommit={onCommit}
                        onInlineEditSave={onSave}
                        inlineEditAutosave
                    />
                );
            });
            act(() => {
                vi.advanceTimersByTime(2500);
            });
            expect(onCommit).not.toHaveBeenCalled();
            expect(onSave).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("Report #4: CJK IME composition guards in WysiwygEditor and makeInlineEditKeydown", () => {
    it("skips sentinel DOM mutation during compositionstart..compositionend and syncs on compositionend", () => {
        const ref = createRef<WysiwygEditorHandle | null>();
        const onInput = vi.fn();

        act(() => {
            root.render(
                <WysiwygEditor
                    ref={ref}
                    initialHtml="hello"
                    blockKind="p"
                    onInput={onInput}
                    onBlur={() => {}}
                    onKeyDown={() => {}}
                />
            );
        });

        const editorEl = container.querySelector<HTMLElement>(".wysiwyg-editor")!;
        const normalizeSpy = vi.spyOn(editorEl, "normalize");

        act(() => {
            ref.current!.focus(5);
            editorEl.dispatchEvent(new Event("compositionstart", { bubbles: true }));
            editorEl.textContent = "hellonihao";
            editorEl.dispatchEvent(new Event("input", { bubbles: true }));
        });

        expect(normalizeSpy).not.toHaveBeenCalled();
        expect(onInput).not.toHaveBeenCalled();

        act(() => {
            editorEl.textContent = "hello你好";
            editorEl.dispatchEvent(new Event("compositionend", { bubbles: true }));
        });

        expect(onInput).toHaveBeenCalled();
        expect(onInput.mock.calls.at(-1)?.[0]).toBe("hello你好");
    });

    it("makeInlineEditKeydown ignores Escape, Enter, and Backspace during IME composition (all 3 guards)", () => {
        const commit = vi.fn();
        const cancel = vi.fn();
        const onSplitCaret = vi.fn();
        const onNavigateUp = vi.fn();
        const handler = makeInlineEditKeydown({ commit, cancel, onSplitCaret, onNavigateUp });

        const makeSynthetic = (key: string, opts: { isComposing?: boolean; keyCode?: number } = {}) =>
            ({
                key,
                keyCode: opts.keyCode ?? 0,
                metaKey: false,
                ctrlKey: false,
                shiftKey: false,
                currentTarget: { value: "" },
                nativeEvent: { isComposing: Boolean(opts.isComposing) },
                preventDefault: vi.fn(),
                stopPropagation: vi.fn(),
            }) as unknown as React.KeyboardEvent<HTMLElement>;

        handler(makeSynthetic("Escape", { isComposing: true }));
        handler(makeSynthetic("Escape", { keyCode: 229 }));
        handler(makeSynthetic("Enter", { isComposing: true }));
        handler(makeSynthetic("Enter", { keyCode: 229 }));
        handler(makeSynthetic("Process"));
        handler(makeSynthetic("Backspace", { keyCode: 229 }));

        expect(cancel).not.toHaveBeenCalled();
        expect(commit).not.toHaveBeenCalled();
        expect(onSplitCaret).not.toHaveBeenCalled();
        expect(onNavigateUp).not.toHaveBeenCalled();

        // Non-composing Escape still cancels normally.
        const realEsc = makeSynthetic("Escape");
        handler(realEsc);
        expect(cancel).toHaveBeenCalledTimes(1);
    });
});
