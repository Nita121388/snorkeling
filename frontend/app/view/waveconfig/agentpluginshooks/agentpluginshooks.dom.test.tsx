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
