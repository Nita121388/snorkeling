// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { beforeAll, describe, expect, it, vi } from "vitest";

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

import { initI18n } from "@/i18n/config";
import { PreviewModel } from "./preview-model";

type RemotePreviewHarness = {
    model: PreviewModel;
    connStatusAtom: PrimitiveAtom<ConnStatus>;
    connEnsureMock: ReturnType<typeof vi.fn>;
    fileInfoMock: ReturnType<typeof vi.fn>;
    fileReadMock: ReturnType<typeof vi.fn>;
};

function createRemotePreviewHarness(
    initialStatus: ConnStatus,
    options?: {
        connection?: string;
        file?: string;
    }
): RemotePreviewHarness {
    const connection = options?.connection ?? "mengzhonghua@192.168.11.15";
    const file = options?.file ?? "~";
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
    const fileReadMock = vi.fn();

    const model = new PreviewModel({
        blockId: `block-remote-${Math.random().toString(36).slice(2)}`,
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

    return {
        model,
        connStatusAtom,
        connEnsureMock,
        fileInfoMock,
        fileReadMock,
    };
}

describe("PreviewModel remote reconnect and load-error handling", () => {
    beforeAll(async () => {
        // getSpecializedView 的错误文案走 i18n.t；未初始化的 i18next 对缺失资源返回空串。
        await initI18n("en");
    });

    it("does not invoke FileInfoCommand while remote connection is not connected", async () => {
        const { model, fileInfoMock } = createRemotePreviewHarness({
            status: "error",
            connected: false,
            connection: "mengzhonghua@192.168.11.15",
            wshenabled: false,
            error: "known_hosts formatting error",
        } as ConnStatus);

        const info = await globalStore.get(model.statFile);
        expect(info).toBeNull();
        expect(fileInfoMock).toHaveBeenCalledTimes(0);
    });

    it("re-fetches statFile automatically when remote connStatus transitions from error to connected", async () => {
        const { model, connStatusAtom, connEnsureMock, fileInfoMock } = createRemotePreviewHarness({
            status: "error",
            connected: false,
            connection: "mengzhonghua@192.168.11.15",
            wshenabled: false,
            error: "known_hosts formatting error",
        } as ConnStatus);

        connEnsureMock.mockRejectedValueOnce("known_hosts formatting error");
        fileInfoMock.mockResolvedValue({
            path: "/home/mengzhonghua",
            name: "mengzhonghua",
            dir: "/home",
            isdir: true,
            mimetype: "directory",
        } as FileInfo);

        const firstInfo = await globalStore.get(model.statFile);
        expect(firstInfo).toBeNull();
        expect(fileInfoMock).toHaveBeenCalledTimes(0);

        // Simulate user fixing SSH and reconnecting without mutating block.meta.connection.
        connEnsureMock.mockResolvedValue(undefined);
        globalStore.set(connStatusAtom, {
            status: "connected",
            connected: true,
            connection: "mengzhonghua@192.168.11.15",
            wshenabled: true,
            activeconnnum: 1,
            error: "",
        } as ConnStatus);

        const secondInfo = await globalStore.get(model.statFile);
        expect(fileInfoMock).toHaveBeenCalledTimes(1);
        expect(secondInfo?.path).toBe("/home/mengzhonghua");
        expect(secondInfo?.mimetype).toBe("directory");

        const sv = await globalStore.get(model.specializedView);
        expect(sv.errorStr).toBeUndefined();
        expect(sv.specializedView).toBe("directory");
    });

    it("never displays literal 'undefined' when fileInfo is missing and errorMsgAtom is null", async () => {
        const { model, fileInfoMock } = createRemotePreviewHarness({
            status: "connected",
            connected: true,
            connection: "mengzhonghua@192.168.11.15",
            wshenabled: true,
            activeconnnum: 1,
        } as ConnStatus);

        fileInfoMock.mockRejectedValueOnce(new Error("permission denied"));
        await globalStore.get(model.statFile);
        // Simulate user dismissing ErrorOverlay (resets errorMsgAtom to null)
        globalStore.set(model.errorMsgAtom, null);

        const sv = await globalStore.get(model.specializedView);
        expect(sv.errorStr).toBeTruthy();
        expect(sv.errorStr).not.toContain("undefined");
    });

    it("reports clear wsh-disabled reason instead of Load Error: undefined when connected without wsh", async () => {
        const { model, fileInfoMock } = createRemotePreviewHarness({
            status: "connected",
            connected: true,
            connection: "mengzhonghua@192.168.11.15",
            wshenabled: false,
            nowshreason: "connserver terminated",
            activeconnnum: 1,
        } as ConnStatus);

        const sv = await globalStore.get(model.specializedView);
        expect(fileInfoMock).toHaveBeenCalledTimes(0);
        expect(sv.errorStr).toBeTruthy();
        expect(sv.errorStr).not.toContain("undefined");
        expect(sv.errorStr).toContain("connserver terminated");
    });

    it("keeps Refresh button visible in header when connected but statFile failed", async () => {
        const { model, fileInfoMock } = createRemotePreviewHarness({
            status: "connected",
            connected: true,
            connection: "mengzhonghua@192.168.11.15",
            wshenabled: true,
            activeconnnum: 1,
        } as ConnStatus);

        fileInfoMock.mockRejectedValueOnce(new Error("temporary rpc error"));
        await globalStore.get(model.statFile);

        const endButtons = globalStore.get(model.endIconButtons);
        expect(Array.isArray(endButtons)).toBe(true);
        const titles = (endButtons ?? []).map((btn) => btn.title);
        expect(titles).toContain("Refresh");
    });
});
