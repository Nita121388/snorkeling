// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Files 目录树 i18n 契约（12-17-treeview-i18n，treeview 分片）。
//
// 回归背景：`frontend/app/treeview/`（TreeView 目录树 + 文件悬浮信息卡片）里的用户
// 可见英文全部藏在纯工厂 / 纯函数的对象字面量里（`buildVisibleRows` 的 Loading/错误/
// 截断合成行、`buildFileMetaRows` 的 Size/Modified 行标签、`describeMimeType` 的类型
// 徽章、`getErrorText` 的 Not found），`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本
// 与 JSX 属性所以逃过闸门（第 40/41/42 轮同族）。本契约锁四件事：
//   1. zh 界面合成行 / 悬浮卡片标签 / 类型徽章 / 错误文案都是中文；
//   2. en 界面与迁移前逐字一致（观感零变化）；
//   3. en/zh 的 preview:tree 键集 parity（含本轮 16 个新键）；
//   4. 新键防回潮（键在 locale 里且 i18n 实例可解析）。

import { buildVisibleRows, type TreeNodeData } from "@/app/treeview/treeview";
import {
    buildFileMetaRows,
    describeMimeType,
    getErrorText,
    type FileMetaNode,
} from "@/app/treeview/treeview-file-tooltip";
import { i18n, initI18n } from "@/i18n/config";
import enPreview from "@/i18n/locales/en/preview.json";
import zhPreview from "@/i18n/locales/zh/preview.json";
import { beforeEach, describe, expect, it } from "vitest";

const NEW_KEYS = [
    "loading",
    "error",
    "unableToLoadDirectory",
    "showingFirstEntries",
    "unknownError",
    "size",
    "modified",
    "notFound",
    "folder",
    "file",
    "image",
    "video",
    "audio",
    "font",
    "text",
    "archive",
] as const;

function makeNodes(entries: TreeNodeData[]): Map<string, TreeNodeData> {
    return new Map(entries.map((entry) => [entry.id, entry]));
}

function makeFileNode(overrides: Partial<FileMetaNode> = {}): FileMetaNode {
    return {
        label: "design.md",
        path: "/Users/mike/project/design.md",
        isDirectory: false,
        mimeType: "text/markdown",
        size: 4300,
        modtime: Date.parse("2026-03-10T09:00:00.000Z"),
        ...overrides,
    };
}

function syntheticRowLabels(nodes: Map<string, TreeNodeData>, rootId: string): string[] {
    return buildVisibleRows(nodes, [rootId], new Set([rootId]))
        .filter((row) => row.kind !== "node")
        .map((row) => row.label ?? "");
}

describe("zh 文案：Files 目录树与悬浮卡片不再弹英文", () => {
    beforeEach(async () => {
        await initI18n("zh");
    });

    it("加载中合成行是中文", () => {
        const nodes = makeNodes([{ id: "root", isDirectory: true, childrenStatus: "loading" }]);
        expect(syntheticRowLabels(nodes, "root")).toEqual(["加载中…"]);
    });

    it("错误合成行是中文（带 staterror 前缀与无 staterror 两种）", () => {
        const withError = makeNodes([
            { id: "root", isDirectory: true, childrenStatus: "error", staterror: "boom" },
        ]);
        expect(syntheticRowLabels(withError, "root")).toEqual(["错误：boom"]);

        const withoutError = makeNodes([{ id: "root", isDirectory: true, childrenStatus: "error" }]);
        expect(syntheticRowLabels(withoutError, "root")).toEqual(["无法加载目录"]);
    });

    it("截断合成行是中文", () => {
        const nodes = makeNodes([
            {
                id: "root",
                isDirectory: true,
                childrenStatus: "capped",
                childrenIds: ["f1"],
                capInfo: { max: 200 },
            },
            { id: "f1", parentId: "root", isDirectory: false, label: "one.txt" },
        ]);
        expect(syntheticRowLabels(nodes, "root")).toEqual(["只显示前 200 条"]);
    });

    it("悬浮卡片元信息行标签是中文", () => {
        const rows = buildFileMetaRows(makeFileNode());
        expect(rows.map((row) => row.label)).toEqual(["大小", "修改时间"]);
    });

    it("类型徽章是中文（文件夹/文件/图片/视频/音频/字体/文本/归档）", () => {
        expect(describeMimeType("directory", true)).toBe("文件夹");
        expect(describeMimeType(undefined, false)).toBe("文件");
        expect(describeMimeType("image/png")).toBe("图片");
        expect(describeMimeType("video/mp4")).toBe("视频");
        expect(describeMimeType("audio/mpeg")).toBe("音频");
        expect(describeMimeType("font/woff2")).toBe("字体");
        expect(describeMimeType("text/plain")).toBe("文本");
        expect(describeMimeType("application/x-tar")).toBe("归档");
    });

    it("技术专名徽章保持原样不译（Markdown/JSON/Shell 等）", () => {
        expect(describeMimeType("text/markdown")).toBe("Markdown");
        expect(describeMimeType("application/json")).toBe("JSON");
        expect(describeMimeType("text/x-shellscript")).toBe("Shell");
        expect(describeMimeType("application/x-foo")).toBe("FOO");
    });

    it("悬浮卡片未找到错误文案是中文", () => {
        expect(getErrorText(makeFileNode({ notfound: true }))).toBe("未找到");
    });
});

