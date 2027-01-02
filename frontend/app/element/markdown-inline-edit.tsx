// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { isBlockEditorFeatureEnabled } from "@/app/element/block-editor/flags";
import { rewriteDraftFirstLine } from "@/app/element/markdown-transform/block-type";
import { inlineEditingActiveAtom } from "@/app/view/preview/preview-shared-draft";
import { globalStore } from "@/store/jotaiStore";
import { useAtom } from "jotai";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import type { CodeEditorHandle } from "./content-editable-code-editor";
import ContentEditableCodeEditor from "./content-editable-code-editor";
import { WysiwygEditor, type WysiwygEditorHandle } from "./wysiwyg-editor";

// ---------------------------------------------------------------------------
// Inline-edit debug log. Enable by setting `localStorage.snorkelingInlineEditDebug = "1"` in
// devtools then open a markdown preview and double-click a block. Every measure / state write /
// scroll listener hit / target-lost event is emitted to both console.info and a ring buffer
// on window.__inlineEditLog so the running trace can be copied out for analysis. Disable by
// clearing the localStorage key. Cheap when off — single key read + early return.
// ---------------------------------------------------------------------------

type InlineEditLogEntry = { t: number; seq: number; msg: string; details: Record<string, unknown> };

/** 调试日志专用的安全数字格式化：undefined/NaN/Infinity 一律降级成 "?"，绝不让 log 崩 app。 */
function fmtPx(v: unknown): string {
    return typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : "?";
}

function isInlineEditDebugEnabled(): boolean {
    return typeof window !== "undefined" && window.localStorage?.getItem("snorkelingInlineEditDebug") === "1";
}

const INLINE_EDIT_LOG_BUF: InlineEditLogEntry[] = [];
let INLINE_EDIT_LOG_SEQ = 0;

if (typeof window !== "undefined") {
    // Expose the ring buffer on window so a devtools console copy of `__inlineEditLog` yields
    // the post-mortem. Buffer caps at 500 entries (≈ ~30s of a hot flicker loop) and overwrites
    // oldest on overflow so memory is bounded.
    (window as any).__inlineEditLog = INLINE_EDIT_LOG_BUF;
    (window as any).__inlineEditLogClear = () => {
        INLINE_EDIT_LOG_BUF.length = 0;
        INLINE_EDIT_LOG_SEQ = 0;
    };
}

export function inlineEditDebug(msg: string, details: Record<string, unknown> = {}) {
    if (!isInlineEditDebugEnabled()) {
        return;
    }
    const entry: InlineEditLogEntry = {
        t: typeof performance !== "undefined" ? performance.now() : 0,
        seq: INLINE_EDIT_LOG_SEQ++,
        msg,
        details,
    };
    INLINE_EDIT_LOG_BUF.push(entry);
    if (INLINE_EDIT_LOG_BUF.length > 500) {
        INLINE_EDIT_LOG_BUF.shift();
    }
    console.info("[inline-edit]", msg, details);
}

/**
 * 找到“真正承载文本”的那个元素，用它的 computed style 做快照。
 *
 * 直接拿块的根元素会漏掉差异，因为排版常在内层：
 * - `<pre>` 的文本在 `<code>`（行高/字号/颜色都定义在 code 上）→ 取 pre 会拿到错误的行高
 * - `<blockquote>` / `<td>` 的文本在内层 <p> / 自身，缩进与 padding 定义在外层
 * - `<li>` 例外：缩进在 li 自己身上，必须取 li，否则列表文本会左移
 */
function resolveTextElement(el: HTMLElement): HTMLElement {
    if (el.tagName === "PRE") {
        return el.querySelector("code") ?? el;
    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode()) != null) {
        if ((node.nodeValue ?? "").trim() !== "") {
            return (node.parentElement as HTMLElement) ?? el;
        }
    }
    return el;
}

/**
 * Snapshot the rendered block's typography so the editing textarea can inherit it. Read
 * once at edit-open; a stale snapshot is fine because the block's own style is static for
 * the session's lifetime (its CSS derives from the kind, not per-keystroke state).
 *
 * 除字体外还必须复制 **内边距**（决定文本起点）与 **折行行为**（决定换行位置）：
 * 少了 padding，引用/代码块/列表进入编辑时文字会水平错位；少了 overflow-wrap/word-break，
 * 长 URL/长单词的折行位置会和渲染态不一致。
 *
 * 注意 white-space **不复制**：textarea 必须保持 `pre-wrap` 才能保留源码里的多行与行内空格，
 * 渲染态的 `normal` 用在源码编辑上会把多行挤成一行。
 */
function captureBlockTypography(blockEl: HTMLElement): React.CSSProperties {
    const el = resolveTextElement(blockEl);
    const cs = getComputedStyle(el);
    // 内边距以「锚点块自身的 computed padding」为准，再补一层嵌套缩进。
    // 为什么不直接用文本元素的矩形差值：文本常是 inline 元素（pre > code），inline 的
    // getBoundingClientRect 是“文字墨迹”（高度 = 字体内容区，不含半行距），用它算右/下
    // 内边距会得到荒谬的值（实测右侧差出 300px）。只有“文本元素相对内容区起点的额外
    // 缩进”（嵌套 li / p 的 margin）才需要叠加，垂直方向同理只对 block 级文本叠加。
    const blockCs = getComputedStyle(blockEl);
    const blockRect = blockEl.getBoundingClientRect();
    const textRect = el.getBoundingClientRect();
    const px = (v: number) => (Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0);
    const num = (v: string) => parseFloat(v) || 0;
    const blockPadTop = num(blockCs.paddingTop);
    const blockPadRight = num(blockCs.paddingRight);
    const blockPadBottom = num(blockCs.paddingBottom);
    const blockPadLeft = num(blockCs.paddingLeft);
    // inline 文本（code/span）的 rect.top 已含半行距，垂直方向直接用块的 padding
    const isInlineText = cs.display.startsWith("inline");
    const extraLeft = Math.max(0, textRect.left - (blockRect.left + blockPadLeft));
    const topOffset = isInlineText ? blockPadTop : Math.max(0, textRect.top - blockRect.top);
    return {
        fontFamily: cs.fontFamily,
        fontSize: cs.fontSize,
        fontWeight: cs.fontWeight as React.CSSProperties["fontWeight"],
        fontStyle: cs.fontStyle as React.CSSProperties["fontStyle"],
        lineHeight: cs.lineHeight,
        letterSpacing: cs.letterSpacing,
        // 文本起点与垂直位置：与渲染态逐像素对齐
        paddingTop: px(topOffset),
        paddingRight: px(blockPadRight),
        paddingBottom: px(blockPadBottom),
        paddingLeft: px(blockPadLeft + extraLeft),
        // 折行行为：与渲染态一致，长串/URL 才不会换到别的位置
        overflowWrap: cs.overflowWrap as React.CSSProperties["overflowWrap"],
        wordBreak: cs.wordBreak as React.CSSProperties["wordBreak"],
        lineBreak: cs.lineBreak as React.CSSProperties["lineBreak"],
        textIndent: cs.textIndent,
        wordSpacing: cs.wordSpacing,
        textAlign: cs.textAlign as React.CSSProperties["textAlign"],
        textTransform: cs.textTransform as React.CSSProperties["textTransform"],
        fontVariantLigatures: cs.fontVariantLigatures as React.CSSProperties["fontVariantLigatures"],
        // textarea 固有：显式写出，避免被主题/UA 样式改写
        whiteSpace: "pre-wrap",
    };
}

/**
 * Block kinds the inline editor knows how to open. Each maps to a renderer-emitted block: the
 * block's DOM carries data-source-line + data-source-line-end so the editor can slice the
 * matching source range. Add a new kind in three places:
 *   1) here in the union,
 *   2) in markdown.tsx's dblclick handler (tag/class → blockKind branch),
 *   3) optional CSS in markdown.scss keyed on `.inline-edit-overlay[data-block-kind="..."]`
 *      if the textarea should match the rendered block's typography (e.g. `code` → monospace).
 */
export type InlineEditBlockKind = "p" | "h" | "list" | "quote" | "table" | "code" | "blank" | "hr";

// Blocks that can participate in WYSIWYG contentEditable editing (方案 08).
// Table and code have their own dedicated WYSIWYG editors (TableBlock /
// ContentEditableCodeEditor); these prose kinds get the generic WYSIWYG editor.
export type WysiwygEligibleKind = "p" | "h" | "list" | "quote" | "blank";

export type InlineEditSession = {
    blockKind: InlineEditBlockKind;
    /** 1-based, inclusive, original text coordinate (NOT transformedText). */
    startLine: number; /**
     * 1-based, inclusive. Equal to startLine for single-line blocks (h without trailing
     * soft-break). Paragraphs (and soft-broken headings) render one visual block across multiple
     * source lines once remarkSoftBreaks merges them — this endLine brackets that range so the
     * initial draft and the commit-replaced slice both cover the whole visual block, not just
     * its first line. Without it a paragraph like
     *   "line A\nline B" (one <p>, two source lines) would lose "line B" on edit open.
     */
    endLine: number;
    /** Original segment text captured when entering edit — used for cancel/Revert + initial draft. */
    initialContent: string;
    /** DOM element we anchored on; kept hidden (visibility:hidden) while textarea is mounted. */
    targetEl: HTMLElement;
    /**
     * Typography snapshot of the rendered block (getComputedStyle at edit-open time). The
     * overlay textarea inherits these so typing looks pixel-identical to reading — no font
     * size/line-height jump when entering or leaving edit ("zero layout shift").
     */
    typography?: React.CSSProperties;
    /**
     * Optional caret position (0-based char offset into the draft text). When present the
     * textarea caret lands here instead of select-all — the single-click-to-edit path maps
     * the click's clientX/Y to a draft offset so the cursor goes where the user clicked.
     */
    caretOffset?: number;
    /**
     * Insert mode: instead of replacing [startLine..endLine] on commit, insert the draft
     * as a NEW block just before ("before") or after ("after") the anchor line, separated
     * by a blank line so it renders as its own block. Used by the block-edge insert buttons.
     */
    insertMode?: "before" | "after";
    /**
     * Optional: called on Esc/cancel to REVERT the document to its pre-edit state. Used by
     * the "click insert / Enter split" flows, which COMMIT the new row immediately (so the
     * user sees it appear) and only keep an editor on top for typing — Esc discards the
     * whole insert instead of just closing the editor.
     */
    insertRevert?: () => void;
    /**
     * WYSIWYG editing (方案 08): when set, the overlay renders the block's RENDERED HTML
     * in a contentEditable editor instead of a raw-markdown textarea. The editor mirrors
     * its serialized markdown into draftText on every input so the text-based command
     * machinery (slash palette, inline styles, Enter split) keeps working unchanged.
     */
    wysiwyg?: boolean;
    /**
     * Rendered HTML clone seeded into the WYSIWYG editor (no block markers: a heading
     * renders as its title text, a list as its <li>s, a quote as its inner content).
     * Captured from the anchored block's DOM at beginEdit time.
     */
    wysiwygHtml?: string;
    /** Heading level (1-6) for WYSIWYG heading blocks, read from the rendered class is-N. */
    wysiwygHeadingLevel?: number;
    /**
     * Marker column width (px) measured from the rendered list — see `resolveListIndentPx`.
     * The overlay reserves this band on its left and the WYSIWYG root pads its content by it,
     * so the editor's first text character lands exactly where the rendered text starts.
     */
    listIndentPx?: number;
    /**
     * 列表缩进语义。"first-line" = 折叠式有序项：首行缩进、续行贴 li 左边
     * （见 resolveListContinuation）。缺省 = 悬挂缩进（两行都对齐文字起点）。
     */
    listIndentMode?: "first-line";
    /** "first-line" 模式下 marker 起点相对 li 内容盒左边的偏移（px）。 */
    listMarkerOffsetPx?: number;
    /**
     * Preserved original list marker for WYSIWYG list blocks: the bullet char
     * ("-" | "*" | "+") or the ordered counter head ("1." | "1)"). Kept so commit
     * serialization re-emits the author's marker style, keeping git diffs minimal.
     */
    wysiwygListMarker?: string;
    /**
     * Placeholder-row session: the editor sits on a single blank row that was already
     * pre-inserted into the document (the immediate "click insert / Enter split" feedback
     * row). On commit the draft REPLACES that row and separator blanks are added/deduped
     * so the result is exactly one new block; on an empty commit (blur without typing) the
     * whole pre-insert is reverted via insertRevert so nothing is left behind.
     */
    placeholder?: boolean;
    /**
     * Inline-placeholder variant for plain <p> anchors: the pre-inserted row sits INSIDE
     * the paragraph (directly above/below its content), and on commit the draft replaces it
     * with NO separator blanks — the paragraph's original separator blanks still bracket
     * the whole paragraph, so the result is a soft-broken new line flush with the paragraph
     * (zero stray blank rows, unlike block-level inserts).
     */
    placeholderInline?: boolean;
    /**
     * Enter-split continuation placeholder: the document already carries committed content
     * from the same gesture (the line above this row). An empty commit (blur/Ctrl+S) must keep
     * the committed content instead of firing insertRevert — which would erase it, and then
     * Save would persist the erased text ("typed a line, Enter, Save → content disappears").
     */
    placeholderKeepOnEmpty?: boolean;
    /**
     * Dynamic placeholder text for slash command format selection. When present, this
     * overrides the default placeholderForBlockKind() value. Used by slash commands to
     * show format-specific hints like "Heading 1" while the user types.
     */
    dynamicPlaceholder?: string;
};

