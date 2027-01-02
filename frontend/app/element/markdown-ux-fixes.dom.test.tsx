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
import { TableBlock, TableEditContext, type TableCellFocus } from "./block-editor/components/table-block";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { CodeBlock, findVisibleSourceLineAtOffset, Markdown, resolveWysiwygSlashLiveKind } from "./markdown";
import { loadEmojiCatalog } from "./markdown-transform/emoji";
import { resolveMarkdownImageFullPath } from "./markdown-util";
import { InlineEditOverlay, makeInlineEditKeydown, useInlineEdit } from "./markdown-inline-edit";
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

describe("Report #5: TableBlock maxCol includes the last column", () => {
    it("Tab reaches the last column and ArrowDown stays in the last column", () => {
        const tableMd = "| A | B | C |\n| - | - | - |\n| 1 | 2 | 3 |";
        const pendingFocusRef: { current: TableCellFocus | null } = { current: null };
        const commitFullText = vi.fn();

        const tableProps = {
            node: { position: { start: { line: 1 }, end: { line: 3 } } },
            children: (
                <>
                    <thead>
                        <tr>
                            <th>A</th>
                            <th>B</th>
                            <th>C</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td>1</td>
                            <td>2</td>
                            <td>3</td>
                        </tr>
                    </tbody>
                </>
            ),
        } as unknown as React.HTMLAttributes<HTMLTableElement>;

        act(() => {
            root.render(
                <TableEditContext.Provider
                    value={{ getFullText: () => tableMd, commitFullText, pendingFocusRef }}
                >
                    <TableBlock props={tableProps} collapsed={false} onToggle={() => {}} />
                </TableEditContext.Provider>
            );
        });

        const headerCells = container.querySelectorAll<HTMLElement>("th");
        expect(headerCells.length).toBe(3);

        // Activate middle column (0, 1) and press Tab -> must land on last column (0, 2).
        act(() => {
            headerCells[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        });
        act(() => {
            headerCells[1].dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
        });
        expect(pendingFocusRef.current).toEqual({ line: 1, row: 0, col: 2 });

        // Activate last column (0, 2), collapse selection at end, press ArrowDown -> must stay in col 2 (1, 2).
        pendingFocusRef.current = null;
        act(() => {
            headerCells[2].dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
            const range = document.createRange();
            range.setStart(headerCells[2].lastChild!, headerCells[2].textContent!.length);
            range.collapse(true);
            const sel = window.getSelection()!;
            sel.removeAllRanges();
            sel.addRange(range);
        });
        act(() => {
            headerCells[2].dispatchEvent(
                new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })
            );
        });
        expect(pendingFocusRef.current).toEqual({ line: 1, row: 1, col: 2 });
    });
});

describe("Report #6: TableBlock removes capture-phase window listeners and avoids full-doc parse on pointermove", () => {
    it("removes scroll capture listener on unmount and never calls getFullText during pointermove", () => {
        const removeSpy = vi.spyOn(window, "removeEventListener");
        const getFullText = vi.fn(() => "| A | B |\n| - | - |\n| 1 | 2 |");
        const pendingFocusRef: { current: TableCellFocus | null } = { current: null };

        const tableProps = {
            node: { position: { start: { line: 1 }, end: { line: 3 } } },
            children: (
                <>
                    <thead>
                        <tr>
                            <th>A</th>
                            <th>B</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td>1</td>
                            <td>2</td>
                        </tr>
                    </tbody>
                </>
            ),
        } as unknown as React.HTMLAttributes<HTMLTableElement>;

        act(() => {
            root.render(
                <TableEditContext.Provider
                    value={{ getFullText, commitFullText: vi.fn(), pendingFocusRef }}
                >
                    <TableBlock props={tableProps} collapsed={false} onToggle={() => {}} />
                </TableEditContext.Provider>
            );
        });

        const cell = container.querySelector<HTMLElement>("td")!;
        for (let i = 0; i < 20; i++) {
            act(() => {
                cell.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 50 + i, clientY: 50 }));
            });
        }
        expect(getFullText).not.toHaveBeenCalled();

        act(() => {
            root.render(<div />);
        });
        const scrollRemovals = removeSpy.mock.calls.filter(
            ([type, _fn, opts]) => type === "scroll" && (opts === true || (typeof opts === "object" && opts?.capture === true))
        );
        expect(scrollRemovals.length).toBeGreaterThanOrEqual(1);
        removeSpy.mockRestore();
    });
});

