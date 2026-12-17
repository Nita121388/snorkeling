// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, test } from "vitest";
import { detectInlineTrigger, normalizeTriggerChar, nextTriggerPaletteState, resolvePaletteRowIndex } from "./triggers";
import { builtinSlashCommands } from "../block-editor/commands/slash";
import { filterSlashCommands } from "../block-editor/registry";

describe("normalizeTriggerChar", () => {
    test("full-width chars map to half-width; everything else unchanged", () => {
        expect(normalizeTriggerChar("：")).toBe(":");
        expect(normalizeTriggerChar("／")).toBe("/");
        expect(normalizeTriggerChar("＃")).toBe("#");
        expect(normalizeTriggerChar("·")).toBe("`");
        expect(normalizeTriggerChar("a")).toBe("a");
    });
});

describe("detectInlineTrigger", () => {
    test("slash at line start fires with query", () => {
        const m = detectInlineTrigger("/head", 5);
        expect(m).toEqual({ command: "slash", triggerStart: 0, queryStart: 1, query: "head" });
    });

    test("full-width slash fires the same", () => {
        const m = detectInlineTrigger("／tab", 4);
        expect(m?.command).toBe("slash");
        expect(m?.query).toBe("tab");
    });

    test("slash NOT at line start does not fire", () => {
        expect(detectInlineTrigger("a/b", 3)).toBeNull();
        expect(detectInlineTrigger("go /home", 8)).toBeNull();
    });

    test("emoji double-colon after a boundary char fires", () => {
        const m = detectInlineTrigger("hello ::smi", 11);
        expect(m).toEqual({ command: "emoji", triggerStart: 6, queryStart: 8, query: "smi" });
    });

    test("single colon does NOT fire", () => {
        expect(detectInlineTrigger("hello :smi", 10)).toBeNull();
        expect(detectInlineTrigger(":", 1)).toBeNull();
        expect(detectInlineTrigger("：心", 2)).toBeNull();
    });

    test("full-width double-colon fires (IME-open case)", () => {
        const m = detectInlineTrigger("：：心", 3);
        expect(m?.command).toBe("emoji");
        expect(m?.query).toBe("心");
    });

    test("mixed half+full width double-colon fires", () => {
        expect(detectInlineTrigger(":：smi", 5)?.command).toBe("emoji");
        expect(detectInlineTrigger("：:smi", 5)?.command).toBe("emoji");
    });

    test("double colon inside a URL does NOT fire (no boundary before '::')", () => {
        expect(detectInlineTrigger("https://example.com", 19)).toBeNull();
    });

    test("double colon directly after a word char does NOT fire", () => {
        expect(detectInlineTrigger("a::b", 4)).toBeNull();
    });

    test("emoji double-colon that is actually triple-colon: first valid pair from right wins", () => {
        // "hello :::smi" — pair [7,8] fails boundary (':' at pos 6 not a boundary),
        // so pair [6,7] wins, query becomes ":smi" (3rd colon absorbed into query).
        const m = detectInlineTrigger("hello :::smi", 12);
        expect(m?.command).toBe("emoji");
        expect(m?.triggerStart).toBe(6);
        expect(m?.query).toBe(":smi");
    });

    test("a space between trigger and caret dismisses (query contains whitespace)", () => {
        expect(detectInlineTrigger("/he llo", 7)).toBeNull();
        expect(detectInlineTrigger("::smi le", 8)).toBeNull();
    });

    test("triggers never fire inside a fenced code block", () => {
        const draft = "```\n::smi\n```";
        const caret = 4 + "::smi".length; // after "::smi" on line 2
        expect(detectInlineTrigger(draft, caret)).toBeNull();
    });

    test("no trigger char before caret on the line → null", () => {
        expect(detectInlineTrigger("plain", 5)).toBeNull();
        expect(detectInlineTrigger("", 0)).toBeNull();
    });

    test("caret at double-colon boundary: empty query is still a trigger", () => {
        const m = detectInlineTrigger("::", 2);
        expect(m).toEqual({ command: "emoji", triggerStart: 0, queryStart: 2, query: "" });
    });

    test("emoji trigger ignores chars on OTHER lines", () => {
        const draft = "::old\nnewline";
        // caret at end of "newline": line 2 has no trigger
        expect(detectInlineTrigger(draft, draft.length)).toBeNull();
    });

    test("nearest trigger wins: last one before the caret on the line", () => {
        const m = detectInlineTrigger("::a ::b", 7);
        expect(m?.triggerStart).toBe(4);
        expect(m?.query).toBe("b");
    });
});