// Fallback selector used to re-locate a block within the viewport by start line when the
// initially-anchored element is gone (e.g. its list was re-rendered or replaced during edit).
// Keep it block-kind-agnostic — any renderer-emitted block carries data-source-line — so list /
// table / code blocks introduced after M1 resolve from the same path without a per-kind map.
function fallbackSelector(startLine: number): string {
    return `.markdown-render-root [data-source-line="${startLine}"]`;
}

export function resolveInlineEditTarget(
    viewport: HTMLElement,
    session: Pick<InlineEditSession, "blockKind" | "startLine" | "targetEl">
): HTMLElement | null {
    if (session.targetEl.isConnected && viewport.contains(session.targetEl)) {
        return session.targetEl;
    }
    return viewport.querySelector<HTMLElement>(fallbackSelector(session.startLine));
}

/**
 * Width (px) of the marker column that the rendered list reserves to the LEFT of its item's
 * text. `list-style-position: outside` paints the number/bullet in that band, which lives
 * outside the `<li>`'s own border box (`<ol>`/`<ul>` margin-left + padding-left) — so an editor
 * overlay anchored exactly at `li.left` has no room for it and the marker either gets clipped
 * or lands on top of the text.
 *
 * The value is MEASURED from the rendered tree instead of hardcoding `1.5em`, so theme / font
 * size changes carry over automatically. Returns 0 for non-list kinds.
 */
export function resolveListIndentPx(targetEl: HTMLElement, blockKind: InlineEditBlockKind): number {
    if (blockKind !== "list") {
        return 0;
    }
    const owner =
        targetEl.tagName === "LI"
            ? targetEl.parentElement?.closest<HTMLElement>("ol, ul")
            : targetEl.closest<HTMLElement>("ol, ul");
    if (owner == null) {
        return 0;
    }
    const cs = getComputedStyle(owner);
    const raw = (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.paddingLeft) || 0);
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
}

/**
 * Horizontal offset (px) from the anchored block's left edge to the FIRST CHARACTER of its text.
 *
 * Measured with a Range over the first non-empty text node, NOT from the anchor's box + padding:
 *   - a list anchor can be the whole `<ol>`/`<ul>` (items owning a nested sublist promote to
 *     their parent list) while the text starts one level deeper;
 *   - a collapsible ordered item draws its number as an inline `::before` INSIDE the summary
 *     content, so the text ink starts one marker width right of that element's box.
 * Both cases make a box-based measurement land the editor text on the wrong x (measured residue:
 * 2px for whole-list anchors, 13px for collapsible items).
 */
/**
 * 折叠式有序列表项的"续行展平"几何。
 *
 * 渲染态结构（CDP 实测）：
 *   li.ordered-list-collapsible             left = 44   <- li 内容盒左边
 *     .ordered-list-summary-row (flex)
 *       button.ordered-list-collapse-button   left = 40
 *       .ordered-list-summary-content         left = 64   <- ::before 画 "1."，推进 13.03 -> 文字 77.03
 *     .ordered-list-collapse-body            left = 44   <- 续行从这里开始
 *
 * 所以这类条目是**首行缩进**（首行 77，续行回到 44），不是悬挂缩进（两行都在 77）。
 * 编辑器若沿用悬挂缩进模型，续行会右移 firstLineIndent px —— 实测 33px，这正是
 * ol-collapsible 一直红着的真正原因（早期误判为 2px / 38px）。
 *
 * 返回 null = 不是折叠式条目，调用方保持原有悬挂缩进逻辑。
 */
export function resolveListContinuation(
    targetEl: HTMLElement,
    blockKind: InlineEditBlockKind,
): { firstLineIndent: number; markerOffset: number; liLeft: number; liWidth: number } | null {
    if (blockKind !== "list") {
        return null;
    }
    const li = targetEl.tagName === "LI" ? targetEl : targetEl.querySelector<HTMLElement>("li");
    if (li == null) {
        return null;
    }
    const summary = li.querySelector<HTMLElement>(".ordered-list-summary-content");
    if (summary == null) {
        return null;
    }
    const liRect = li.getBoundingClientRect();
    const cs = getComputedStyle(li);
    const liLeft = liRect.left + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.paddingLeft) || 0);

    const walker = document.createTreeWalker(summary, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode()) != null) {
        if ((node.nodeValue ?? "").trim() !== "") {
            break;
        }
    }
    if (node == null) {
        return null;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    const round = (v: number) => Math.round(v * 100) / 100;
    const firstLineIndent = round(range.getBoundingClientRect().left - liLeft);
    const markerOffset = round(summary.getBoundingClientRect().left - liLeft);
    if (!Number.isFinite(firstLineIndent) || firstLineIndent <= 0) {
        return null;
    }
    // liLeft 是**内容盒**左边（续行/首行缩进的共同基准）；li 自身的 rect.left 会差一个
    // padding/border（实测 2px），拿它当锚点会让整块左移 2px。
    return {
        firstLineIndent,
        markerOffset: Math.max(0, markerOffset),
        liLeft,
        liWidth: liRect.right - liLeft,
    };
}

export function resolveTextOffsetPx(targetEl: HTMLElement): number {
    const base = targetEl.getBoundingClientRect().left;
    let inkLeft: number | null = null;
    const walker = document.createTreeWalker(targetEl, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode()) != null) {
        if ((node.nodeValue ?? "").trim() === "") {
            continue;
        }
        const range = document.createRange();
        range.selectNodeContents(node);
        const rect = range.getBoundingClientRect();
        if (Number.isFinite(rect.left) && rect.width >= 0) {
            inkLeft = rect.left;
        }
        break;
    }
    if (inkLeft == null) {
        // No text yet (empty block): fall back to the text element's box + its own padding.
        const textEl = resolveTextElement(targetEl);
        inkLeft = textEl.getBoundingClientRect().left + (parseFloat(getComputedStyle(textEl).paddingLeft) || 0);
    }
    const offset = inkLeft - base;
    return Number.isFinite(offset) && offset > 0 ? Math.round(offset * 100) / 100 : 0;
}

export type OverlayGeometry = { top: number; left: number; width: number; height: number };

/**
 * 折叠式有序项（首行缩进模式）的 overlay 锚点矩形。
 *
 * 必须是纯函数且显式逐字段拷贝：`getBoundingClientRect()` 返回的 DOMRect 的
 * top/left/width/height 是**原型上的 getter**，`{ ...rect, left, width }` 对象展开
 * 会丢掉 top/height（变成 undefined），下游 `.toFixed()` 直接抛错、错误边界把
 * 整个预览块整下。这是真实事故（ol-collapsible case），必须留回归单测。
 */
export function listAnchorRect(
    targetRect: Pick<DOMRect, "top" | "height">,
    continuation: { liLeft: number; liWidth: number }
): OverlayGeometry {
    return {
        top: targetRect.top,
        left: continuation.liLeft,
        width: continuation.liWidth,
        height: targetRect.height,
    };
}

export type OverlayGeometryInput = {
    kind: InlineEditBlockKind;
    targetRect: { top: number; left: number; width: number; height: number };
    /** `.markdown-render-root` rect (content area); null when the root is missing. */
    renderRect: { left: number; right: number; width: number } | null;
    viewportRect: { right: number };
    /** Marker column width for list kinds (see resolveListIndentPx). */
    listIndentPx?: number;
    /** Text offset inside the anchor for list kinds (see resolveTextOffsetPx). */
    listTextOffsetPx?: number;
    /** Heading only: text start left, i.e. after the collapse-chevron column. */
    headingTextLeft?: number | null;
};

/**
 * Pure overlay geometry (viewport coordinates). Extracted from `measureOverlay` so the
 * "where does the editor land" contract is unit-testable without a layout engine.
 *
 * Rules (each one exists to kill a specific reported jump):
 *   - left: anchored on the rendered block's own left edge. Headings use `.heading-title`'s
 *     left because `.heading` is a flex row whose first column is the collapse chevron (≈26px)
 *     — anchoring the whole row would shift the text left and swallow chevron clicks.
 *   - list: `left = targetLeft + textOffset - markerColumn`. The overlay pads its content by
 *     `markerColumn` and the first-level `<li>` pads by nothing, so the editor's first character
 *     lands on `targetLeft + textOffset` — exactly the rendered text's x. Shifting by the marker
 *     column (rather than by the text offset) is what gives the number/bullet room inside the
 *     overlay instead of clipping it at the left edge.
 *   - right edge: list blocks that are obviously narrower than the content area extend to the
 *     content area's right edge (typing continuity). Paragraphs/headings/quotes/code keep their
 *     own width — changing it would move their wrap points.
 *   - height: the rendered block's height. Consumed as `min-height` by the overlay; content is
 *     allowed to grow past it (auto-grow), which is what keeps multi-line lists uncut.
 */
export function resolveOverlayGeometry(input: OverlayGeometryInput): OverlayGeometry {
    const { kind, targetRect, renderRect, viewportRect } = input;
    const listIndentPx = kind === "list" ? Math.max(0, input.listIndentPx ?? 0) : 0;
    let left = input.headingTextLeft ?? targetRect.left;
    if (listIndentPx > 0) {
        left = targetRect.left + Math.max(0, input.listTextOffsetPx ?? 0) - listIndentPx;
        // Allow at most one marker column outside the content area (the marker band genuinely
        // lives there in the rendered tree), never further left than that.
        if (renderRect != null) {
            left = Math.max(left, renderRect.left - listIndentPx);
        }
    }
    left = Math.max(0, left);
    let right = targetRect.left + targetRect.width;
    if (renderRect != null && kind === "list" && targetRect.width < renderRect.width * 0.6) {
        right = renderRect.right;
    }
    const width = Math.max(0, Math.min(right - left, viewportRect.right - left));
    return { top: targetRect.top, left, width, height: targetRect.height };
}

/**
 * Pure intent detector for the preview click-to-edit gesture: is there an ACTIVE selection
 * right now? A `Range`-type selection means the user is selecting text (drag-select in flight
 * or just completed) and the click handler must NOT hijack it by opening the editor. The
 * selection-length heuristic in markdown.tsx catches selections that already grew; this
 * catches the residual cases (empty-text selects, drag still settling). Exported so the
 * drag-select suppression has a runnable contract in tests; `sel` is a minimal Selection-like
 * shape so jsdom/node tests can pass plain objects and `window.getSelection()` results both
 * fit.
 */