describe("Report #7: read-only Markdown disables TableEditContext so tables are non-editable", () => {
    it("does not turn cells contentEditable or duplicate table children when onInlineEditCommit is omitted", () => {
        act(() => {
            root.render(
                <Markdown text={"| a | b |\n| - | - |\n| 1 | 2 |"} scrollable={false} />
            );
        });

        expect(container.querySelectorAll("thead").length).toBe(1);
        expect(container.querySelector(".tb-wrapper")).toBeNull();
        const td = container.querySelector<HTMLElement>("td")!;
        expect(td).not.toBeNull();
        act(() => {
            td.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        });
        expect(td.getAttribute("contenteditable")).not.toBe("true");
        expect(document.body.querySelector(".tb-pill")).toBeNull();
    });
});

describe("Report #8: WysiwygEditor.applyLiveKind to list keeps block editable and places caret in <li>", () => {
    it("keeps contentEditable active and puts selection inside the new <li>", () => {
        const ref = createRef<WysiwygEditorHandle | null>();
        act(() => {
            root.render(
                <WysiwygEditor
                    ref={ref}
                    initialHtml="item text"
                    blockKind="p"
                    onInput={() => {}}
                    onBlur={() => {}}
                    onKeyDown={() => {}}
                />
            );
        });

        act(() => {
            ref.current!.applyLiveKind("bulleted");
        });

        const editorEl = container.querySelector<HTMLElement>(".wysiwyg-editor")!;
        const li = editorEl.querySelector("li")!;
        expect(li).not.toBeNull();
        expect(editorEl.getAttribute("contenteditable")).toBe("true");
        const sel = window.getSelection();
        expect(sel?.rangeCount).toBeGreaterThan(0);
        expect(li.contains(sel!.anchorNode)).toBe(true);
        expect(ref.current!.getMarkdown()).toBe("- item text");
    });
});

describe("Report #9: useInlineEdit anchor-hide effect does not churn classes on every draft keystroke", () => {
    it("does not remove/re-add inline-edit-hidden when draftText updates", () => {
        const viewport = document.createElement("div");
        const renderRoot = document.createElement("div");
        renderRoot.className = "markdown-render-root";
        const para = document.createElement("div");
        para.className = "paragraph";
        para.dataset.sourceLine = "1";
        para.textContent = "hello";
        renderRoot.appendChild(para);
        viewport.appendChild(renderRoot);
        document.body.appendChild(viewport);

        const getViewportEl = () => viewport;
        let api: ReturnType<typeof useInlineEdit> | null = null;
        function Harness() {
            const hook = useInlineEdit({
                fullText: "hello",
                onCommit: () => {},
                getViewportEl,
            });
            api = hook;
            return null;
        }

        const origRangeRect = Range.prototype.getBoundingClientRect;
        Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20);
        try {
            act(() => {
                root.render(<Harness />);
            });
            act(() => {
                api!.beginEdit("p", 1, para);
            });
            expect(para.classList.contains("inline-edit-hidden")).toBe(true);

            const removeSpy = vi.spyOn(para.classList, "remove");
            const addSpy = vi.spyOn(para.classList, "add");
            for (let i = 0; i < 10; i++) {
                act(() => {
                    api!.setDraftText(`hello ${i}`);
                });
            }
            expect(removeSpy).not.toHaveBeenCalled();
            expect(addSpy).not.toHaveBeenCalled();
        } finally {
            Range.prototype.getBoundingClientRect = origRangeRect;
            viewport.remove();
        }
    });
});

describe("Report #10: findVisibleSourceLineAtOffset uses O(log N) layout reads", () => {
    it("finds the visible source line in 2000 elements with logarithmic getBoundingClientRect calls", () => {
        let rectReads = 0;
        const scrollOffset = 30000;
        const elems = Array.from({ length: 2000 }, (_, i) => {
            const el = document.createElement("div");
            el.dataset.sourceLine = String(i + 1);
            el.getBoundingClientRect = () => {
                rectReads++;
                return new DOMRect(0, i * 20 - scrollOffset, 500, 20);
            };
            return el;
        });

        // viewportTop = 0, topOffset = 24 -> elem i=1501 has top = 30020 - 30000 = 20 <= 24; i=1502 has top = 40 > 24.
        const line = findVisibleSourceLineAtOffset(elems, 0, 24);
        expect(line).toBe(1502); // 1-based line = index 1501 + 1
        expect(rectReads).toBeLessThan(25);

        // Edge case: all elements below topOffset -> returns first line.
        const firstLine = findVisibleSourceLineAtOffset(elems, -50000, 24);
        expect(firstLine).toBe(1);
    });
});

