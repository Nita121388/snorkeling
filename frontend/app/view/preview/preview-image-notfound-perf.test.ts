// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1215 契约测试：notfound 文件分流 + 冗余 FileReadCommand 消除 + 图片视口自适应。
// 夹具风格对齐 preview-remote-reconnect.test.ts（真实 PreviewModel + mock rpc 层）。

import { globalStore } from "@/app/store/jotaiStore";
import { readFileSync } from "node:fs";
import { atom, type PrimitiveAtom } from "jotai";
import { describe, expect, it, vi } from "vitest";

vi.mock("./preview", () => ({
    PreviewView: vi.fn(),
}));

vi.mock("@/layout/index", () => ({
    NavigateDirection: {
        Left: "left",
        Right: "right",
        Up: "up",
        Down: "down",
    },
    getLayoutModelForStaticTab: () => ({
        findBlockIdsInDirection: () => [],
        getNodeModel: () => null,
    }),
}));

vi.mock("@/app/store/global-atoms", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/app/store/global-atoms")>();
    return {
        ...actual,
        atoms: {
            ...(actual.atoms ?? {}),
            fullConfigAtom: atom({}),
            settingsAtom: atom({}),
        },
    };
});

import { PreviewModel } from "./preview-model";
import { isNonTextNotFoundPath } from "./preview-notfound";

type PreviewHarness = {
    model: PreviewModel;
    fileInfoMock: ReturnType<typeof vi.fn>;
    fileReadMock: ReturnType<typeof vi.fn>;
};

function makeFileInfo(path: string, opts?: Partial<FileInfo>): FileInfo {
    const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
    const isDir = !!opts?.isdir;
    return {
        path,
        name,
        dir: path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"))),
        isdir: isDir,
        mimetype: "text/plain",
        size: 10,
        ...opts,
    } as FileInfo;
}

/**
 * 构造真实 PreviewModel，mock 掉 rpc 层（ConnEnsure / FileInfo / FileRead）。
 * file 指定 block.meta.file；fileInfo 由 FileInfoCommand mock 返回。
 */
function createHarness(file: string, fileInfo: FileInfo | null): PreviewHarness {
    const blockAtom = atom({
        meta: {
            view: "preview",
            connection: "mengzhonghua@192.168.11.15",
            file,
        },
    } as Block);
    const connStatusAtom = atom<ConnStatus>({
        status: "connected",
        connected: true,
        connection: "mengzhonghua@192.168.11.15",
        wshenabled: true,
        hasconnected: true,
        activeconnnum: 1,
    });
    const settingsAtom = atom(true);
    const connEnsureMock = vi.fn().mockResolvedValue(undefined);
    const fileInfoMock = vi.fn().mockResolvedValue(fileInfo);
    const fileReadMock = vi.fn();

    const model = new PreviewModel({
        blockId: `block-nf-${Math.random().toString(36).slice(2)}`,
        nodeModel: {} as any,
        tabModel: { tabAtom: atom({ blockids: [] }) } as any,
        waveEnv: {
            getSettingsKeyAtom: () => settingsAtom,
            wos: {
                getWaveObjectAtom: () => blockAtom,
            },
            getConnStatusAtom: () => connStatusAtom,
            rpc: {
                ConnEnsureCommand: connEnsureMock,
                FileInfoCommand: fileInfoMock,
                FileReadCommand: fileReadMock,
            },
            services: {
                object: {
                    UpdateObjectMeta: vi.fn().mockResolvedValue(undefined),
                },
            },
        } as any,
    });

    return { model, fileInfoMock, fileReadMock };
}

const RemotePathPrefix = "/home/mengzhonghua";

