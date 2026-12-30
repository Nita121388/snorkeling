import { describe, expect, it, vi } from "vitest";

describe("addOpenMenuItems", () => {
    it("adds and runs the current-block action when provided", async () => {
        vi.resetModules();
        vi.doMock("@/app/store/global", () => ({
            createBlock: vi.fn(),
            getApi: vi.fn(() => ({
                downloadFile: vi.fn(),
                openInVSCode: vi.fn(),
                openNativePath: vi.fn(),
                revealNativePath: vi.fn(),
            })),
        }));
        vi.doMock("@/app/workspace/agent-launch", () => ({
            createDefaultAgentBlockDef: vi.fn(() => ({ meta: {} })),
        }));
        vi.doMock("./platformutil", async () => {
            const actual = await vi.importActual<typeof import("./platformutil")>("./platformutil");
            return {
                ...actual,
                isWindows: () => true,
                makeNativeLabel: actual.makeNativeLabel,
            };
        });

        const { addOpenMenuItems } = await import("./previewutil");
        const openInCurrentBlock = vi.fn();
        const menu: ContextMenuItem[] = [];

        addOpenMenuItems(
            menu,
            "ssh://host-a",
            {
                path: "/srv/repo/README.md",
                dir: "/srv/repo",
                isdir: false,
                name: "README.md",
            } as FileInfo,
            { openInCurrentBlock }
        );

        const openInThisBlockItem = menu.find((item) => item.label === "Open in This Block");
        const openInNewBlockItem = menu.find((item) => item.label === "Open Preview in New Block");

        expect(openInThisBlockItem).toBeDefined();
        expect(menu.indexOf(openInThisBlockItem!)).toBeLessThan(menu.indexOf(openInNewBlockItem!));

        openInThisBlockItem?.click?.();

        expect(openInCurrentBlock).toHaveBeenCalledTimes(1);
    });

    it("omits the current-block action when no callback is provided", async () => {
        vi.resetModules();
        vi.doMock("@/app/store/global", () => ({
            createBlock: vi.fn(),
            getApi: vi.fn(() => ({
                downloadFile: vi.fn(),
                openInVSCode: vi.fn(),
                openNativePath: vi.fn(),
                revealNativePath: vi.fn(),
            })),
        }));
        vi.doMock("@/app/workspace/agent-launch", () => ({
            createDefaultAgentBlockDef: vi.fn(() => ({ meta: {} })),
        }));

        const { addOpenMenuItems } = await import("./previewutil");
        const menu: ContextMenuItem[] = [];

        addOpenMenuItems(menu, "ssh://host-a", {
            path: "/srv/repo/README.md",
            dir: "/srv/repo",
            isdir: false,
            name: "README.md",
        } as FileInfo);

        expect(menu.some((item) => item.label === "Open in This Block")).toBe(false);
    });

    it("reveals local entries by their full path", async () => {
        vi.resetModules();
        const revealNativePath = vi.fn();
        const openNativePath = vi.fn();
        // 乱序安全（N-1230-vitest-shuffle-order-fix）：本用例锁 Windows 语义（revealNativePath 走全路径），
        // 之前靠首用例泄漏的 platformutil doMock；现在自己显式定住，不依赖用例顺序/宿主 OS。
        vi.doMock("./platformutil", async () => {
            const actual = await vi.importActual<typeof import("./platformutil")>("./platformutil");
            return {
                ...actual,
                isWindows: () => true,
                makeNativeLabel: actual.makeNativeLabel,
            };
        });
        vi.doMock("@/app/store/global", () => ({
            createBlock: vi.fn(),
            getApi: vi.fn(() => ({
                downloadFile: vi.fn(),
                openInVSCode: vi.fn(),
                openNativePath,
                revealNativePath,
            })),
        }));
        vi.doMock("@/app/workspace/agent-launch", () => ({
            createDefaultAgentBlockDef: vi.fn(() => ({ meta: {} })),
        }));

        const { addOpenMenuItems } = await import("./previewutil");
        const menu: ContextMenuItem[] = [];

        addOpenMenuItems(menu, "local", {
            path: "E:\\Code\\AD\\docs\\model.md",
            dir: "E:\\Code\\AD\\docs",
            isdir: false,
            name: "model.md",
        } as FileInfo);

        const revealItem = menu.find((item) => item.label?.startsWith("Reveal in "));
        const openFileItem = menu.find((item) => item.label === "Open File in Default Application");

        revealItem?.click?.();
        openFileItem?.click?.();

        expect(revealNativePath).toHaveBeenCalledWith("E:\\Code\\AD\\docs\\model.md");
        expect(openNativePath).toHaveBeenCalledWith("E:\\Code\\AD\\docs\\model.md");
    });

    it("adds a default-app action for any local non-directory file", async () => {
        vi.resetModules();
        const openNativePath = vi.fn();
        vi.doMock("@/app/store/global", () => ({
            createBlock: vi.fn(),
            getApi: vi.fn(() => ({
                downloadFile: vi.fn(),
                openInVSCode: vi.fn(),
                openNativePath,
                revealNativePath: vi.fn(),
            })),
        }));
        vi.doMock("@/app/workspace/agent-launch", () => ({
            createDefaultAgentBlockDef: vi.fn(() => ({ meta: {} })),
        }));

        const { addOpenMenuItems } = await import("./previewutil");
        const menu: ContextMenuItem[] = [];

        addOpenMenuItems(menu, "local", {
            path: "C:\\Users\\nita\\.ssh\\config",
            dir: "C:\\Users\\nita\\.ssh",
            isdir: false,
            name: "config",
            mimetype: "",
            size: 128,
        } as FileInfo);

        const openFileItem = menu.find((item) => item.label === "Open File in Default Application");
        expect(openFileItem).toBeDefined();
        openFileItem?.click?.();
        expect(openNativePath).toHaveBeenCalledWith("C:\\Users\\nita\\.ssh\\config");
    });

    it("adds 'Open in Obsidian' for a local markdown file and runs the picker flow on click", async () => {
        vi.resetModules();
        const obsidianLoadMock = vi.fn(async () => []);
        const obsidianPickerMock = vi.fn(async (): Promise<"obsidian" | "fallback_to_picker" | "no_button"> => "obsidian");
        vi.doMock("@/app/view/preview/obsidian", () => ({
            loadObsidianVaults: obsidianLoadMock,
            openInObsidianWithPicker: obsidianPickerMock,
            isOpenableForObsidian: (path: string, _mime?: string | null) => path.endsWith(".md"),
        }));
        vi.doMock("@/app/store/global", () => ({
            createBlock: vi.fn(),
            getApi: vi.fn(() => ({
                downloadFile: vi.fn(),
                openInVSCode: vi.fn(),
                openNativePath: vi.fn(),
                revealNativePath: vi.fn(),
            })),
        }));
        vi.doMock("@/app/workspace/agent-launch", () => ({
            createDefaultAgentBlockDef: vi.fn(() => ({ meta: {} })),
        }));

        const { addOpenMenuItems } = await import("./previewutil");
        const menu: ContextMenuItem[] = [];

        addOpenMenuItems(menu, "local", {
            path: "E:\\vault\\note.md",
            dir: "E:\\vault",
            isdir: false,
            name: "note.md",
            mimetype: "text/markdown",
        } as FileInfo);

        const obsidianItem = menu.find((item) => item.label === "Open in Obsidian");
        expect(obsidianItem).toBeDefined();
        await obsidianItem?.click?.();
        expect(obsidianLoadMock).toHaveBeenCalledTimes(1);
        expect(obsidianPickerMock).toHaveBeenCalledWith({ absPath: "E:\\vault\\note.md" });
    });

    it("omits 'Open in Obsidian' for markdown files on remote connections", async () => {
        vi.resetModules();
        vi.doMock("@/app/view/preview/obsidian", () => ({
            loadObsidianVaults: vi.fn(async () => []),
            openInObsidianWithPicker: vi.fn(async () => "obsidian"),
            isOpenableForObsidian: (_path: string, _mime?: string | null) => true,
        }));
        vi.doMock("@/app/store/global", () => ({
            createBlock: vi.fn(),
            getApi: vi.fn(() => ({
                downloadFile: vi.fn(),
                openInVSCode: vi.fn(),
                openNativePath: vi.fn(),
                revealNativePath: vi.fn(),
            })),
        }));
        vi.doMock("@/app/workspace/agent-launch", () => ({
            createDefaultAgentBlockDef: vi.fn(() => ({ meta: {} })),
        }));

        const { addOpenMenuItems } = await import("./previewutil");
        const menu: ContextMenuItem[] = [];

        addOpenMenuItems(menu, "ssh://host-a", {
            path: "/srv/repo/README.md",
            dir: "/srv/repo",
            isdir: false,
            name: "README.md",
            mimetype: "text/markdown",
        } as FileInfo);

        expect(menu.some((item) => item.label === "Open in Obsidian")).toBe(false);
    });

    it("routes folders via the smart open-in-new-block action when provided", async () => {
        vi.resetModules();
        vi.doMock("@/app/store/global", () => ({
            createBlock: vi.fn(),
            getApi: vi.fn(() => ({
                downloadFile: vi.fn(),
                openInVSCode: vi.fn(),
                openNativePath: vi.fn(),
                revealNativePath: vi.fn(),
            })),
        }));
        vi.doMock("@/app/workspace/agent-launch", () => ({
            createDefaultAgentBlockDef: vi.fn(() => ({ meta: {} })),
        }));

        const { addOpenMenuItems } = await import("./previewutil");
        const openInNewBlock = vi.fn();
        const menu: ContextMenuItem[] = [];

        addOpenMenuItems(
            menu,
            "local",
            {
                path: "/repo/sub",
                dir: "/repo",
                isdir: true,
                name: "sub",
            } as FileInfo,
            { openInNewBlock }
        );

        const folderItem = menu.find((item) => item.label === "Open in New Block");
        expect(folderItem).toBeDefined();
        await folderItem?.click?.();
        expect(openInNewBlock).toHaveBeenCalledTimes(1);
        expect(openInNewBlock).toHaveBeenCalledWith(true);
    });

    it("routes files via the smart open-in-new-block action when provided", async () => {
        vi.resetModules();
        vi.doMock("@/app/store/global", () => ({
            createBlock: vi.fn(),
            getApi: vi.fn(() => ({
                downloadFile: vi.fn(),
                openInVSCode: vi.fn(),
                openNativePath: vi.fn(),
                revealNativePath: vi.fn(),
            })),
        }));
        vi.doMock("@/app/workspace/agent-launch", () => ({
            createDefaultAgentBlockDef: vi.fn(() => ({ meta: {} })),
        }));

        const { addOpenMenuItems } = await import("./previewutil");
        const openInNewBlock = vi.fn();
        const menu: ContextMenuItem[] = [];

        addOpenMenuItems(
            menu,
            "local",
            {
                path: "/repo/README.md",
                dir: "/repo",
                isdir: false,
                name: "README.md",
                mimetype: "text/markdown",
            } as FileInfo,
            { openInNewBlock }
        );

        const fileItem = menu.find((item) => item.label === "Open Preview in New Block");
        expect(fileItem).toBeDefined();
        await fileItem?.click?.();
        expect(openInNewBlock).toHaveBeenCalledTimes(1);
        expect(openInNewBlock).toHaveBeenCalledWith(false);
    });

    it("falls back to createBlock when no smart open-in-new-block action is provided", async () => {
        vi.resetModules();
        const createBlockMock = vi.fn(async () => ({ oref: "block:new" }));
        vi.doMock("@/app/store/global", () => ({
            createBlock: createBlockMock,
            getApi: vi.fn(() => ({
                downloadFile: vi.fn(),
                openInVSCode: vi.fn(),
                openNativePath: vi.fn(),
                revealNativePath: vi.fn(),
            })),
        }));
        vi.doMock("@/app/workspace/agent-launch", () => ({
            createDefaultAgentBlockDef: vi.fn(() => ({ meta: {} })),
        }));

        const { addOpenMenuItems } = await import("./previewutil");
        const menu: ContextMenuItem[] = [];

        addOpenMenuItems(menu, "local", {
            path: "/repo/sub",
            dir: "/repo",
            isdir: true,
            name: "sub",
        } as FileInfo);

        const folderItem = menu.find((item) => item.label === "Open in New Block");
        expect(folderItem).toBeDefined();
        await folderItem?.click?.();
        expect(createBlockMock).toHaveBeenCalledTimes(1);
        expect(createBlockMock).toHaveBeenCalledWith(expect.objectContaining({ meta: expect.objectContaining({ file: "/repo/sub" }) }));
    });
});
