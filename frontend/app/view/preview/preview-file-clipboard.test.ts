// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { formatRemoteUri } from "@/util/waveutil";
import { afterEach, describe, expect, it, vi } from "vitest";

// preview-file-clipboard pulls its platform check from @/util/platformutil,
// its RPC client from @/app/store/wshclientapi and its tab RPC binding from
// @/app/store/wshrpcutil. All three are module mocks so the Windows RPC path
// can be exercised deterministically on every platform.
async function loadFileClipboard(isWindows: boolean) {
    vi.resetModules();
    const writeClipboardFilesCommand = vi.fn();
    vi.doMock("@/util/platformutil", () => ({
        isWindows: () => isWindows,
        PLATFORM: isWindows ? "win32" : "darwin",
    }));
    vi.doMock("@/app/store/wshclientapi", () => ({
        RpcApi: { WriteClipboardFilesCommand: writeClipboardFilesCommand },
    }));
    vi.doMock("@/app/store/wshrpcutil", () => ({
        TabRpcClient: {},
    }));
    const utils = await import("./preview-file-clipboard");
    return { ...utils, writeClipboardFilesCommand };
}

function stubWindowApi(overrides?: { writeClipboardFiles?: (paths: string[], text?: string) => Promise<boolean> }) {
    const writeClipboardText = vi.fn(async () => true);
    const writeClipboardFiles = overrides?.writeClipboardFiles
        ? vi.fn(overrides.writeClipboardFiles)
        : vi.fn(async () => false);
    vi.stubGlobal("window", {
        api: {
            writeClipboardText,
            writeClipboardFiles,
        },
    });
    return { writeClipboardText, writeClipboardFiles };
}

function makeItem(path: string, conn = "local") {
    return { path, name: path.split(/[\\/]/).pop() ?? path, isdir: false, conn };
}

