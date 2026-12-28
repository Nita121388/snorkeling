// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// tool-diff-view 契约测试（任务包 B4-B）：
//  - parseToolDiff：edit(old/new)、write(content)、unified diff、非 diff 返回 null
//  - ToolDiffView：红绿统计渲染 + 超过 maxInitialLines 的折叠/展开

// @vitest-environment jsdom

import { act } from "react";

// jsdom 下 act(...) 需要显式开关，否则 React 打 "not configured to support act" 噪音。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initI18n } from "@/i18n/config";
import { parseToolDiff, ToolDiffView, type ParsedToolDiff } from "./tool-diff-view";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(async () => {
    await initI18n("en");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    container = null;
    root = null;
});

function render(diff: ParsedToolDiff, maxInitialLines?: number): HTMLDivElement {
    act(() => root?.render(<ToolDiffView diff={diff} maxInitialLines={maxInitialLines} />));
    const el = container?.firstElementChild as HTMLDivElement | null;
    if (el == null) throw new Error("ToolDiffView 未渲染");
    return el;
}

describe("parseToolDiff — edit 工具（old_string/new_string）", () => {
    it("公共前缀/后缀作 context，中间为 del + add，统计正确", () => {
        const diff = parseToolDiff(
            "edit",
            JSON.stringify({
                file_path: "src/app.ts",
                old_string: "line1\nline2\nline3",
                new_string: "line1\nCHANGED\nline3",
            })
        );
        expect(diff).not.toBeNull();
        expect(diff!.filePath).toBe("src/app.ts");
        expect(diff!.added).toBe(1);
        expect(diff!.removed).toBe(1);
        expect(diff!.lines).toEqual([
            { kind: "context", text: "line1" },
            { kind: "del", text: "line2" },
            { kind: "add", text: "CHANGED" },
            { kind: "context", text: "line3" },
        ]);
    });

    it("驼峰键 oldString/newString 同样支持", () => {
        const diff = parseToolDiff("Edit", JSON.stringify({ filePath: "a.ts", oldString: "x", newString: "y\nz" }));
        expect(diff).not.toBeNull();
        expect(diff!.added).toBe(2);
        expect(diff!.removed).toBe(1);
    });

    it("大小写不敏感：str_replace / multi_edit / file_change 都识别", () => {
        for (const name of ["str_replace", "Multi_Edit", "FILE_CHANGE", "apply_patch"]) {
            const diff = parseToolDiff(name, JSON.stringify({ path: "f.ts", old_string: "a", new_string: "b" }));
            expect(diff, name).not.toBeNull();
        }
    });

    it("todo_write 不算编辑工具", () => {
        const diff = parseToolDiff("todo_write", JSON.stringify({ content: "todos" }));
        expect(diff).toBeNull();
    });
});

describe("parseToolDiff — write 工具（content）", () => {
    it("全部视为新增行", () => {
        const diff = parseToolDiff("Write", JSON.stringify({ file_path: "new.ts", content: "a\nb\nc" }));
        expect(diff).not.toBeNull();
        expect(diff!.filePath).toBe("new.ts");
        expect(diff!.added).toBe(3);
        expect(diff!.removed).toBe(0);
        expect(diff!.lines.every((l) => l.kind === "add")).toBe(true);
        expect(diff!.lines.map((l) => l.text)).toEqual(["a", "b", "c"]);
    });

    it("以换行结尾不虚增空行", () => {
        const diff = parseToolDiff("write", JSON.stringify({ path: "x.ts", content: "a\n" }));
        expect(diff!.added).toBe(1);
    });
});