describe("Report #11: Callout emoji picker supports search input and arrow-key navigation", () => {
    it("updates search query and moves active highlight when interacting with callout emoji picker", async () => {
        await loadEmojiCatalog();
        const origScrollIntoView = Element.prototype.scrollIntoView;
        const origIO = globalThis.IntersectionObserver;
        Element.prototype.scrollIntoView = vi.fn();
        globalThis.IntersectionObserver = class {
            observe() {}
            disconnect() {}
            unobserve() {}
        } as unknown as typeof IntersectionObserver;
        try {
            act(() => {
                root.render(
                    <Markdown
                        text={"> [!NOTE]\n> Callout body"}
                        scrollable={false}
                        onInlineEditCommit={vi.fn()}
                    />
                );
            });

            const triggerBtn = container.querySelector<HTMLButtonElement>(".markdown-alert-emoji-btn");
            expect(triggerBtn).not.toBeNull();
            act(() => {
                triggerBtn!.click();
            });

            const searchInput = document.body.querySelector<HTMLInputElement>(".markdown-emoji-search");
            expect(searchInput).not.toBeNull();

            // Simulate typing "fire" into the controlled React input.
            const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
            act(() => {
                valueSetter.call(searchInput, "fire");
                searchInput!.dispatchEvent(new Event("input", { bubbles: true }));
            });
            expect(searchInput!.value).toBe("fire");

            const itemsBefore = document.body.querySelectorAll<HTMLButtonElement>(".markdown-emoji-item");
            expect(itemsBefore.length).toBeGreaterThan(1);
            expect(itemsBefore[0].classList.contains("is-active")).toBe(true);

            act(() => {
                searchInput!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
            });
            const itemsAfter = document.body.querySelectorAll<HTMLButtonElement>(".markdown-emoji-item");
            expect(itemsAfter[1].classList.contains("is-active")).toBe(true);
        } finally {
            Element.prototype.scrollIntoView = origScrollIntoView;
            globalThis.IntersectionObserver = origIO;
        }
    });
});

describe("Report #12: Presentation mode exits on Escape/fullscreenchange and prevents scroll on Ctrl/Cmd+wheel", () => {
    it("invokes onExitPresentationMode on fullscreenchange and Escape, and handles non-passive Ctrl/Cmd+wheel zoom", () => {
        const onExit = vi.fn();
        act(() => {
            root.render(
                <Markdown
                    text="# Slide 1"
                    scrollable={false}
                    presentationMode={true}
                    onExitPresentationMode={onExit}
                />
            );
        });

        const mdRoot = container.querySelector<HTMLElement>(".markdown.markdown-presentation")!;
        expect(mdRoot).not.toBeNull();

        // Ctrl+wheel zoom up must preventDefault and bump --markdown-font-size to 110%.
        const ctrlWheel = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true, bubbles: true });
        act(() => {
            mdRoot.dispatchEvent(ctrlWheel);
        });
        expect(ctrlWheel.defaultPrevented).toBe(true);
        expect(mdRoot.style.getPropertyValue("--markdown-font-size")).toBe("110%");

        // Cmd+wheel zoom down must also work (macOS).
        const metaWheel = new WheelEvent("wheel", { deltaY: 100, metaKey: true, cancelable: true, bubbles: true });
        act(() => {
            mdRoot.dispatchEvent(metaWheel);
        });
        expect(metaWheel.defaultPrevented).toBe(true);
        expect(mdRoot.style.getPropertyValue("--markdown-font-size")).toBe("100%");

        // Browser fullscreen exit (fullscreenElement === null) calls onExitPresentationMode.
        act(() => {
            document.dispatchEvent(new Event("fullscreenchange"));
        });
        expect(onExit).toHaveBeenCalledTimes(1);

        // Escape key also calls onExitPresentationMode.
        act(() => {
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        expect(onExit).toHaveBeenCalledTimes(2);
    });
});

