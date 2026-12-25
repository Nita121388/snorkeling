// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 插件与 Hook 中心（P4）jsdom 组件测试。
//
// 锁定契约（全部 mock RPC，不依赖真后端）：
//  1. 顶部健康条数字来自 HookFootprintCommand + HookEventsCommand（健康 X/Y）；
//  2. 4 个子标签切换（plugins → hooks → inspector → workflow 面板出现/消失）；
//  3. 「预览变更」渲染 HookDiffCommand 返回的只读 unified diff（+/- 行分色由 class 承载）；
//  4. 卸载二次确认：第一次点只弹确认框（不发出 RPC），确认后才调
//     HookUninstallCommand({provider, restoreBackup, confirm:true})；
//  5. Ping 探针：HookPingCommand 回包追加一行探针日志（provider/ok/exit/rtt）；
//  6. 工作流规则：加载 WorkflowHookListCommand；改动后保存，断言
//     WorkflowHookSaveCommand 收到整份规则 payload；「模拟触发」展示 dry-run 命中态。
//
// @vitest-environment jsdom

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
    footprint: vi.fn(),
    events: vi.fn(),
    ping: vi.fn(),
    diff: vi.fn(),
    install: vi.fn(),
    uninstall: vi.fn(),
    workflowList: vi.fn(),
    workflowSave: vi.fn(),
    workflowPreview: vi.fn(),
    pluginList: vi.fn(),
    pluginTrust: vi.fn(),
}));

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        HookFootprintCommand: H.footprint,
        HookEventsCommand: H.events,
        HookPingCommand: H.ping,
        HookDiffCommand: H.diff,
        HookInstallCommand: H.install,
        HookUninstallCommand: H.uninstall,
        WorkflowHookListCommand: H.workflowList,
        WorkflowHookSaveCommand: H.workflowSave,
        WorkflowHookPreviewCommand: H.workflowPreview,
        AgentPluginListCommand: H.pluginList,
        AgentPluginTrustCommand: H.pluginTrust,
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: { __mockTabRpc: true } }));
vi.mock("@/app/store/global-atoms", async () => {
    const jotai = await import("jotai");
    return { atoms: { settingsAtom: jotai.atom(null) } };
});

import { AgentPluginsHooksContent } from "./index";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const containers: HTMLDivElement[] = [];
const roots: ReturnType<typeof createRoot>[] = [];

function mountPanel(): HTMLDivElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(<AgentPluginsHooksContent model={null} />);
    });
    containers.push(container);
    roots.push(root);
    return container;
}