describe("en 文案：与迁移前逐字一致", () => {
    beforeEach(async () => {
        await initI18n("en");
    });

    it("合成行英文逐字不变", () => {
        const loading = makeNodes([{ id: "root", isDirectory: true, childrenStatus: "loading" }]);
        expect(syntheticRowLabels(loading, "root")).toEqual(["Loading…"]);

        const withError = makeNodes([
            { id: "root", isDirectory: true, childrenStatus: "error", staterror: "boom" },
        ]);
        expect(syntheticRowLabels(withError, "root")).toEqual(["Error: boom"]);

        const withoutError = makeNodes([{ id: "root", isDirectory: true, childrenStatus: "error" }]);
        expect(syntheticRowLabels(withoutError, "root")).toEqual(["Unable to load directory"]);

        const capped = makeNodes([
            {
                id: "root",
                isDirectory: true,
                childrenStatus: "capped",
                childrenIds: ["f1"],
                capInfo: { max: 200 },
            },
            { id: "f1", parentId: "root", isDirectory: false, label: "one.txt" },
        ]);
        expect(syntheticRowLabels(capped, "root")).toEqual(["Showing first 200 entries"]);
    });

    it("悬浮卡片标签与错误文案英文逐字不变", () => {
        expect(buildFileMetaRows(makeFileNode()).map((row) => row.label)).toEqual(["Size", "Modified"]);
        expect(getErrorText(makeFileNode({ notfound: true }))).toBe("Not found");
        expect(describeMimeType("directory", true)).toBe("Folder");
        expect(describeMimeType(undefined, false)).toBe("File");
        expect(describeMimeType("image/png")).toBe("Image");
        expect(describeMimeType("application/x-tar")).toBe("Archive");
    });
});

describe("locale 键集", () => {
    it("en/zh 的 tree 键集 parity", () => {
        const enSection = (enPreview as unknown as Record<string, Record<string, string>>).tree;
        const zhSection = (zhPreview as unknown as Record<string, Record<string, string>>).tree;
        expect(Object.keys(zhSection).sort()).toEqual(Object.keys(enSection).sort());
    });

    it("本轮 16 个新键两种语言都在且非空", () => {
        const enSection = (enPreview as unknown as Record<string, Record<string, string>>).tree;
        const zhSection = (zhPreview as unknown as Record<string, Record<string, string>>).tree;
        for (const key of NEW_KEYS) {
            expect(enSection[key], `en:tree.${key}`).toBeTruthy();
            expect(zhSection[key], `zh:tree.${key}`).toBeTruthy();
        }
    });

    it("i18n 实例能解析 16 个新键（防回潮）", async () => {
        await initI18n("zh");
        const zhSection = (zhPreview as unknown as Record<string, Record<string, string>>).tree;
        for (const key of NEW_KEYS) {
            // as const 联合让模板字面量落在键类型联合内，t() 才会接受（同第 41/42 轮口径）。
            // 解析结果必须等于 locale 值本身：missing key 会退回去前缀的键名（如 "tree.loading"），
            // 只断言「不等于全键名」拦不住，必须逐键比对。
            expect(i18n.t(`preview:tree.${key}`), key).toBe(zhSection[key]);
        }
    });
});