// ---------------------------------------------------------------------------
// N43 — 内联调色板（slash / emoji）改词后高亮索引回落首行 + Enter 与显示同源。
//
// 回归背景：trackEditorTriggers 在同一个触发窗口（triggerStart 不变）里只换 query，
// 不重置 activeIndex。↑↓ 把高亮移到序号 N 再继续打词，列表收缩后 Enter 要么选中第 N+1
// 条错行，要么（越界时）选中首条而显示端把高亮夹在末条 —— 高亮与落点直接不一致。
// 同文件 slashEmojiState 已是「改词即 activeIndex: 0」的正确口径，本契约把两个内联面拉齐。
// ---------------------------------------------------------------------------

describe("nextTriggerPaletteState — 改词回落首行（N43）", () => {
    test("同窗口 + 改词：activeIndex 必须回到 0（旧实现保留 stale 索引）", () => {
        const prev = { query: "", triggerStart: 0, activeIndex: 7 };
        const next = nextTriggerPaletteState(prev, { triggerStart: 0, query: "h" });
        expect(next).toEqual({ query: "h", triggerStart: 0, activeIndex: 0 });
    });

    test("emoji 面同款：:: 后继续打字同样回落", () => {
        const prev = { query: "smi", triggerStart: 4, activeIndex: 9 };
        const next = nextTriggerPaletteState(prev, { triggerStart: 4, query: "smil" });
        expect(next.activeIndex).toBe(0);
        expect(next.query).toBe("smil");
    });

    test("同窗口 + 同词：返回 prev 本体（无多余渲染）", () => {
        const prev = { query: "h", triggerStart: 0, activeIndex: 3 };
        expect(nextTriggerPaletteState(prev, { triggerStart: 0, query: "h" })).toBe(prev);
    });

    test("新窗口（triggerStart 变）与无状态：全新状态高亮首行", () => {
        const prev = { query: "h", triggerStart: 0, activeIndex: 4 };
        expect(nextTriggerPaletteState(prev, { triggerStart: 9, query: "" })).toEqual({
            query: "",
            triggerStart: 9,
            activeIndex: 0,
        });
        expect(nextTriggerPaletteState(null, { triggerStart: 0, query: "" })).toEqual({
            query: "",
            triggerStart: 0,
            activeIndex: 0,
        });
    });
});

describe("resolvePaletteRowIndex — Enter 与显示同源（N43）", () => {
    test("越界夹到末行、空列表 -1、负数回 0", () => {
        expect(resolvePaletteRowIndex(7, 6)).toBe(5);
        expect(resolvePaletteRowIndex(3, 6)).toBe(3);
        expect(resolvePaletteRowIndex(0, 0)).toBe(-1);
        expect(resolvePaletteRowIndex(-2, 4)).toBe(0);
    });

    test("斜杠列表真实收缩：↑↓×7 后打 \"h\"，Enter 必须落到过滤结果首条", () => {
        const cmds = builtinSlashCommands();
        const all = filterSlashCommands(cmds, "");
        expect(all.length).toBeGreaterThan(7); // 前提：空词时足够长，旧实现能停在序号 7
        let state = nextTriggerPaletteState(null, { triggerStart: 0, query: "" });
        state = { ...state, activeIndex: 7 }; // 用户按了 7 次 ArrowDown
        state = nextTriggerPaletteState(state, { triggerStart: 0, query: "h" });
        const filtered = filterSlashCommands(cmds, state.query);
        const pickedIndex = resolvePaletteRowIndex(state.activeIndex, filtered.length);
        expect(filtered[pickedIndex]?.id).toBe("heading-1");
    });

    test("旧实现的错行/分叉形态可复现：stale 索引 7 + 过滤结果 6 条", () => {
        // 用户 ↑↓×7 后打 "head"（20 → 6 条）。旧行为：Enter 取 items[7] ?? items[0]
        // = heading-1，而显示端 Math.min(7, 5) = heading-6 高亮 —— 高亮与落点不一致。
        const cmds = builtinSlashCommands();
        const filtered = filterSlashCommands(cmds, "head");
        expect(filtered.length).toBe(6);
        const displayIndex = resolvePaletteRowIndex(0, filtered.length); // 修后：改词即回落 0
        expect(filtered[displayIndex]?.id).toBe("heading-1");
    });
});