export function isSelectingRange(sel: { type?: string; rangeCount: number } | null): boolean {
    return sel != null && sel.rangeCount > 0 && sel.type === "Range";
}

/**
 * Replace an inclusive [startLine..endLine] range (1-based, original-coordinate) inside `text`
 * with `newSegment`. Lines outside the range are preserved verbatim, including EOL style:
 * we split on /\r\n|\n/ but always join with "\n". CRLF inputs will lose CR.
 * For markdown source the existing files are saved by Wave with "\n" so this is fine in practice.
 *
 * If newSegment is the empty string, the range is deleted (no empty line left behind unless
 * newSegment itself contains empty lines — caller's responsibility).
 */
export function replaceSourceRange(text: string, startLine: number, endLine: number, newSegment: string): string {
    const lines = text.split(/\r\n|\n/);
    const safeStart = Math.min(Math.max(1, Math.trunc(startLine)), lines.length || 1);
    const safeEnd = Math.max(safeStart, Math.min(Math.trunc(endLine), lines.length));
    const before = lines.slice(0, safeStart - 1);
    const after = lines.slice(safeEnd); // endLine is inclusive → slice from endLine (index endLine-1+1)
    const replacement = newSegment.length > 0 ? newSegment.split(/\r\n|\n/) : [];
    // Preserve the source file's dominant EOL. split swallowed every \r\n / \n, so re-join with
    // whichever style wins a simple count — without this, saving an Obsidian note that is entirely
    // CRLF would silently flatten every line to LF and flood the diff for a one-paragraph edit.
    // Mixed-EOL files resolve to the majority style; same heuristic most editors pick, and plenty
    // for the "edit one paragraph" path this function serves.
    const crlfCount = (text.match(/\r\n/g) || []).length;
    const lfCount = (text.match(/\n/g) || []).length;
    const eol = crlfCount > lfCount / 2 ? "\r\n" : "\n";
    return [...before, ...replacement, ...after].join(eol);
}

// ---------------------------------------------------------------------------
// WYSIWYG eligibility & seed HTML capture (方案 08)
// ---------------------------------------------------------------------------

const WYSIWYG_KINDS: ReadonlySet<InlineEditBlockKind> = new Set(["p", "h", "list", "quote", "blank"]);

/**
 * Determine whether a block qualifies for WYSIWYG contentEditable editing and
 * return the seed HTML + metadata that the editor needs to render the block
 * correctly. Returns null when the block must fall back to the textarea path.
 *
 * Exclusion rules (data-fidelity guard — never corrupt the source):
 *   - Blocks containing `<img>` (resolved srcs don't round-trip)
 *   - Blocks containing `<a>` (internal hrefs — wave-wiki / file — are transformed;
 *     links keep their dedicated hover-tooltip edit form)
 *   - Callout containers (`.markdown-alert`) — the title emoji prefix would be
 *     injected back into source on commit
 */
/**
 * Build a clean WYSIWYG seed for a list block.
 *
 * The rendered list is NOT a plain `<ul>/<ol>`: ordered lists opted into collapsible items
 * (`collapsibleOrderedLists`, .md previews) render each item as
 * `<li class="ordered-list-collapsible"><div class="ordered-list-summary-row"><button
 * class="ordered-list-collapse-button"/>…` and draw the number with a CSS counter instead of
 * a real marker. Seeding the editor from that raw `outerHTML` produced exactly the reported
 * "editing an ordered list changes its style" symptom:
 *   - the collapse button + summary wrappers reappeared inside the editor,
 *   - a single-item `<li>` had no `<ol>` parent, so the browser painted a BULLET instead of
 *     the number (default `list-style-type: disc`),
 *   - and the item's own number (e.g. "3.") was lost because there was no `start`.
 *
 * Rebuild semantics-preserving markup instead: strip the chrome, then wrap a bare `<li>` in
 * an `<ol>`/`<ul>` that carries `start` so the visible number matches the source.
 */
export function buildListWysiwygSeed(targetEl: HTMLElement, listMarker: string | undefined): string {
    const ordered = listMarker != null && /^\d/.test(listMarker);
    const clone = targetEl.cloneNode(true) as HTMLElement;

    // 1) Drop interactive chrome (collapse toggle lives inside the item).
    clone.querySelectorAll("button").forEach((button) => button.remove());

    // 2) Unwrap the summary/body wrappers so each <li> keeps only its own content nodes.
    clone
        .querySelectorAll(".ordered-list-summary-row, .ordered-list-summary-content, .ordered-list-collapse-body")
        .forEach((wrapper) => {
            const parent = wrapper.parentNode;
            if (parent == null) {
                return;
            }
            while (wrapper.firstChild != null) {
                parent.insertBefore(wrapper.firstChild, wrapper);
            }
            wrapper.remove();
        });

    // 3) Strip editor-only attributes/classes (they mean nothing inside the editor and the
    //    `.collapsed` / `.inline-edit-*` ones would leak the preview's state into it).
    const scrub = (el: Element) => {
        for (const attr of Array.from(el.attributes)) {
            // `node` is react-markdown's AST handle leaking through `{...props}` on the rendered
            // <li>/<ol> (`node="[object Object]"` in devtools) — pure noise inside the editor.
            if (
                attr.name.startsWith("data-source-line") ||
                attr.name === "data-split-group" ||
                attr.name === "id" ||
                attr.name === "node"
            ) {
                el.removeAttribute(attr.name);
            }
        }
        el.classList.remove(
            "ordered-list-collapsible",
            "collapsed",
            "inline-edit-hidden",
            "inline-edit-active",
            "inline-edit-overlay"
        );
        if (el.classList.length === 0) {
            el.removeAttribute("class");
        }
    };
    scrub(clone);
    clone.querySelectorAll("*").forEach(scrub);

    if (clone.tagName === "LI") {
        const wrapper = document.createElement(ordered ? "ol" : "ul");
        const startNumber = ordered && listMarker != null ? parseInt(listMarker, 10) : NaN;
        if (Number.isFinite(startNumber) && startNumber > 1) {
            wrapper.setAttribute("start", String(startNumber));
        }
        wrapper.appendChild(clone);
        return wrapper.outerHTML;
    }
    return clone.outerHTML;
}

/**
 * 把种子 HTML 里的"软换行"规范化成显式 `<br>`。
 *
 * 为什么要这一步：渲染树把 markdown 的软换行渲染成 `<br>` 或文本里的换行符，而编辑器根节点
 * 用 `whiteSpace: normal`（避免种子里的排版空白变成真实空行）。normal 会把文本节点里的换行符
 * 折叠成空格 —— 于是一段两行的条目进编辑后**并成一行**，整块看起来完全变样
 * （实测：折叠式多行条目的换行消失、像素差 7%）。
 *
 * 所以在种子阶段就把语义显式化：文本里的换行 → `<br>`，纯排版用的空白文本节点删掉。
 * 这样根节点可以安全地用 `normal`，软换行也不会丢。
 */
export function normalizeWysiwygSeed(html: string): string {
    if (!/\r|\n/.test(html)) {
        return html;
    }
    const host = document.createElement("div");
    host.innerHTML = html;
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let node: Node | null;
    while ((node = walker.nextNode()) != null) {
        textNodes.push(node as Text);
    }
    for (const textNode of textNodes) {
        const parent = textNode.parentElement;
        // 代码里的换行是内容的一部分，不转 <br>
        if (parent != null && parent.closest("pre, code") != null) {
            continue;
        }
        const value = textNode.nodeValue ?? "";
        if (value.trim() === "") {
            // 纯排版空白（标签之间的缩进/换行）→ 直接丢掉
            textNode.nodeValue = "";
            continue;
        }
        const parts = value.split(/\r?\n/);
        if (parts.length === 1) {
            continue;
        }
        const frag = document.createDocumentFragment();
        parts.forEach((part, index) => {
            if (index > 0) {
                frag.appendChild(document.createElement("br"));
            }
            const trimmed = index === 0 ? part.replace(/\s+$/, "") : part.replace(/^\s+/, "");
            frag.appendChild(document.createTextNode(trimmed));
        });
        textNode.parentNode?.replaceChild(frag, textNode);
    }
    host.normalize();
    return host.innerHTML;
}

export function captureWysiwygInfo(
    blockKind: InlineEditBlockKind,
    targetEl: HTMLElement,
    sourceText: string
): { html: string; headingLevel?: number; listMarker?: string } | null {
    if (!isBlockEditorFeatureEnabled("wysiwyg") || !WYSIWYG_KINDS.has(blockKind)) {
        return null;
    }
    // Folded list items must NOT enter the WYSIWYG path. A `.collapsed` item hides its nested
    // content (`.ordered-list-collapse-body`) in the rendered tree, but `buildListWysiwygSeed`
    // unwraps that body and keeps its children — so the editor would suddenly show content the
    // reader could not see, blow past the block's height and get clipped. Dropping the children
    // instead would silently delete them on commit (source corruption). Neither is acceptable,
    // so folded items fall back to the raw textarea, which edits the source lines verbatim.
    if (
        blockKind === "list" &&
        (targetEl.classList.contains("collapsed") || targetEl.querySelector(".collapsed") != null)
    ) {
        return null;
    }
    // Eligibility: no images, no links, no callout chrome.
    // List marker comes from the SOURCE line (the DOM only knows ordered vs bulleted), so it
    // has to be resolved before the seed is built.
    const listMarkerMatch = blockKind === "list" ? sourceText.match(/^\s*([-*+]|\d{1,9}[.)])/) : null;
    const html =
        blockKind === "h"
            ? (targetEl.querySelector(".heading-title")?.innerHTML ?? targetEl.innerHTML)
            : blockKind === "list"
              ? buildListWysiwygSeed(targetEl, listMarkerMatch?.[1])
              : blockKind === "blank"
                ? ""
                : targetEl.innerHTML;
    if (/<img\b/i.test(html) || /<a\b/i.test(html)) {
        return null; // images & links round-trip lossy — fall back to textarea
    }
    // Heading level from rendered class is-N.
    let headingLevel: number | undefined;
    if (blockKind === "h") {
        const m = targetEl.className.match(/\bis-(\d)\b/);
        if (m != null) headingLevel = parseInt(m[1], 10);
    }
    // List marker from original source (preserve author's choice of - / * / 1. etc).
    let listMarker: string | undefined;
    if (blockKind === "list") {
        const lines = sourceText.split(/\r?\n/);
        const first = lines[0] ?? "";
        const markerMatch = first.match(/^\s*([-*+]|\d{1,9}[.)])/);
        if (markerMatch != null) {
            listMarker = markerMatch[1];
        }
    }
    return { html: normalizeWysiwygSeed(html), headingLevel, listMarker };
}

function stripCodeFence(source: string): string {
    const lines = source.split(/\r?\n/);
    if (lines.length < 2 || !/^\s{0,3}(`{3,}|~{3,})/.test(lines[0] ?? "")) return source;
    const marker = (lines[0].match(/^\s{0,3}(`{3,}|~{3,})/) ?? [])[1];
    if (marker == null || !new RegExp(`^\\s{0,3}${marker[0]}{${marker.length},}\\s*$`).test(lines.at(-1) ?? ""))
        return source;
    return lines.slice(1, -1).join("\n");
}

function stripListMarker(source: string): string {
    return source.replace(/^(\s*)(?:\d{1,9}[.)]|[-+*])\s+/, "$1");
}

/**
 * Re-apply the source's list indentation to a WYSIWYG list draft.
 *
 * The WYSIWYG serializer emits markers and relative nesting depth but knows nothing about the
 * block's own indent (a nested item's `<li>` is edited as a standalone `<ul>` at depth 0).
 * Without this, editing a nested item committed it at column 0, silently un-nesting it.
 * The MINIMUM indent across the original lines is used as the base so the serializer's own
 * relative indents for nested children stay intact on top of it.
 */
