// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// BlockMask 的遮罩模式解析（2026-12-10 任务 12-10-locate-highlight-nonblocking）。
//
// 背景：`.block-mask.show-block-mask` 带 `pointer-events: auto`（布局模式要挡住块内容的
// 交互）。之前「定位到块」高亮也复用了 show-block-mask，导致高亮存续期（同 tab 1.2s /
// 跨 tab 2.6s，见 block-jump-signal.ts / session-overview-model.ts）目标块点不了。
// 因此高亮态改走独立的 `show-block-highlight` 类：纯视觉提示，不接管指针事件。

export type BlockMaskMode = "layout" | "highlight" | "none";

/**
 * 解析遮罩模式。布局模式（control+shift 显示块号）优先于高亮，与拆分前的渲染顺序一致。
 */
export function resolveBlockMaskMode(
    isLayoutMode: boolean,
    showOverlayBlockNums: boolean,
    hasHighlight: boolean
): BlockMaskMode {
    if (isLayoutMode && showOverlayBlockNums) {
        return "layout";
    }
    if (hasHighlight) {
        return "highlight";
    }
    return "none";
}

/**
 * 生成 mask 的 className。
 *
 * 不变量：高亮态绝不携带 `show-block-mask`（该类 = pointer-events: auto），
 * 只携带 `show-block-highlight`（SCSS 中保持 pointer-events: none）。
 */
export function blockMaskClassName(mode: BlockMaskMode, hasHighlight: boolean): string {
    const parts = ["block-mask"];
    if (mode === "layout") {
        parts.push("show-block-mask");
    }
    if (mode === "highlight") {
        parts.push("show-block-highlight");
    }
    if (hasHighlight) {
        parts.push("bg-blue-500/10");
    }
    return parts.join(" ");
}
