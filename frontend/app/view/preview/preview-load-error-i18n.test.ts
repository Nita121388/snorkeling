// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 判据测试（12-16-preview-error-i18n）：Preview 专视图的用户可见错误文案必须走
// i18n（preview:loadError.*）。en 文案与旧硬编码字面量逐字一致（既有契约不变）；
// zh 界面输出中文（含全角冒号），且保留错误原文 / 文件路径等占位信息。

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
            settingsAtom: atom(true),
        },
    };
});

import { initI18n } from "@/i18n/config";
import { i18n } from "@/i18n/config";
import { PreviewModel } from "./preview-model";

type Harness = {
    model: PreviewModel;
    connStatusAtom: PrimitiveAtom<ConnStatus>;
    fileInfoMock: ReturnType<typeof vi.fn>;
};

function createHarness(initialStatus: ConnStatus): Harness {
    const connection = "mengzhonghua@192.168.11.15";
    const file = "~/x";
    const blockAtom = atom({
        meta: {
            view: "preview",
            connection,
            file,
        },
    } as Block);
    const connStatusAtom = atom<ConnStatus>(initialStatus);
    const settingsAtom = atom(true);
    const connEnsureMock = vi.fn().mockResolvedValue(undefined);
    const fileInfoMock = vi.fn();

    const model = new PreviewModel({
        blockId: `block-i18n-${Math.random().toString(36).slice(2)}`,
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
                FileReadCommand: vi.fn(),
            },
            services: {
                object: {
                    UpdateObjectMeta: vi.fn().mockResolvedValue(undefined),
                },
            },
        } as any,
    });

    return { model, connStatusAtom, fileInfoMock };
}

const connectedStatus = {
    status: "connected",
    connected: true,
    connection: "mengzhonghua@192.168.11.15",
    wshenabled: true,
    activeconnnum: 1,
    error: "",
} as ConnStatus;