export function preserveListIndent(draft: string, originalSource: string): string {
    const sourceLines = originalSource.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (sourceLines.length === 0) {
        return draft;
    }
    const baseIndent = Math.min(...sourceLines.map((line) => (line.match(/^\s*/) ?? [""])[0].length));
    if (baseIndent === 0) {
        return draft;
    }
    const pad = " ".repeat(baseIndent);
    return draft
        .split(/\r?\n/)
        .map((line) => (line.trim().length === 0 ? line : pad + line))
        .join("\n");
}

function wrapListMarker(source: string, original: string): string {
    const match = original.match(/^(\s*)(\d{1,9}[.)]|[-+*])(\s+)/);
    if (match == null) return source;
    return `${match[1]}${match[2]}${match[3]}${source}`;
}

function wrapCodeFence(source: string, original: string): string {
    const lines = original.split(/\r?\n/);
    const opener = lines[0] ?? "```";
    const closer = lines.at(-1) ?? "```";
    if (!/^\s{0,3}(`{3,}|~{3,})/.test(opener) || !/^\s{0,3}(`{3,}|~{3,})\s*$/.test(closer)) return source;
    return `${opener}\n${source}\n${closer}`;
}

type UseInlineEditArgs = {
    fullText: string;
    /** Called with the new full text on every successful commit; never on cancel. */
    onCommit: (newFullText: string) => void;
    /**
     * Optional: flush the committed draft to disk. Wired only by callers that own a model with a
     * handleFileSave (preview-mode pair). When present, ⌘/Ctrl+S inside the textarea commits the
     * draft then immediately runs this — replacing the old "let ⌘S bubble to Wave's save handler"
     * comment, which described a path that no longer exists in preview mode (no global keydown
     * is registered there).
     */
    onSave?: () => void;
    /** Lazily returns the OverlayScrollbars viewport element; called on every measure. */
    getViewportEl: () => HTMLElement | null;
    /**
     * Optional: stable identity so the hook can reset transient state if the parent re-mounts
     * (e.g. new file key). Not strictly required.
     */
    resetKey?: unknown;
};