function click(el: Element | null): void {
    expect(el, "click target missing").not.toBeNull();
    act(() => {
        el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

function setChecked(el: Element | null, checked: boolean): void {
    expect(el, "checkbox target missing").not.toBeNull();
    const input = el as HTMLInputElement;
    act(() => {
        // React wires checkbox onChange through the click event; a plain click
        // both flips the DOM checked state and notifies React.
        if (input.checked === checked) return;
        input.click();
    });
    expect(input.checked).toBe(checked);
}

function fakeFootprint() {
    return {
        providers: [
            {
                provider: "codex",
                supported: true,
                installed: true,
                current: true,
                installedVersion: 25,
                requiredVersion: 25,
                files: [{ path: "~/.codex/config.toml", backupPath: "hook-backups/codex/2026-12-24-config.toml" }],
            },
            {
                provider: "opencode",
                supported: true,
                installed: false,
                current: false,
                requiredVersion: 25,
                files: [],
            },
        ],
    };
}

const sampleRule = {
    id: "wf-1",
    name: "long task done",
    enabled: true,
    triggerevent: "onSessionDone",
    providerfilter: "codex",
    projectglob: "E:/code/**",
    mindurationsec: 60,
    action: "hub-enqueue",
    actiontarget: "",
    cooldownsec: 15,
};

beforeAll(async () => {
    await initI18n("en");
});

beforeEach(() => {
    // Modal portals into #main.
    const portalTarget = document.createElement("div");
    portalTarget.id = "main";
    document.body.appendChild(portalTarget);
    H.footprint.mockResolvedValue(fakeFootprint());
    H.events.mockResolvedValue({ events: [], total: 0, capacity: 200 });
    H.ping.mockResolvedValue({
        provider: "codex",
        ok: true,
        exitCode: 0,
        rttMs: 42,
        at: 1700000000000,
        stderr: "",
        error: "",
    });
    H.diff.mockResolvedValue([
        {
            provider: "codex",
            action: "install",
            files: [
                {
                    path: "~/.codex/config.toml",
                    unifiedDiff: [
                        "+ # SNORKELING_AGENT_STATUS_BEGIN v25",
                        '- notify = ["node", "snorkeling-agent-status.mjs"]',
                        "@@ hunk marker",
                        "  context line",
                    ].join("\n"),
                },
            ],
            hasChanges: true,
        },
    ]);
    H.install.mockResolvedValue([]);
    H.uninstall.mockResolvedValue([]);
    H.workflowList.mockResolvedValue({ rules: [{ ...sampleRule }] });
    H.workflowSave.mockResolvedValue({ rules: [{ ...sampleRule }] });
    H.workflowPreview.mockResolvedValue({ matched: true, reason: "" });
    H.pluginList.mockResolvedValue({ plugins: [] });
    H.pluginTrust.mockResolvedValue({ pluginId: "echo-acp", trustState: "trusted" });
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
    vi.clearAllMocks();
});

async function flushAsync(): Promise<void> {
    await act(async () => {
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
        await Promise.resolve();
    });
}

describe("AgentPluginsHooksContent", () => {
    it("renders the health strip from footprint + events payloads", async () => {
        const container = mountPanel();
        await flushAsync();
        // codex current + opencode missing → 1/2 healthy hooks.
        const hooksMetric = container.querySelector('[data-testid="aph-health-hooks"]');
        expect(hooksMetric?.textContent).toBe("1/2");
        expect(H.footprint).toHaveBeenCalledOnce();
        expect(H.events).toHaveBeenCalledOnce();
    });

    it("switches between the four sub tabs", async () => {
        const container = mountPanel();
        await flushAsync();
        // Default: plugins.
        expect(container.querySelector('[data-testid="aph-subpanel-plugins"]')).not.toBeNull();
        expect(container.querySelector('[data-plugin-card="codex"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="aph-external-empty"]')).not.toBeNull();

        click(container.querySelector('[data-subtab="hooks"]'));
        expect(container.querySelector('[data-testid="aph-subpanel-hooks"]')).not.toBeNull();
        await flushAsync();
        expect(container.querySelector('[data-hook-row="codex"]')).not.toBeNull();

        click(container.querySelector('[data-subtab="inspector"]'));
        await flushAsync();
        expect(container.querySelector('[data-testid="aph-subpanel-inspector"]')).not.toBeNull();
        expect(container.querySelector('[data-hook-ping="codex"]')).not.toBeNull();

        click(container.querySelector('[data-subtab="workflow"]'));
        await flushAsync();
        expect(container.querySelector('[data-testid="aph-subpanel-workflow"]')).not.toBeNull();
        expect(container.querySelectorAll('[data-testid="aph-rule-card"]').length).toBe(1);
    });

    it("renders the read-only unified diff from HookDiffCommand", async () => {
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector('[data-subtab="hooks"]'));
        await flushAsync();
        click(container.querySelector('[data-hook-diff="codex"]'));
        await flushAsync();

        expect(H.diff).toHaveBeenCalledWith({ __mockTabRpc: true }, { provider: "codex", action: "install" });
        const lines = document.querySelectorAll('[data-testid="aph-diff-line"]');
        expect(lines.length).toBeGreaterThanOrEqual(4);
        const added = Array.from(lines).find((line) => line.textContent?.includes("SNORKELING_AGENT_STATUS_BEGIN"));
        expect(added?.className).toContain("aph-diff-add");
        const removed = Array.from(lines).find((line) => line.textContent?.startsWith("-"));
        expect(removed?.className).toContain("aph-diff-del");
    });

    it("uninstalls only after the second confirmation", async () => {
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector('[data-subtab="hooks"]'));
        await flushAsync();

        // First click only opens the confirm modal — no RPC leaves the page.
        click(container.querySelector('[data-hook-uninstall="codex"]'));
        await flushAsync();
        expect(H.uninstall).not.toHaveBeenCalled();

        // Restore-backup option is offered and can be flipped.
        const restore = document.querySelector('[data-testid="aph-confirm-restore"]') as HTMLInputElement | null;
        expect(restore).not.toBeNull();
        setChecked(restore, true);

        click(document.querySelector('[data-testid="aph-confirm-go"]'));
        await flushAsync();
        expect(H.uninstall).toHaveBeenCalledWith(
            { __mockTabRpc: true },
            { provider: "codex", restoreBackup: true, confirm: true }
        );
    });

    it("appends a probe log row per ping", async () => {
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector('[data-subtab="inspector"]'));
        await flushAsync();
        expect(container.querySelector('[data-testid="aph-probe-empty"]')).not.toBeNull();

        click(container.querySelector('[data-hook-ping="codex"]'));
        await flushAsync();
        expect(H.ping).toHaveBeenCalledWith({ __mockTabRpc: true }, { provider: "codex" });

        const rows = container.querySelectorAll('[data-testid="aph-probe-log-row"]');
        expect(rows.length).toBe(1);
        const text = rows[0].textContent ?? "";
        expect(text).toContain("codex");
        expect(text).toContain("42 ms");
    });

    it("saves the whole workflow rule list after an edit", async () => {
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector('[data-subtab="workflow"]'));
        await flushAsync();
        expect(H.workflowList).toHaveBeenCalledOnce();

        // The save button is inert until the draft is dirty.
        const saveBefore = container.querySelector('[data-testid="aph-save-rules"]') as HTMLButtonElement | null;
        expect(saveBefore?.disabled).toBe(true);

        // Flip the rule's enabled flag → dirty draft.
        const enabledToggle = container.querySelector('[data-rule-field="enabled"]') as HTMLInputElement | null;
        setChecked(enabledToggle, false);

        click(container.querySelector('[data-testid="aph-save-rules"]'));
        await flushAsync();
        expect(H.workflowSave).toHaveBeenCalledOnce();
        const payload = H.workflowSave.mock.calls[0][1];
        expect(payload.rules).toEqual([{ ...sampleRule, enabled: false }]);
    });

    it("shows the dry-run match result of the simulate button", async () => {
        const container = mountPanel();
        await flushAsync();
        click(container.querySelector('[data-subtab="workflow"]'));
        await flushAsync();

        click(container.querySelector('[data-rule-simulate="wf-1"]'));
        await flushAsync();
        expect(H.workflowPreview).toHaveBeenCalledOnce();
        const previewArgs = H.workflowPreview.mock.calls[0][1];
        expect(previewArgs.rule.id).toBe("wf-1");
        expect(previewArgs.sample.event).toBe("onSessionDone");
        expect(previewArgs.sample.provider).toBe("codex");

        const result = container.querySelector('[data-testid="aph-simulate-result"]');
        expect(result?.getAttribute("data-matched")).toBe("true");
    });
});

