import { isAgentProfileDisabled } from "@/app/workspace/agent-launch";

const AgentStatusHookProviders = ["codex", "claude", "opencode", "pi", "antigravity"];
const AgentStatusHookProviderSet = new Set(AgentStatusHookProviders);

type AgentStatusHookBlock = {
    isAgentLike: boolean;
    agentProvider: string;
};

function normalizeAgentProviderName(provider: string): string {
    return provider.trim().toLowerCase();
}

export function agentStatusHookProvidersForInstall(settings?: SettingsType | null): string[] {
    return AgentStatusHookProviders.filter((provider) => !isAgentProfileDisabled(settings, provider));
}

export function agentStatusHookProvidersForBlocks(
    blocks: AgentStatusHookBlock[],
    settings?: SettingsType | null
): string[] {
    const present = new Set<string>();
    for (const block of blocks) {
        if (!block.isAgentLike) continue;
        const provider = normalizeAgentProviderName(block.agentProvider);
        if (AgentStatusHookProviderSet.has(provider) && !isAgentProfileDisabled(settings, provider)) {
            present.add(provider);
        }
    }
    return AgentStatusHookProviders.filter((provider) => present.has(provider));
}

export function agentStatusHookStatusesNeedingInstall(providers: string[], statuses: HookStatus[]): HookStatus[] {
    const statusByProvider = new Map(
        statuses.map((status) => [normalizeAgentProviderName(status.provider), status] as const)
    );
    return providers
        .map((provider) => statusByProvider.get(normalizeAgentProviderName(provider)))
        .filter((status) => status?.supported === true && status.needsInstall === true);
}