export function useInlineEdit({ fullText, onCommit, onSave, getViewportEl, resetKey }: UseInlineEditArgs): {
    editSession: InlineEditSession | null;
    draftText: string;
    setDraftText: (v: string) => void;
    beginEdit: (
        blockKind: InlineEditBlockKind,
        line: number,
        targetEl: HTMLElement,
        caretOffset?: number,
        insertRevert?: () => void,
        placeholder?: boolean | "inline",
        keepOnEmpty?: boolean
    ) => boolean;
    beginInsertEdit: (startLine: number, endLine: number, targetEl: HTMLElement, mode: "before" | "after") => void;
    commit: (content?: string) => void;
    cancel: () => void;
    /** Close the session WITHOUT committing or reverting: used by slash / toolbar command
     *  paths that already composed and committed their final text themselves. */
    dismiss: () => void;
    textareaRef: React.RefObject<HTMLTextAreaElement | null>;
    codeEditorRef: React.RefObject<CodeEditorHandle | null>;
    wysiwygRef: React.RefObject<WysiwygEditorHandle | null>;
    overlayRect: { top: number; left: number; width: number; height: number } | null;
} {
    const [editSession, setEditSession] = useState<InlineEditSession | null>(null);
    const [draftText, setDraftTextState] = useState<string>("");
    // Latest committed text, assigned during render. beginEdit/commit read THIS instead of the
    // render-closure `fullText`: the insert flows schedule beginEdit ~2 frames after a commit,
    // and the captured closure can still hold the pre-commit text (async atom round-trip),
    // which used to compute initialContent over the WRONG line range and duplicate content.
    const fullTextRef = useRef(fullText);
    fullTextRef.current = fullText;
    // Wrap setText so each user keystroke / external draft write is observable in the debug
    // ring buffer at equal granularity with the layout-effect measurements. A bare useState
    // setter has no hook we can attach, so we route through this thunk instead.
    const setDraftText = useCallback((v: string) => {
        inlineEditDebug("setDraftText", { len: v.length });
        setDraftTextState(v);
    }, []);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const codeEditorRef = useRef<CodeEditorHandle | null>(null);
    const wysiwygRef = useRef<WysiwygEditorHandle | null>(null);
    // The element rendered in the live markdown tree we mirror with the textarea. We keep a
    // React-side rect derived from the DOM element so we can reposition on scroll / resize;
    // we do NOT keep the element in state because reading getBoundingClientRect during render
    // breaks SSR and causes layout thrash.
    const [overlayRect, setOverlayRect] = useState<{ top: number; left: number; width: number; height: number } | null>(
        null
    );
    const focusedSessionRef = useRef<InlineEditSession | null>(null);
    const [, setEditingFlag] = useAtom(inlineEditingActiveAtom);

    // Reset on file switch / unmount / external text rewrite that wipes our anchor.
    useEffect(() => {
        setEditSession(null);
        setDraftText("");
        setOverlayRect(null);
    }, [resetKey]);

    // Turn the global flag on/off in sync with editSession.
    useEffect(() => {
        const active = editSession != null;
        setEditingFlag(active);
        return () => active && setEditingFlag(false);
    }, [editSession, setEditingFlag]);

    const measureOverlay = useCallback(() => {
        const viewport = getViewportEl();
        const target = viewport && editSession ? resolveInlineEditTarget(viewport, editSession) : null;
        if (!viewport) {
            inlineEditDebug("measure: no viewport");
            setOverlayRect(null);
            return;
        }
        if (!target) {
            inlineEditDebug("measure: target lost (fallback miss or stale targetEl)", {
                startLine: editSession?.startLine,
                kind: editSession?.blockKind,
                scrollTop: viewport.scrollTop,
            });
            setOverlayRect(null);
            // The anchor block no longer exists in the DOM (deleted, or replaced beyond what
            // the fallback selector can find). Keeping the session alive here would leave its
            // block stuck with .inline-edit-hidden and NO textarea over it — the user just
            // sees blank content ("typed a line, nothing renders") until they happen to press
            // Esc. Closing the session lets the anchor-hide layout effect's cleanup remove the
            // hidden class again.
            setEditSession(null);
            setDraftText("");
            return;
        }
        const targetRect = target.getBoundingClientRect();
        // Overlay is rendered to a `position: fixed` host (a sibling of body via portal), so it
        // wants viewport-relative (screen) coordinates rather than content-absolute coordinates.
        // Content-absolute (`+ scrollTop`) was the source of a flicker loop:
        //   focus → selection auto-scrolls textarea into viewport → scrollTop jumps →
        //   scroll-listener → re-measure → next.top drifts (targetRect.top also moves with
        //   scrollTop, but by a DIFFERENT delta because the overlay's box added layout height to
        //   a child of the OSB viewport at a different position than where the selection lands)
        //   → setRect → textarea repositions → selection now off-screen again → scroll back …
        // With fixed + viewport-relative coords, scroll-events don't displace the overlay; the
        // textarea stays put where the user dblclicked and focus has nothing to scroll to.
        //
        // All the left/width/height decisions live in `resolveOverlayGeometry` (pure, unit-tested)
        // — see its doc comment for why each rule exists.
        const renderRoot = viewport.querySelector<HTMLElement>(".markdown-render-root");
        const renderRect = renderRoot?.getBoundingClientRect() ?? null;
        const headingTitleEl =
            editSession.blockKind === "h" ? (target.querySelector<HTMLElement>(".heading-title") ?? target) : null;
        // 折叠式有序项：缩进取"首行缩进"而非 marker 列宽，续行才会贴 li 左边。
        const continuation = resolveListContinuation(target, editSession.blockKind);
        const listIndentPx =
            continuation?.firstLineIndent ??
            (resolveListIndentPx(target, editSession.blockKind) || editSession.listIndentPx || 0);
        // 首行缩进模式：锚点换成 li 的**内容盒左边**（rect.left 会差 2px 的 padding/border），
        // 并让 textOffset 与缩进等量抵消，使 overlay.left 正好落在内容盒左边。
        const listTextOffsetPx = continuation != null ? continuation.firstLineIndent : resolveTextOffsetPx(target);
        // 注意：绝不能用 `{ ...targetRect, left, width }` —— DOMRect 的 top/left/width/height
        // 是原型上的 getter，不是自有可枚举属性，对象展开会把它们全丢掉（top/height 变
        // undefined），下游 `.toFixed()` 直接抛错、错误边界把整个预览块整下（真实事故）。
        // 折叠项必须显式构造完整 rect-like 对象。
        const anchorRect =
            continuation != null ? listAnchorRect(targetRect, continuation) : targetRect;
        const next = resolveOverlayGeometry({
            kind: editSession.blockKind,
            targetRect: anchorRect,
            renderRect,
            viewportRect: viewport.getBoundingClientRect(),
            listIndentPx,
            listTextOffsetPx,
            headingTextLeft: headingTitleEl?.getBoundingClientRect().left ?? null,
        });
        // Skip the state write when the rect is unchanged so re-measure churn (scroll events,
        // RAF polls, child re-mounts) doesn't trigger a re-render → re-measure → re-render loop.
        // We compare by value on all four fields; sub-pixel jitter from getBoundingClientRect is
        // bounded by layout scale and below the threshold a user perceives as "flicker".
        let skipped = true;
        setOverlayRect((prev) => {
            if (
                prev != null &&
                prev.top === next.top &&
                prev.left === next.left &&
                prev.width === next.width &&
                prev.height === next.height
            ) {
                return prev;
            }
            skipped = false;
            return next;
        });
        // 调试日志也不允许把 app 搞崩：任何一个 rect 字段异常时降级成 "?"，
        // 不许让 measure 路径因为一行 log 抛错（错误边界会连整块一起干掉）。
        inlineEditDebug(
            `measure scrollTop=${fmtPx(viewport.scrollTop)} tRectTop=${fmtPx(targetRect.top)} tRectLeft=${fmtPx(targetRect.left)} tRectW=${fmtPx(targetRect.width)} tRectH=${fmtPx(targetRect.height)} next(t=${fmtPx(next.top)},l=${fmtPx(next.left)},w=${fmtPx(next.width)},h=${fmtPx(next.height)}) skipped=${skipped} kind=${editSession?.blockKind ?? "?"} line=${editSession?.startLine ?? "?"}`
        );
    }, [editSession, getViewportEl]);

    // Hiding the original list item can change ordered-list marker layout and move the target
    // during the same render. Measure once more after the portal overlay is mounted so list
    // editors do not retain the pre-hide rectangle.
    useLayoutEffect(() => {
        if (editSession == null || overlayRect == null) return;
        const raf = requestAnimationFrame(() => measureOverlay());
        return () => cancelAnimationFrame(raf);
    }, [editSession, overlayRect, measureOverlay]);

    useLayoutEffect(() => {
        if (editSession == null) {
            return;
        }
        const viewport = getViewportEl();
        if (viewport == null) {
            inlineEditDebug("anchor-hide: no viewport");
            return;
        }
        const target = resolveInlineEditTarget(viewport, editSession);
        if (target == null) {
            inlineEditDebug("anchor-hide: target lost → clearing session", {
                kind: editSession.blockKind,
                startLine: editSession.startLine,
            });
            setEditSession(null);
            setDraftText("");
            setOverlayRect(null);
            return;
        }
        // `inline-edit-active` rides along so the block keeps an affordance (accent stripe)
        // through the hidden-but-still-laid-out element.
        target.classList.add("inline-edit-hidden");
        target.classList.add("inline-edit-active");
        return () => {
            target.classList.remove("inline-edit-hidden");
            target.classList.remove("inline-edit-active");
        };
    }, [editSession, getViewportEl, fullText]);

    useLayoutEffect(() => {
        if (editSession == null) {
            return;
        }
        inlineEditDebug("measure-effect fire", { kind: editSession.blockKind, startLine: editSession.startLine });
        measureOverlay();
    }, [editSession, measureOverlay]);

    // Re-measure on scroll / resize / dismiss. We attach scroll to the viewport element
    // (which is the OverlayScrollbars inner scrollable). Resize window covers container reflow.
    useEffect(() => {
        if (editSession == null) {
            return;
        }
        const viewport = getViewportEl();
        let scrollCalls = 0;
        const onScroll = () => {
            scrollCalls++;
            inlineEditDebug("scroll-listener", { scrollTop: viewport?.scrollTop, n: scrollCalls });
            measureOverlay();
        };
        const onResize = () => {
            inlineEditDebug("resize-listener");
            measureOverlay();
        };
        viewport?.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onResize);
        // Re-measure on next paint in case the latest layout pass shifted position.
        inlineEditDebug("raf-arm");
        const raf = requestAnimationFrame(() => {
            inlineEditDebug("raf-fire");
            measureOverlay();
        });
        return () => {
            viewport?.removeEventListener("scroll", onScroll);
            window.removeEventListener("resize", onResize);
            cancelAnimationFrame(raf);
            inlineEditDebug("scroll-effect cleanup", { kind: editSession?.blockKind });
        };
    }, [editSession, measureOverlay, getViewportEl]);

    useLayoutEffect(() => {
        const isCode = editSession?.blockKind === "code";
        const ta = textareaRef.current;
        if (
            (!isCode && ta == null) ||
            (isCode && codeEditorRef.current == null) ||
            editSession == null ||
            overlayRect == null ||
            focusedSessionRef.current === editSession
        ) {
            return;
        }
        focusedSessionRef.current = editSession;
        inlineEditDebug("focus+select", { kind: editSession.blockKind, startLine: editSession.startLine });
        if (isCode) {
            // Code blocks use contenteditable: caret at the clicked spot when known, else at end
            // (dblclick is the "edit this whole block" gesture; contenteditable select-all is
            // impractical — it would select across token spans).
            codeEditorRef.current?.focus(
                editSession.caretOffset != null ? { start: editSession.caretOffset } : undefined
            );
        } else if (ta != null) {
            // preventScroll stops the browser from auto-scrolling the textarea into the viewport,
            // which on a tall block (list/table/code whose overlay exceeds the viewport height) sets
            // off a feedback loop: focus → auto-scroll → scroll-listener → re-measure → reposition →
            // new top is off-screen → focus rect auto-scrolls again. The textarea is positioned
            // absolutely over the block the user double-clicked; the scroll position the user picked
            // when dblclicking is the one we want to keep.
            ta.focus({ preventScroll: true });
            if (editSession.caretOffset != null) {
                const clamped = Math.max(0, Math.min(editSession.caretOffset, ta.value.length));
                ta.setSelectionRange(clamped, clamped);
            } else {
                // Dblclick (and any path that didn't provide a caret) keeps the select-all
                // behavior: it's the "edit this whole block" gesture.
                ta.setSelectionRange(0, ta.value.length);
            }
        }
    }, [editSession, overlayRect]);

    // Auto-grow textarea height to fit content. Skips code blocks (contenteditor auto-resizes via CSS).
    useLayoutEffect(() => {
        if (editSession?.blockKind === "code") return;
        const taEl = textareaRef.current;
        if (taEl == null || editSession == null) {
            return;
        }
        const beforeH = taEl.style.height;
        taEl.style.height = "auto";
        const scrollH = taEl.scrollHeight;
        taEl.style.height = `${scrollH}px`;
        inlineEditDebug("auto-grow", {
            beforeH,
            scrollH,
            clientH: taEl.clientHeight,
            scrollWidth: taEl.scrollWidth,
            clientWidth: taEl.clientWidth,
            draftLen: draftText.length,
        });
    }, [draftText, editSession, overlayRect?.width]);

    const beginEdit = useCallback(
        (
            blockKind: InlineEditBlockKind,
            line: number,
            targetEl: HTMLElement,
            caretOffset?: number,
            insertRevert?: () => void,
            placeholder?: boolean | "inline",
            keepOnEmpty?: boolean
        ): boolean => {
            const safeLine = Math.max(1, Math.trunc(line));
            const lines = fullTextRef.current.split(/\r\n|\n/);
            if (safeLine > lines.length) {
                return false;
            }
            // Multi-line visual blocks (soft-broken paragraphs/headings) carry an explicit
            // data-source-line-end so we slice the whole range. Headings without a soft break and
            // legacy renders without the end attr fall back to single-line — keeps the M1
            // single-line behavior intact for anything that hasn't been re-rendered.
            const endAttr = targetEl.dataset.sourceLineEnd;
            const endLineRaw = endAttr != null ? Number(endAttr) : safeLine;
            const endLine =
                Number.isFinite(endLineRaw) && endLineRaw >= safeLine
                    ? Math.min(Math.trunc(endLineRaw), lines.length)
                    : safeLine;
            const sourceContent = lines.slice(safeLine - 1, endLine).join("\n");
            const initialContent =
                blockKind === "code"
                    ? stripCodeFence(sourceContent)
                    : blockKind === "list"
                      ? stripListMarker(sourceContent)
                      : sourceContent;
            // RAW source, not `initialContent`: list markers are stripped from the draft
            // (stripListMarker) so passing the stripped text made the marker lookup fail and
            // every ordered list seeded as a <ul> with bullets.
            const wysiwygInfo = captureWysiwygInfo(blockKind, targetEl, sourceContent);
            const listContinuation = resolveListContinuation(targetEl, blockKind);
            const session: InlineEditSession = {
                blockKind,
                startLine: safeLine,
                endLine,
                initialContent,
                targetEl,
                typography: captureBlockTypography(targetEl),
                // 折叠式有序项要按"首行缩进"建模，否则续行右移（见 resolveListContinuation）
                listIndentPx: listContinuation?.firstLineIndent ?? resolveListIndentPx(targetEl, blockKind),
                listIndentMode: listContinuation != null ? "first-line" : undefined,
                listMarkerOffsetPx: listContinuation?.markerOffset,
                caretOffset,
                insertRevert,
                placeholder: placeholder === "inline" ? true : placeholder || undefined,
                placeholderInline: placeholder === "inline",
                placeholderKeepOnEmpty: keepOnEmpty || undefined,
                wysiwyg: wysiwygInfo != null,
                wysiwygHtml: wysiwygInfo?.html,
                wysiwygHeadingLevel: wysiwygInfo?.headingLevel,
                wysiwygListMarker: wysiwygInfo?.listMarker,
            };
            inlineEditDebug("beginEdit", {
                kind: blockKind,
                startLine: safeLine,
                endLine,
                caretOffset,
                initialLen: initialContent.length,
                targetTag: targetEl.tagName,
                targetConnected: targetEl.isConnected,
                targetHasSourceLineEnd: targetEl.dataset.sourceLineEnd != null,
            });
            setEditSession(session);
            setDraftText(initialContent);
            return true;
        },
        []
    );

    // Opens a blank editor that inserts a NEW block before/after the anchor block on commit.
    // The overlay anchors to the given element (the block whose edge the user hovered); the
    // draft starts empty and its committed text is spliced in as a fresh block with a blank
    // line separator (see commit's insertMode branch). startLine/endLine bracket the WHOLE
    // block (list/table/code/multi-line paragraph carry data-source-line-end): "before"
    // splices above startLine, "after" splices below endLine — otherwise inserting after a
    // list would tear it open mid-list.
    const beginInsertEdit = useCallback(
        (startLine: number, endLine: number, targetEl: HTMLElement, mode: "before" | "after") => {
            const safeStart = Math.max(1, Math.trunc(startLine));
            const safeEnd = Math.max(safeStart, Math.trunc(endLine));
            const session: InlineEditSession = {
                blockKind: "p",
                startLine: safeStart,
                endLine: safeEnd,
                initialContent: "",
                targetEl,
                insertMode: mode,
            };
            inlineEditDebug("beginInsertEdit", {
                startLine: safeStart,
                endLine: safeEnd,
                mode,
                targetTag: targetEl.tagName,
                targetConnected: targetEl.isConnected,
            });
            setEditSession(session);
            setDraftText("");
        },
        []
    );

    const commit = useCallback(
        (content?: string) => {
            // Read editSession from closure (callback identity updates with session since it's in the
            // dep array). The previous implementation called onCommit *inside* the setEditSession
            // updater — that schedules an external jotai store write (globalStore.set(model.newFileContent))
            // from within a React state updater, which React does not let through cleanly: the
            // downstream async fileContentAtom subscribing to record.stateAtom misses the invalidate
            // and ReactMarkdown keeps rendering the pre-edit text until something else (a Save, a tab
            // blur) bumps the fileKey atom. Pulling the commit side effect out of the updater — and
            // closing over the current session — fixes the live-preview-after-blur refresh path.
            const current = editSession;
            if (current == null) {
                return;
            }
            inlineEditDebug("commit", {
                kind: current.blockKind,
                startLine: current.startLine,
                insertMode: current.insertMode,
                draftLen: draftText.length,
                initialLen: current.initialContent.length,
                changed: draftText !== current.initialContent,
            });
            setEditSession(null);
            setDraftText("");
            // 方案 02 §2.1 typing transform: a paragraph/blank editor whose first draft line
            // matches a typing pattern ("# ", "> ", "- [ ] ", fence, "| a |", incl. full-width
            // ＃／＞／＊／···) commits the CANONICAL rewritten line — the source stays clean
            // markdown and the block transforms on re-render, all inside this one commit.
            // Master switch off (方案 06 §5) → the draft commits verbatim, no transform.
            // For code blocks (contenteditable), draftText may be stale — the caller passes the
            // actual editor content via the `content` parameter.
            const committedDraft =
                content ??
                ((current.blockKind === "p" || current.blockKind === "blank") &&
                isBlockEditorFeatureEnabled("blockeditor")
                    ? (rewriteDraftFirstLine(draftText) ?? draftText)
                    : draftText);
            if (current.placeholder) {
                // Placeholder-row commit (click A/B insert or Enter split pre-inserted a single
                // blank row for us to type into). Typed something → replace the row; block-level
                // inserts re-add separator blanks as needed (commitPlaceholderBlock, netting one
                // new block), inline <p> inserts just replace with NO blank (the paragraph's own
                // separator blanks still bracket it → a flush soft-broken new line). Nothing
                // typed → the pre-insert must not survive: revert the document to its pre-insert
                // state so the click leaves zero trace — UNLESS this is an Enter-split follow-up
                // row: the same gesture already committed real content above, and reverting here
                // would erase it so the next Save writes the erased text to disk ("typed a line,
                // Enter, then Save → content disappears").
                if (draftText.trim().length === 0) {
                    if (!current.placeholderKeepOnEmpty) {
                        current.insertRevert?.();
                    }
                    return;
                }
                onCommit(
                    current.placeholderInline
                        ? replaceSourceRange(fullTextRef.current, current.startLine, current.endLine, committedDraft)
                        : commitPlaceholderBlock(
                              fullTextRef.current,
                              current.startLine,
                              current.endLine,
                              committedDraft
                          )
                );
                return;
            }
            if (draftText === current.initialContent && current.insertMode == null) {
                // No-op commit: nothing to write. Don't touch the shared draft atom — keeps the dirty
                // flag honest. (Insert sessions always write: their initialContent is empty and a
                // non-empty draft is the whole point, an empty draft is skipped below.)
                return;
            }
            if (draftText.trim().length === 0 && current.insertMode != null) {
                // Inserted a blank line then committed nothing: drop the empty draft, no-op.
                return;
            }
            let newFull: string;
            if (current.insertMode != null) {
                // Insert the draft as a new block before/after the anchor line. Draft lines are
                // inserted verbatim (blank lines inside the draft stay blank); we bracket the block
                // with a blank line so it renders as its own paragraph.
                const lines = fullTextRef.current.split(/\r\n|\n/);
                const draftLines = committedDraft.split(/\r\n|\n/);
                newFull = spliceInsertBlock(
                    lines,
                    current.startLine,
                    current.endLine,
                    current.insertMode,
                    draftLines
                ).join("\n");
            } else {
                const originalSource = fullTextRef.current
                    .split(/\r?\n/)
                    .slice(current.startLine - 1, current.endLine)
                    .join("\n");
                // WYSIWYG lists serialize WITH their markers ("- x", "2. y"), so re-wrapping
                // would prefix a second marker onto the first line only and corrupt the list.
                // Raw-textarea list sessions strip the marker from the draft instead, so they
                // still need it back. `renumberOrderedListFromLine` normalizes the numbers
                // afterwards either way (see markdown.tsx).
                const sourceDraft =
                    current.blockKind === "code"
                        ? wrapCodeFence(committedDraft, originalSource)
                        : current.blockKind === "list"
                          ? current.wysiwyg
                              ? preserveListIndent(committedDraft, originalSource)
                              : wrapListMarker(committedDraft, originalSource)
                          : committedDraft;
                newFull = replaceSourceRange(fullTextRef.current, current.startLine, current.endLine, sourceDraft);
            }
            onCommit(newFull);
        },
        [editSession, draftText, onCommit]
    );

    const cancel = useCallback(() => {
        // If this editor was opened by an immediate-insert flow (click A/B or Enter split),
        // the document already changed — Esc must revert the whole insert, not just close the
        // editor. Otherwise a plain cancel leaves the document untouched.
        editSession?.insertRevert?.();
        inlineEditDebug("cancel", { kind: editSession?.blockKind, startLine: editSession?.startLine });
        setEditSession(null);
        setDraftText("");
    }, [editSession]);

    // Silent close: no commit, no insertRevert. Command flows (slash palette, toolbar
    // block switch) compute their final text themselves and commit once — afterwards the
    // session must simply go away.
    const dismiss = useCallback(() => {
        inlineEditDebug("dismiss", { kind: editSession?.blockKind, startLine: editSession?.startLine });
        setEditSession(null);
        setDraftText("");
    }, [editSession]);

    return {
        editSession,
        draftText,
        setDraftText,
        beginEdit,
        beginInsertEdit,
        commit,
        cancel,
        dismiss,
        textareaRef,
        codeEditorRef,
        wysiwygRef,
        overlayRect,
    };
}

