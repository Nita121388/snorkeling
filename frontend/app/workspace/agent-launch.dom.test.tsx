// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pack P5 启动器消费面 jsdom 测试：新建 Agent 的 profile 选项由
// AgentPluginListCommand 快照驱动（RPC 失败静默回落静态表）。
//
// 锁定契约：
//  ① mock AgentPluginListCommand 返回 1 内置 + 1 trusted 外部 + 1 untrusted
//     外部 → 启动器只出现前两个（untrusted/trust_stale 只在设置页可见）；
//  ③ RPC 失败 → 快照为空，启动器回落静态六家，零回归、零报错。
//
// @vitest-environment jsdom

import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
    pluginList: vi.fn(),
}));

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { AgentPluginListCommand: H.pluginList },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: { __mockTabRpc: true } }));

import {
    ensureAgentPluginCatalogLoaded,
    getAgentProfileOptions,
    resetAgentPluginCatalogForTest,
} from "./agent-launch";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * 启动器 chip 行的等价物：与 useDetectedAgentProfileOptions 同构——渲染时同步读
 * getAgentProfileOptions，异步目录落地后重算（tick 重渲染）。
 */
function LauncherChipRow({
    settings,
    availableCommands,
}: {
    settings: SettingsType | null;
    availableCommands: Record<string, string | null> | null;
}) {
    const [, setTick] = useState(0);
    useEffect(() => {
        let cancelled = false;
        void ensureAgentPluginCatalogLoaded().then(() => {
            if (!cancelled) setTick((n) => n + 1);
        });
        return () => {
            cancelled = true;
        };
    }, []);
    const options = getAgentProfileOptions(settings ?? undefined, availableCommands ?? undefined);
    return (
        <>
            {options.map((option) => (
                <span key={option.name} data-launcher-option={option.name}>
                    {option.label}
                </span>
            ))}
        </>
    );
}

const containers: HTMLDivElement[] = [];
const roots: Root[] = [];

function mountChipRow(settings: SettingsType | null = null, availableCommands: Record<string, string | null> | null = null): HTMLDivElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(<LauncherChipRow settings={settings} availableCommands={availableCommands} />);
    });
    containers.push(container);
    roots.push(root);
    return container;
}

async function flushAsync(): Promise<void> {
    await act(async () => {
        await Promise.resolve();
    });
}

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

beforeEach(() => {
    resetAgentPluginCatalogForTest();
});

afterEach(() => {
    for (const root of roots) {
        act(() => {
            root.unmount();
        });
    }
    roots.length = 0;
    containers.length = 0;
    document.body.innerHTML = "";
    resetAgentPluginCatalogForTest();
    vi.clearAllMocks();
});

describe("launcher renders the plugin catalog (P5)", () => {
    it("shows a builtin plugin's metadata and a trusted external, but not untrusted ones", async () => {
        H.pluginList.mockResolvedValue({
            plugins: [
                makePlugin({ id: "codex", origin: "builtin", label: "Codex (plugin meta)", trustState: "" }),
                makePlugin({
                    id: "echo-acp",
                    label: "Echo ACP",
                    cliBinary: "echo-agent",
                    hasChat: true,
                    chat: { tier: "sidecar-acp", entry: ["node", "acp.mjs"], cliAvailable: true } as AgentPluginChatInfo,
                }),
                makePlugin({ id: "bad-acp", cliBinary: "bad-cli", trustState: "untrusted" }),
            ],
        });
        const container = mountChipRow();
        // 目录 RPC 落地后 chip 行重算。
        await flushAsync();

        // ① 三个插件来源里只有前两个出现在启动器。
        const optionNames = Array.from(container.querySelectorAll("[data-launcher-option]")).map(
            (el) => el.getAttribute("data-launcher-option")
        );
        expect(optionNames).toContain("echo-acp");
        expect(optionNames).not.toContain("bad-acp");
        // 内置插件元数据（label）优先于编译期静态 label。
        expect(container.querySelector('[data-launcher-option="codex"]')?.textContent).toBe("Codex (plugin meta)");
        // 静态表兜底仍在（RPC 目录不含的内置条目原样保留）。
        expect(optionNames).toContain("pi");
        expect(optionNames).toContain("claude");
        // trusted 外部插件的 chip 显示插件 label。
        expect(container.querySelector('[data-launcher-option="echo-acp"]')?.textContent).toBe("Echo ACP");
    });

    it("falls back to the static table when the AgentPluginListCommand RPC fails", async () => {
        H.pluginList.mockRejectedValue(new Error("rpc unavailable"));
        const container = mountChipRow();
        await flushAsync();

        const optionNames = Array.from(container.querySelectorAll("[data-launcher-option]")).map((el) =>
            el.getAttribute("data-launcher-option")
        );
        // 静态六家完整保留（零回归），没有任何插件来源混入。
        expect(optionNames).toEqual(["antigravity", "codex", "claude", "gemini", "opencode", "pi"]);
        expect(H.pluginList).toHaveBeenCalled();
    });
});
