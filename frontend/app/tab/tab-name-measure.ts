// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Tab 名字宽度实测（canvas measureText）。
//
// 为什么要实测：Tab 宽度按内容 shrink-to-fit（N-1208），固定 100px 会让短名 Tab
// 右侧留一大片空白。名字最长 14 字（MaxTabNameLength），实测比按字符数估算准，
// 且对中英文混排、不同字体栈都成立（按字符数估算会把中文算窄一半）。
//
// 字体来源：优先读真实 `.tab .name` 的 computed font（应用字体栈 + 11px/500），
// 读不到（jsdom / 首帧前）退回同样的 CSS 声明字符串；canvas 上下文拿不到时按
// 「格宽 ≈ 0.55em」估算，保证布局不会因为测量失败而崩。

const FallbackFont = "500 11px system-ui, sans-serif";
const FallbackEmWidth = 0.55;
const MaxCacheEntries = 256;

let measureCtx: CanvasRenderingContext2D | null | undefined;
let resolvedFont: string | null = null;
const widthCache = new Map<string, number>();

function getCanvasContext(): CanvasRenderingContext2D | null {
    if (measureCtx !== undefined) {
        return measureCtx;
    }
    if (typeof document === "undefined") {
        measureCtx = null;
        return measureCtx;
    }
    try {
        measureCtx = document.createElement("canvas").getContext("2d");
    } catch {
        measureCtx = null;
    }
    return measureCtx;
}

/** 读真实 Tab 名字的 computed font；读不到就退回声明字符串。 */
export function resolveTabNameFont(root?: Element | null): string {
    if (resolvedFont != null) {
        return resolvedFont;
    }
    const host = root ?? (typeof document !== "undefined" ? document : null);
    const nameEl = host?.querySelector?.(".tab .name") as HTMLElement | null;
    if (nameEl != null && typeof window !== "undefined") {
        const computed = window.getComputedStyle(nameEl);
        const font = [computed.fontStyle, computed.fontWeight, computed.fontSize, computed.fontFamily]
            .filter((part) => part != null && part !== "" && part !== "normal")
            .join(" ");
        if (font.trim() !== "") {
            resolvedFont = font;
            return resolvedFont;
        }
    }
    return FallbackFont;
}

function parseFontSizePx(font: string): number {
    const match = font.match(/(\d+(?:\.\d+)?)px/);
    return match ? Number(match[1]) : 11;
}

/** 名字文本宽度（px，向上取整）。按 font+text 缓存，最多 256 条。 */
export function measureTabNameWidth(text: string, font?: string, root?: Element | null): number {
    const value = text ?? "";
    if (value === "") {
        return 0;
    }
    const effectiveFont = font ?? resolveTabNameFont(root);
    const cacheKey = `${effectiveFont}\u0000${value}`;
    const cached = widthCache.get(cacheKey);
    if (cached != null) {
        return cached;
    }
    let width: number;
    const ctx = getCanvasContext();
    if (ctx != null) {
        ctx.font = effectiveFont;
        width = Math.ceil(ctx.measureText(value).width);
    } else {
        // 无法测量时的保守估算：按 0.55em 计，宁可略宽也不让名字被裁。
        width = Math.ceil([...value].length * parseFontSizePx(effectiveFont) * FallbackEmWidth);
    }
    if (widthCache.size >= MaxCacheEntries) {
        widthCache.clear();
    }
    widthCache.set(cacheKey, width);
    return width;
}

/** 测试用：清空缓存与字体探测结果（真实渲染中字体不变，不需要清）。 */
export function __resetTabNameMeasureCacheForTests(): void {
    widthCache.clear();
    resolvedFont = null;
    measureCtx = undefined;
}