type InlineEditOverlayProps = {
    overlayRect: { top: number; left: number; width: number; height: number } | null;
    blockKind: InlineEditBlockKind | null;
    typography?: React.CSSProperties;
    draftText: string;
    textareaRef: React.RefObject<HTMLTextAreaElement | null>;
    codeEditorRef: React.RefObject<CodeEditorHandle | null>;
    /** WYSIWYG editor handle (方案 08) — present when the session edits prose WYSIWYG. */
    wysiwygRef?: React.RefObject<WysiwygEditorHandle | null>;
    /** Rendered HTML seed for the WYSIWYG editor (no block markers). */
    wysiwygHtml?: string;
    /** Heading level (1-6) for WYSIWYG heading blocks. */
    wysiwygHeadingLevel?: number;
    /** Preserved original list marker for WYSIWYG list blocks. */
    wysiwygListMarker?: string;
    /**
     * Stable key for the current edit session (e.g. "kind|startLine"). Forcing a
     * remount when it changes guarantees the WysiwygEditor never displays a PREVIOUS
     * block's content: switching from block A to block B re-creates the editor so
     * its internal liveKind/headingLevel/DOM seed all reset to block B.
     */
    wysiwygSessionKey?: string;
    /**
     * Caret offset (rendered-block text space) captured at the click that opened the session.
     * Applied on the first focus so a single click lands the caret where the user clicked.
     * `null`/`undefined` keeps the legacy dblclick behavior (textarea: select-all;
     * WYSIWYG/code: caret at the block's end).
     */
    caretOffset?: number | null;
    /**
     * Identity of the current edit session ("kind:startLine:endLine"). Used to place the
     * caret exactly once per session: this overlay re-renders (and re-runs its focus effect)
     * on every scroll re-measure / auto-grow, and re-applying `caretOffset` then would drag
     * the caret back to the original click position after the user already moved it.
     */
    sessionKey?: string;
    onTextChange: (v: string, caret: number) => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
    onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
    onBlur: (content?: string) => void;
    /** Block-appropriate placeholder (方案 03 §2) — shown only while the draft is empty. */
    placeholder?: string;
    /** Caret activity (click/keyup/select) — drives slash-palette / toolbar tracking. */
    onCaretChange?: (caret: number, selEnd: number) => void;
    /**
     * Format prefix for slash command ghost placeholder. When draftText equals this prefix,
     * a gray ghost text is shown after the prefix to hint the user what format they chose.
     * E.g., formatPrefix="# " + ghostPlaceholder="Heading 1" shows "# Heading 1" with
     * "Heading 1" in gray.
     */
    formatPrefix?: string;
    /** Ghost placeholder text shown in gray after the format prefix. */
    ghostPlaceholder?: string;
    /** Override typography for the textarea when format prefix is active. */
    formatTypography?: React.CSSProperties;
    /** Code block being edited: language for the isomorphic top bar + syntax highlight. */
    codeLanguage?: string | null;
    /** Code block language change handler. */
    onApplyLanguage?: (lang: string | null) => void;
    /**
     * Marker column width (px) for list blocks — see `resolveListIndentPx`. The overlay reserves
     * this band on its left (its `left` was already shifted by it in `resolveOverlayGeometry`) and
     * the WYSIWYG root pads its content by it, so the first text character lands on the rendered
     * text's x. Also published as the `--inline-edit-list-indent` CSS var for the marker rules.
     */
    listIndentPx?: number;
    /** 见 InlineEditSession.listIndentMode（"first-line" = 首行缩进 + 续行贴左边）。 */
    listIndentMode?: "first-line";
    /** 见 InlineEditSession.listMarkerOffsetPx。 */
    listMarkerOffsetPx?: number;
};

/**
 * 代码块编辑态顶栏。pre 被 inline-edit-hidden 后内部的 .codeblock-header 也跟着隐藏，
 * 所以在 overlay 里重建一个与预览态同构的顶栏（语言标签 + 复制/执行按钮），保持视觉一致。
 */
const CodeLanguages = [
    "text",
    "diff",
    "javascript",
    "typescript",
    "tsx",
    "python",
    "json",
    "html",
    "css",
    "bash",
    "shell",
    "go",
    "rust",
    "sql",
    "yaml",
    "markdown",
];

function CodeBlockEditHeader({
    language,
    onApplyLanguage,
}: {
    language?: string | null;
    onApplyLanguage?: (lang: string | null) => void;
}) {
    const { t } = useTranslation("element");
    if (onApplyLanguage == null) return null;
    const options =
        language != null && language !== "" && !CodeLanguages.includes(language)
            ? [language, ...CodeLanguages]
            : CodeLanguages;
    return (
        <div className="codeblock-header codeblock-edit-header" onMouseDown={(e) => e.stopPropagation()}>
            <select
                className="codeblock-lang-select"
                value={language ?? "text"}
                aria-label={t("element:inlineEdit.codeLanguage")}
                onChange={(e) => onApplyLanguage(e.target.value === "text" ? null : e.target.value)}
            >
                {options.map((item) => (
                    <option key={item} value={item}>
                        {item}
                    </option>
                ))}
            </select>
        </div>
    );
}

export function InlineEditOverlay({
    overlayRect,
    blockKind,
    typography,
    draftText,
    textareaRef,
    codeEditorRef,
    onTextChange,
    onKeyDown,
    onPaste,
    onBlur,
    placeholder,
    onCaretChange,
    formatPrefix,
    ghostPlaceholder,
    formatTypography,
    codeLanguage,
    onApplyLanguage,
    wysiwygRef,
    wysiwygHtml,
    wysiwygHeadingLevel,
    wysiwygListMarker,
    wysiwygSessionKey,
    caretOffset,
    sessionKey,
    listIndentPx,
    listIndentMode,
    listMarkerOffsetPx,
}: InlineEditOverlayProps) {
    const caretPlacedForKeyRef = useRef<string | null>(null);
    useLayoutEffect(() => {
        if (overlayRect == null || blockKind == null) {
            return;
        }
        // Focus/caret placement happens once per session — see the `sessionKey` prop note.
        const key = sessionKey ?? wysiwygSessionKey ?? blockKind;
        if (caretPlacedForKeyRef.current === key) {
            return;
        }
        caretPlacedForKeyRef.current = key;
        const raf = requestAnimationFrame(() => {
            if (wysiwygRef?.current != null) {
                // The WYSIWYG editor owns the caret entirely. The hook's own focus+select
                // effect bails on WYSIWYG (there is no <textarea> to act on), so the click
                // offset has to travel through HERE — without it every single-click entry
                // opens the editor with the caret at the block's end, forcing a second click.
                wysiwygRef.current.focus(caretOffset ?? undefined);
                return;
            }
            if (blockKind === "code") {
                // Same offset through the code editor's imperative handle, else its focus()
                // falls back to textLen and the caret jumps to the block's end.
                codeEditorRef.current?.focus(caretOffset != null ? { start: caretOffset } : undefined);
                return;
            }
            // Textarea: the hook's focus+select effect already set the selection from
            // session.caretOffset; focus() alone must not move it.
            textareaRef.current?.focus({ preventScroll: true });
        });
        return () => cancelAnimationFrame(raf);
    }, [blockKind, overlayRect, wysiwygSessionKey, sessionKey, wysiwygRef, codeEditorRef, textareaRef, caretOffset]);

    if (overlayRect == null || blockKind == null) {
        return null;
    }
    // code blocks in M1+ would switch font-family to monospace here; for p/h we keep the
    // surrounding paragraph font so typing feels continuous with reading.
    //
    // Render to document.body via portal: the overlay is `position: fixed` so it ignores the
    // OverlayScrollbars inner viewport's scrollTop. Rendering inside the OSB viewport (the old
    // approach) made the textarea a participant in OSB's scroll-content layout, which on tall
    // blocks triggered a focus → auto-scroll → re-measure → reposition loop. The portal frees
    // the overlay from that container's coordinate system; measureOverlay now writes viewport-
    // relative (screen) coordinates so `position: fixed` lands at the right pixel.
    //
    // Height semantics: `overlayRect.height` is the RENDERED block's height and is used as a
    // MINIMUM. `height` stays auto so the content decides — a fixed height + overflow:hidden was
    // the "list items get cut off" bug: the editor's content is taller than the rendered block
    // (list `<ol>/<li>` margins, marker rows, multi-line growth) and everything past the block's
    // height was clipped. `maxHeight` + `overflow:auto` is the only fallback, for content taller
    // than the viewport.
    const maxOverlayHeight =
        typeof window !== "undefined" ? Math.max(80, window.innerHeight - overlayRect.top - 8) : undefined;
    // List blocks: the editor content is padded by the MARKER COLUMN width (not by the rendered
    // text offset). `resolveOverlayGeometry` placed the overlay's left at
    // `targetLeft + textOffset - markerColumn`, so padding by the column puts the first character
    // back on `targetLeft + textOffset` — the rendered text's x — while leaving the marker its
    // own band on the left. Non-list kinds keep the typography snapshot untouched.
    // 首行缩进模式（折叠式有序项）：缩进加在 li 的 text-indent 上，不能加在根 padding 上 ——
    // 根 padding 会把"首行和续行一起"右移，而渲染态只要首行缩进、续行回到 li 左边。
    const firstLineIndentMode = blockKind === "list" && listIndentMode === "first-line";
    const listIndent = blockKind === "list" && !firstLineIndentMode ? Math.max(0, listIndentPx ?? 0) : 0;
    // 首行缩进模式必须把根 padding 归零：缩进由 li 的 text-indent 承担，若再叠上
    // captureBlockTypography 量到的 paddingLeft（实测 22px），首行会被双重右移。
    const overlayTypography = firstLineIndentMode
        ? { ...typography, paddingLeft: "0px" }
        : listIndent > 0
          ? { ...typography, paddingLeft: `${listIndent}px` }
          : typography;
    return createPortal(
        <div
            className="inline-edit-overlay"
            data-block-kind={wysiwygRef != null && wysiwygHtml != null ? "wysiwyg" : blockKind}
            data-list-indent-mode={firstLineIndentMode ? "first-line" : undefined}
            style={
                {
                    position: "fixed",
                    top: `${overlayRect.top}px`,
                    left: `${overlayRect.left}px`,
                    width: `${overlayRect.width}px`,
                    minHeight: `${overlayRect.height}px`,
                    maxWidth: `${overlayRect.width}px`,
                    maxHeight: maxOverlayHeight != null ? `${maxOverlayHeight}px` : undefined,
                    boxSizing: "border-box",
                    overflow: "auto",
                    "--inline-edit-list-indent": `${listIndent}px`,
                    "--inline-edit-first-line-indent": `${firstLineIndentMode ? (listIndentPx ?? 0) : 0}px`,
                    "--inline-edit-marker-offset": `${listMarkerOffsetPx ?? 0}px`,
                } as React.CSSProperties
            }
            // Prevent the overlay from catching the markdown root's own dblclick/click handlers.
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
        >
            {blockKind === "code" ? (
                <pre
                    className="codeblock"
                    // Clicking the pre's padding zone (above/below the code) shouldn't drop focus;
                    // route it into the editable code instead. preventDefault keeps the caret
                    // from being destroyed by the mousedown default action.
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget) {
                            e.preventDefault();
                            codeEditorRef.current?.focus();
                        }
                    }}
                >
                    {/* 编辑态复用渲染态 DOM 结构：pre.codeblock > code.hljs(contenteditable) + 同构顶栏，
                        样式由 overlay 镜像的 .codeblock 规则天然生效 → 进出编辑零跳变。 */}
                    <ContentEditableCodeEditor
                        key={sessionKey ?? "code"}
                        ref={codeEditorRef}
                        initialText={draftText}
                        language={codeLanguage}
                        onKeyDown={onKeyDown}
                        onInput={(text, caret) => onTextChange(text, caret)}
                        onBlur={() => onBlur(codeEditorRef.current?.getContent())}
                    />
                    <CodeBlockEditHeader language={codeLanguage} onApplyLanguage={onApplyLanguage} />
                </pre>
            ) : wysiwygRef != null && wysiwygHtml != null ? (
                <WysiwygEditor
                    key={wysiwygSessionKey ?? "wysiwyg"}
                    ref={wysiwygRef}
                    initialHtml={wysiwygHtml}
                    blockKind={blockKind as WysiwygEligibleKind}
                    headingLevel={wysiwygHeadingLevel}
                    listMarker={wysiwygListMarker}
                    typography={overlayTypography}
                    placeholder={placeholder}
                    onInput={(md, caretMd) => {
                        onTextChange(md, caretMd);
                        onCaretChange?.(caretMd, caretMd);
                    }}
                    onKeyDown={onKeyDown as (e: React.KeyboardEvent<HTMLElement>) => void}
                    onBlur={(content) => onBlur(content)}
                />
            ) : (
                <>
                    <textarea
                        ref={textareaRef}
                        className="inline-edit-textarea"
                        style={{ ...overlayTypography, ...formatTypography }}
                        value={draftText}
                        rows={1}
                        placeholder={placeholder}
                        onChange={(e) => onTextChange(e.target.value, e.target.selectionStart)}
                        onKeyDown={onKeyDown as (e: React.KeyboardEvent<HTMLTextAreaElement>) => void}
                        onPaste={onPaste}
                        onBlur={() => onBlur()}
                        onSelect={(e) => {
                            const t = e.currentTarget;
                            onCaretChange?.(t.selectionStart, t.selectionEnd);
                        }}
                        onKeyUp={(e) => {
                            const t = e.currentTarget;
                            onCaretChange?.(t.selectionStart, t.selectionEnd);
                        }}
                        onClick={(e) => {
                            const t = e.currentTarget;
                            onCaretChange?.(t.selectionStart, t.selectionEnd);
                        }}
                        spellCheck={false}
                        autoCapitalize="off"
                        autoCorrect="off"
                    />
                    {/* Ghost placeholder: shows gray hint text after format prefix when draft is just the prefix */}
                    {formatPrefix != null && ghostPlaceholder != null && draftText === formatPrefix && (
                        <span
                            className="inline-edit-ghost-placeholder"
                            style={{
                                position: "absolute",
                                top: 0,
                                left: 0,
                                pointerEvents: "none",
                                whiteSpace: "pre",
                                ...overlayTypography,
                                ...formatTypography,
                                color: "transparent",
                            }}
                            aria-hidden="true"
                        >
                            {formatPrefix}
                            <span style={{ color: "var(--text-placeholder, #aaa)" }}>{ghostPlaceholder}</span>
                        </span>
                    )}
                </>
            )}
        </div>,
        document.body
    );
}