describe("Report #13: MarkdownImg path resolution, broken-image context menu, lazy loading, and HiDPI resize", () => {
    it("resolveMarkdownImageFullPath keeps Windows drive paths untouched and resolves relative paths", () => {
        expect(resolveMarkdownImageFullPath("C:\\Users\\nita\\pic.png", "/docs")).toBe("C:\\Users\\nita\\pic.png");
        expect(resolveMarkdownImageFullPath("C:/Users/nita/pic.png", "/docs")).toBe("C:/Users/nita/pic.png");
        expect(resolveMarkdownImageFullPath("/abs/pic.png", "/docs")).toBe("/abs/pic.png");
        expect(resolveMarkdownImageFullPath("https://x.dev/a.png", "/docs")).toBe("https://x.dev/a.png");
        expect(resolveMarkdownImageFullPath("assets/pic.png", "/docs")).toBe("/docs/assets/pic.png");
    });

    it("broken image exposes edit/delete context menu and loaded image uses lazy loading + rendered offsetWidth for resize", () => {
        const showMenuSpy = vi.fn();
        const getInstanceSpy = vi
            .spyOn(ContextMenuModel, "getInstance")
            .mockReturnValue({ showContextMenu: showMenuSpy } as unknown as ContextMenuModel);
        const onCommit = vi.fn();
        try {
            act(() => {
                root.render(
                    <Markdown
                        text="![demo](https://example.com/pic.png)"
                        scrollable={false}
                        resolveOpts={{ connName: "local", baseDir: "/docs" }}
                        onInlineEditCommit={onCommit}
                    />
                );
            });

            const img = container.querySelector<HTMLImageElement>("img.markdown-img-clickable")!;
            expect(img).not.toBeNull();
            expect(img.getAttribute("loading")).toBe("lazy");
            expect(img.getAttribute("decoding")).toBe("async");

            // Simulate CSS-constrained HiDPI image: displayed 400x200, natural 1600x800.
            Object.defineProperty(img, "offsetWidth", { configurable: true, value: 400 });
            Object.defineProperty(img, "offsetHeight", { configurable: true, value: 200 });
            Object.defineProperty(img, "naturalWidth", { configurable: true, value: 1600 });
            Object.defineProperty(img, "naturalHeight", { configurable: true, value: 800 });

            const wrapper = img.parentElement!;
            act(() => {
                wrapper.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
            });
            const handle = container.querySelector<HTMLElement>(".markdown-img-resize-handle")!;
            expect(handle).not.toBeNull();

            act(() => {
                handle.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 100, clientY: 100 }));
            });
            act(() => {
                window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 110, clientY: 100 }));
                window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
            });
            expect(onCommit).toHaveBeenCalledWith("![demo](https://example.com/pic.png =410x205)");

            // Trigger image load error -> broken placeholder must still open context menu with edit/delete.
            act(() => {
                img.dispatchEvent(new Event("error"));
            });
            const errSpan = container.querySelector<HTMLElement>(".markdown-img-error")!;
            expect(errSpan).not.toBeNull();
            act(() => {
                errSpan.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
            });
            expect(showMenuSpy).toHaveBeenCalledTimes(1);
            const menuItems = showMenuSpy.mock.calls[0][0];
            expect(menuItems.length).toBeGreaterThanOrEqual(4);
        } finally {
            getInstanceSpy.mockRestore();
        }
    });
});

describe("Report #18: CodeBlock null children safety and non-builtin language preservation in edit header", () => {
    it("renders CodeBlock with null children without throwing", () => {
        expect(() => {
            act(() => {
                root.render(<CodeBlock>{null}</CodeBlock>);
            });
        }).not.toThrow();
        expect(container.querySelector("pre.codeblock")).not.toBeNull();
    });

    it("preserves non-builtin fence language (e.g. cpp) in CodeBlockEditHeader select", () => {
        const codeEditorRef = createRef<CodeEditorHandle | null>();
        const textareaRef = createRef<HTMLTextAreaElement | null>();

        act(() => {
            root.render(
                <InlineEditOverlay
                    overlayRect={{ top: 20, left: 20, width: 400, height: 80 }}
                    blockKind="code"
                    sessionKey="code:1:3"
                    draftText="int main() {}"
                    textareaRef={textareaRef}
                    codeEditorRef={codeEditorRef}
                    codeLanguage="cpp"
                    onApplyLanguage={() => {}}
                    onTextChange={() => {}}
                    onKeyDown={() => {}}
                    onBlur={() => {}}
                />
            );
        });

        const select = document.body.querySelector<HTMLSelectElement>(".codeblock-lang-select")!;
        expect(select).not.toBeNull();
        expect(select.value).toBe("cpp");
    });
});