describe("isNonTextNotFoundPath", () => {
    it.each([
        // 图片
        ["a.png", true],
        ["a.jpg", true],
        ["a.jpeG", true],
        ["a.JPEG", true],
        ["a.gif", true],
        ["a.webp", true],
        ["a.avif", true],
        ["a.bmp", true],
        ["a.ico", true],
        ["a.tif", true],
        ["a.tiff", true],
        ["a.heic", true],
        ["a.heif", true],
        ["a.psd", true],
        // 视频
        ["a.mp4", true],
        ["a.webm", true],
        ["a.mov", true],
        ["a.mkv", true],
        ["a.avi", true],
        ["a.m4v", true],
        // 音频
        ["a.mp3", true],
        ["a.wav", true],
        ["a.ogg", true],
        ["a.flac", true],
        ["a.m4a", true],
        ["a.aac", true],
        // 文档 / 压缩 / 字体 / 可执行
        ["a.pdf", true],
        ["a.zip", true],
        ["a.tar", true],
        ["a.gz", true],
        ["a.7z", true],
        ["a.rar", true],
        ["a.exe", true],
        ["a.dll", true],
        ["a.dmg", true],
        ["a.woff", true],
        ["a.woff2", true],
        ["a.ttf", true],
        ["a.otf", true],
        // 文本后缀：保持 codeedit 既有行为
        ["a.md", false],
        ["a.txt", false],
        ["a.ts", false],
        ["a.json", false],
        ["a.svg", false],
        ["a.csv", false],
        ["a.html", false],
        // 无后缀 / 隐藏文件
        ["README", false],
        ["Makefile", false],
        [".gitignore", false],
        [".env", false],
        ["a.", false],
        // 边界输入
        ["", false],
    ])("suffix matrix: %s", (path, expected) => {
        expect(isNonTextNotFoundPath(path)).toBe(expected);
    });

    it("handles Windows separators, POSIX separators and Chinese paths", () => {
        expect(isNonTextNotFoundPath("E:\\primary\\work\\镜头A1_00.00-03.05s_起.jpg")).toBe(true);
        expect(isNonTextNotFoundPath(`${RemotePathPrefix}/素材文件夹/封面.png`)).toBe(true);
        expect(isNonTextNotFoundPath(`${RemotePathPrefix}/docs\\中文笔记.MD`)).toBe(false);
        expect(isNonTextNotFoundPath("C:\\Users\\chemclin\\.gitignore")).toBe(false);
        expect(isNonTextNotFoundPath("dir/missing.jpgx")).toBe(false);
        // basename 为空（目录分隔符结尾）
        expect(isNonTextNotFoundPath(`${RemotePathPrefix}/dir/`)).toBe(false);
    });

    it("uses only the last dot in the basename", () => {
        // 名字本身带点、扩展名是媒体后缀
        expect(isNonTextNotFoundPath("E:\\x\\镜头A1_00.00-03.05s_起.png")).toBe(true);
        // 名字带点、最后扩展名是文本后缀
        expect(isNonTextNotFoundPath("backup.2026.tar.md")).toBe(false);
        expect(isNonTextNotFoundPath("archive.v2.zip")).toBe(true);
    });

    it("matches the extension case-insensitively", () => {
        expect(isNonTextNotFoundPath("A.PNG")).toBe(true);
        expect(isNonTextNotFoundPath("A.Mp4")).toBe(true);
        expect(isNonTextNotFoundPath("A.MD")).toBe(false);
    });
});

describe("PreviewModel.getSpecializedView notfound routing", () => {
    it.each([
        [".jpg", "notfound"],
        [".png", "notfound"],
        [".mp4", "notfound"],
        [".pdf", "notfound"],
        [".md", "codeedit"],
        [".txt", "codeedit"],
    ])("routes notfound %s to %s", async (ext, expectedView) => {
        const fileName = `missing${ext}`;
        const harness = createHarness(
            `${RemotePathPrefix}/gone/${fileName}`,
            makeFileInfo(`${RemotePathPrefix}/gone/${fileName}`, { notfound: true, mimetype: "" })
        );
        const sv = await globalStore.get(harness.model.specializedView);
        expect(sv.errorStr).toBeUndefined();
        expect(sv.specializedView).toBe(expectedView);
    });

    it("routes extensionless notfound files to codeedit", async () => {
        const harness = createHarness(
            `${RemotePathPrefix}/gone/Makefile`,
            makeFileInfo(`${RemotePathPrefix}/gone/Makefile`, { notfound: true, mimetype: "" })
        );
        const sv = await globalStore.get(harness.model.specializedView);
        expect(sv.specializedView).toBe("codeedit");
    });

    it("routes notfound dotfiles (e.g. .gitignore) to codeedit", async () => {
        const harness = createHarness(
            `${RemotePathPrefix}/gone/.gitignore`,
            makeFileInfo(`${RemotePathPrefix}/gone/.gitignore`, { notfound: true, mimetype: "" })
        );
        const sv = await globalStore.get(harness.model.specializedView);
        expect(sv.specializedView).toBe("codeedit");
    });
});

