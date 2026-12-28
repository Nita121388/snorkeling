// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// changed-files-strip 契约测试（任务包 B4-B）：
//  - extractChangedFiles：提取/去重/累加、排除纯 read、聚焦改动类
//  - ChangedFilesStrip：空列表返回 null、芯片渲染与点击回调

// @vitest-environment jsdom

import { act } from "react";

// jsdom 下 act(...) 需要显式开关，否则 React 打 "not configured to support act" 噪音。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";
import { ChangedFilesStrip, extractChangedFiles } from "./changed-files-strip";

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

function render(files: ReturnType<typeof extractChangedFiles>, onOpenFile?: (path: string) => void): void {
    act(() => root?.render(<ChangedFilesStrip files={files} onOpenFile={onOpenFile} />));
}

describe("extractChangedFiles — 提取契约", () => {
    it("聚焦改动类工具并从多种 path 键提取", () => {
        const files = extractChangedFiles([
            { name: "edit", args: JSON.stringify({ file_path: "src/a.ts", old_string: "x", new_string: "yy" }) },
            { name: "write", args: JSON.stringify({ path: "docs/b.md", content: "hello" }) },
            { name: "str_replace", args: JSON.stringify({ filePath: "src/c.ts", oldText: "1", newText: "22" }) },
        ]);
        expect(files.map((f) => f.path)).toEqual(["src/a.ts", "docs/b.md", "src/c.ts"]);
        expect(files.map((f) => f.name)).toEqual(["a.ts", "b.md", "c.ts"]);
        expect(files[0]).toMatchObject({ added: 1, removed: 1, op: "edit" });
        expect(files[1]).toMatchObject({ added: 1, removed: 0, op: "write" });
        expect(files[2]).toMatchObject({ added: 1, removed: 1, op: "edit" });
    });

    it("同一文件多次改动：反斜杠规范化去重并累加 added/removed", () => {
        const files = extractChangedFiles([
            { name: "edit", args: JSON.stringify({ file_path: "src\\a.ts", old_string: "x", new_string: "y\nz" }) },
            { name: "edit", args: JSON.stringify({ file_path: "src/a.ts", old_string: "y", new_string: "w" }) },
            { name: "Write", args: JSON.stringify({ file: "other.ts", content: "abc" }) },
        ]);
        expect(files).toHaveLength(2);
        const a = files.find((f) => f.path === "src\\a.ts")!;
        expect(a.added).toBe(3); // 2 + 1
        expect(a.removed).toBe(2); // 1 + 1
        // 无 diff 信息的 write 不再出现；有 content 的 write 计 1 行
        const other = files.find((f) => f.name === "other.ts")!;
        expect(other.added).toBe(1);
    });

    it("排除纯 read 与非编辑类工具", () => {
        const files = extractChangedFiles([
            { name: "read", args: JSON.stringify({ file_path: "a.ts" }) },
            { name: "Read", args: JSON.stringify({ path: "b.ts" }) },
            { name: "bash", args: JSON.stringify({ file: "c.ts" }) },
            { name: "todo_write", args: JSON.stringify({ file: "d.ts", content: "todos" }) },
            { name: "grep", args: JSON.stringify({ file_path: "e.ts" }) },
        ]);
        expect(files).toEqual([]);
    });

    it("args 非 JSON 或缺路径键时跳过", () => {
        const files = extractChangedFiles([
            { name: "edit", args: "not json" },
            { name: "edit", args: JSON.stringify({ old_string: "x", new_string: "y" }) },
        ]);
        expect(files).toEqual([]);
    });

    it("无 diff 信息（old/new 之外的裸 write）时计数为 0 但仍登记", () => {
        const files = extractChangedFiles([{ name: "edit", args: JSON.stringify({ file_path: "a.ts", foo: 1 }) }]);
        expect(files).toHaveLength(1);
        expect(files[0]).toMatchObject({ added: 0, removed: 0, op: "edit" });
    });
});

describe("ChangedFilesStrip — 渲染契约", () => {
    it("空列表返回 null（不渲染任何节点）", () => {
        render([]);
        expect(container?.innerHTML).toBe("");
    });

    it("渲染芯片：图标 + 文件名 + +N -M，title 为完整路径", () => {
        const files = extractChangedFiles([
            { name: "edit", args: JSON.stringify({ file_path: "src/a.ts", old_string: "x", new_string: "yy" }) },
            { name: "write", args: JSON.stringify({ path: "docs/b.md", content: "hello\nworld" }) },
        ]);
        render(files);
        const chips = Array.from(container!.querySelectorAll<HTMLButtonElement>("button[title]"));
        expect(chips).toHaveLength(2);
        expect(chips[0].getAttribute("title")).toBe("src/a.ts");
        expect(chips[0].textContent).toContain("a.ts");
        expect(chips[0].textContent).toContain("+1");
        expect(chips[0].textContent).toContain("-1");
        expect(chips[1].getAttribute("title")).toBe("docs/b.md");
        expect(chips[1].textContent).toContain("b.md");
        expect(chips[1].textContent).toContain("+2");
        expect(chips[1].querySelector("i.fa-file-plus")).not.toBeNull();
    });

    it("点击芯片回调 onOpenFile(path)", () => {
        const onOpenFile = vi.fn();
        const files = extractChangedFiles([
            { name: "edit", args: JSON.stringify({ file_path: "src/a.ts", old_string: "x", new_string: "y" }) },
        ]);
        render(files, onOpenFile);
        const chip = container!.querySelector<HTMLButtonElement>("button[title='src/a.ts']");
        expect(chip).not.toBeNull();
        act(() => chip!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
        expect(onOpenFile).toHaveBeenCalledWith("src/a.ts");
    });

    it("无 onOpenFile 时点击不抛错", () => {
        const files = extractChangedFiles([
            { name: "edit", args: JSON.stringify({ file_path: "a.ts", old_string: "x", new_string: "y" }) },
        ]);
        render(files, undefined);
        const chip = container!.querySelector<HTMLButtonElement>("button");
        expect(chip).not.toBeNull();
        act(() => chip!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    });
});