describe("parseToolDiff — outputText unified diff", () => {
    it("解析 hunk/add/del/context 并从 +++ b/ 提取文件名", () => {
        const output = [
            "diff --git a/src/util.ts b/src/util/util.ts",
            "index 111..222 100644",
            "--- a/src/util.ts",
            "+++ b/src/util/util.ts",
            "@@ -1,3 +1,4 @@",
            " context1",
            "-old",
            "+new",
            "+extra",
            " context2",
        ].join("\n");
        const diff = parseToolDiff("edit", JSON.stringify({ file_path: "src/util.ts" }), output);
        expect(diff).not.toBeNull();
        expect(diff!.filePath).toBe("src/util.ts");
        expect(diff!.added).toBe(2);
        expect(diff!.removed).toBe(1);
        expect(diff!.lines).toEqual([
            { kind: "hunk", text: "@@ -1,3 +1,4 @@" },
            { kind: "context", text: "context1" },
            { kind: "del", text: "old" },
            { kind: "add", text: "new" },
            { kind: "add", text: "extra" },
            { kind: "context", text: "context2" },
        ]);
    });

    it("非编辑工具 + 输出含 unified diff 也能识别（bash 输出 diff）", () => {
        const diff = parseToolDiff("bash", undefined, "@@ -1 +1 @@\n-a\n+b\n");
        expect(diff).not.toBeNull();
        expect(diff!.added).toBe(1);
        expect(diff!.removed).toBe(1);
    });
});

describe("parseToolDiff — 非 diff 返回 null", () => {
    it("read 工具（无 old/new/content、无 diff 输出）", () => {
        expect(parseToolDiff("read", JSON.stringify({ file_path: "a.ts" }))).toBeNull();
        expect(parseToolDiff("Read", JSON.stringify({ path: "a.ts" }), "file contents...")).toBeNull();
    });

    it("args 非 JSON 或无有效键", () => {
        expect(parseToolDiff("edit", "not json")).toBeNull();
        expect(parseToolDiff("edit", JSON.stringify({ file_path: "a.ts" }))).toBeNull();
        expect(parseToolDiff("edit", undefined, "no diff here")).toBeNull();
    });
});

describe("ToolDiffView — 渲染契约", () => {
    const editDiff = (n = 3): ParsedToolDiff => ({
        filePath: "src/app/main.ts",
        lines: [
            { kind: "context", text: "ctx" },
            ...Array.from({ length: n }, (_, i) => ({ kind: "del" as const, text: `del${i}` })),
            ...Array.from({ length: n }, (_, i) => ({ kind: "add" as const, text: `add${i}` })),
            { kind: "hunk", text: "@@ -1 +1 @@" },
        ],
        added: n,
        removed: n,
    });

    it("头部渲染文件名与红绿统计 +N / -M", () => {
        const el = render(editDiff());
        expect(el.textContent).toContain("main.ts");
        expect(el.textContent).toContain("+3");
        expect(el.textContent).toContain("-3");
    });

    it("语义配色：add 行带 bg-success/10，del 行带 bg-error/10", () => {
        const el = render(editDiff());
        expect(el.querySelector(".bg-success\\/10")).not.toBeNull();
        expect(el.querySelector(".bg-error\\/10")).not.toBeNull();
    });

    it("超过 maxInitialLines 折叠：先截断，展开后全量、可收起", () => {
        const diff = editDiff(30); // 62 行
        const el = render(diff, 10);
        const lineCount = () => el.querySelectorAll(".font-mono > div").length;
        expect(lineCount()).toBe(10);

        const expandBtn = el.querySelector<HTMLButtonElement>("button");
        expect(expandBtn).not.toBeNull();
        act(() => expandBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
        expect(lineCount()).toBe(62);

        const collapseBtn = el.querySelector<HTMLButtonElement>("button");
        act(() => collapseBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
        expect(lineCount()).toBe(10);
    });

    it("不超过 maxInitialLines 时不出现展开按钮", () => {
        const el = render(editDiff(1), 40);
        expect(el.querySelector("button")).toBeNull();
    });

    it("无 filePath 时不渲染文件名但仍有统计", () => {
        const diff: ParsedToolDiff = { lines: [{ kind: "add", text: "x" }], added: 1, removed: 0 };
        const el = render(diff);
        expect(el.textContent).toContain("+1");
        expect(el.querySelector("i.fa-file-pen")).toBeNull();
    });
});
