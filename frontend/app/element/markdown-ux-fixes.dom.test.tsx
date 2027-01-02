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
import { InlineEditOverlay } from "./markdown-inline-edit";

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