function expectedFallbackText(items: { path: string; conn: string }[]): string {
    return items.map((item) => (item.conn === "local" ? item.path : formatRemoteUri(item.path, item.conn))).join("\n");
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

describe("writePreviewFileItemsToSystemClipboard (windows native path)", () => {
    it("sends local files to the CF_HDROP RPC first and stops there", async () => {
        const { copyPreviewFileItems, writeClipboardFilesCommand } = await loadFileClipboard(true);
        writeClipboardFilesCommand.mockResolvedValue(true);
        const { writeClipboardFiles, writeClipboardText } = stubWindowApi();

        const clipboard = copyPreviewFileItems(
            [
                { path: "C:\\tmp\\普通 文件 [a] (1) #2.txt", name: "普通 文件 [a] (1) #2.txt", isdir: false },
                { path: "C:\\tmp\\second.md", name: "second.md", isdir: false },
            ] as FileInfo[],
            "local"
        );
        expect(clipboard).not.toBeNull();

        await vi.waitFor(() => expect(writeClipboardFilesCommand).toHaveBeenCalledTimes(1));
        expect(writeClipboardFilesCommand).toHaveBeenCalledWith(
            {},
            {
                paths: ["C:\\tmp\\普通 文件 [a] (1) #2.txt", "C:\\tmp\\second.md"],
            }
        );
        expect(writeClipboardFiles).not.toHaveBeenCalled();
        expect(writeClipboardText).not.toHaveBeenCalled();
    });

    it("falls back to the electron file clipboard when the RPC throws", async () => {
        const { copyPreviewFileItems, writeClipboardFilesCommand } = await loadFileClipboard(true);
        writeClipboardFilesCommand.mockRejectedValue(new Error("E_BUSY: OpenClipboard failed"));
        const { writeClipboardFiles, writeClipboardText } = stubWindowApi();

        const items = [makeItem("C:\\tmp\\a.md")];
        copyPreviewFileItems(items as unknown as FileInfo[], "local");

        await vi.waitFor(() => expect(writeClipboardFiles).toHaveBeenCalledTimes(1));
        expect(writeClipboardFilesCommand).toHaveBeenCalledTimes(1);
        expect(writeClipboardFiles).toHaveBeenCalledWith([items[0].path], items[0].path);
        // writeClipboardFiles resolves false (the Windows text fallback), so
        // the text fallback still runs before returning.
        await vi.waitFor(() => expect(writeClipboardText).toHaveBeenCalledTimes(1));
        expect(writeClipboardText).toHaveBeenCalledWith(expectedFallbackText(items));
    });

    it("falls back when the server reports it did not write the files", async () => {
        const { copyPreviewFileItems, writeClipboardFilesCommand } = await loadFileClipboard(true);
        writeClipboardFilesCommand.mockResolvedValue(false);
        const { writeClipboardFiles } = stubWindowApi();

        const items = [makeItem("C:\\tmp\\a.md")];
        copyPreviewFileItems(items as unknown as FileInfo[], "local");

        await vi.waitFor(() => expect(writeClipboardFiles).toHaveBeenCalledTimes(1));
    });

    it("keeps cut writing a copy (not a move) onto the system clipboard", async () => {
        const { cutPreviewFileItems, writeClipboardFilesCommand } = await loadFileClipboard(true);
        writeClipboardFilesCommand.mockResolvedValue(true);
        stubWindowApi();

        cutPreviewFileItems([{ path: "C:\\tmp\\a.md", name: "a.md", isdir: false }] as FileInfo[], "local");

        await vi.waitFor(() => expect(writeClipboardFilesCommand).toHaveBeenCalledTimes(1));
        expect(writeClipboardFilesCommand).toHaveBeenCalledWith({}, { paths: ["C:\\tmp\\a.md"] });
    });
});

describe("writePreviewFileItemsToSystemClipboard (portable path)", () => {
    it("does not call the RPC on non-windows platforms", async () => {
        const { copyPreviewFileItems, writeClipboardFilesCommand } = await loadFileClipboard(false);
        const { writeClipboardFiles, writeClipboardText } = stubWindowApi({
            writeClipboardFiles: async () => true,
        });

        const items = [makeItem("/tmp/a.md")];
        copyPreviewFileItems(items as unknown as FileInfo[], "local");

        await vi.waitFor(() => expect(writeClipboardFiles).toHaveBeenCalledTimes(1));
        expect(writeClipboardFiles).toHaveBeenCalledWith([items[0].path], items[0].path);
        expect(writeClipboardFilesCommand).not.toHaveBeenCalled();
        expect(writeClipboardText).not.toHaveBeenCalled();
    });

    it("never puts remote files on a file clipboard, only the uri text", async () => {
        const { copyPreviewFileItems, writeClipboardFilesCommand } = await loadFileClipboard(true);
        const { writeClipboardFiles, writeClipboardText } = stubWindowApi();

        const items = [makeItem("/remote/dir/a.md", "ssh:myserver")];
        copyPreviewFileItems(items as unknown as FileInfo[], "ssh:myserver");

        await vi.waitFor(() => expect(writeClipboardText).toHaveBeenCalledTimes(1));
        expect(writeClipboardFilesCommand).not.toHaveBeenCalled();
        expect(writeClipboardFiles).not.toHaveBeenCalled();
        expect(writeClipboardText).toHaveBeenCalledWith(expectedFallbackText(items));
    });

    it("writes the fallback text through navigator.clipboard without window.api", async () => {
        const { copyPreviewFileItems, writeClipboardFilesCommand } = await loadFileClipboard(true);
        const writeText = vi.fn(async () => undefined);
        vi.stubGlobal("window", {});
        vi.stubGlobal("navigator", { clipboard: { writeText } });

        const items = [makeItem("C:\\tmp\\a.md")];
        copyPreviewFileItems(items as unknown as FileInfo[], "local");

        await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
        expect(writeClipboardFilesCommand).toHaveBeenCalledTimes(1);
        expect(writeText).toHaveBeenCalledWith(expectedFallbackText(items));
    });
});
