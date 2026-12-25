// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useAgentPersonas } from "@/app/agent-persona/use-agent-personas";
import { Modal } from "@/app/modals/modal";
import { atoms, createBlock } from "@/app/store/global";
import { modalsModel } from "@/app/store/modalmodel";
import { BlockServiceType } from "@/app/store/services";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { getAgentIcon } from "@/app/view/term/agent-logo";
import { invalidateAgentCatalog } from "@/app/workspace/agent-catalog";
import { buildAgentProfilesWithDisabled, getAllAgentProfileOptions } from "@/app/workspace/agent-launch";
import type { CcSwitchAppType, CcSwitchVendor } from "@/app/workspace/ccswitch-vendors";
import { loadCcSwitchVendors } from "@/app/workspace/ccswitch-vendors";
import { useAgentCommandPaths } from "@/app/workspace/use-agent-profile-options";
import { i18n } from "@/i18n/config";
import { copyText } from "@/util/clipboard";
import { offset as offsetMiddleware, useClick, useDismiss, useFloating, useInteractions } from "@floating-ui/react";
import * as jotai from "jotai";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    agentHookActionLabel,
    agentHookStatusLabel,
    buildAgentManagementRows,
    vendorIsolationStateLabel,
} from "./agentsettings-utils";

const AgentHookProviderOrder = ["codex", "claude", "opencode", "pi", "antigravity"];

function normalizeProvider(provider: string): string {
    return provider.trim().toLowerCase();
}

function providerLabel(provider: string): string {
    switch (normalizeProvider(provider)) {
        case "codex":
            return "Codex";
        case "claude":
            return "Claude";
        case "opencode":
            return "OpenCode";
        case "pi":
            return "Pi";
        case "antigravity":
            return "Antigravity";
        default:
            return provider;
    }
}

function formatHookVersion(version: number | undefined): string {
    return version > 0 ? `v${version}` : "-";
}

function AgentProviderIcon({ provider }: { provider: string }) {
    const personas = useAgentPersonas();
    const spec = getAgentIcon(provider, { personas });
    if (spec == null) {
        return null;
    }
    return spec.kind === "emoji" ? <span className="agent-emoji-icon">{spec.emoji}</span> : spec.icon;
}

type AgentHookSettingsModalProps = {
    initialAppType?: CcSwitchAppType;
    initialVendorId?: string;
};

function formatDiagnosticTime(timestamp: number): string {
    if (!timestamp) return "-";
    return new Date(timestamp).toLocaleString();
}

