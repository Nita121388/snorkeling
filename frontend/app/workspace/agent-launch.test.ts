// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentLaunchTarget } from "./agent-launch";
import {
    agentPluginLaunchSpec,
    buildGuiChatBlockMeta,
    canSetLaunchTargetDefault,
    collectAgentLaunchTargetsInTab,
    collectTerminalLaunchTargetsInTab,
    createAgentBlockDefForProfile,
    createAgentBlockDefForTarget,
    createDefaultAgentBlockDef,
    createTerminalBlockDefForTarget,
    extractTerminalContextMeta,
    fetchAgentPluginCatalog,
    getAgentProfileDetectionCommands,
    getAgentProfileOptions,
    getAllAgentProfileOptions,
    getLaunchCreatableTargets,
    getLaunchTargetDefaultKey,
    getSelectableLaunchTargets,
    isAgentProfileDisabled,
    buildAgentProfilesWithDisabled,
    resetAgentPluginCatalogForTest,
    resolveAgentBlockCommandForLaunch,
    resolveDefaultLaunchTarget,
    resolveWorkspaceAgentContextMeta,
    setAgentPluginCatalogSnapshot,
    withLaunchEnv,
} from "./agent-launch";

function makeBlock(blockId: string, meta?: Record<string, unknown>): Block {
    return {
        oid: blockId,
        otype: "block",
        version: 1,
        meta: (meta ?? {}) as MetaType,
    } as Block;
}

function makeTab(blockids: string[], meta?: Record<string, unknown>): Tab {
    return {
        oid: "tab:test-agent-context",
        otype: "tab",
        version: 1,
        name: "test",
        layoutstate: "",
        blockids,
        meta: (meta ?? {}) as MetaType,
    } as Tab;
}

function expectHomeLaunchTarget(target: AgentLaunchTarget | undefined) {
    expect(target).toMatchObject({
        blockId: "launch-target:home",
        connection: null,
        cwd: "~",
        filePath: null,
        source: "home",
        isLocal: true,
        label: "local",
        detail: "~",
    });
}