/**
 * Shared keydown handler for the textarea. Returns nothing; the caller threads commit/cancel.
 *
 * - Esc → cancel (drop draft)
 * - Cmd/Ctrl+S → commit, then if an `onSave` was wired, call it (the preview-side caller feeds
 *   `model.handleFileSave` here). ⌘S must be `preventDefault`'d in preview mode because no
 *   global ⌘S handler runs there to consume the keystroke — leaving the default would let the
 *   browser try (and fail) to "Save Page". The old comment "let it bubble to Wave's save
 *   handler" describes a path that no longer exists in preview mode, so we drive the flush
 *   ourselves and stop the event.
 * - Cmd/Ctrl+Enter → commit
 * - plain blur (handled in onBlur, not here)
 */
/**
 * Three-way IME composition guard (`isComposing || keyCode === 229 || key === "Process"`).
 * Matches the project-wide convention (tag-editor / search / markdown-link-editor) so
 * confirming/canceling CJK candidates on macOS/Windows/Electron never commits or discards edits.
 */
export function isImeComposingKeyEvent(
    e: Pick<React.KeyboardEvent, "key" | "keyCode"> & { nativeEvent?: KeyboardEvent & { isComposing?: boolean } }
): boolean {
    const native = e.nativeEvent;
    return Boolean(native?.isComposing || e.keyCode === 229 || (e.key as string) === "Process");
}

export function makeInlineEditKeydown(opts: {
    commit: () => void;
    cancel: () => void;
    save?: () => void;
    /** Called on a bare Enter (no Shift/Cmd/Ctrl, not IME-composing) so the caller can split the block at the caret. */
    onSplitCaret?: () => void;
    /** Called when Backspace/Delete is pressed on an EMPTY draft so the caller can merge the
     *  cursor up into the previous block (standard text-editor behavior on a blank line). */
    onNavigateUp?: () => void;
}) {
    return (e: React.KeyboardEvent<HTMLElement>) => {
        if (isImeComposingKeyEvent(e)) {
            return;
        }
        if (e.key === "Escape") {
            e.preventDefault();
            opts.cancel();
            return;
        }
        const isCmd = e.metaKey || e.ctrlKey;
        // Merge-up on a blank line: pressing Backspace (or Delete) while the draft is empty jumps
        // to the PREVIOUS block and opens its editor — the same way Backspace on a blank line in
        // any standard editor pulls the caret up into the line above. Skipped while IME is composing
        // (candidates consume the key) and when the caller didn't wire onNavigateUp. Non-empty drafts
        // keep the textarea's native Backspace/Delete so deleting characters is unaffected.
        if ((e.key === "Backspace" || e.key === "Delete") && !isCmd && !e.shiftKey && opts.onNavigateUp != null) {
            const ta = e.currentTarget;
            if (((ta as HTMLTextAreaElement).value ?? (ta as HTMLElement).textContent ?? "").length === 0) {
                e.preventDefault();
                opts.onNavigateUp();
                return;
            }
        }
        // Split-on-Enter (note-app behavior): bare Enter ends the block, Shift+Enter keeps the
        // soft line break. Skip while IME is composing (Chinese/Japanese candidates send
        // Enter to pick a word) and when the caller didn't wire a split handler.
        if (e.key === "Enter" && !isCmd && !e.shiftKey && opts.onSplitCaret != null) {
            e.preventDefault();
            opts.onSplitCaret();
            return;
        }
        if (isCmd && (e.key === "s" || e.key === "S")) {
            // Commit synchronously so the draft atom carries the just-typed text before save runs.
            // Then flush it directly via the wired `save` callback. stopPropagation prevents the
            // event from reaching the global Cmd/Ctrl+S handler (keymodel saveFocusedPreviewDraft),
            // which would otherwise double-fire handleFileSave (harmless — it no-ops when the
            // draft is already cleared — but avoid the redundant write).
            e.preventDefault();
            e.stopPropagation();
            opts.commit();
            opts.save?.();
            return;
        }
        if (isCmd && e.key === "Enter") {
            e.preventDefault();
            opts.commit();
            return;
        }
    };
}

/** Convenience for tests or external integrations. */
export function isInlineEditingActive(): boolean {
    return globalStore.get(inlineEditingActiveAtom);
}

/**
 * Pure insert helper used by the insert-mode commit: splice `draftLines` into `lines` as a
 * new block before/after the anchor line (1-based), bracketed by a blank line so it renders
 * as its own block. Exported for tests.
 */
export function spliceInsertBlock(
    lines: string[],
    startLine: number,
    endLine: number,
    mode: "before" | "after",
    draftLines: string[]
): string[] {
    // Bracket the WHOLE anchor block, not just its first line: lists / tables / code blocks /
    // multi-line paragraphs span [startLine..endLine] (data-source-line-end), and "after" must
    // splice below endLine or the new block lands mid-block (e.g. tearing a list open between
    // its items). before → above startLine, after → below endLine.
    const startIdx = Math.max(0, Math.min(startLine - 1, lines.length));
    const endIdx = Math.max(0, Math.min(endLine - 1, lines.length));
    const block = mode === "before" ? [...draftLines, ""] : ["", ...draftLines];
    const next = lines.slice();
    next.splice(mode === "before" ? startIdx : endIdx + 1, 0, ...block);
    return next;
}

/** Result of moving a block: the rewritten text plus the moved block's new 1-based start line. */
export type MoveBlockResult = { text: string; newStartLine: number };

/**
 * Pure helper for Ctrl/Cmd + drag multi-block selection: given the anchor line the drag started
 * on and the [start..end] of the block currently under the pointer, return the contiguous
 * selection range [min, max]. Named so the (trivial) min/max merge has a tested contract and
 * the drag handler stays declarative.
 */
export function expandBlockSelection(
    anchorLine: number,
    crossedStart: number,
    crossedEnd: number
): { startLine: number; endLine: number } {
    return { startLine: Math.min(anchorLine, crossedStart), endLine: Math.max(anchorLine, crossedEnd) };
}

/**
 * Pure helper for block drag-and-drop reorder: move the source block range [srcStart..srcEnd]
 * (1-based, original coords) to before/after the target block anchored at `tgtLine`.
 *
 * Algorithm (order matters — remove first to avoid line-number drift):
 *   1) Remove the source block via `deleteBlockRange`, which handles the blank separator
 *      cleanup at the original junction so no orphaned blanks remain.
 *   2) Re-index the target against the post-deletion array — a source ABOVE the target shifts
 *      the target up by the source's height, so the insertion index is compensated.
 *   3) Splice the block back in, adding a separator blank ONLY where both neighbors are content.
 *      The block's internal lines (incl. blanks) are pushed verbatim, so code fences survive.
 *
 * Dropping a block onto itself (tgtLine inside [srcStart..srcEnd]) is a no-op.
 */