// Native <select><option> popups render through the OS/Chromium popup path: on Windows the
// option-list background follows the system UA chrome, not the document theme tokens, so a
// dark-theme document still shows a white option panel. Render the option list ourselves via a
// floating portal so it inherits the modal (opaque) theme tokens instead.
function VendorSelect({
    vendors,
    value,
    loading,
    onChange,
}: {
    vendors: CcSwitchVendor[];
    value: string;
    loading: boolean;
    onChange: (vendorId: string) => void;
}) {
    const { t } = useTranslation("modals");
    const [isOpen, setIsOpen] = useState(false);
    const { refs, floatingStyles, context } = useFloating({
        placement: "bottom-start",
        strategy: "absolute",
        open: isOpen,
        onOpenChange: setIsOpen,
        middleware: [offsetMiddleware(2)],
    });
    const click = useClick(context);
    const dismiss = useDismiss(context);
    const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);

    const selected = vendors.find((vendor) => vendor.id === value);
    const triggerLabel = selected
        ? `${selected.name} ${selected.is_current ? t("modals:agentHookSettings.vendorCurrentSuffix") : ""}`
        : t("modals:agentHookSettings.noVendors");
    const disabled = loading || vendors.length === 0;

    return (
        <div className="relative">
            <button
                type="button"
                ref={refs.setReference}
                disabled={disabled}
                className="flex h-8 w-full items-center justify-between gap-2 rounded border border-border bg-surface px-2 text-xs text-primary focus:border-accent focus:outline-none disabled:opacity-50 cursor-pointer disabled:cursor-default"
                {...getReferenceProps()}
            >
                <span className="truncate">{triggerLabel}</span>
                <i className="fa-sharp fa-solid fa-chevron-down shrink-0 text-muted" />
            </button>
            {isOpen && (
                <div
                    ref={refs.setFloating}
                    style={floatingStyles}
                    {...getFloatingProps()}
                    className="absolute z-[var(--zindex-typeahead-modal)] max-h-64 w-[min(280px,calc(100vw-32px))] overflow-y-auto rounded border border-border bg-modalbg shadow-lg"
                >
                    {vendors.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-muted">{t("modals:agentHookSettings.noVendors")}</div>
                    ) : (
                        vendors.map((vendor) => (
                            <button
                                type="button"
                                key={vendor.id}
                                className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs cursor-pointer ${
                                    vendor.id === value ? "bg-accentbg text-primary" : "text-primary hover:bg-hoverbg"
                                }`}
                                onClick={() => {
                                    onChange(vendor.id);
                                    setIsOpen(false);
                                }}
                            >
                                <span className="truncate">{vendor.name}</span>
                                {vendor.is_current ? (
                                    <span className="shrink-0 text-success">
                                        {t("modals:agentHookSettings.vendorCurrentSuffix")}
                                    </span>
                                ) : null}
                            </button>
                        ))
                    )}
                </div>
            )}
        </div>
    );
}

function AgentHookSettingsModal({ initialAppType = "claude", initialVendorId = "" }: AgentHookSettingsModalProps) {
    const { t } = useTranslation("modals");
    const service = useMemo(() => new BlockServiceType(), []);
    const settings = jotai.useAtomValue(atoms.settingsAtom);
    const allProfiles = useMemo(() => getAllAgentProfileOptions(settings), [settings]);
    const commandPaths = useAgentCommandPaths(settings, { includeDisabled: true });
    const [activeTab, setActiveTab] = useState<"hooks" | "details">("hooks");
    const [statuses, setStatuses] = useState<HookStatus[]>([]);
    const [loading, setLoading] = useState(true);
    const [updatingProvider, setUpdatingProvider] = useState("");
    const [togglingProvider, setTogglingProvider] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [appType, setAppType] = useState<CcSwitchAppType>(initialAppType === "codex" ? "codex" : "claude");
    const [vendors, setVendors] = useState<CcSwitchVendor[]>([]);
    const [selectedVendorId, setSelectedVendorId] = useState(initialVendorId);
    const [vendorsLoading, setVendorsLoading] = useState(false);
    const [vendorDetected, setVendorDetected] = useState(false);
    const [details, setDetails] = useState<VendorIsolationStatus | null>(null);
    const [detailsLoading, setDetailsLoading] = useState(false);
    const [detailsError, setDetailsError] = useState("");

    const refresh = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const result = await service.CheckAgentStatusHooks("all");
            const statusByProvider = new Map(
                (result.statuses ?? []).map((status) => [normalizeProvider(status.provider), status] as const)
            );
            setStatuses(
                AgentHookProviderOrder.map((provider) => statusByProvider.get(provider)).filter(
                    (status): status is HookStatus => status != null
                )
            );
        } catch (nextError) {
            setStatuses([]);
            setError(nextError instanceof Error ? nextError.message : String(nextError));
        } finally {
            setLoading(false);
        }
    }, [service]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const updateHook = useCallback(
        async (status: HookStatus) => {
            const provider = normalizeProvider(status.provider);
            if (!provider || agentHookActionLabel(status) == null) return;
            setUpdatingProvider(provider);
            setError("");
            setNotice("");
            try {
                await service.InstallAgentStatusHooks(provider);
                await refresh();
                if (provider === "claude" || provider === "codex" || provider === "opencode" || provider === "pi") {
                    await loadCcSwitchVendors(provider as CcSwitchAppType, true);
                }
                setNotice(i18n.t("modals:agentHookSettings.hookCurrent", { provider: providerLabel(provider) }));
            } catch (nextError) {
                setError(nextError instanceof Error ? nextError.message : String(nextError));
            } finally {
                setUpdatingProvider("");
            }
        },
        [refresh, service]
    );

    const toggleAgentEnabled = useCallback(
        async (profileName: string, currentlyDisabled: boolean) => {
            const nextDisabled = !currentlyDisabled;
            setTogglingProvider(profileName);
            setError("");
            setNotice("");
            try {
                const nextProfiles = buildAgentProfilesWithDisabled(
                    settings?.["agent:profiles"],
                    profileName,
                    nextDisabled
                );
                await RpcApi.SetConfigCommand(TabRpcClient, { "agent:profiles": nextProfiles });
                invalidateAgentCatalog();
            } catch (nextError) {
                setError(nextError instanceof Error ? nextError.message : String(nextError));
            } finally {
                setTogglingProvider("");
            }
        },
        [settings]
    );

    const managementRows = useMemo(
        () => buildAgentManagementRows(allProfiles, commandPaths, statuses),
        [allProfiles, commandPaths, statuses]
    );

    const closeModal = useCallback(() => modalsModel.popModal(), []);

    const refreshVendors = useCallback(
        async (force: boolean) => {
            setVendorsLoading(true);
            setDetailsError("");
            try {
                const result = await loadCcSwitchVendors(appType, force);
                setVendors(result.vendors);
                setVendorDetected(result.detected);
                setSelectedVendorId((currentVendorId) => {
                    const preferred =
                        result.vendors.find((vendor) => vendor.id === currentVendorId) ??
                        result.vendors.find((vendor) => vendor.id === initialVendorId) ??
                        result.vendors.find((vendor) => vendor.is_current) ??
                        result.vendors[0];
                    return preferred?.id ?? "";
                });
            } finally {
                setVendorsLoading(false);
            }
        },
        [appType, initialVendorId]
    );

    useEffect(() => {
        if (activeTab !== "details") return;
        void refreshVendors(false);
    }, [activeTab, refreshVendors]);

    const refreshDetails = useCallback(async () => {
        if (!selectedVendorId) {
            setDetails(null);
            return;
        }
        if (vendors.some((vendor) => vendor.id === selectedVendorId && vendor.is_current)) {
            setDetails(null);
            setDetailsError("");
            return;
        }
        setDetailsLoading(true);
        setDetailsError("");
        try {
            setDetails(await service.GetVendorIsolationStatus(appType, selectedVendorId));
        } catch (nextError) {
            setDetails(null);
            setDetailsError(nextError instanceof Error ? nextError.message : String(nextError));
        } finally {
            setDetailsLoading(false);
        }
    }, [appType, selectedVendorId, service, vendors]);

    useEffect(() => {
        if (activeTab !== "details") return;
        void refreshDetails();
    }, [activeTab, refreshDetails]);

    const selectAppType = useCallback((nextAppType: CcSwitchAppType) => {
        setAppType(nextAppType);
        setSelectedVendorId("");
        setDetails(null);
    }, []);

    return (
        <Modal
            className="h-[min(760px,calc(100vh-48px))] w-[680px] max-w-[calc(100vw-32px)]"
            onClose={closeModal}
            onClickBackdrop={closeModal}
            title={t("modals:agentHookSettings.title")}
            // 内部已有自己的 overflow-y-auto 列表区 + 固定 footer。
            scrollBody={false}
        >
            <div className="flex min-h-0 flex-1 flex-col text-primary">
                {/* 直达条：旧弹窗只保留状态上报的最小闭环；Diff / 卸载 / 探针 / 工作流
                    钩子在设置页的完整中心里（P4，不动旧功能，只加一条出口）。 */}
                <div
                    className="mt-4 flex items-center justify-between gap-3 rounded border border-accent/40 bg-accent/10 px-3 py-2"
                    data-testid="agent-hook-center-jump"
                >
                    <span className="min-w-0 text-xs text-primary">
                        {i18n.t("waveconfig:agentPluginsHooks.jumpBar.openFullCenter")}
                        <span className="ml-2 text-xxs text-muted">
                            {i18n.t("waveconfig:agentPluginsHooks.jumpBar.openFullCenterDesc")}
                        </span>
                    </span>
                    <button
                        type="button"
                        className="h-7 shrink-0 cursor-pointer rounded bg-action px-3 text-xs font-medium text-actiontext transition-colors hover:bg-actionhover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        onClick={() => {
                            void createBlock({ meta: { view: "waveconfig", file: "agentpluginshooks" } }, false, true);
                            closeModal();
                        }}
                    >
                        {i18n.t("waveconfig:agentPluginsHooks.jumpBar.openFullCenterButton")}
                    </button>
                </div>
                <div className="shrink-0">
                    <div
                        className="mt-4 flex border-b border-border"
                        role="tablist"
                        aria-label={t("modals:agentHookSettings.tabsAriaLabel")}
                    >
                        {(["hooks", "details"] as const).map((tab) => (
                            <button
                                key={tab}
                                type="button"
                                role="tab"
                                aria-selected={activeTab === tab}
                                className={`h-8 border-b-2 px-3 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
                                    activeTab === tab
                                        ? "border-accent text-primary"
                                        : "border-transparent text-secondary hover:text-primary"
                                }`}
                                onClick={() => setActiveTab(tab)}
                            >
                                {tab === "hooks"
                                    ? t("modals:agentHookSettings.tabHooks")
                                    : t("modals:agentHookSettings.tabDetails")}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto py-4">
                    {activeTab === "hooks" ? (
                        <div className="overflow-x-auto">
                            <div className="mb-3 text-xs text-muted">{t("modals:agentHookSettings.toggleHint")}</div>
                            <div className="min-w-[560px]">
                                <div className="grid grid-cols-[54px_minmax(150px,1fr)_72px_72px_130px_76px] gap-3 border-b border-border px-2 pb-2 text-xxs font-medium text-muted">
                                    <span>{t("modals:agentHookSettings.colEnabled")}</span>
                                    <span>{t("modals:agentHookSettings.colAgent")}</span>
                                    <span>{t("modals:agentHookSettings.colInstalled")}</span>
                                    <span>{t("modals:agentHookSettings.colRequired")}</span>
                                    <span>{t("modals:agentHookSettings.colStatus")}</span>
                                    <span />
                                </div>

                                {loading && managementRows.length === 0 ? (
                                    <div className="px-2 py-8 text-center text-xs text-muted">
                                        {t("common:common.loading")}
                                    </div>
                                ) : managementRows.length === 0 ? (
                                    <div className="px-2 py-8 text-center text-xs text-muted">
                                        {t("modals:agentHookSettings.noIntegrations")}
                                    </div>
                                ) : (
                                    managementRows.map((row) => {
                                        const provider = normalizeProvider(row.name);
                                        const status = row.hookStatus;
                                        const actionLabel = status ? agentHookActionLabel(status) : null;
                                        const updating = updatingProvider === provider;
                                        const toggling = togglingProvider === row.name;
                                        const enabled = !row.disabled;
                                        return (
                                            <div
                                                key={row.name}
                                                className={`grid min-h-14 grid-cols-[54px_minmax(150px,1fr)_72px_72px_130px_76px] items-center gap-3 border-b border-border/60 px-2 py-2 text-xs last:border-b-0 ${
                                                    row.disabled ? "opacity-60" : ""
                                                }`}
                                            >
                                                <div className="flex items-center">
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        aria-checked={enabled}
                                                        aria-label={i18n.t("modals:agentHookSettings.toggleAgentAria", {
                                                            provider: row.label,
                                                        })}
                                                        disabled={toggling}
                                                        onClick={() => void toggleAgentEnabled(row.name, row.disabled)}
                                                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
                                                            enabled ? "bg-accent" : "bg-border"
                                                        }`}
                                                    >
                                                        <span
                                                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                                                                enabled ? "translate-x-4.5" : "translate-x-1"
                                                            }`}
                                                        />
                                                    </button>
                                                </div>
                                                <div className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                                                        <AgentProviderIcon provider={provider} />
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className="truncate">{row.label}</div>
                                                        <div
                                                            className="truncate text-xxs font-normal text-muted"
                                                            title={row.cliPath ?? row.cmd}
                                                        >
                                                            {row.cliDetected
                                                                ? i18n.t("modals:agentHookSettings.cliDetected", {
                                                                      cmd: row.cmd,
                                                                  })
                                                                : t("modals:agentHookSettings.statusCliMissing")}
                                                        </div>
                                                    </div>
                                                </div>
                                                <span className="text-secondary">
                                                    {status ? formatHookVersion(status.installedVersion) : "-"}
                                                </span>
                                                <span className="text-secondary">
                                                    {status ? formatHookVersion(status.requiredVersion) : "-"}
                                                </span>
                                                <div className="min-w-0">
                                                    {status ? (
                                                        <>
                                                            <div
                                                                className={
                                                                    status.current ? "text-success" : "text-secondary"
                                                                }
                                                            >
                                                                {agentHookStatusLabel(status)}
                                                            </div>
                                                            {!status.current && status.reason ? (
                                                                <div
                                                                    className="mt-0.5 truncate text-xxs text-muted"
                                                                    title={status.reason}
                                                                >
                                                                    {status.reason}
                                                                </div>
                                                            ) : null}
                                                        </>
                                                    ) : (
                                                        <div className="text-muted">
                                                            {t("modals:agentHookSettings.hookNotRequired")}
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="flex justify-end">
                                                    {status && actionLabel && !row.disabled ? (
                                                        <button
                                                            type="button"
                                                            className="h-7 min-w-16 rounded-sm bg-action px-2 text-xs font-medium text-actiontext hover:bg-actionhover transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                                                            disabled={updatingProvider !== ""}
                                                            onClick={() => void updateHook(status)}
                                                        >
                                                            {updating ? `${actionLabel}...` : actionLabel}
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                            {error ? (
                                <div className="mt-3 flex items-center justify-between gap-3 border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
                                    <span className="min-w-0 break-words">{error}</span>
                                    <button
                                        type="button"
                                        className="shrink-0 text-xs font-medium text-error hover:text-foreground cursor-pointer"
                                        onClick={() => void refresh()}
                                    >
                                        {t("modals:agentHookSettings.retry")}
                                    </button>
                                </div>
                            ) : null}
                            {notice ? <div className="mt-3 text-xs text-success">{notice}</div> : null}
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_minmax(0,1fr)_32px]">
                                <div>
                                    <div className="mb-1 text-xxs font-medium text-muted">
                                        {t("modals:agentHookSettings.app")}
                                    </div>
                                    <div className="flex h-8 rounded border border-border p-0.5">
                                        {(["claude", "codex", "opencode", "pi"] as const).map((value) => (
                                            <button
                                                key={value}
                                                type="button"
                                                className={`flex-1 rounded-sm text-xs font-medium capitalize cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
                                                    appType === value
                                                        ? "bg-actionsoft text-actionsofttext"
                                                        : "text-secondary hover:bg-hover"
                                                }`}
                                                onClick={() => selectAppType(value)}
                                            >
                                                {value}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className="min-w-0">
                                    <label className="mb-1 flex text-xxs font-medium text-muted">
                                        {t("modals:agentHookSettings.vendor")}
                                    </label>
                                    <VendorSelect
                                        vendors={vendors}
                                        value={selectedVendorId}
                                        loading={vendorsLoading}
                                        onChange={setSelectedVendorId}
                                    />
                                </div>
                                <button
                                    type="button"
                                    className="mt-5 flex h-8 w-8 items-center justify-center rounded text-secondary hover:bg-hover hover:text-primary cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                                    title={t("modals:agentHookSettings.refreshVendorDiagnostics")}
                                    aria-label={t("modals:agentHookSettings.refreshVendorDiagnostics")}
                                    onClick={() => void refreshVendors(true)}
                                >
                                    <i className={`fa-sharp fa-solid fa-rotate ${vendorsLoading ? "fa-spin" : ""}`} />
                                </button>
                            </div>

                            {vendors.some((vendor) => vendor.id === selectedVendorId && vendor.is_current) ? (
                                <div className="space-y-3 border-y border-border py-3 text-xs">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="font-medium text-primary">
                                            {vendors.find((vendor) => vendor.id === selectedVendorId)?.name}
                                        </span>
                                        <span className="text-success">
                                            {t("modals:agentHookSettings.currentSystemConfig")}
                                        </span>
                                    </div>
                                    <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-2 text-secondary">
                                        <dt>{t("modals:agentHookSettings.configSource")}</dt>
                                        <dd className="font-mono text-primary">
                                            {appType === "claude" ? "~/.claude" : "~/.codex"}
                                        </dd>
                                        <dt>{t("modals:agentHookSettings.capabilities")}</dt>
                                        <dd className="text-primary">
                                            {t("modals:agentHookSettings.capabilitiesValue")}
                                        </dd>
                                        <dt>{t("modals:agentHookSettings.vendorBinding")}</dt>
                                        <dd className="text-primary">{t("modals:agentHookSettings.none")}</dd>
                                    </dl>
                                </div>
                            ) : !vendorDetected && !vendorsLoading ? (
                                <div className="border border-border px-3 py-3 text-xs text-secondary">
                                    {t("modals:agentHookSettings.ccswitchUnavailable")}
                                </div>
                            ) : detailsLoading ? (
                                <div className="py-10 text-center text-xs text-muted">
                                    {t("modals:agentHookSettings.loadingDiagnostics")}
                                </div>
                            ) : detailsError ? (
                                <div className="flex items-center justify-between gap-3 border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
                                    <span className="min-w-0 break-words">{detailsError}</span>
                                    <button
                                        type="button"
                                        className="shrink-0 cursor-pointer font-medium hover:text-primary"
                                        onClick={() => void refreshDetails()}
                                    >
                                        {t("modals:agentHookSettings.retry")}
                                    </button>
                                </div>
                            ) : details ? (
                                <>
                                    <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border py-3">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 text-xs font-medium">
                                                <span
                                                    className={`h-2 w-2 rounded-full ${details.state === "ready" ? "bg-success" : details.state === "missing" ? "bg-error" : "bg-warning"}`}
                                                />
                                                {details.vendorname}
                                                <span className="text-secondary">
                                                    {vendorIsolationStateLabel(details.state)}
                                                </span>
                                            </div>
                                            <div
                                                className="mt-1 truncate font-mono text-xxs text-muted"
                                                title={details.vendorid}
                                            >
                                                {details.vendorid}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                disabled={!details.configdir}
                                                className="flex h-7 w-7 items-center justify-center rounded text-secondary hover:bg-hover hover:text-primary cursor-pointer disabled:cursor-default disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                                                title={t("modals:agentHookSettings.openIsolationDirectory")}
                                                aria-label={t("modals:agentHookSettings.openIsolationDirectory")}
                                                onClick={() => window.api.openNativePath(details.configdir)}
                                            >
                                                <i className="fa-sharp fa-solid fa-folder-open" />
                                            </button>
                                            <button
                                                type="button"
                                                disabled={!details.redactedjson}
                                                className="flex h-7 w-7 items-center justify-center rounded text-secondary hover:bg-hover hover:text-primary cursor-pointer disabled:cursor-default disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                                                title={t("modals:agentHookSettings.copyRedactedJson")}
                                                aria-label={t("modals:agentHookSettings.copyRedactedJson")}
                                                onClick={() => void copyText(details.redactedjson)}
                                            >
                                                <i className="fa-sharp fa-solid fa-copy" />
                                            </button>
                                        </div>
                                    </div>

                                    <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs">
                                        <dt className="text-muted">{t("modals:agentHookSettings.isolationPath")}</dt>
                                        <dd className="min-w-0 break-all font-mono text-xxs">
                                            {details.configdir || t("modals:agentHookSettings.globalConfiguration")}
                                        </dd>
                                        <dt className="text-muted">{t("modals:agentHookSettings.inheritedHooks")}</dt>
                                        <dd>{details.inheritancesource}</dd>
                                        <dt className="text-muted">{t("modals:agentHookSettings.topLevelKeys")}</dt>
                                        <dd className="break-words">{details.toplevelkeys?.join(", ") || "-"}</dd>
                                        <dt className="text-muted">{t("modals:agentHookSettings.counts")}</dt>
                                        <dd>
                                            {i18n.t("modals:agentHookSettings.countsValue", {
                                                env: details.envcount ?? 0,
                                                hooks: details.hookeventcount ?? 0,
                                            })}
                                        </dd>
                                    </dl>

                                    {details.warning ? (
                                        <div className="border-l-2 border-warning pl-3 text-xs text-secondary">
                                            {details.warning}
                                        </div>
                                    ) : null}

                                    <section>
                                        <div className="mb-2 text-xs font-medium">
                                            {t("modals:agentHookSettings.materializedFiles")}
                                        </div>
                                        <div className="border-y border-border">
                                            {details.files.map((file) => (
                                                <div
                                                    key={file.name}
                                                    className="grid grid-cols-[minmax(0,1fr)_70px_150px] gap-3 border-b border-border/60 py-2 text-xs last:border-b-0"
                                                >
                                                    <span className="truncate font-mono text-xxs" title={file.name}>
                                                        {file.name}
                                                    </span>
                                                    <span className={file.exists ? "text-success" : "text-muted"}>
                                                        {file.exists
                                                            ? `${file.size} B`
                                                            : t("modals:agentHookSettings.missing")}
                                                    </span>
                                                    <span className="text-right text-muted">
                                                        {formatDiagnosticTime(file.lastmodified)}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </section>

                                    <section>
                                        <div className="mb-2 text-xs font-medium">
                                            {t("modals:agentHookSettings.redactedMaterializedJson")}
                                        </div>
                                        <pre className="max-h-64 overflow-auto rounded border border-border bg-surface-soft p-3 font-mono text-xxs leading-5 text-primary whitespace-pre-wrap break-all">
                                            {details.redactedjson || t("modals:agentHookSettings.noJsonPreview")}
                                        </pre>
                                    </section>
                                </>
                            ) : null}
                        </div>
                    )}
                </div>

                <div className="flex shrink-0 justify-end border-t border-border py-3">
                    <button
                        type="button"
                        className="h-8 rounded border border-border bg-surface px-4 text-xs font-medium text-primary hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        onClick={closeModal}
                    >
                        {t("modals:modal.close")}
                    </button>
                </div>
            </div>
        </Modal>
    );
}

AgentHookSettingsModal.displayName = "AgentHookSettingsModal";

export { AgentHookSettingsModal };