describe("agent launch context", () => {
    it("extracts context only from terminal blocks", () => {
        expect(
            extractTerminalContextMeta(makeBlock("block:preview", { view: "preview", connection: "ssh://a" }))
        ).toBeNull();
        expect(
            extractTerminalContextMeta(
                makeBlock("block:term", { view: "term", connection: "ssh://a", "cmd:cwd": "/tmp" })
            )
        ).toEqual({ connection: "ssh://a", "cmd:cwd": "/tmp" });
    });

    it("uses focused terminal context first", () => {
        const tab = makeTab(["block:old-term"]);
        const oldTerm = makeBlock("block:old-term", { view: "term", connection: "ssh://old", "cmd:cwd": "/old" });
        const focusedTerm = makeBlock("block:focused-term", {
            view: "term",
            connection: "ssh://focused",
            "cmd:cwd": "/focused",
        });

        const context = resolveWorkspaceAgentContextMeta({
            focusedBlock: focusedTerm,
            tab,
            getBlockById: (blockId: string) => (blockId === oldTerm.oid ? oldTerm : null),
        });

        expect(context).toEqual({ connection: "ssh://focused", "cmd:cwd": "/focused" });
    });

    it("falls back to the latest terminal context in tab when focused block is not terminal", () => {
        const tab = makeTab(["block:term-1", "block:preview", "block:term-2"]);
        const blockMap: Record<string, Block> = {
            "block:term-1": makeBlock("block:term-1", { view: "term", connection: "ssh://old", "cmd:cwd": "/old" }),
            "block:preview": makeBlock("block:preview", { view: "preview", connection: "ssh://preview" }),
            "block:term-2": makeBlock("block:term-2", { view: "term", connection: "ssh://new", "cmd:cwd": "/new" }),
        };

        const context = resolveWorkspaceAgentContextMeta({
            focusedBlock: blockMap["block:preview"],
            tab,
            getBlockById: (blockId: string) => blockMap[blockId],
        });

        expect(context).toEqual({ connection: "ssh://new", "cmd:cwd": "/new" });
    });

    it("falls back to tab connection when no terminal context exists", () => {
        const tab = makeTab(["block:preview"], { connection: "ssh://session-default" });
        const context = resolveWorkspaceAgentContextMeta({
            focusedBlock: makeBlock("block:preview", { view: "preview", connection: "ssh://preview" }),
            tab,
            getBlockById: () => null,
        });

        expect(context).toEqual({ connection: "ssh://preview" });
    });

    it("falls back to tab connection when focused block has no usable connection", () => {
        const tab = makeTab(["block:preview"], { connection: "ssh://session-default" });
        const context = resolveWorkspaceAgentContextMeta({
            focusedBlock: makeBlock("block:preview", { view: "preview", connection: "" }),
            tab,
            getBlockById: () => null,
        });

        expect(context).toEqual({ connection: "ssh://session-default" });
    });

    it("collects terminal launch targets in tab order when focused block is not Files", () => {
        const tab = makeTab(["block:preview", "block:term-local", "block:web", "block:term-remote"]);
        const blockMap: Record<string, Block> = {
            "block:preview": makeBlock("block:preview", { view: "preview", connection: "ssh://preview" }),
            "block:term-local": makeBlock("block:term-local", { view: "term", "cmd:cwd": "/Users/nita" }),
            "block:web": makeBlock("block:web", { view: "web", url: "https://example.com" }),
            "block:term-remote": makeBlock("block:term-remote", {
                view: "term",
                connection: "ssh://server-a",
                "cmd:cwd": "/srv/app",
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], null, {
            localHomeDir: "/Users/nita",
        });

        expect(targets).toHaveLength(2);
        expect(targets[0]).toMatchObject({
            blockId: "block:term-local",
            connection: null,
            cwd: "/Users/nita",
            source: "terminal",
            isLocal: true,
            label: "local",
        });
        expect(targets[1]).toMatchObject({
            blockId: "block:term-remote",
            connection: "ssh://server-a",
            cwd: "/srv/app",
            source: "terminal",
            isLocal: false,
            label: "ssh://server-a",
        });
    });

    it('treats connection "local" as a local launch target (canonical local connection)', () => {
        // 2026-11-21 真机事故回归：preview/vcs 块的 connection 会写成规范值 "local"，
        // 旧判定（connection == null 才算本地）把它们当远端 → Overview 新建 Agent 弹窗把
        // 本地路径误标成「远端 Tab」，消息框被禁用、消息被静默丢弃。
        const tab = makeTab(["block:preview-local"]);
        const blockMap: Record<string, Block> = {
            "block:preview-local": makeBlock("block:preview-local", {
                view: "preview",
                connection: "local",
                file: "/Users/nita/work",
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], "block:preview-local");

        expect(targets[0]).toMatchObject({
            blockId: "block:preview-local",
            connection: "local",
            source: "files",
            isLocal: true,
            label: "local",
        });
    });

    it("adds focused Files target when no terminal target exists", () => {
        const tab = makeTab(["block:preview"]);
        const blockMap: Record<string, Block> = {
            "block:preview": makeBlock("block:preview", {
                view: "preview",
                connection: "ssh://host-a",
                file: "/srv/repo",
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], "block:preview");

        expect(targets).toHaveLength(2);
        expect(targets[0]).toMatchObject({
            blockId: "block:preview",
            connection: "ssh://host-a",
            cwd: "/srv/repo",
            source: "files",
            isLocal: false,
            label: "ssh://host-a",
        });
        expectHomeLaunchTarget(targets[1]);
    });

    it("falls back to Files targets in latest-first order when focused block is unavailable", () => {
        const tab = makeTab(["block:preview-old", "block:preview-new"]);
        const blockMap: Record<string, Block> = {
            "block:preview-old": makeBlock("block:preview-old", {
                view: "preview",
                file: "/Users/nita/Primary",
            }),
            "block:preview-new": makeBlock("block:preview-new", {
                view: "preview",
                file: "/Users/nita/Primary/projects/snorkeling",
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], null);

        expect(targets).toHaveLength(3);
        expect(targets[0]).toMatchObject({
            blockId: "block:preview-new",
            source: "files",
            cwd: "/Users/nita/Primary/projects/snorkeling",
        });
        expect(targets[1]).toMatchObject({
            blockId: "block:preview-old",
            source: "files",
            cwd: "/Users/nita/Primary",
        });
        expectHomeLaunchTarget(targets[2]);
    });

    it("includes multiple Files targets when multiple previews are present", () => {
        const tab = makeTab(["block:preview-a", "block:preview-b"]);
        const blockMap: Record<string, Block> = {
            "block:preview-a": makeBlock("block:preview-a", {
                view: "preview",
                file: "/Users/nita/Primary/projects/snorkeling",
            }),
            "block:preview-b": makeBlock("block:preview-b", {
                view: "preview",
                file: "/Users/nita/Primary/obsidians/Obsidian",
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], "block:preview-a");

        expect(targets).toHaveLength(3);
        expect(targets[0]).toMatchObject({
            blockId: "block:preview-a",
            source: "files",
            cwd: "/Users/nita/Primary/projects/snorkeling",
        });
        expect(targets[1]).toMatchObject({
            blockId: "block:preview-b",
            source: "files",
            cwd: "/Users/nita/Primary/obsidians/Obsidian",
        });
        expectHomeLaunchTarget(targets[2]);
    });

    it("keeps dotted Files directory paths as launch directories when directory metadata is known", () => {
        const tab = makeTab(["block:preview"]);
        const blockMap: Record<string, Block> = {
            "block:preview": makeBlock("block:preview", {
                view: "preview",
                file: "/Users/nita/Primary/projects/project.v1",
                "preview:pathisdir": true,
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], "block:preview");

        expect(targets[0]).toMatchObject({
            blockId: "block:preview",
            source: "files",
            cwd: "/Users/nita/Primary/projects/project.v1",
            filePath: "/Users/nita/Primary/projects/project.v1",
        });
    });

    it("uses the parent directory for known Files file paths", () => {
        const tab = makeTab(["block:preview"]);
        const blockMap: Record<string, Block> = {
            "block:preview": makeBlock("block:preview", {
                view: "preview",
                file: "/Users/nita/Primary/projects/project.v1/README.md",
                "preview:pathisdir": false,
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], "block:preview");

        expect(targets[0]).toMatchObject({
            blockId: "block:preview",
            source: "files",
            cwd: "/Users/nita/Primary/projects/project.v1",
            filePath: "/Users/nita/Primary/projects/project.v1/README.md",
        });
    });

    it("treats the Files explorer root as a directory even when the current file is not", () => {
        const tab = makeTab(["block:preview"]);
        const blockMap: Record<string, Block> = {
            "block:preview": makeBlock("block:preview", {
                view: "preview",
                file: "/Users/nita/Primary/projects/project.v1/README.md",
                "preview:explorer-root": "/Users/nita/Primary/projects/project.v1",
                "preview:pathisdir": false,
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], "block:preview");

        expect(targets[0]).toMatchObject({
            blockId: "block:preview",
            source: "files",
            cwd: "/Users/nita/Primary/projects/project.v1",
            filePath: "/Users/nita/Primary/projects/project.v1",
        });
    });

    it("keeps one target when Files and terminal context share a directory", () => {
        const tab = makeTab(["block:term", "block:preview"]);
        const blockMap: Record<string, Block> = {
            "block:term": makeBlock("block:term", {
                view: "term",
                connection: "ssh://host-a",
                "cmd:cwd": "/srv/repo",
            }),
            "block:preview": makeBlock("block:preview", {
                view: "preview",
                connection: "ssh://host-a",
                file: "/srv/repo/README.md",
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], "block:preview");

        expect(targets).toHaveLength(2);
        expect(targets[0]).toMatchObject({
            blockId: "block:preview",
            source: "files",
            connection: "ssh://host-a",
            cwd: "/srv/repo",
        });
        expectHomeLaunchTarget(targets[1]);
    });

    it("shows both Files and Agent directories when they differ", () => {
        const tab = makeTab(["block:preview", "block:agent"]);
        const blockMap: Record<string, Block> = {
            "block:preview": makeBlock("block:preview", {
                view: "preview",
                file: "/Users/nita/Primary/projects",
            }),
            "block:agent": makeBlock("block:agent", {
                view: "term",
                controller: "cmd",
                cmd: "codex",
                "cmd:cwd": "/Users/nita/Primary/obsidians/Obsidian",
                "agent:autoresume": true,
                "agent:provider": "codex",
            }),
        };

        const agentTargets = collectAgentLaunchTargetsInTab(
            tab,
            (blockId: string) => blockMap[blockId],
            "block:preview"
        );
        const terminalTargets = collectTerminalLaunchTargetsInTab(
            tab,
            (blockId: string) => blockMap[blockId],
            "block:preview"
        );

        expect(agentTargets).toHaveLength(3);
        expect(agentTargets[0]).toMatchObject({
            blockId: "block:preview",
            source: "files",
            cwd: "/Users/nita/Primary/projects",
        });
        expect(agentTargets[1]).toMatchObject({
            blockId: "block:agent",
            source: "agent",
            cwd: "/Users/nita/Primary/obsidians/Obsidian",
        });
        expectHomeLaunchTarget(agentTargets[2]);
        expect(terminalTargets).toEqual(agentTargets);
    });

    it("dedupes local tilde and absolute home paths without exposing block ids", () => {
        const tab = makeTab(["block:preview", "block:agent-tilde", "block:agent-absolute"]);
        const blockMap: Record<string, Block> = {
            "block:preview": makeBlock("block:preview", {
                view: "preview",
                file: "/Users/nita/Primary/projects",
            }),
            "block:agent-tilde": makeBlock("block:agent-tilde", {
                view: "term",
                controller: "cmd",
                cmd: "codex",
                "cmd:cwd": "~/Primary/projects/snorkeling",
                "agent:autoresume": true,
                "agent:provider": "codex",
            }),
            "block:agent-absolute": makeBlock("block:agent-absolute", {
                view: "term",
                controller: "cmd",
                cmd: "codex",
                "cmd:cwd": "/Users/nita/Primary/projects/snorkeling",
                "agent:autoresume": true,
                "agent:provider": "codex",
            }),
        };

        const targets = collectTerminalLaunchTargetsInTab(
            tab,
            (blockId: string) => blockMap[blockId],
            "block:preview",
            { localHomeDir: "/Users/nita" }
        );

        expect(targets).toHaveLength(3);
        expect(targets[0]).toMatchObject({
            blockId: "block:preview",
            source: "files",
            cwd: "/Users/nita/Primary/projects",
            detail: "/Users/nita/Primary/projects",
        });
        expect(targets[1]).toMatchObject({
            blockId: "block:agent-tilde",
            source: "agent",
            cwd: "~/Primary/projects/snorkeling",
            detail: "~/Primary/projects/snorkeling",
        });
        expect(targets[1].detail).not.toContain("block");
        expectHomeLaunchTarget(targets[2]);
    });

    it("requires selection when Files and terminal contexts do not match", () => {
        const tab = makeTab(["block:term", "block:preview"]);
        const blockMap: Record<string, Block> = {
            "block:term": makeBlock("block:term", {
                view: "term",
                connection: "ssh://host-a",
                "cmd:cwd": "/srv/repo-a",
            }),
            "block:preview": makeBlock("block:preview", {
                view: "preview",
                connection: "ssh://host-a",
                file: "/srv/repo-b/file.txt",
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], "block:preview");

        expect(targets).toHaveLength(3);
        expect(targets[0]).toMatchObject({
            blockId: "block:preview",
            source: "files",
            connection: "ssh://host-a",
        });
        expect(targets[1]).toMatchObject({
            blockId: "block:term",
            source: "terminal",
            connection: "ssh://host-a",
            cwd: "/srv/repo-a",
        });
        expectHomeLaunchTarget(targets[2]);
    });

    it("adds the user's home directory as the default launch target", () => {
        const tab = makeTab([]);

        const agentTargets = collectAgentLaunchTargetsInTab(tab, () => null);
        const terminalTargets = collectTerminalLaunchTargetsInTab(tab, () => null);

        expect(agentTargets).toHaveLength(1);
        expectHomeLaunchTarget(agentTargets[0]);
        expect(terminalTargets).toEqual(agentTargets);
    });

    it("does not duplicate the home target when terminal context is already home", () => {
        const tab = makeTab(["block:term-home"]);
        const blockMap: Record<string, Block> = {
            "block:term-home": makeBlock("block:term-home", { view: "term", "cmd:cwd": "~" }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId]);

        expect(targets).toHaveLength(1);
        expect(targets[0]).toMatchObject({
            blockId: "block:term-home",
            source: "terminal",
            cwd: "~",
        });
    });

    it("does not duplicate the home target when local terminal context uses the absolute home path", () => {
        const tab = makeTab(["block:term-home"]);
        const blockMap: Record<string, Block> = {
            "block:term-home": makeBlock("block:term-home", { view: "term", "cmd:cwd": "/Users/nita" }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], null, {
            localHomeDir: "/Users/nita",
        });

        expect(targets).toHaveLength(1);
        expect(targets[0]).toMatchObject({
            blockId: "block:term-home",
            source: "terminal",
            cwd: "/Users/nita",
        });
    });

    it("keeps a remote absolute path separate from the local home target", () => {
        const tab = makeTab(["block:term-remote-home"]);
        const blockMap: Record<string, Block> = {
            "block:term-remote-home": makeBlock("block:term-remote-home", {
                view: "term",
                connection: "ssh://server-a",
                "cmd:cwd": "/Users/nita",
            }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], null, {
            localHomeDir: "/Users/nita",
        });

        expect(targets).toHaveLength(2);
        expect(targets[0]).toMatchObject({
            blockId: "block:term-remote-home",
            source: "terminal",
            connection: "ssh://server-a",
            cwd: "/Users/nita",
        });
        expectHomeLaunchTarget(targets[1]);
    });

    it("builds default codex command block when no profile configured", () => {
        const blockDef = createDefaultAgentBlockDef(undefined, { inheritWorkspaceContext: false });
        expect(blockDef.meta?.cmd).toBe("codex");
        expect(blockDef.meta?.["cmd:args"]).toBeUndefined();
        expect(blockDef.meta?.["cmd:env"]).toBeUndefined();
        expect(blockDef.meta?.["cmd:jwt"]).toBe(true);
        const metaRecord = blockDef.meta as Record<string, unknown>;
        expect(metaRecord["agent:autoresume"]).toBe(true);
        expect(metaRecord["agent:provider"]).toBe("codex");
    });

    it("applies configured agent profile cmd/model/env", () => {
        const settings = {
            "agent:defaultprofile": "claude",
            "agent:profiles": {
                claude: {
                    cmd: "claude",
                    model: "sonnet-4",
                    modelflag: "--model",
                    args: ["--dangerously-skip-permissions"],
                    env: {
                        ANTHROPIC_API_KEY: "$ENV:ANTHROPIC_API_KEY",
                    },
                },
            },
        } as SettingsType;

        const blockDef = createDefaultAgentBlockDef(settings, { inheritWorkspaceContext: false });
        expect(blockDef.meta?.cmd).toBe("claude");
        expect(blockDef.meta?.["cmd:args"]).toEqual(["--dangerously-skip-permissions", "--model", "sonnet-4"]);
        expect(blockDef.meta?.["cmd:env"]).toEqual({ ANTHROPIC_API_KEY: "$ENV:ANTHROPIC_API_KEY" });
        expect(blockDef.meta?.["cmd:jwt"]).toBe(true);
        const metaRecord = blockDef.meta as Record<string, unknown>;
        expect(metaRecord["agent:provider"]).toBe("claude");
        expect(metaRecord["agent:autoresume"]).toBe(true);
    });

    it("normalizes Windows shim executables when resolving agent provider", () => {
        const settings = {
            "agent:defaultprofile": "codex",
            "agent:profiles": {
                codex: {
                    cmd: "C:\\Users\\chemclin\\AppData\\Roaming\\npm\\codex.ps1",
                },
            },
        } as SettingsType;

        const blockDef = createDefaultAgentBlockDef(settings, { inheritWorkspaceContext: false });
        expect(blockDef.meta?.cmd).toBe("C:\\Users\\chemclin\\AppData\\Roaming\\npm\\codex.ps1");
        const metaRecord = blockDef.meta as Record<string, unknown>;
        expect(metaRecord["agent:provider"]).toBe("codex");
    });

    it("uses the provider command instead of a Windows shim on remote targets", () => {
        const settings = {
            "agent:defaultprofile": "codex",
            "agent:profiles": {
                codex: {
                    cmd: "C:\\Users\\chemclin\\AppData\\Roaming\\npm\\codex.cmd",
                },
            },
        } as SettingsType;
        const target = {
            blockId: "block:term",
            connection: "ssh://nita@NitadeMacBook-Pro",
            cwd: "/Users/nita/project",
            filePath: null,
            source: "terminal",
            isLocal: false,
            label: "ssh://nita@NitadeMacBook-Pro",
            detail: "/Users/nita/project",
        } as const;

        const blockDef = createAgentBlockDefForTarget(settings, target);
        expect(blockDef.meta?.cmd).toBe("codex");
        expect(blockDef.meta?.connection).toBe("ssh://nita@NitadeMacBook-Pro");
        expect(blockDef.meta?.["cmd:cwd"]).toBe("/Users/nita/project");
        const metaRecord = blockDef.meta as Record<string, unknown>;
        expect(metaRecord["agent:provider"]).toBe("codex");
    });

    it("builds an agent block for an explicit profile without changing the default profile", () => {
        const settings = {
            "agent:defaultprofile": "codex",
            "agent:profiles": {
                claude: {
                    cmd: "claude",
                    model: "sonnet-4",
                },
            },
        } as SettingsType;

        const defaultBlockDef = createDefaultAgentBlockDef(settings, { inheritWorkspaceContext: false });
        expect(defaultBlockDef.meta?.cmd).toBe("codex");

        const claudeBlockDef = createAgentBlockDefForProfile("claude", settings, { inheritWorkspaceContext: false });
        expect(claudeBlockDef.meta?.cmd).toBe("claude");
        expect(claudeBlockDef.meta?.["cmd:args"]).toEqual(["--model", "sonnet-4"]);
        const metaRecord = claudeBlockDef.meta as Record<string, unknown>;
        expect(metaRecord["agent:provider"]).toBe("claude");
        expect(metaRecord["agent:autoresume"]).toBe(true);
        expect(metaRecord["cmd:jwt"]).toBe(true);
    });

    it("applies an explicit profile to a selected launch target", () => {
        const target = {
            blockId: "block:term",
            connection: null,
            cwd: "/Users/nita/project",
            filePath: null,
            source: "terminal",
            isLocal: true,
            label: "local",
            detail: "/Users/nita/project • block block:ter",
        } as const;

        const blockDef = createAgentBlockDefForTarget(undefined, target, "claude");
        expect(blockDef.meta?.cmd).toBe("claude");
        expect(blockDef.meta?.["cmd:cwd"]).toBe("/Users/nita/project");
        const metaRecord = blockDef.meta as Record<string, unknown>;
        expect(metaRecord["agent:provider"]).toBe("claude");
        expect(metaRecord["cmd:jwt"]).toBe(true);
    });

    it("builds a terminal block for a selected launch target", () => {
        const target = {
            blockId: "block:term",
            connection: "ssh://server-a",
            cwd: "/srv/app",
            filePath: null,
            source: "terminal",
            isLocal: false,
            label: "ssh://server-a",
            detail: "/srv/app • block block:ter",
        } as const;

        const blockDef = createTerminalBlockDefForTarget(target);
        expect(blockDef.meta).toMatchObject({
            view: "term",
            controller: "shell",
            connection: "ssh://server-a",
            "cmd:cwd": "/srv/app",
        });
    });

    it("clears inherited connection when building a local terminal target", () => {
        const target = {
            blockId: "block:term",
            connection: null,
            cwd: "/Users/nita/project",
            filePath: null,
            source: "terminal",
            isLocal: true,
            label: "local",
            detail: "/Users/nita/project • block block:ter",
        } as const;
        const baseBlockDef = {
            meta: {
                view: "term",
                controller: "shell",
                connection: "ssh://old-server",
                "cmd:cwd": "/old",
            },
        } as BlockDef;

        const blockDef = createTerminalBlockDefForTarget(target, baseBlockDef);
        expect(blockDef.meta?.connection).toBeUndefined();
        expect(blockDef.meta?.["cmd:cwd"]).toBe("/Users/nita/project");
    });

    it("builds agent and terminal blocks for the default home launch target", () => {
        const tab = makeTab([]);
        const [target] = collectAgentLaunchTargetsInTab(tab, () => null);

        const agentBlockDef = createAgentBlockDefForTarget(undefined, target);
        const terminalBlockDef = createTerminalBlockDefForTarget(target);

        expect(agentBlockDef.meta?.["cmd:cwd"]).toBe("~");
        expect(terminalBlockDef.meta?.["cmd:cwd"]).toBe("~");
        expect(terminalBlockDef.meta?.connection).toBeUndefined();
    });

    it("excludes the Home fallback from selectable launch target defaults", () => {
        const tab = makeTab(["block:term"]);
        const blockMap: Record<string, Block> = {
            "block:term": makeBlock("block:term", { view: "term", "cmd:cwd": "/Users/nita/project" }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], null, {
            localHomeDir: "/Users/nita",
        });

        expect(getSelectableLaunchTargets(targets)).toHaveLength(1);
        expect(getSelectableLaunchTargets(targets)[0]).toMatchObject({ source: "terminal" });
        expect(canSetLaunchTargetDefault(targets[0])).toBe(true);
        expect(canSetLaunchTargetDefault(targets[1])).toBe(false);
    });

    it("keeps Home in creatable launch targets even though it cannot be a default", () => {
        const tab = makeTab(["block:term"]);
        const blockMap: Record<string, Block> = {
            "block:term": makeBlock("block:term", { view: "term", "cmd:cwd": "/Users/nita/project" }),
        };

        const targets = collectAgentLaunchTargetsInTab(tab, (blockId: string) => blockMap[blockId], null, {
            localHomeDir: "/Users/nita",
        });

        expect(getLaunchCreatableTargets(targets).map((target) => target.source)).toEqual(["terminal", "home"]);
        expect(getSelectableLaunchTargets(targets).map((target) => target.source)).toEqual(["terminal"]);
    });

    it("resolves the stored launch target default key and falls back to the first selectable target", () => {
        const terminalTarget: AgentLaunchTarget = {
            blockId: "block:term",
            connection: null,
            cwd: "/Users/nita/project",
            filePath: null,
            source: "terminal",
            isLocal: true,
            label: "local",
            detail: "/Users/nita/project",
        };
        const filesTarget: AgentLaunchTarget = {
            blockId: "block:files",
            connection: "ssh://server-a",
            cwd: "/srv/app",
            filePath: "/srv/app/package.json",
            source: "files",
            isLocal: false,
            label: "ssh://server-a",
            detail: "/srv/app/package.json -> /srv/app",
        };
        const homeTarget: AgentLaunchTarget = {
            blockId: "launch-target:home",
            connection: null,
            cwd: "~",
            filePath: null,
            source: "home",
            isLocal: true,
            label: "local",
            detail: "~",
        };

        expect(
            resolveDefaultLaunchTarget(
                [terminalTarget, filesTarget, homeTarget],
                getLaunchTargetDefaultKey(filesTarget)
            )
        ).toBe(filesTarget);
        expect(
            resolveDefaultLaunchTarget([terminalTarget, filesTarget, homeTarget], getLaunchTargetDefaultKey(homeTarget))
        ).toBe(terminalTarget);
        expect(resolveDefaultLaunchTarget([homeTarget], getLaunchTargetDefaultKey(filesTarget))).toBe(homeTarget);
    });

    it("only returns detected agent profile options", () => {
        const settings = {
            "agent:defaultprofile": "claude",
            "agent:profiles": {
                claude: {
                    cmd: "C:\\Users\\nita\\AppData\\Roaming\\npm\\claude.cmd",
                },
                custombot: {
                    cmd: "custombot",
                },
            },
        } as SettingsType;

        const options = getAgentProfileOptions(settings, {
            codex: "C:\\Users\\nita\\AppData\\Roaming\\npm\\codex.cmd",
            claude: "C:\\Users\\nita\\AppData\\Roaming\\npm\\claude.cmd",
        });

        expect(options.map((option) => option.name)).toEqual(["codex", "claude"]);
        expect(options.find((option) => option.name === "claude")?.isDefault).toBe(true);
    });

    it("resolves remote agent commands on the target connection before launch", async () => {
        const blockDef = {
            meta: {
                view: "term",
                controller: "cmd",
                cmd: "claude",
                connection: "ssh://nita@NitadeMacBook-Pro",
                "cmd:cwd": "/Users/nita/project",
            },
        } as BlockDef;
        const calls: string[][] = [];

        const resolved = await resolveAgentBlockCommandForLaunch(blockDef, async (command, connection, cwd) => {
            calls.push([command, connection, cwd]);
            return "/Users/nita/.local/bin/claude";
        });

        expect(calls).toEqual([["claude", "ssh://nita@NitadeMacBook-Pro", "/Users/nita/project"]]);
        expect(resolved.meta?.cmd).toBe("/Users/nita/.local/bin/claude");
        expect(blockDef.meta?.cmd).toBe("claude");
    });

    it("resolves local agent commands to an absolute path before launch", async () => {
        const blockDef = {
            meta: {
                view: "term",
                controller: "cmd",
                cmd: "opencode",
                connection: "local",
                "cmd:cwd": "/Users/nita/project",
            },
        } as BlockDef;
        const calls: string[][] = [];

        const resolved = await resolveAgentBlockCommandForLaunch(blockDef, async (command, connection, cwd) => {
            calls.push([command, connection, cwd]);
            return "/Users/nita/.opencode/bin/opencode";
        });

        expect(calls).toEqual([["opencode", "local", "/Users/nita/project"]]);
        expect(resolved.meta?.cmd).toBe("/Users/nita/.opencode/bin/opencode");
        expect(blockDef.meta?.cmd).toBe("opencode");
    });

    it("resolves local agent commands with a null connection", async () => {
        const blockDef = {
            meta: { view: "term", controller: "cmd", cmd: "opencode" },
        } as BlockDef;

        const resolved = await resolveAgentBlockCommandForLaunch(blockDef, async (command, connection) => {
            expect(connection).toBe("local");
            return "/Users/nita/.opencode/bin/opencode";
        });

        expect(resolved.meta?.cmd).toBe("/Users/nita/.opencode/bin/opencode");
    });

    it("keeps the bare cmd when local resolution returns empty (no throw)", async () => {
        const blockDef = {
            meta: { view: "term", controller: "cmd", cmd: "opencode", connection: "local" },
        } as BlockDef;

        const resolved = await resolveAgentBlockCommandForLaunch(blockDef, async () => "");

        expect(resolved).toBe(blockDef);
        expect(resolved.meta?.cmd).toBe("opencode");
    });

    it("keeps the bare cmd when the local resolved path contains spaces", async () => {
        const blockDef = {
            meta: { view: "term", controller: "cmd", cmd: "claude", connection: "local" },
        } as BlockDef;

        const resolved = await resolveAgentBlockCommandForLaunch(
            blockDef,
            async () => "/opt/My Tools/bin/claude"
        );

        expect(resolved).toBe(blockDef);
        expect(resolved.meta?.cmd).toBe("claude");
    });

    it("keeps the bare cmd when the local resolved path is a Windows shim", async () => {
        const blockDef = {
            meta: { view: "term", controller: "cmd", cmd: "claude", connection: "local" },
        } as BlockDef;

        const resolved = await resolveAgentBlockCommandForLaunch(
            blockDef,
            async () => "C:\\Users\\nita\\AppData\\Roaming\\npm\\claude.cmd"
        );

        expect(resolved).toBe(blockDef);
        expect(resolved.meta?.cmd).toBe("claude");
    });

    it("reports missing remote agent commands before launch", async () => {
        const blockDef = {
            meta: {
                view: "term",
                controller: "cmd",
                cmd: "claude",
                connection: "ssh://nita@NitadeMacBook-Pro",
            },
        } as BlockDef;

        await expect(resolveAgentBlockCommandForLaunch(blockDef, async () => "")).rejects.toThrow(
            'Agent command "claude" was not found on ssh://nita@NitadeMacBook-Pro'
        );
    });

    it("keeps system mode global and pins an explicit vendor model", () => {
        const settings = {
            "agent:defaultprofile": "claude",
            "agent:profiles": { claude: { cmd: "claude" } },
        } as SettingsType;
        const target: AgentLaunchTarget = {
            blockId: "launch-target:home",
            connection: null,
            cwd: "~",
            source: "home",
            isLocal: true,
            label: "local",
            detail: "~",
        };
        const vendors = [
            {
                id: "vendor-a",
                name: "Vendor A",
                env: { ANTHROPIC_BASE_URL: "https://example.invalid", ANTHROPIC_AUTH_TOKEN: "redacted" },
                model: "vendor-default",
                is_current: true,
                provider_type: "",
                category: "",
                claude_config_dir: "C:\\wave\\claude-vendors\\vendor-a",
            },
        ];

        const systemBlock = createAgentBlockDefForTarget(settings, target, "claude", vendors, undefined, "ignored");
        expect(systemBlock.meta?.["cmd:env"]).toBeUndefined();
        expect(systemBlock.meta?.["cmd:args"]).toBeUndefined();
        expect((systemBlock.meta as Record<string, unknown>)["agent:isolationmode"]).toBe("system");
        expect((systemBlock.meta as Record<string, unknown>)["agent:claudevendorid"]).toBeUndefined();

        const vendorBlock = createAgentBlockDefForTarget(settings, target, "claude", vendors, "vendor-a", "glm-5.2");
        expect(vendorBlock.meta?.["cmd:args"]).toEqual(["--model", "glm-5.2"]);
        expect(vendorBlock.meta?.["cmd:env"]).toMatchObject({
            ANTHROPIC_BASE_URL: "https://example.invalid",
            CLAUDE_CONFIG_DIR: "C:\\wave\\claude-vendors\\vendor-a",
        });
        const vendorMeta = vendorBlock.meta as Record<string, unknown>;
        expect(vendorMeta["agent:isolationmode"]).toBe("vendor");
        expect(vendorMeta["agent:requestedmodel"]).toBe("glm-5.2");
        expect(vendorMeta["agent:claudevendorid"]).toBe("vendor-a");
    });
});

describe("withLaunchEnv", () => {
    it("returns the blockDef untouched when launch env is empty (zero-invasive)", () => {
        const blockDef = { meta: { view: "term", "cmd:env": { KEEP: "me" } } } as BlockDef;
        expect(withLaunchEnv(blockDef, {})).toBe(blockDef);
    });

    it("layers launch env on top of the existing cmd:env without touching other meta", () => {
        const blockDef = {
            meta: { view: "term", cmd: "claude", "cmd:env": { PROFILE_VAR: "a", SHARED: "profile" } },
        } as BlockDef;
        const out = withLaunchEnv(blockDef, { SHARED: "launch", LAUNCH_ONLY: "b" });
        expect(out).not.toBe(blockDef);
        expect(out.meta).toEqual({
            view: "term",
            cmd: "claude",
            "cmd:env": { PROFILE_VAR: "a", SHARED: "launch", LAUNCH_ONLY: "b" },
        });
    });

    it("creates cmd:env when the block has none (terminal launch path)", () => {
        const blockDef = { meta: { view: "term", controller: "shell" } } as BlockDef;
        expect(withLaunchEnv(blockDef, { COLORTERM: "truecolor", TERM: "xterm-256color" }).meta).toEqual({
            view: "term",
            controller: "shell",
            "cmd:env": { COLORTERM: "truecolor", TERM: "xterm-256color" },
        });
    });
});

describe("buildGuiChatBlockMeta (Pi GUI directory follows selection)", () => {
    const target = (over: Partial<AgentLaunchTarget>): AgentLaunchTarget => ({
        blockId: "block:term-a",
        connection: null,
        cwd: null,
        source: "terminal",
        isLocal: true,
        label: "term",
        detail: "term",
        ...over,
    });

    it("uses the selected target cwd over the workspace context", () => {
        const meta = buildGuiChatBlockMeta(target({ cwd: "/repo-a" }), { "cmd:cwd": "/repo-b" });
        expect(meta["cmd:cwd"]).toBe("/repo-a");
    });

    it("uses the selected target connection over the workspace context", () => {
        const meta = buildGuiChatBlockMeta(target({ connection: "ssh://server" }), { connection: "ssh://other" });
        expect(meta.connection).toBe("ssh://server");
    });

    it("carries both cwd and connection from a remote file target", () => {
        const meta = buildGuiChatBlockMeta(
            target({ cwd: "/remote/project", connection: "ssh://server", source: "files" }),
            { "cmd:cwd": "/repo-b", connection: "ssh://other" }
        );
        expect(meta["cmd:cwd"]).toBe("/remote/project");
        expect(meta.connection).toBe("ssh://server");
    });

    it("falls back to workspace cwd when the target has none", () => {
        const meta = buildGuiChatBlockMeta(target({ cwd: null }), { "cmd:cwd": "/workspace" });
        expect(meta["cmd:cwd"]).toBe("/workspace");
    });

    it("sets no cwd when the target and workspace both lack one", () => {
        const meta = buildGuiChatBlockMeta(target({ cwd: null }), {});
        expect(meta["cmd:cwd"]).toBeUndefined();
    });

    it("does not write an empty cwd when target cwd is whitespace", () => {
        const meta = buildGuiChatBlockMeta(target({ cwd: "   " }), { "cmd:cwd": "/workspace" });
        expect(meta["cmd:cwd"]).toBe("/workspace");
    });

    it("writes normalized agent:provider when a chat provider is supplied", () => {
        const meta = buildGuiChatBlockMeta(target({ cwd: "/repo-a" }), {}, "  Codex ");
        expect((meta as Record<string, unknown>)["agent:provider"]).toBe("codex");

        const agyMeta = buildGuiChatBlockMeta(target({ cwd: "/repo-a" }), {}, "antigravity");
        expect((agyMeta as Record<string, unknown>)["agent:provider"]).toBe("antigravity");
    });

    it("omits agent:provider when provider is empty or whitespace", () => {
        const meta = buildGuiChatBlockMeta(target({ cwd: "/repo-a" }), {}, "   ");
        expect((meta as Record<string, unknown>)["agent:provider"]).toBeUndefined();
    });
});

describe("agent profile disable toggle", () => {
    it("omits disabled profiles from detection commands and active options", () => {
        const settings = {
            "agent:profiles": {
                gemini: { disabled: true },
                codex: { disabled: true },
                custom: { cmd: "my-cli", disabled: true },
            },
        } as SettingsType;

        expect(isAgentProfileDisabled(settings, "gemini")).toBe(true);
        expect(isAgentProfileDisabled(settings, "claude")).toBe(false);

        const activeDetection = getAgentProfileDetectionCommands(settings);
        expect(activeDetection.gemini).toBeUndefined();
        expect(activeDetection.codex).toBeUndefined();
        expect(activeDetection.custom).toBeUndefined();
        expect(activeDetection.claude).toBe("claude");

        const allDetection = getAgentProfileDetectionCommands(settings, { includeDisabled: true });
        expect(allDetection.gemini).toBe("gemini");
        expect(allDetection.codex).toBe("codex");
        expect(allDetection.custom).toBe("my-cli");

        const activeOptions = getAgentProfileOptions(settings, {
            codex: "/usr/bin/codex",
            claude: "/usr/bin/claude",
            gemini: "/usr/bin/gemini",
            custom: "/usr/bin/my-cli",
        });
        expect(activeOptions.map((o) => o.name)).toEqual(["claude"]);

        const allOptions = getAllAgentProfileOptions(settings);
        expect(allOptions.find((o) => o.name === "gemini")?.disabled).toBe(true);
        expect(allOptions.find((o) => o.name === "claude")?.disabled).toBe(false);
        expect(allOptions.find((o) => o.name === "custom")).toMatchObject({ cmd: "my-cli", disabled: true });
    });

    it("toggles disabled without losing other profile fields", () => {
        const existing = {
            codex: { cmd: "codex", model: "gpt-5" },
            claude: { disabled: true },
        };
        const disabledCodex = buildAgentProfilesWithDisabled(existing, "codex", true);
        expect(disabledCodex.codex).toEqual({ cmd: "codex", model: "gpt-5", disabled: true });

        const reenabledClaude = buildAgentProfilesWithDisabled(disabledCodex, "claude", false);
        expect(reenabledClaude.claude).toBeUndefined();
        expect(reenabledClaude.codex).toEqual({ cmd: "codex", model: "gpt-5", disabled: true });
    });

    it("detects built-in antigravity profile via agy and normalizes agent:provider to antigravity", () => {
        const detection = getAgentProfileDetectionCommands({});
        expect(detection.antigravity).toBe("agy");

        const options = getAgentProfileOptions({}, { antigravity: "D:\\Apps\\agy\\bin\\agy.exe" });
        expect(options).toEqual([
            {
                name: "antigravity",
                label: "Antigravity",
                cmd: "agy",
                isDefault: false,
            },
        ]);

        const blockDef = createDefaultAgentBlockDef(
            { "agent:defaultprofile": "antigravity" } as SettingsType,
            { inheritWorkspaceContext: false }
        );
        expect(blockDef.meta?.cmd).toBe("agy");
        expect((blockDef.meta as Record<string, unknown>)["agent:provider"]).toBe("antigravity");
    });
});

// ─────────────────────────────────────────────────────────────────────
// Pack P5：启动器改为插件目录驱动（AgentPluginListCommand 快照优先，
// RPC 失败/快照为空时静默回落静态表——零回归红线）。
// ─────────────────────────────────────────────────────────────────────

function makePlugin(partial: Partial<AgentPluginInfo> & { id: string }): AgentPluginInfo {
    return {
        version: "0.1.0",
        origin: "external",
        label: partial.label ?? partial.id,
        trustState: "trusted",
        hasLaunch: true,
        hasHooks: false,
        hasSessions: false,
        hasChat: false,
        ...partial,
    } as AgentPluginInfo;
}

describe("agent plugin catalog drives the launcher (P5)", () => {
    it("falls back to the static table when the catalog snapshot is empty (RPC failed)", () => {
        resetAgentPluginCatalogForTest();
        const baseline = getAgentProfileOptions({}, null);
        const after = getAgentProfileOptions({}, null, []);
        expect(after).toEqual(baseline);
        // 静态六家全在（availableCommands 传 null = 不做探测过滤，与既有语义一致）。
        expect(after.map((o) => o.name)).toEqual([
            "antigravity",
            "codex",
            "claude",
            "gemini",
            "opencode",
            "pi",
        ]);
    });

    it("appends only trusted external plugins; untrusted / trust_stale / disabled / quarantined stay out", () => {
        const catalog = [
            makePlugin({
                id: "echo-acp",
                label: "Echo ACP",
                cliBinary: "echo-agent",
                defaultArgs: ["--chat"],
                modelFlag: "--model",
            }),
            makePlugin({ id: "untrusted-acp", cliBinary: "untrusted-cli", trustState: "untrusted" }),
            makePlugin({ id: "stale-acp", cliBinary: "stale-cli", trustState: "trust_stale" }),
            makePlugin({ id: "disabled-acp", cliBinary: "disabled-cli", disabled: true }),
            makePlugin({ id: "broken-acp", cliBinary: "broken-cli", parseError: "invalid manifest: bad json" }),
            makePlugin({ id: "identity-only" }),
        ];
        const options = getAgentProfileOptions({}, null, catalog);
        const names = options.map((o) => o.name);
        expect(names).toContain("echo-acp");
        expect(names).not.toContain("untrusted-acp");
        expect(names).not.toContain("stale-acp");
        expect(names).not.toContain("disabled-acp");
        expect(names).not.toContain("broken-acp");
        // identity-only（无 launch 切片、无 chat entry）没有可启动的东西，不进启动器。
        expect(names).not.toContain("identity-only");
        const echoOption = options.find((o) => o.name === "echo-acp");
        expect(echoOption).toMatchObject({ label: "Echo ACP", cmd: "echo-agent", isDefault: false });
    });

    it("resolves a chat-only sidecar external plugin through its pinned entry", () => {
        const catalog = [
            makePlugin({
                id: "echo-acp",
                cliBinary: "",
                hasChat: true,
                entryPath: "C:/plugins/agents/echo-acp/acp.mjs",
                chat: { tier: "sidecar-acp", entry: ["node", "acp.mjs"], cliAvailable: true } as AgentPluginChatInfo,
            }),
        ];
        const options = getAgentProfileOptions({}, null, catalog);
        expect(options.find((o) => o.name === "echo-acp")).toMatchObject({
            cmd: "node",
            label: "echo-acp",
        });
    });

    it("prefers builtin plugin metadata (label) over the compiled-in static label", () => {
        const catalog = [
            makePlugin({
                id: "codex",
                origin: "builtin",
                label: "Codex (plugin meta)",
                trustState: "",
            }),
        ];
        const options = getAgentProfileOptions({}, null, catalog);
        expect(options.find((o) => o.name === "codex")?.label).toBe("Codex (plugin meta)");
        // 其余静态条目不受影响。
        expect(options.find((o) => o.name === "pi")?.label).toBe("Pi");
    });

    it("does not duplicate an external plugin that also exists as a configured profile", () => {
        const settings = {
            "agent:profiles": { "echo-acp": { cmd: "my-echo" } },
        } as SettingsType;
        const catalog = [makePlugin({ id: "echo-acp", cliBinary: "echo-agent" })];
        const options = getAgentProfileOptions(settings, { "echo-acp": "C:/bin/my-echo.exe" }, catalog);
        expect(options.filter((o) => o.name === "echo-acp")).toHaveLength(1);
        // 配置过的 profile 走静态/设置覆盖链，cmd 以 settings 覆盖为准。
        expect(options.find((o) => o.name === "echo-acp")?.cmd).toBe("my-echo");
    });

    it("builds the launch block def for an external plugin profile (cmd/args/provider)", () => {
        setAgentPluginCatalogSnapshot([
            makePlugin({
                id: "echo-acp",
                cliBinary: "echo-agent",
                defaultArgs: ["--chat"],
                modelFlag: "--model",
                resumeTemplate: ["resume", "{{sessionId}}"],
            }),
        ]);
        try {
            const blockDef = createAgentBlockDefForProfile("echo-acp", undefined, {
                inheritWorkspaceContext: false,
            });
            const meta = blockDef.meta as Record<string, unknown>;
            expect(meta.cmd).toBe("echo-agent");
            expect(meta["cmd:args"]).toEqual(["--chat"]);
            // provider 是插件 id，不是命令基名。
            expect(meta["agent:provider"]).toBe("echo-acp");
        } finally {
            resetAgentPluginCatalogForTest();
        }
    });

    it("agentPluginLaunchSpec gates externals on trust and skips builtins", () => {
        expect(agentPluginLaunchSpec(makePlugin({ id: "x", cliBinary: "x" }))).toMatchObject({ cmd: "x" });
        expect(agentPluginLaunchSpec(makePlugin({ id: "x", cliBinary: "x", trustState: "untrusted" }))).toBeNull();
        expect(agentPluginLaunchSpec(makePlugin({ id: "x", cliBinary: "x", trustState: "trust_stale" }))).toBeNull();
        expect(
            agentPluginLaunchSpec(makePlugin({ id: "codex", origin: "builtin", cliBinary: "codex", trustState: "" }))
        ).toBeNull();
    });

    it("fetchAgentPluginCatalog normalizes rows and ignores malformed ones", async () => {
        // 没有真后端时（测试环境）直接驱动 normalize 逻辑的快照写入面。
        setAgentPluginCatalogSnapshot([
            makePlugin({ id: "echo-acp", cliBinary: "echo-agent" }),
            { id: "" } as AgentPluginInfo,
            null as unknown as AgentPluginInfo,
        ]);
        try {
            const { getAgentPluginCatalogSnapshot } = await import("./agent-launch");
            expect(getAgentPluginCatalogSnapshot()).toHaveLength(1);
            expect(getAgentPluginCatalogSnapshot()[0].id).toBe("echo-acp");
        } finally {
            resetAgentPluginCatalogForTest();
        }
        // 静态表在目录复位后原样可用。
        expect(getAgentProfileOptions({}, null).map((o) => o.name)).toContain("codex");
        // fetchAgentPluginCatalog 本体在无 client 时 reject（静默兜底由 ensure 层负责，
        // 交由 agent-launch.dom.test.tsx 的 RPC 失败回落用例覆盖）。
        await expect(fetchAgentPluginCatalog()).rejects.toBeTruthy();
    });
});
