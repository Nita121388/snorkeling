// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 旧 agent-hook 设置弹窗（agenthooksettingsmodal）顶部的「打开完整插件与 Hook 中心」
// 直达条（P4）。
//
// 锁定契约：
//  1. 直达条渲染在弹窗顶部（存在 + 文案来自 waveconfig i18n）；
//  2. 点击后 createBlock 以 {view:"waveconfig", file:"agentpluginshooks"} 打开设置页
//     并关闭旧弹窗（popModal）；
//  3. 旧功能不动：直达条之外的首个 tab 仍是 hooks 管理。
//
// @vitest-environment jsdom

import { i18n, initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
    createBlock: vi.fn(async () => "new-block-id"),
    popModal: vi.fn(),
    setConfig: vi.fn(async () => undefined),
    checkStatuses: vi.fn(async () => ({
        statuses: [
            {
                provider: "codex",
                supported: true,
                installed: true,
                current: true,
                needsInstall: false,
                installedVersion: 25,
                requiredVersion: 25,
            },
        ],
    })),
}));

vi.mock("@/app/store/global", async () => {
    const jotai = await import("jotai");
    return {
        atoms: { settingsAtom: jotai.atom(null) },
        createBlock: H.createBlock,
    };
});
vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { popModal: () => H.popModal() },
}));
vi.mock("@/app/store/services", () => ({
    BlockServiceType: class {
        CheckAgentStatusHooks() {
            return H.checkStatuses();
        }
        GetVendorIsolationStatus() {
            return null;
        }
    },
}));
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { SetConfigCommand: H.setConfig },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: { __mockTabRpc: true } }));
vi.mock("@/app/view/term/agent-logo", () => ({ getAgentIcon: () => null }));
vi.mock("@/app/agent-persona/use-agent-personas", () => ({ useAgentPersonas: () => ({}) }));
vi.mock("@/app/workspace/agent-catalog", () => ({ invalidateAgentCatalog: vi.fn() }));
vi.mock("@/app/workspace/agent-launch", () => ({
    buildAgentProfilesWithDisabled: () => ({}),
    getAllAgentProfileOptions: () => [],
}));
vi.mock("@/app/workspace/ccswitch-vendors", () => ({
    loadCcSwitchVendors: vi.fn(async () => ({ vendors: [], detected: false })),
}));
vi.mock("@/app/workspace/use-agent-profile-options", () => ({ useAgentCommandPaths: () => ({}) }));
vi.mock("@/util/clipboard", () => ({ copyText: vi.fn(async () => true) }));

import { AgentHookSettingsModal } from "@/app/modals/agenthooksettingsmodal";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const containers: HTMLDivElement[] = [];
const roots: ReturnType<typeof createRoot>[] = [];

function mountModal(): HTMLDivElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(<AgentHookSettingsModal />);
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

async function flushAsync(): Promise<void> {
    await act(async () => {
        await Promise.resolve();
    });
}

beforeAll(async () => {
    await initI18n("en");
    // Modal portals into #main.
    const portalTarget = document.createElement("div");
    portalTarget.id = "main";
    document.body.appendChild(portalTarget);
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
    // Restore the portal target for the next mount (body was wiped above).
    const portalTarget = document.createElement("div");
    portalTarget.id = "main";
    document.body.appendChild(portalTarget);
    vi.clearAllMocks();
});

describe("agent hook settings modal jump bar", () => {
    it("renders the jump bar at the top with translated copy", async () => {
        mountModal();
        await flushAsync();

        // Modal portals into #main — the bar lives on document, not the container.
        const bar = document.querySelector('[data-testid="agent-hook-center-jump"]');
        expect(bar).not.toBeNull();
        expect(bar?.textContent).toContain(i18n.t("waveconfig:agentPluginsHooks.jumpBar.openFullCenter"));
        expect(bar?.textContent).toContain(i18n.t("waveconfig:agentPluginsHooks.jumpBar.openFullCenterDesc"));

        // The legacy tabs are still there (不动旧功能).
        const tabs = document.querySelector('[role="tablist"]');
        expect(tabs).not.toBeNull();
    });

    it("opens settings on the agentpluginshooks page and closes the modal on click", async () => {
        mountModal();
        await flushAsync();

        const bar = document.querySelector('[data-testid="agent-hook-center-jump"]');
        const button = bar?.querySelector("button") ?? null;
        expect(button).not.toBeNull();
        click(button);
        await flushAsync();

        expect(H.createBlock).toHaveBeenCalledOnce();
        expect(H.createBlock).toHaveBeenCalledWith(
            { meta: { view: "waveconfig", file: "agentpluginshooks" } },
            false,
            true
        );
        expect(H.popModal).toHaveBeenCalledOnce();
    });
});