describe("PreviewModel redundant FileReadCommand elimination", () => {
    it("issues zero FileReadCommand when previewing image/png", async () => {
        const path = `${RemotePathPrefix}/shots/m1.png`;
        const harness = createHarness(path, makeFileInfo(path, { mimetype: "image/png" }));
        const sv = await globalStore.get(harness.model.specializedView);
        expect(sv.specializedView).toBe("streaming");
        expect(harness.fileReadMock).toHaveBeenCalledTimes(0);
    });

    it("issues zero FileReadCommand when previewing image/jpeg", async () => {
        const path = `${RemotePathPrefix}/shots/m3.jpg`;
        const harness = createHarness(path, makeFileInfo(path, { mimetype: "image/jpeg" }));
        const sv = await globalStore.get(harness.model.specializedView);
        expect(sv.specializedView).toBe("streaming");
        expect(harness.fileReadMock).toHaveBeenCalledTimes(0);
    });

    it("issues zero FileReadCommand when previewing a directory", async () => {
        const path = `${RemotePathPrefix}/shots`;
        const harness = createHarness(path, makeFileInfo(path, { isdir: true, mimetype: "directory" }));
        const sv = await globalStore.get(harness.model.specializedView);
        expect(sv.specializedView).toBe("directory");
        expect(harness.fileReadMock).toHaveBeenCalledTimes(0);
    });

    it("issues zero FileReadCommand when previewing a notfound media file", async () => {
        const path = `${RemotePathPrefix}/gone/镜头A1_00.00-03.05s_起.jpg`;
        const harness = createHarness(path, makeFileInfo(path, { notfound: true, mimetype: "" }));
        const sv = await globalStore.get(harness.model.specializedView);
        expect(sv.specializedView).toBe("notfound");
        expect(harness.fileReadMock).toHaveBeenCalledTimes(0);
    });
});

describe("PreviewModel diskBaseContent lazy capture", () => {
    it("captures the decoded disk snapshot on first fileContent read for text files", async () => {
        const path = `${RemotePathPrefix}/notes/note.md`;
        const diskContent = "# 标题\n\n正文内容 body text\n";
        const harness = createHarness(path, makeFileInfo(path, { mimetype: "text/markdown" }));
        harness.fileReadMock.mockResolvedValue({
            data64: Buffer.from(diskContent, "utf-8").toString("base64"),
        } as FileData);

        const sv = await globalStore.get(harness.model.specializedView);
        expect(sv.specializedView).toBe("markdown");

        const content = await globalStore.get(harness.model.fileContent);
        expect(content).toBe(diskContent);
        expect(harness.fileReadMock).toHaveBeenCalledTimes(1);
        expect(globalStore.get(harness.model.diskBaseContent)).toBe(diskContent);
    });

    it("does not write diskBaseContent when the read returns no data64", async () => {
        const path = `${RemotePathPrefix}/notes/empty.txt`;
        const harness = createHarness(path, makeFileInfo(path, { mimetype: "text/plain" }));
        harness.fileReadMock.mockResolvedValue({ data64: null } as FileData);

        const content = await globalStore.get(harness.model.fileContent);
        expect(content).toBeNull();
        expect(globalStore.get(harness.model.diskBaseContent)).toBeNull();
    });
});

describe("notfound view registration and image viewport contract (source contracts)", () => {
    const previewTsx = readFileSync(new URL("./preview.tsx", import.meta.url), "utf-8");
    const streamingTsx = readFileSync(new URL("./preview-streaming.tsx", import.meta.url), "utf-8");

    it("registers FileNotFoundPreview for the notfound specialized view", () => {
        expect(previewTsx).toContain("import { FileNotFoundPreview } from \"./preview-notfound-view\";");
        expect(previewTsx).toMatch(/notfound:\s*FileNotFoundPreview/);
    });

    it("StreamingImagePreview constrains content and img to the container", () => {
        expect(streamingTsx).toMatch(/contentClass="!w-full !h-full flex items-center justify-center"/);
        expect(streamingTsx).toMatch(/className="z-\[1\] max-w-full max-h-full object-contain select-none"/);
        // 缩放契约不变：initialScale={1} + centerOnInit + onTransformed 仍指向 imageScale。
        expect(streamingTsx).toMatch(/initialScale=\{1\}/);
        expect(streamingTsx).toMatch(/centerOnInit/);
        expect(streamingTsx).toMatch(/onTransformed=\{\(_ref, state\) => setImageScale\(state\?\.scale \?\? 1\)\}/);
    });
});