// ─────────────────────────────────────────────────────────────────────
// Pack P5：External 组由 AgentPluginListCommand 驱动——信任徽标 / Chat facet
// 可用性 / trust_stale 重新审查 / 信任按钮 Confirm 路径 payload / RPC 失败回落。
// ─────────────────────────────────────────────────────────────────────

function makeExternalPlugin(partial: Partial<AgentPluginInfo> & { id: string }): AgentPluginInfo {
    return {
        version: "0.1.0",
        origin: "external",
        label: partial.label ?? partial.id,
        trustState: "untrusted",
        hasLaunch: false,
        hasHooks: false,
        hasSessions: false,
        hasChat: false,
        manifestSha256: "sha256-" + partial.id,
        ...partial,
    } as AgentPluginInfo;
}

const builtinCodexPlugin = makeExternalPlugin({
    id: "codex",
    origin: "builtin",
    label: "Codex",
    trustState: "",
    hasLaunch: true,
    cliBinary: "codex",
});

function mockExternalCatalog(): void {
    H.pluginList.mockResolvedValue({
        plugins: [
            builtinCodexPlugin,
            makeExternalPlugin({
                id: "echo-acp",
                label: "Echo ACP",
                trustState: "trusted",
                manifestSha256: "sha-echo",
                hasChat: true,
                chat: { tier: "sidecar-acp", entry: ["node", "acp.mjs"], cliAvailable: true } as AgentPluginChatInfo,
            }),
            makeExternalPlugin({
                id: "cold-acp",
                label: "Cold ACP",
                trustState: "untrusted",
                manifestSha256: "sha-cold",
                hasChat: true,
                chat: { tier: "sidecar-acp", entry: ["node", "acp.mjs"], cliAvailable: true } as AgentPluginChatInfo,
            }),
            makeExternalPlugin({
                id: "stale-acp",
                label: "Stale ACP",
                trustState: "trust_stale",
                manifestSha256: "sha-stale",
                hasLaunch: true,
                cliBinary: "stale-agent",
                hasChat: true,
                chat: { tier: "sidecar-acp", entry: ["node", "acp.mjs"], cliAvailable: false } as AgentPluginChatInfo,
            }),
        ],
    });
}