export function moveBlockRange(
    fullText: string,
    srcStart: number,
    srcEnd: number,
    tgtLine: number,
    mode: "before" | "after"
): MoveBlockResult {
    const lines = fullText.split(/\r\n|\n/);
    const n = lines.length || 1;
    const s = Math.max(1, Math.min(Math.trunc(srcStart), n));
    const e = Math.max(s, Math.min(Math.trunc(srcEnd), n));
    const block = lines.slice(s - 1, e);
    const tgt = Math.max(1, Math.min(Math.trunc(tgtLine), n));

    // Dropping a block onto itself (anchor equals either edge of its own range) → no-op.
    if (tgt >= s && tgt <= e) {
        return { text: fullText, newStartLine: s };
    }

    // 1) Remove the source block (deleteBlockRange collapses one separator at the junction).
    const afterDelete = deleteBlockRange(fullText, s, e);
    const afterLines = afterDelete.split(/\r\n|\n/);

    // 2) Re-index the target against the post-deletion array.
    const height = e - s + 1;
    const tgtIdx = tgt < s ? tgt - 1 : tgt - 1 - height; // 0-based line index in afterLines
    const insertIdx = mode === "before" ? Math.max(0, tgtIdx) : Math.min(afterLines.length, tgtIdx + 1);

    // 3) Splice back in, adding a separator blank only where both neighbors are content.
    const before = afterLines.slice(0, insertIdx);
    const after = afterLines.slice(insertIdx);
    const top = block[0];
    const bottom = block[block.length - 1];
    const above = before.length > 0 ? before[before.length - 1] : null;
    const below = after.length > 0 ? after[0] : null;
    const needAboveSep = above != null && above !== "" && top !== "";
    const needBelowSep = below != null && below !== "" && bottom !== "";

    const out: string[] = [];
    out.push(...before);
    if (needAboveSep) out.push("");
    out.push(...block);
    if (needBelowSep) out.push("");
    out.push(...after);

    // Trim any leading/trailing blank the move may have left at the document edges.
    while (out.length > 0 && out[0] === "") out.shift();
    while (out.length > 0 && out[out.length - 1] === "") out.pop();

    const newStartLine = before.length + (needAboveSep ? 1 : 0) + 1;
    return { text: out.join("\n"), newStartLine };
}

/**
 * Insert EXACTLY ONE blank row before/after the anchor block range, without any bracket
 * blank. Used by the block-edge insert buttons / Enter split to give the user an immediate
 * single-row editing target ("click → preview gains one line"). The eventual commit replaces
 * this row with the user's draft via commitPlaceholderBlock, which re-adds separator blanks
 * only as needed — so a single click nets exactly one new block, never stray blank rows.
 */
export function spliceBlankRow(
    lines: string[],
    startLine: number,
    endLine: number,
    mode: "before" | "after"
): string[] {
    const startIdx = Math.max(0, Math.min(startLine - 1, lines.length));
    const endIdx = Math.max(0, Math.min(endLine - 1, lines.length));
    const next = lines.slice();
    next.splice(mode === "before" ? startIdx : endIdx + 1, 0, "");
    return next;
}

/**
 * Finalize a placeholder-row edit: replace the pre-inserted blank row ([startLine..endLine])
 * with the user's draft, then guarantee the new block is separated from whatever surrounds it
 * by single blank lines — adding a blank on a side that lost its separator (the pre-insert
 * consumed it) and never duplicating one that still exists. Repeated inserts therefore
 * accumulate exactly one block each, with no stray blank runs.
 */
export function commitPlaceholderBlock(
    fullText: string,
    startLine: number,
    endLine: number,
    draftText: string
): string {
    const lines = fullText.split(/\r\n|\n/);
    const safeStart = Math.max(1, Math.min(Math.trunc(startLine), lines.length || 1));
    const safeEnd = Math.max(safeStart, Math.min(Math.trunc(endLine), lines.length));
    const draftLines = draftText.split(/\r\n|\n/);
    const out = [...lines.slice(0, safeStart - 1), ...draftLines, ...lines.slice(safeEnd)];
    let firstIdx = safeStart - 1; // first draft row's index in `out`
    let lastIdx = firstIdx + draftLines.length - 1; // …and its LAST row (multi-line drafts)
    // Front separator: draft starts with content directly under content → the blank that used
    // to separate them was consumed by the pre-insert, put one back.
    if (draftLines.length > 0 && out[firstIdx] !== "" && firstIdx > 0 && out[firstIdx - 1] !== "") {
        out.splice(firstIdx, 0, "");
        firstIdx++;
        lastIdx++;
    }
    // Rear separator: the draft's last row is content directly above content → add a blank.
    // Checked on the LAST draft row so multi-line drafts separate correctly past their body.
    if (draftLines.length > 0 && out[lastIdx] !== "" && lastIdx + 1 < out.length && out[lastIdx + 1] !== "") {
        out.splice(lastIdx + 1, 0, "");
    }
    return out.join("\n");
}

/**
 * Pure helper for the block-edge "+" buttons on a LIST ITEM: derive the pre-filled marker
 * text of the new sibling row from the hovered item's own source line.
 *   - "after" → next number (N+1); "before" → same number (source renumbering normalizes).
 *   - Bullet items keep their bullet; a line without any marker yields "" (plain row).
 */
export function makeListItemInsertMarker(itemSourceLine: string, placement: "before" | "after"): string {
    const ordered = itemSourceLine.match(/^(\s*)(\d+)([.)])\s+/);
    if (ordered != null) {
        const base = parseInt(ordered[2], 10);
        const num = placement === "after" ? base + 1 : base;
        return `${ordered[1]}${num}${ordered[3]} `;
    }
    const bullet = itemSourceLine.match(/^(\s*)([-+*])\s+/);
    if (bullet != null) {
        return `${bullet![1]}${bullet![2]} `;
    }
    return "";
}

/**
 * Pure helper for Enter inside a LIST block's draft (single item or whole list): splits the
 * draft at the caret into the current line and a NEW list line, returning the new draft plus
 * the new caret offset.
 *
 * Rules (fixes the "extra duplicated 1." bug):
 *   - Caret at line start + ordered marker → insert an empty sibling line ABOVE (same number;
 *     source renumbering fixes the sequence on commit). Never concatenates prefix+content,
 *     so nothing is duplicated.
 *   - Otherwise → split: text after the caret moves to a new line whose marker number is
 *     CURRENT+1 (real increment — the old code copied the current number verbatim, which made
 *     rendered numbering disagree with source).
 *   - Current line has no list marker (continuation text) → bare newline, no prefix invented.
 */
export function splitListItemDraft(draft: string, pos: number): { text: string; newPos: number } {
    const lineStart = draft.lastIndexOf("\n", pos) + 1;
    const nextBreak = draft.indexOf("\n", pos);
    const lineEnd = nextBreak === -1 ? draft.length : nextBreak;
    const line = draft.slice(lineStart, lineEnd);

    const ordered = line.match(/^(\s*)(\d+)([.)])\s+/);
    const bullet = ordered == null ? line.match(/^(\s*)([-+*])\s+/) : null;
    if (ordered == null && bullet == null) {
        // Continuation line without a marker: plain newline, cursor right after it.
        return { text: `${draft.slice(0, pos)}\n${draft.slice(pos)}`, newPos: pos + 1 };
    }

    const prefix = ordered ? `${ordered[1]}${ordered[2]}${ordered[3]} ` : `${bullet![1]}${bullet![2]} `;
    const incrementedPrefix = ordered ? `${ordered[1]}${parseInt(ordered[2], 10) + 1}${ordered[3]} ` : prefix;

    if (pos === lineStart) {
        // Line start: new empty sibling ABOVE, current line untouched (no content copy).
        return {
            text: `${draft.slice(0, lineStart)}${prefix}\n${draft.slice(lineStart)}`,
            newPos: lineStart + prefix.length,
        };
    }
    // Mid/end of line: tail becomes the next item with an incremented marker.
    return {
        text: `${draft.slice(0, pos)}\n${incrementedPrefix}${draft.slice(pos)}`,
        newPos: pos + 1 + incrementedPrefix.length,
    };
}

/**
 * Pure helper for "Enter at caret splits the block": keeps the BEFORE part in the anchor
 * block's source range and inserts the AFTER part as a new block right below it. Returns the
 * new full text plus the 1-based source line of the new block's CONTENT row (the second of
 * the two inserted lines — spliceInsertBlock brackets with a separator blank first) so the
 * follow-up editor focuses the row the user actually types into.
 *
 * Edge cases match the buttons:
 *  - caret at very end (after === "") → insert a blank row BELOW (cursor row = endLine + 2)
 *  - caret at very start (before === "") → insert a blank row ABOVE (cursor row = startLine)
 */
export function splitBlockAtCaretText(
    fullText: string,
    startLine: number,
    endLine: number,
    draftText: string,
    caretPos: number
): { text: string; newLine: number } {
    const before = draftText.slice(0, caretPos);
    const after = draftText.slice(caretPos);
    const lines = fullText.split(/\r\n|\n/);

    if (before === "") {
        // Caret at line start: the split row goes ABOVE, the current row keeps the
        // user's draft content. Write the draft into the block first, then insert a
        // single blank row above — the follow-up editor treats it as a placeholder
        // row, see commitPlaceholderBlock.
        const withDraft = replaceSourceRange(fullText, startLine, endLine, draftText);
        const midLines = withDraft.split(/\r\n|\n/);
        const newFull = spliceBlankRow(midLines, startLine, startLine, "before").join("\n");
        return { text: newFull, newLine: startLine };
    }
    if (after === "") {
        // Caret at line end: commit the typed draft into the block first, then hang
        // a blank row below for the follow-up placeholder editor. (Without the
        // replaceSourceRange call, the draft is silently discarded — the block keeps
        // its original text and the user sees their input vanish after pressing Enter.)
        const withDraft = replaceSourceRange(fullText, startLine, endLine, draftText);
        const midLines = withDraft.split(/\r\n|\n/);
        const draftEnd = startLine + draftText.split(/\r\n|\n/).length - 1;
        const newFull = spliceBlankRow(midLines, draftEnd, draftEnd, "after").join("\n");
        return { text: newFull, newLine: draftEnd + 1 };
    }
    const afterBeforeCommit = replaceSourceRange(fullText, startLine, endLine, before);
    const midLines = afterBeforeCommit.split(/\r\n|\n/);
    const beforeEnd = startLine + before.split(/\r\n|\n/).length - 1;
    const newFull = spliceInsertBlock(midLines, startLine, beforeEnd, "after", after.split(/\r\n|\n/)).join("\n");
    return { text: newFull, newLine: beforeEnd + 2 };
}

/**
 * Pure helper for deleting a whole block [startLine..endLine] from the source text. Keeps the
 * document tidy: also removes one leading/trailing blank line around the block (the separator
 * lines) and collapses any accidental blank run at the junction to a single blank, so deleting
 * a paragraph doesn't leave three consecutive blank lines. Returns the new full text.
 */
export function deleteBlockRange(fullText: string, startLine: number, endLine: number): string {
    const lines = fullText.split(/\r\n|\n/);
    const safeStart = Math.max(1, Math.min(Math.trunc(startLine), lines.length));
    const safeEnd = Math.max(safeStart, Math.min(Math.trunc(endLine), lines.length));
    const before = lines.slice(0, safeStart - 1);
    const after = lines.slice(safeEnd);
    // The block is normally wrapped in blank separator lines: drop ONE of the two (keep the
    // other) so the surrounding blocks still have a single blank between them. If only one
    // side has a blank, keep it (it's the paragraph separator).
    if (before.length > 0 && before[before.length - 1] === "" && after.length > 0 && after[0] === "") {
        before.pop();
    }
    const merged = before.concat(after);
    // never leave a leading/trailing blank (e.g. deleting the very first block)
    while (merged.length > 0 && merged[0] === "") {
        merged.shift();
    }
    while (merged.length > 0 && merged[merged.length - 1] === "") {
        merged.pop();
    }
    return merged.join("\n");
}

/**
 * Placeholder text for the inline-edit textarea (方案 03 §2). English-only per project
 * rule; keyed on the SESSION's block kind. Rendered natively by the textarea (shows only
 * while the draft is empty).
 */
export function placeholderForBlockKind(kind: InlineEditBlockKind | null | undefined): string {
    switch (kind) {
        case "p":
        case "blank":
            return "Type '/' for commands";
        case "list":
            return "List item";
        case "h":
            return "Heading";
        case "quote":
            return "Quote";
        case "code":
            return "Code";
        default:
            return "";
    }
}