describe("PreviewModel specialized-view error strings are localized", () => {
    beforeAll(async () => {
        await initI18n("en");
    });

    // 乱序安全（N-1230-vitest-shuffle-order-fix）：zh 用例会 changeLanguage("zh")，
    // 每个 en 用例前都把语言钉回 en，不依赖用例顺序。
    beforeEach(async () => {
        await i18n.changeLanguage("en");
    });

    afterAll(async () => {
        // 不污染其它测试文件的语言环境。
        if (i18n.language !== "en") {
            await i18n.changeLanguage("en");
        }
    });

    it("en: connection error keeps the legacy literal exactly", async () => {
        const { model } = createHarness({
            status: "error",
            connected: false,
            connection: "mengzhonghua@192.168.11.15",
            wshenabled: false,
            error: "ssh handshake failed",
        } as ConnStatus);
        const sv = await globalStore.get(model.specializedView);
        expect(sv.errorStr).toBe("Connection Error: ssh handshake failed");
    });

    it("en: wsh-disabled reason keeps the legacy literal exactly", async () => {
        const { model } = createHarness({
            ...connectedStatus,
            wshenabled: false,
            nowshreason: "connserver terminated",
        } as ConnStatus);
        const sv = await globalStore.get(model.specializedView);
        expect(sv.errorStr).toBe("Connection Error: connserver terminated");
    });

    it("en: missing fileInfo with no error text keeps the legacy fallback literal", async () => {
        const { model, fileInfoMock } = createHarness(connectedStatus);
        fileInfoMock.mockRejectedValueOnce(new Error("temporary rpc error"));
        await globalStore.get(model.statFile);
        globalStore.set(model.errorMsgAtom, null);
        const sv = await globalStore.get(model.specializedView);
        expect(sv.errorStr).toBe("Load Error: Unable to load file");
    });

    it("en: unknown mimetype keeps the legacy literal exactly", async () => {
        const { model, fileInfoMock } = createHarness(connectedStatus);
        fileInfoMock.mockResolvedValue({
            path: "/tmp/data.bin",
            name: "data.bin",
            dir: "/tmp",
            isdir: false,
            size: 128,
        } as unknown as FileInfo);
        const sv = await globalStore.get(model.specializedView);
        expect(sv.errorStr).toBe("Unable to determine mimetype for: /tmp/data.bin");
    });

    it("en: oversize file and oversize csv keep the legacy literals exactly", async () => {
        const tooLarge = createHarness(connectedStatus);
        tooLarge.fileInfoMock.mockResolvedValue({
            path: "/tmp/big.txt",
            name: "big.txt",
            dir: "/tmp",
            isdir: false,
            mimetype: "text/plain",
            size: 1024 * 1024 * 11,
        } as unknown as FileInfo);
        const svTooLarge = await globalStore.get(tooLarge.model.specializedView);
        expect(svTooLarge.errorStr).toBe("File Too Large to Preview (10 MB Max)");

        const csvTooLarge = createHarness(connectedStatus);
        csvTooLarge.fileInfoMock.mockResolvedValue({
            path: "/tmp/big.csv",
            name: "big.csv",
            dir: "/tmp",
            isdir: false,
            mimetype: "text/csv",
            size: 1024 * 1024 * 2,
        } as unknown as FileInfo);
        const svCsv = await globalStore.get(csvTooLarge.model.specializedView);
        expect(svCsv.errorStr).toBe("CSV File Too Large to Preview (1 MB Max)");
    });

    it("en: openLivePreviewBlock on unsupported file reports the legacy literal", async () => {
        const { model, fileInfoMock } = createHarness(connectedStatus);
        fileInfoMock.mockResolvedValue({
            path: "/tmp/a.py",
            name: "a.py",
            dir: "/tmp",
            isdir: false,
            mimetype: "text/x-python",
            size: 32,
        } as unknown as FileInfo);
        await model.openLivePreviewBlock();
        const msg = globalStore.get(model.errorMsgAtom);
        expect(msg?.text).toBe("Live Preview Block only supports Markdown files.");
    });

    it("zh: error strings are Chinese with the raw error preserved", async () => {
        await i18n.changeLanguage("zh");

        const connErr = createHarness({
            status: "error",
            connected: false,
            connection: "mengzhonghua@192.168.11.15",
            wshenabled: false,
            error: "ssh handshake failed",
        } as ConnStatus);
        const svConn = await globalStore.get(connErr.model.specializedView);
        expect(svConn.errorStr).toBe("连接错误：ssh handshake failed");
        expect(svConn.errorStr).not.toContain("Connection Error");

        const noWsh = createHarness({
            ...connectedStatus,
            wshenabled: false,
            nowshreason: "connserver terminated",
        } as ConnStatus);
        const svNoWsh = await globalStore.get(noWsh.model.specializedView);
        expect(svNoWsh.errorStr).toBe("连接错误：connserver terminated");

        const fallback = createHarness(connectedStatus);
        fallback.fileInfoMock.mockRejectedValueOnce(new Error("temporary rpc error"));
        await globalStore.get(fallback.model.statFile);
        globalStore.set(fallback.model.errorMsgAtom, null);
        const svFallback = await globalStore.get(fallback.model.specializedView);
        expect(svFallback.errorStr).toBe("加载错误：无法加载文件");

        const mime = createHarness(connectedStatus);
        mime.fileInfoMock.mockResolvedValue({
            path: "/tmp/data.bin",
            name: "data.bin",
            dir: "/tmp",
            isdir: false,
            size: 128,
        } as unknown as FileInfo);
        const svMime = await globalStore.get(mime.model.specializedView);
        expect(svMime.errorStr).toBe("无法确定文件类型：/tmp/data.bin");

        const tooLarge = createHarness(connectedStatus);
        tooLarge.fileInfoMock.mockResolvedValue({
            path: "/tmp/big.txt",
            name: "big.txt",
            dir: "/tmp",
            isdir: false,
            mimetype: "text/plain",
            size: 1024 * 1024 * 11,
        } as unknown as FileInfo);
        const svTooLarge = await globalStore.get(tooLarge.model.specializedView);
        expect(svTooLarge.errorStr).toBe("文件过大，无法预览（最大 10 MB）");

        const csv = createHarness(connectedStatus);
        csv.fileInfoMock.mockResolvedValue({
            path: "/tmp/big.csv",
            name: "big.csv",
            dir: "/tmp",
            isdir: false,
            mimetype: "text/csv",
            size: 1024 * 1024 * 2,
        } as unknown as FileInfo);
        const svCsv = await globalStore.get(csv.model.specializedView);
        expect(svCsv.errorStr).toBe("CSV 文件过大，无法预览（最大 1 MB）");

        const live = createHarness(connectedStatus);
        live.fileInfoMock.mockResolvedValue({
            path: "/tmp/a.py",
            name: "a.py",
            dir: "/tmp",
            isdir: false,
            mimetype: "text/x-python",
            size: 32,
        } as unknown as FileInfo);
        await live.model.openLivePreviewBlock();
        const msg = globalStore.get(live.model.errorMsgAtom);
        expect(msg?.text).toBe("Live Preview 块仅支持 Markdown 文件。");
    });
});