describe("AgentPluginsHooksContent — external plugins (P5)", () => {
    it("lists external plugins with source / trust badges / chat facet availability and keeps the built-in group static", async () => {
        mockExternalCatalog();
        const container = mountPanel();
        await flushAsync();

        expect(H.pluginList).toHaveBeenCalled();
        // 内置组继续静态展示（不经目录渲染）。
        expect(container.querySelector('[data-plugin-card="codex"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="aph-external-empty"]')).toBeNull();

        // External 组：三条外部行都出现（含 untrusted / trust_stale —— 只在设置页可见）。
        const echo = container.querySelector('[data-plugin-external="echo-acp"]');
        const cold = container.querySelector('[data-plugin-external="cold-acp"]');
        const stale = container.querySelector('[data-plugin-external="stale-acp"]');
        expect(echo).not.toBeNull();
        expect(cold).not.toBeNull();
        expect(stale).not.toBeNull();
        // 内置插件条目不出现在 External 组。
        expect(container.querySelector('[data-plugin-external="codex"]')).toBeNull();

        expect(echo?.getAttribute("data-trust-state")).toBe("trusted");
        expect(cold?.getAttribute("data-trust-state")).toBe("untrusted");
        expect(stale?.getAttribute("data-trust-state")).toBe("trust_stale");
        expect(echo?.textContent).toContain("Echo ACP");
        // Chat facet 可用性徽标。
        expect(echo?.querySelector('[data-chat-facet="available"]')).not.toBeNull();
        expect(stale?.querySelector('[data-chat-facet="unavailable"]')).not.toBeNull();
        // trusted 行不再给信任按钮；untrusted 行给「审查并信任」。
        expect(echo?.querySelector("[data-plugin-trust]")).toBeNull();
        expect(cold?.querySelector('[data-plugin-trust="cold-acp"]')).not.toBeNull();
    });

    it("shows the trust_stale badge with a re-review button and the changed digest", async () => {
        mockExternalCatalog();
        const container = mountPanel();
        await flushAsync();

        const stale = container.querySelector('[data-plugin-external="stale-acp"]');
        expect(stale?.getAttribute("data-trust-state")).toBe("trust_stale");
        const reReview = stale?.querySelector('[data-plugin-trust="stale-acp"]');
        expect(reReview).not.toBeNull();
        // 与普通「审查并信任」文案不同（重新审查语义）。
        expect(reReview?.textContent).not.toBe(
            container.querySelector('[data-plugin-trust="cold-acp"]')?.textContent
        );
        expect(stale?.textContent).toContain("sha-stale");
    });

    it("calls AgentPluginTrustCommand with the Confirm path and pinned digest", async () => {
        mockExternalCatalog();
        const container = mountPanel();
        await flushAsync();

        click(container.querySelector('[data-plugin-trust="cold-acp"]'));
        await flushAsync();

        expect(H.pluginTrust).toHaveBeenCalledWith(
            { __mockTabRpc: true },
            { pluginId: "cold-acp", confirm: true, digest: "sha-cold" }
        );
        // 信任成功后刷新列表（目录 RPC 再次被调）。
        expect(H.pluginList.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    it("keeps the built-in group static and shows the empty state when the catalog RPC fails", async () => {
        H.pluginList.mockRejectedValue(new Error("rpc boom"));
        const container = mountPanel();
        await flushAsync();

        expect(container.querySelector('[data-plugin-card="codex"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="aph-external-empty"]')).not.toBeNull();
        const err = container.querySelector('[data-testid="aph-external-error"]');
        expect(err).not.toBeNull();
        expect(err?.textContent).toContain("rpc boom");
    });
});
