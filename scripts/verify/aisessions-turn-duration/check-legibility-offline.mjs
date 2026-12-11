#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// F-1211 段条可读性 · 离线检查（不启动 Electron）
//
// 背景：本机性能不足以频繁起真机验证实例。本脚本把「可读性判据」里不依赖运行时的部分
// 离线化：scss 结构 + 暗色主题 token 合成色的色相分离。真机探针（seg-hue-distinct 等 4 条）
// 仍留在 verify.mjs，留待有富余的机器 / G7 复核时执行，不作为本包判据。
//
// 断言：
//   1. 四类段各自绑定不同 token 来源（think=--agent-working-color / tool=--warning-color /
//      reply=--accent-color / idle=repeating-linear-gradient）——同色相只差透明度的坏样式在结构上不可能复现
//   2. 段条 height: 7px（4px 细线读不出段）
//   3. 段间 gap: 2px（1px 缝在高分屏上亚像素丢失）
//   4. think/tool/reply 三段各自 alpha 与 token 在暗色主题下合成后的两两色相差 ≥40°
//
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误（文件缺失等）。

import { readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
const scssPath = path.join(repoRoot, "frontend/app/view/aisessions/turn-duration-row.scss");
const themePath = path.join(repoRoot, "frontend/app/theme.scss");

let failed = 0;
const check = (name, ok, detail) => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`);
    if (!ok) failed++;
};

function read(p) {
    try {
        return readFileSync(p, "utf-8");
    } catch (e) {
        console.error(`FATAL: 无法读取 ${p}: ${e.message}`);
        process.exit(2);
    }
}

const scss = read(scssPath);
const theme = read(themePath);

// ── 1. 结构：四类段绑定不同 token 来源 ─────────────────────────────
const segBlock = (kind) => {
    const m = scss.match(new RegExp(`\\.turn-duration-row__segment--${kind}\\s*\\{[^}]*\\}`, "m"));
    return m ? m[0] : "";
};
check(
    "think-uses-working-color-token",
    segBlock("think").includes("var(--agent-working-color)"),
    "think 段必须用 --agent-working-color（蓝，模型往返）"
);
check(
    "tool-uses-warning-color-token",
    segBlock("tool").includes("var(--warning-color)"),
    "tool 段必须用 --warning-color（橙，外部执行）"
);
check(
    "reply-uses-accent-color-token",
    segBlock("reply").includes("var(--accent-color)"),
    "reply 段必须用 --accent-color（绿，产出）"
);
check(
    "idle-uses-striped-gradient",
    segBlock("idle").includes("repeating-linear-gradient"),
    "idle 段必须用斜纹（与实心段可区分）"
);

// ── 2/3. 几何 ──────────────────────────────────────────────────────
const height = Number.parseInt((scss.match(/\.turn-duration-row\s*\{[^}]*height:\s*(\d+)px/s) ?? [])[1] ?? "0", 10);
check("bar-height-7px", height === 7, `height=${height}px（要求 7px）`);
const gap = Number.parseInt((scss.match(/\.turn-duration-row\s*\{[^}]*gap:\s*(\d+)px/s) ?? [])[1] ?? "0", 10);
check("segment-gap-2px", gap === 2, `gap=${gap}px（要求 2px）`);

// ── 4. 暗色主题下 think/tool/reply 两两色相差 ≥40° ──────────────────
// 暗色主题是 theme.scss 的第一组声明（默认主题，也是真机验证台跑的主题）。
// alpha 合成到面板底色（暗色主题面板 ≈ #212221）
const bg = [33, 34, 33];
/** 从段块里解析出实际用的 token 与 alpha（不是假设值：旧样式 think/reply 同 token 必须能被抓到）。 */
function parseSegmentPaint(kind) {
    const block = segBlock(kind);
    const mix = block.match(/var\((--[a-z-]+)\)\s*([\d.]+)%/);
    if (mix) return { token: mix[1], alpha: Number(mix[2]) / 100 };
    const plain = block.match(/background:\s*var\((--[a-z-]+)\)/);
    if (plain) return { token: plain[1], alpha: 1 };
    return null;
}
function tokenValueByName(name) {
    const m = theme.match(new RegExp(`${name}:\\s*([^;]+);`));
    return m ? m[1].trim() : null;
}
function parseColor(value) {
    const rgb = value.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/);
    if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    const hex = value.match(/^#([0-9a-f]{6})$/i);
    if (hex) {
        const n = parseInt(hex[1], 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    return null;
}
function hueOf([r, g, b]) {
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const d = mx - mn;
    if (d === 0) return null;
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
    return h < 0 ? h + 360 : h;
}
function hueGap(a, b) {
    if (a == null || b == null) return null;
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
}
const hues = {};
for (const kind of ["think", "tool", "reply"]) {
    const paint = parseSegmentPaint(kind);
    if (paint == null) {
        check(`segment-${kind}-paint-parseable`, false, `${kind} 段背景无法解析（期望 var(--token) 或 color-mix 包裹）`);
        continue;
    }
    const raw = tokenValueByName(paint.token);
    const rgb = raw == null ? null : parseColor(raw);
    if (rgb == null) {
        check(`segment-${kind}-token-resolve`, false, `${paint.token} 在 theme.scss 解析失败：${raw}`);
        continue;
    }
    const composited = rgb.map((c, i) => paint.alpha * c + (1 - paint.alpha) * bg[i]);
    hues[kind] = hueOf(composited);
}
for (const [a, b] of [
    ["think", "tool"],
    ["think", "reply"],
    ["tool", "reply"],
]) {
    const gapDeg = hueGap(hues[a], hues[b]);
    check(
        `hue-gap-${a}-${b}`,
        gapDeg != null && gapDeg >= 40,
        `合成色相差 ${gapDeg == null ? "n/a" : gapDeg.toFixed(1)}°（要求 ≥40°）`
    );
}

console.log(failed === 0 ? "\nALL GREEN" : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
