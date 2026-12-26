// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// MarkdownReadonly 渲染与静态契约回归锁（Pack MD-1）。
// 1. 真实渲染标题 / 列表 / 代码块；
// 2. stripFrontmatter 只剥离合法闭合的 YAML frontmatter；
// 3. 源码静态契约：不得引入重型编辑器/完整 markdown 渲染器依赖。

// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MarkdownReadonly } from "./markdown-readonly";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
});

describe("MarkdownReadonly", () => {
    it("renders headings, lists and fenced code blocks as real HTML", () => {
        act(() => {
            root.render(
                <MarkdownReadonly text={"# Title\n\n- item1\n- item2\n\n```ts\nconst x = 1;\n```"} testId="md-test" />
            );
        });
        const host = container.querySelector('[data-testid="md-test"]');
        expect(host).not.toBeNull();
        const h1 = host!.querySelector("h1");
        expect(h1).not.toBeNull();
        expect(h1!.textContent).toBe("Title");
        expect(host!.querySelector("ul")).not.toBeNull();
        expect(host!.querySelectorAll("li")).toHaveLength(2);
        expect(host!.querySelector("code")).not.toBeNull();
        expect(host!.querySelector("code")!.textContent).toContain("const x = 1;");
    });

    it("strips leading YAML frontmatter when stripFrontmatter is set", () => {
        act(() => {
            root.render(
                <MarkdownReadonly text={"---\nname: test\n---\n# Body"} stripFrontmatter testId="md-fm" />
            );
        });
        const host = container.querySelector('[data-testid="md-fm"]');
        expect(host).not.toBeNull();
        const h1 = host!.querySelector("h1");
        expect(h1).not.toBeNull();
        expect(h1!.textContent).toBe("Body");
        expect(host!.textContent).not.toContain("name: test");
    });

    it("keeps unclosed frontmatter-looking text intact", () => {
        const text = "---\nname: test\n# Body";
        act(() => {
            root.render(<MarkdownReadonly text={text} stripFrontmatter testId="md-unclosed" />);
        });
        const host = container.querySelector('[data-testid="md-unclosed"]');
        expect(host).not.toBeNull();
        expect(host!.textContent).toContain("name: test");
    });

    it("static contract: no heavy editor/rendering dependencies", () => {
        // vitest rewrites import.meta.url to a non-file scheme in jsdom: resolve from repo root instead.
        const source = readFileSync(
            resolve(process.cwd(), "frontend/app/element/markdown-readonly.tsx"),
            "utf8"
        );
        expect(source).not.toContain("monaco");
        expect(source).not.toContain("markdown-inline-edit");
        expect(source).not.toContain("block-editor");
        expect(source).not.toContain('from "./markdown"');
    });
});
