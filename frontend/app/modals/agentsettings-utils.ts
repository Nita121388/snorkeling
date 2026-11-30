// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { i18n } from "@/i18n/config";
import type { AgentProfileManagementOption } from "@/app/workspace/agent-launch";

export type AgentManagementRow = {
    name: string;
    label: string;
    cmd: string;
    disabled: boolean;
    cliDetected: boolean;
    cliPath: string | null;
    hookStatus: HookStatus | null;
};

export function buildAgentManagementRows(
    profiles: readonly AgentProfileManagementOption[],
    commandPaths: Record<string, string | null | undefined>,
    hookStatuses: readonly HookStatus[]
): AgentManagementRow[] {
    const hookByProvider = new Map(
        hookStatuses.map((status) => [status.provider.trim().toLowerCase(), status] as const)
    );
    return profiles.map((profile) => {
        const key = profile.name.trim().toLowerCase();
        const rawPath = commandPaths[profile.name] ?? commandPaths[key] ?? null;
        const cliPath = typeof rawPath === "string" && rawPath.trim() !== "" ? rawPath.trim() : null;
        return {
            name: profile.name,
            label: profile.label,
            cmd: profile.cmd,
            disabled: profile.disabled,
            cliDetected: cliPath != null,
            cliPath,
            hookStatus: hookByProvider.get(key) ?? null,
        };
    });
}

export function agentHookStatusLabel(status: HookStatus): string {
    if (!status.supported) return i18n.t("modals:agentHookSettings.statusCliMissing");
    if (status.current) return i18n.t("modals:agentHookSettings.statusCurrent");
    if (!status.installed) return i18n.t("modals:agentHookSettings.statusNotInstalled");
    if ((status.installedVersion ?? 0) < (status.requiredVersion ?? 0))
        return i18n.t("modals:agentHookSettings.statusUpdateAvailable");
    return i18n.t("modals:agentHookSettings.statusRepairRequired");
}

export function agentHookActionLabel(status: HookStatus): string | null {
    if (!status.supported || !status.needsInstall) return null;
    if (!status.installed) return i18n.t("modals:agentHookSettings.actionInstall");
    if ((status.installedVersion ?? 0) < (status.requiredVersion ?? 0))
        return i18n.t("modals:agentHookSettings.actionUpdate");
    return i18n.t("modals:agentHookSettings.actionRepair");
}

export function vendorIsolationStateLabel(state: string): string {
    switch (state) {
        case "ready":
            return i18n.t("modals:agentHookSettings.stateReady");
        case "global":
            return i18n.t("modals:agentHookSettings.stateGlobal");
        case "missing":
            return i18n.t("modals:agentHookSettings.stateMissing");
        default:
            return i18n.t("modals:agentHookSettings.stateUnavailable");
    }
}
