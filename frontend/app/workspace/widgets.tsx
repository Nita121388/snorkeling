// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useAgentPersonas } from "@/app/agent-persona/use-agent-personas";
import { LaunchHoverOpenDelayMs } from "@/app/element/hover-timing";
import { MiddleEllipsis } from "@/app/element/middle-ellipsis";
import { Tooltip } from "@/app/element/tooltip";
import * as WOS from "@/app/store/wos";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { TabTargetModal } from "@/app/tab/tab-target-modal";
import { useChatSourceAvailability } from "@/app/view/aisessions/sources";
import { type PathSelection } from "@/app/view/preview/path-panel-model";
import { pathUsageAtom, removePathUsage } from "@/app/view/preview/path-usage-store";
import { NewFilesFloatingWindow } from "@/app/view/preview/preview-new-files";
import { getAgentIcon } from "@/app/view/term/agent-logo";
import { useWaveEnv, WaveEnv, WaveEnvSubset } from "@/app/waveenv/waveenv";
import {
    AgentDefaultLaunchTargetMetaKey,
    AgentLaunchTarget,
    AgentProfileOption,
    buildGuiChatBlockMeta,
    canSetLaunchTargetDefault,
    createAgentBlockDefForProfile,
    createAgentBlockDefForTarget,
    createTerminalBlockDefForTarget,
    DefaultAgentWidgetId,
    DefaultFilesWidgetId,
    DefaultTerminalWidgetId,
    getAgentProfileDetectionCommands,
    getAgentProfileOptions,
    getCurrentTabAgentLaunchTargets,
    getCurrentTabTerminalLaunchTargets,
    getCurrentWorkspaceContextMeta,
    getLaunchCreatableTargets,
    getLaunchTargetDefaultKey,
    moveDefaultProfileFirst,
    moveDefaultTargetFirst,
    HeroWidgetId,
    resolveAgentBlockCommandForLaunch,
    resolveDefaultLaunchTarget,
    TerminalDefaultLaunchTargetMetaKey,
    withLaunchEnv,
} from "@/app/workspace/agent-launch";
import { CcSwitchAppType, CcSwitchVendor, loadCcSwitchVendors } from "@/app/workspace/ccswitch-vendors";
import { DevRuntimeButton } from "@/app/workspace/dev-runtime";
import { subscribeLaunchPopup, type LaunchPopupAnchor } from "@/app/workspace/launch-popup-bus";
import { getNoteDirectory, makeNoteBlockDef, NoteWidgetAction } from "@/app/workspace/note-block";
import { HeroLaunchFloatingWindow } from "@/app/workspace/hero-launch-window";
import { runWidgetAction } from "@/app/workspace/widget-actions";
import { openWidgetQuickLaunch } from "@/app/workspace/widget-quick-launch";
import { shouldIncludeWidgetForWorkspace } from "@/app/workspace/widgetfilter";
import type { LayoutTreeInsertNodeAction } from "@/layout/index";
import { getLayoutModelForStaticTab, LayoutTreeActionType, newLayoutNode } from "@/layout/index";
import { modalsModel } from "@/store/modalmodel";
import { basename, fireAndForget, isBlank, makeIconClass } from "@/util/util";
import {
    autoUpdate,
    flip,
    FloatingPortal,
    limitShift,
    offset,
    shift,
    size,
    useDismiss,
    useFloating,
    useInteractions,
} from "@floating-ui/react";
import clsx from "clsx";
import { i18n } from "@/i18n/config";
import { useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export type WidgetsEnv = WaveEnvSubset<{
    isDev: WaveEnv["isDev"];
    electron: {
        openBuilder: WaveEnv["electron"]["openBuilder"];
        setActiveTab: WaveEnv["electron"]["setActiveTab"];
        getDevRuntimeInfo: WaveEnv["electron"]["getDevRuntimeInfo"];
    };
    rpc: {
        ListAllAppsCommand: WaveEnv["rpc"]["ListAllAppsCommand"];
        SetConfigCommand: WaveEnv["rpc"]["SetConfigCommand"];
    };
    atoms: {
        fullConfigAtom: WaveEnv["atoms"]["fullConfigAtom"];
        hasConfigErrors: WaveEnv["atoms"]["hasConfigErrors"];
        workspaceId: WaveEnv["atoms"]["workspaceId"];
        workspace: WaveEnv["atoms"]["workspace"];
        staticTabId: WaveEnv["atoms"]["staticTabId"];
    };
    services: {
        client: WaveEnv["services"]["client"];
        object: WaveEnv["services"]["object"];
        aisessions: WaveEnv["services"]["aisessions"];
    };
    wos: WaveEnv["wos"];
    createBlock: WaveEnv["createBlock"];
    showContextMenu: WaveEnv["showContextMenu"];
}>;

type WidgetEntry = {
    id: string;
    config: WidgetConfigType;
};

function sortByDisplayOrder(wmap: { [key: string]: WidgetConfigType }): WidgetEntry[] {
    if (wmap == null) {
        return [];
    }
    const wlist = Object.entries(wmap).map(([id, config]) => ({ id, config }));
    wlist.sort((a, b) => {
        return (a.config["display:order"] ?? 0) - (b.config["display:order"] ?? 0);
    });
    return wlist;
}

// Hover dwell time required on the New Terminal / New Agent launch card before the
// pick-a-target floating window opens. Sized so a quick sweep across the widget
// doesn't trigger the popup, but a deliberate pause still feels instant.
// 与 Blocks 组「＋」菜单共享同一延迟，见 element/hover-timing.ts。
const WidgetHoverOpenDelayMs = LaunchHoverOpenDelayMs;

// 收起态（hover-peek）下，鼠标离开按钮条多久后自动收回（毫秒）。
const WidgetBarAutoCollapseMs = 1200;

type WidgetPropsType = {
    widgetId: string;
    widget: WidgetConfigType;
    mode: "normal" | "compact" | "supercompact";
    onWidgetSelect: (widgetId: string, widget: WidgetConfigType, e: React.MouseEvent<HTMLDivElement>) => void;
    onWidgetContextMenu?: (widgetId: string, widget: WidgetConfigType, e: React.MouseEvent<HTMLDivElement>) => void;
    onWidgetHover?: (widgetId: string, widget: WidgetConfigType, e: React.PointerEvent<HTMLDivElement>) => void;
    onWidgetHoverEnd?: (widgetId: string, widget: WidgetConfigType, e: React.PointerEvent<HTMLDivElement>) => void;
};

const Widget = memo(
    ({
        widgetId,
        widget,
        mode,
        onWidgetSelect,
        onWidgetContextMenu,
        onWidgetHover,
        onWidgetHoverEnd,
    }: WidgetPropsType) => {
        const [isTruncated, setIsTruncated] = useState(false);
        const labelRef = useRef<HTMLDivElement>(null);
        const icon = widgetId === "defwidget@sessions" && widget.icon === "messages-square" ? "comments" : widget.icon;
        const isTargetWidget =
            widgetId === DefaultTerminalWidgetId ||
            widgetId === DefaultAgentWidgetId ||
            widgetId === DefaultFilesWidgetId ||
            widgetId === HeroWidgetId;

        useEffect(() => {
            if (mode === "normal" && labelRef.current) {
                const element = labelRef.current;
                setIsTruncated(element.scrollWidth > element.clientWidth);
            }
        }, [mode, widget.label]);

        const shouldDisableTooltip = mode !== "normal" ? false : !isTruncated;

        return (
            <Tooltip
                content={widget.description || widget.label}
                placement="left"
                disable={shouldDisableTooltip || isTargetWidget}
                divClassName={clsx(
                    "flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-secondary overflow-hidden rounded-sm hover:bg-hoverbg hover:text-white cursor-pointer",
                    mode === "supercompact" ? "text-sm" : "text-lg",
                    widget["display:hidden"] && "hidden"
                )}
                divOnClick={(e) => onWidgetSelect(widgetId, widget, e)}
                divOnContextMenu={(e) => onWidgetContextMenu?.(widgetId, widget, e)}
                divOnPointerEnter={isTargetWidget ? (e) => onWidgetHover?.(widgetId, widget, e) : undefined}
                divOnPointerLeave={isTargetWidget ? (e) => onWidgetHoverEnd?.(widgetId, widget, e) : undefined}
            >
                <div style={{ color: widget.color }}>
                    {icon != null && /[^\p{ASCII}]/u.test(icon) ? (
                        <span>{icon}</span>
                    ) : (
                        <i className={makeIconClass(icon, true, { defaultIcon: "browser" })}></i>
                    )}
                </div>
                {mode === "normal" && !isBlank(widget.label) ? (
                    <div
                        ref={labelRef}
                        className="text-xxs mt-0.5 w-full px-0.5 text-center whitespace-nowrap overflow-hidden text-ellipsis"
                    >
                        {widget.label}
                    </div>
                ) : null}
            </Tooltip>
        );
    }
);

function calculateGridSize(appCount: number): number {
    if (appCount <= 4) return 2;
    if (appCount <= 9) return 3;
    if (appCount <= 16) return 4;
    if (appCount <= 25) return 5;
    return 6;
}

function SettingsTooltipContent({ hasConfigErrors }: { hasConfigErrors: boolean }) {
    const { t } = useTranslation("workspace");
    if (!hasConfigErrors) {
        return t("workspace:widgetsBar.settingsHelp");
    }
    return (
        <div className="flex flex-col p-1">
            <div className="mb-1">{t("workspace:widgetsBar.settingsHelp")}</div>
            <div className="flex items-center gap-1 mt-0.5 text-error">
                <i className="fa fa-solid fa-circle-exclamation"></i>
                <span>{t("workspace:widgetsBar.configErrors")}</span>
            </div>
        </div>
    );
}

type FloatingWindowPropsType = {
    isOpen: boolean;
    onClose: () => void;
    referenceElement: HTMLElement;
    hasConfigErrors?: boolean;
};

const AppsFloatingWindow = memo(({ isOpen, onClose, referenceElement }: FloatingWindowPropsType) => {
    const { t } = useTranslation("workspace");
    const [apps, setApps] = useState<AppInfo[]>([]);
    const [loading, setLoading] = useState(true);
    const env = useWaveEnv<WidgetsEnv>();

    const { refs, floatingStyles, context } = useFloating({
        open: isOpen,
        onOpenChange: onClose,
        placement: "left-start",
        middleware: [offset(8), shift({ padding: 12 })],
        whileElementsMounted: autoUpdate,
        elements: {
            reference: referenceElement,
        },
    });

    const dismiss = useDismiss(context);
    const { getFloatingProps } = useInteractions([dismiss]);

    // @floating-ui/react captures `elements.reference` into `useState` once on mount;
    // keep `positionReference` synced if WidgetsBar swaps button DOM nodes across `mode`
    // transitions while this window is open (otherwise positioning freezes on a detached 0x0 rect).
    useLayoutEffect(() => {
        if (refs.reference.current !== referenceElement) {
            refs.setPositionReference(referenceElement);
        }
    }, [referenceElement, refs]);

    const handleOpenBuilder = useCallback(() => {
        env.electron.openBuilder(null);
        onClose();
    }, [onClose, env]);

    useEffect(() => {
        if (!isOpen) return;

        const fetchApps = async () => {
            setLoading(true);
            try {
                const allApps = await env.rpc.ListAllAppsCommand(TabRpcClient);
                const localApps = allApps
                    .filter((app) => !app.appid.startsWith("draft/"))
                    .sort((a, b) => {
                        const aName = a.appid.replace(/^local\//, "");
                        const bName = b.appid.replace(/^local\//, "");
                        return aName.localeCompare(bName);
                    });
                setApps(localApps);
            } catch (error) {
                console.error("Failed to fetch apps:", error);
                setApps([]);
            } finally {
                setLoading(false);
            }
        };

        fetchApps();
    }, [isOpen]);

    if (!isOpen) return null;

    const gridSize = calculateGridSize(apps.length);

    return (
        <FloatingPortal>
            <div
                ref={refs.setFloating}
                style={floatingStyles}
                {...getFloatingProps()}
                className="bg-modalbg border border-border rounded-lg shadow-xl z-50 overflow-hidden"
            >
                <div className="p-4">
                    {loading ? (
                        <div className="flex items-center justify-center p-8">
                            <i className="fa fa-solid fa-spinner fa-spin text-2xl text-muted"></i>
                        </div>
                    ) : apps.length === 0 ? (
                        <div className="text-muted text-sm p-4 text-center">{t("workspace:apps.noApps")}</div>
                    ) : (
                        <div
                            className="grid gap-3"
                            style={{
                                gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
                                maxWidth: `${gridSize * 80}px`,
                            }}
                        >
                            {apps.map((app) => {
                                const appMeta = app.manifest?.appmeta;
                                const displayName = app.appid.replace(/^local\//, "");
                                const icon = appMeta?.icon || "cube";
                                const iconColor = appMeta?.iconcolor || "white";

                                return (
                                    <div
                                        key={app.appid}
                                        className="flex flex-col items-center justify-center p-2 rounded hover:bg-hoverbg cursor-pointer transition-colors"
                                        onClick={() => {
                                            const blockDef: BlockDef = {
                                                meta: {
                                                    view: "tsunami",
                                                    controller: "tsunami",
                                                    "tsunami:appid": app.appid,
                                                },
                                            };
                                            env.createBlock(blockDef);
                                            onClose();
                                        }}
                                    >
                                        <div style={{ color: iconColor }} className="text-3xl mb-1">
                                            <i className={makeIconClass(icon, false)}></i>
                                        </div>
                                        <div className="text-xxs text-center text-secondary break-words w-full px-1">
                                            {displayName}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
                <button
                    type="button"
                    className="w-full px-4 py-2 border-t border-border text-xs text-secondary text-center hover:bg-hoverbg hover:text-white transition-colors cursor-pointer flex items-center justify-center gap-2"
                    onClick={handleOpenBuilder}
                >
                    <i className="fa fa-solid fa-hammer"></i>
                    {t("workspace:apps.buildEdit")}
                </button>
            </div>
        </FloatingPortal>
    );
});

type AgentTargetFloatingWindowProps = {
    isOpen: boolean;
    onClose: () => void;
    referenceElement: LaunchPopupAnchor;
    targets: AgentLaunchTarget[];
    settings?: SettingsType;
    magnified?: boolean;
    profileOptions: AgentProfileOption[];
    defaultTargetKey?: string;
    defaultProfileName?: string;
    canCreateToExistingTab: boolean;
    prepareAgentBlockDef: (blockDef: BlockDef) => Promise<BlockDef>;
    createToCurrentTab: (blockDef: BlockDef, magnified: boolean) => Promise<string>;
    // footer 主按钮文案；Blocks 组「＋」菜单来源时传 "Add to Group"（行为经 createToCurrentTab 改道进组）
    currentTabLabel?: string;
    /** 居中渲染（Quick Launch 等无稳定锚点的入口）。见 useFloating 处说明。 */
    centered?: boolean;
    onCreateToNewTab: (blockDef: BlockDef, magnified: boolean) => Promise<void>;
    onCreateToExistingTab: (request: CreateToExistingTabRequest) => void;
    onSetDefaultTarget: (target: AgentLaunchTarget) => void;
    onSetDefaultProfile: (profileName: string) => void;
    // 本次启动自定义变量（会话级保留在 Widgets 父组件：浮窗关闭/重开不丢失）
    launchEnv: Record<string, string>;
    onLaunchEnvChange: (env: Record<string, string>) => void;
    // cc-switch vendor list (per-block vendor selection; the row isn't rendered when detected=false).
    // Separate "claude"/"codex" sets because a cc-switch vendor id is scoped per app_type — the two
    // DB queries return disjoint rows, and bindings (vendor id/name meta on the block) must carry the
    // profile discriminator.
    vendorOptions?: CcSwitchVendor[];
    vendorDetected?: boolean;
    selectedVendorId?: string;
    onSelectVendor?: (id: string | undefined) => void;
    onRefreshVendors?: () => void;
    codexVendorOptions?: CcSwitchVendor[];
    codexVendorDetected?: boolean;
    codexSelectedVendorId?: string;
    onCodexSelectVendor?: (id: string | undefined) => void;
    onCodexRefreshVendors?: () => void;
    // opencode + pi vendor sets — same shape as codex, dispatched by effectiveSelectedProfile.
    opencodeVendorOptions?: CcSwitchVendor[];
    opencodeVendorDetected?: boolean;
    opencodeSelectedVendorId?: string;
    onOpencodeSelectVendor?: (id: string | undefined) => void;
    onOpencodeRefreshVendors?: () => void;
    piVendorOptions?: CcSwitchVendor[];
    piVendorDetected?: boolean;
    piSelectedVendorId?: string;
    onPiSelectVendor?: (id: string | undefined) => void;
    onPiRefreshVendors?: () => void;
};

type TerminalTargetFloatingWindowProps = {
    isOpen: boolean;
    onClose: () => void;
    referenceElement: LaunchPopupAnchor;
    targets: AgentLaunchTarget[];
    settings?: SettingsType;
    magnified?: boolean;
    baseBlockDef?: BlockDef;
    defaultTargetKey?: string;
    canCreateToExistingTab: boolean;
    createToCurrentTab: (blockDef: BlockDef, magnified: boolean) => Promise<string>;
    // footer 主按钮文案；同 AgentTargetFloatingWindow.currentTabLabel
    currentTabLabel?: string;
    /** 居中渲染（Quick Launch 等无稳定锚点的入口）。见 useFloating 处说明。 */
    centered?: boolean;
    onCreateToNewTab: (blockDef: BlockDef, magnified: boolean) => Promise<void>;
    onCreateToExistingTab: (request: CreateToExistingTabRequest) => void;
    onSetDefaultTarget: (target: AgentLaunchTarget) => void;
    // 本次启动自定义变量（会话级保留在 Widgets 父组件：浮窗关闭/重开不丢失）
    launchEnv: Record<string, string>;
    onLaunchEnvChange: (env: Record<string, string>) => void;
};

type CreateToExistingTabRequest = {
    title: string;
    subtitle: string;
    blockDef: BlockDef;
    magnified: boolean;
};

const DefaultCreateBlockRuntimeOpts: RuntimeOpts = { termsize: { rows: 25, cols: 80 } };
const VendorModelPreferencesStorageKey = "snorkeling:agentVendorModels";
// ponytail: Temporarily disable vendor model pinning while vendor isolation is verified independently.
// Keep the implementation and saved preferences intact so the experiment is reversible without data loss.
const VendorModelPinningEnabled = false;

function loadVendorModelPreferences(): Record<string, string> {
    try {
        const parsed = JSON.parse(localStorage.getItem(VendorModelPreferencesStorageKey) ?? "{}");
        return parsed != null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

function saveVendorModelPreferences(preferences: Record<string, string>) {
    try {
        localStorage.setItem(VendorModelPreferencesStorageKey, JSON.stringify(preferences));
    } catch {
        // Local persistence is optional; the current launch still uses the entered model.
    }
}

const WidgetsBarPinnedStorageKey = "snorkeling:widgetsBarPinned";
// ponytail: pin 是纯前端 UI 偏好，与 vendor model 一样走 localStorage（全局，不写 widgets.json）。
// 若以后要“按 workspace 固定”，把 key 改成 `snorkeling:widgetsBarPinned:${workspaceId}` 即可。
function loadWidgetsBarPinned(): boolean {
    try {
        return localStorage.getItem(WidgetsBarPinnedStorageKey) === "true";
    } catch {
        return false;
    }
}

function saveWidgetsBarPinned(pinned: boolean) {
    try {
        localStorage.setItem(WidgetsBarPinnedStorageKey, pinned ? "true" : "false");
    } catch {
        // 本地持久化可选；即使写失败，本次会话内 pin 状态仍有效。
    }
}

function useOutsideHoverClose(isOpen: boolean, onClose: () => void, delayMs = 1000) {
    const closeTimerRef = useRef<number | null>(null);
    const hasEnteredRef = useRef(false);

    const clearCloseTimer = useCallback(() => {
        if (closeTimerRef.current != null) {
            window.clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    }, []);

    useEffect(() => {
        if (!isOpen) {
            hasEnteredRef.current = false;
            clearCloseTimer();
        }
    }, [isOpen, clearCloseTimer]);

    useEffect(() => {
        return () => {
            clearCloseTimer();
        };
    }, [clearCloseTimer]);

    const onPointerEnter = useCallback(() => {
        hasEnteredRef.current = true;
        clearCloseTimer();
    }, [clearCloseTimer]);

    const onPointerLeave = useCallback(() => {
        clearCloseTimer();
        closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = null;
            // 模态弹窗（如 Env 编辑弹窗 / Agent hook settings）打开时暂停 hover 关闭：
            // 否则点开 env 弹窗后鼠标移出浮窗区域（移到弹窗上）会把 launch 浮窗误关，
            // 用户刚 Save 的本次启动自定义变量也会随浮窗关闭被清空，等于白设置。
            if (modalsModel.hasOpenModals()) {
                return;
            }
            onClose();
        }, delayMs);
    }, [clearCloseTimer, delayMs, onClose]);

    return { onPointerEnter, onPointerLeave };
}

type DefaultCheckButtonProps = {
    checked: boolean;
    ariaLabel: string;
    title: string;
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
    className?: string;
};

function DefaultCheckButton({ checked, ariaLabel, title, onClick, className }: DefaultCheckButtonProps) {
    return (
        <button
            type="button"
            className={clsx(
                "w-5 h-5 shrink-0 inline-flex items-center justify-center cursor-pointer transition-colors",
                checked ? "text-accent" : "text-border",
                className
            )}
            aria-label={ariaLabel}
            title={title}
            onClick={onClick}
        >
            {checked ? (
                <i className="fa-solid fa-check text-accent text-[10px]" />
            ) : (
                <span className="w-3 h-3 rounded-[2px] border border-border opacity-0 group-hover:opacity-100 transition-opacity" />
            )}
        </button>
    );
}

function getErrorMessage(error: unknown): string {
    if (error instanceof Error && !isBlank(error.message)) {
        return error.message;
    }
    return String(error ?? "unknown error");
}

function showLaunchError(label: string, error: unknown) {
    console.error(`Failed to launch ${label.toLowerCase()}:`, error);
    modalsModel.pushModal("MessageModal", {
        children: i18n.t("workspace:errors.launchFailed", { label, message: getErrorMessage(error) }),
    });
}

function showSettingsError(label: string, error: unknown) {
    console.error(`Failed to save ${label.toLowerCase()}:`, error);
    modalsModel.pushModal("MessageModal", {
        children: i18n.t("workspace:errors.saveFailed", { label, message: getErrorMessage(error) }),
    });
}

function showNoDetectedAgentError() {
    modalsModel.pushModal("MessageModal", {
        children: i18n.t("workspace:errors.noDetectedAgent"),
    });
}

const AgentProfileColors: Record<string, string> = {
    antigravity: "#4ea1f3",
    codex: "#74a7cb",
    claude: "#cc685c",
    gemini: "#8e7cc3",
    opencode: "#e0b956",
    pi: "#888888",
};

function launchTargetSourceLabel(target: AgentLaunchTarget): string {
    switch (target.source) {
        case "files":
            return "Files";
        case "agent":
            return "Agent";
        case "home":
            return "Home";
        default:
            return "Terminal";
    }
}

const AgentTargetFloatingWindow = memo(
    ({
        isOpen,
        onClose,
        referenceElement,
        targets,
        settings,
        magnified,
        profileOptions,
        defaultTargetKey,
        defaultProfileName,
        canCreateToExistingTab,
        prepareAgentBlockDef,
        createToCurrentTab,
        onCreateToNewTab,
        onCreateToExistingTab,
        onSetDefaultTarget,
        onSetDefaultProfile,
        vendorOptions,
        vendorDetected,
        selectedVendorId,
        onSelectVendor,
        onRefreshVendors,
        codexVendorOptions,
        codexVendorDetected,
        codexSelectedVendorId,
        onCodexSelectVendor,
        onCodexRefreshVendors,
        opencodeVendorOptions,
        opencodeVendorDetected,
        opencodeSelectedVendorId,
        onOpencodeSelectVendor,
        onOpencodeRefreshVendors,
        piVendorOptions,
        piVendorDetected,
        piSelectedVendorId,
        onPiSelectVendor,
        onPiRefreshVendors,
        launchEnv,
        onLaunchEnvChange,
        currentTabLabel,
        centered,
    }: AgentTargetFloatingWindowProps) => {
        const { t } = useTranslation("workspace");
        const personaMap = useAgentPersonas();
        const profileIcon = (name: string): ReactNode => {
            const spec = getAgentIcon(name, { personas: personaMap });
            if (spec == null) {
                return null;
            }
            return spec.kind === "emoji" ? <span className="agent-emoji-icon">{spec.emoji}</span> : spec.icon;
        };
        const { refs, floatingStyles, context } = useFloating({
            open: isOpen,
            onOpenChange: onClose,
            // 居中模式：锚点是视口正中的 1px div，关闭 flip/shift 避免被推离中心，
            // 仅靠 offset(0) 定位、size 限高；渲染时再追加 translate(-50%, -50%) 把浮窗中心压到锚点上。
            placement: centered ? "right-start" : "left-start",
            middleware: [
                offset(centered ? 0 : 8),
                ...(centered ? [] : [flip(), shift({ padding: 12, limiter: limitShift() })]),
                size({
                    padding: 12,
                    // ponytail: 120px floor keeps the panel scrollable in pathological viewports;
                    // it must stay well below real content height so the clamp actually wins.
                    // 浮窗不再承担滚动：内层路径列表自己滚（overscroll-contain），
                    // 标题 / 芯片 / footer 固定不动。640px 是内容自然高度的硬上限。
                    // overflowY 仍留 auto 作退化兜底：根节点是 flex 列 + 列表 flex-1/min-h-0，
                    // 正常情况下溢出量被列表吸收（根不滚）；只有视口矮到 chrome 段都放不下时，
                    // 根才会真的溢出并可滚，保证 footer 按钮仍可达。
                    apply({ availableHeight, elements }) {
                        elements.floating.style.maxHeight = `${Math.max(Math.min(availableHeight, 640), 120)}px`;
                        elements.floating.style.overflowY = "auto";
                    },
                }),
            ],
            whileElementsMounted: autoUpdate,
            elements: {
                reference: referenceElement as Element,
            },
        });
        const dismiss = useDismiss(context);
        const { getFloatingProps } = useInteractions([dismiss]);

        const defaultProfileNameOrDefault =
            defaultProfileName != null && profileOptions.some((profile) => profile.name === defaultProfileName)
                ? defaultProfileName
                : (profileOptions[0]?.name ?? "");
        const [selectedProfile, setSelectedProfile] = useState(defaultProfileNameOrDefault);
        const [selectedIdx, setSelectedIdx] = useState(0);
        // Launch mode：TUI 终端（默认）/ GUI 对话。支持 GUI 对话的 profile（源自 GET /api/aisessions-chat）提供 GUI；偏好存 localStorage。
        const availableChatSources = useChatSourceAvailability();
        const [launchMode, setLaunchMode] = useState<"tui" | "gui">(() =>
            localStorage.getItem("snorkeling:newAgentLaunchMode") === "gui" ? "gui" : "tui"
        );
        const selectLaunchMode = useCallback((mode: "tui" | "gui") => {
            setLaunchMode(mode);
            try {
                localStorage.setItem("snorkeling:newAgentLaunchMode", mode);
            } catch {
                // localStorage 不可用时仅本次会话内生效
            }
        }, []);
        // GUI 对话模式：创建带 newchat 标志的 agent block，并透传所选 provider，首条消息后自动绑定真实会话
        const createGuiChatBlockDef = (target: AgentLaunchTarget, provider?: string): BlockDef => {
            const contextMeta = getCurrentWorkspaceContextMeta();
            const meta: MetaType & Record<string, unknown> = {
                view: "agent",
                "frame:title": "Agent",
                icon: "robot",
                "aisessions:newchat": true,
            };
            // The launch dialog's selected target is authoritative; the workspace context is
            // only a fallback for targets without an explicit cwd/connection. See
            // buildGuiChatBlockMeta (unit-tested).
            Object.assign(meta, buildGuiChatBlockMeta(target, contextMeta, provider));
            return { meta };
        };
        // Vendor chip row collapse state: default only the current/selected chip shows, the rest are
        // hidden behind a "+N▾" inline toggle. Pure frontend; reset to collapsed each time the
        // floating window reopens (see the isOpen useEffect below) so a prior expand never leaks.
        const [vendorRestExpanded, setVendorRestExpanded] = useState(false);
        const [vendorModelPreferences, setVendorModelPreferences] =
            useState<Record<string, string>>(loadVendorModelPreferences);
        // 本次启动自定义变量：状态由 Widgets 父组件持有（会话级保留，浮窗关闭/重开不丢失）
        const launchEnvCount = Object.keys(launchEnv).length;
        // 点过 [Env] 后本次浮窗打开期间禁用 hover-close：避免用户设置完 env、还没选 Tab 时浮窗被误关
        const [launchEnvLocked, setLaunchEnvLocked] = useState(false);

        const { onPointerEnter, onPointerLeave } = useOutsideHoverClose(isOpen, onClose);

        // 每次打开都把选中刷新到最新默认：profile 默认不在选项里就回退第一项；
        // path 找不到默认 index 则保留上次手选，不强行重置到 0。
        useEffect(() => {
            if (!isOpen) {
                setVendorRestExpanded(false);
                return;
            }
            setSelectedProfile(defaultProfileNameOrDefault);
            if (defaultTargetKey) {
                const idx = targets.findIndex((t) => getLaunchTargetDefaultKey(t) === defaultTargetKey);
                if (idx >= 0) {
                    setSelectedIdx(idx);
                }
            }
        }, [isOpen, defaultProfileNameOrDefault, defaultTargetKey, targets]);

        const effectiveSelectedProfile = profileOptions.some((profile) => profile.name === selectedProfile)
            ? selectedProfile
            : defaultProfileNameOrDefault;

        // Effective vendor set for the active profile. cc-switch vendors are queried per app_type
        // (claude vs codex) — these route the chip row + the createAgentBlockDefForTarget calls
        // without touching the createAgentBlockDef signature. Codex vendors fall through to the
        // same `vendorOptions/selectedVendorId` plumbing the rest of this component already uses.
        const isClaudeProfileActive = effectiveSelectedProfile === "claude";
        const isCodexProfileActive = effectiveSelectedProfile === "codex";
        const isOpencodeProfileActive = effectiveSelectedProfile === "opencode";
        const isPiProfileActive = effectiveSelectedProfile === "pi";
        const normalizedSelectedProfile = effectiveSelectedProfile.trim().toLowerCase();
        const profileSupportsGuiChat =
            normalizedSelectedProfile !== "" && availableChatSources.has(normalizedSelectedProfile);
        const isGuiLaunchSelected = profileSupportsGuiChat && launchMode === "gui";
        const effectiveAppType: CcSwitchAppType = isCodexProfileActive
            ? "codex"
            : isOpencodeProfileActive
              ? "opencode"
              : isPiProfileActive
                ? "pi"
                : "claude";
        const effectiveVendorOptions = isCodexProfileActive
            ? codexVendorOptions
            : isOpencodeProfileActive
              ? opencodeVendorOptions
              : isPiProfileActive
                ? piVendorOptions
                : vendorOptions;
        const effectiveVendorDetected = isCodexProfileActive
            ? codexVendorDetected
            : isOpencodeProfileActive
              ? opencodeVendorDetected
              : isPiProfileActive
                ? piVendorDetected
                : vendorDetected;
        const effectiveSelectedVendorId = isCodexProfileActive
            ? codexSelectedVendorId
            : isOpencodeProfileActive
              ? opencodeSelectedVendorId
              : isPiProfileActive
                ? piSelectedVendorId
                : selectedVendorId;
        const effectiveOnSelectVendor = isCodexProfileActive
            ? onCodexSelectVendor
            : isOpencodeProfileActive
              ? onOpencodeSelectVendor
              : isPiProfileActive
                ? onPiSelectVendor
                : onSelectVendor;
        const effectiveOnRefreshVendors = isCodexProfileActive
            ? onCodexRefreshVendors
            : isOpencodeProfileActive
              ? onOpencodeRefreshVendors
              : isPiProfileActive
                ? onPiRefreshVendors
                : onRefreshVendors;
        const effectiveSelectedVendor = effectiveVendorOptions?.find(
            (vendor) => vendor.id === effectiveSelectedVendorId
        );
        const vendorModelPreferenceKey = effectiveSelectedVendor
            ? `${effectiveAppType}:${effectiveSelectedVendor.id}`
            : "";
        const configuredProfileModel = settings?.["agent:profiles"]?.[effectiveSelectedProfile]?.model?.trim() ?? "";
        const effectiveVendorModel = effectiveSelectedVendor
            ? (vendorModelPreferences[vendorModelPreferenceKey] ??
              effectiveSelectedVendor.model?.trim() ??
              configuredProfileModel)
            : "";
        const setEffectiveVendorModel = (model: string) => {
            if (!vendorModelPreferenceKey) return;
            setVendorModelPreferences((current) => {
                const next = { ...current, [vendorModelPreferenceKey]: model };
                saveVendorModelPreferences(next);
                return next;
            });
        };

        // Split the vendor chip list into the "current/selected" chip (always shown) and the rest (collapsed
        // behind a "+N▾" inline toggle that reflows in place on click). Selection logic mirrors the live
        // chip row's: the highlighted chip is effectiveSelectedVendorId if set, else vendor.is_current.
        // If nothing is selected, currentVendorIndex is -1 and we fall back to laying the whole row out flat
        // (rare — cc-switch rows always have an is_current entry, but we degrade safely if not).
        const currentVendorIndex = (() => {
            if (!Array.isArray(effectiveVendorOptions) || effectiveVendorOptions.length === 0) return -1;
            const byExplicit = effectiveVendorOptions.findIndex((v) => v.id === effectiveSelectedVendorId);
            if (byExplicit >= 0) return byExplicit;
            return effectiveVendorOptions.findIndex((v) => v.is_current);
        })();
        const currentVendor = currentVendorIndex >= 0 ? effectiveVendorOptions[currentVendorIndex] : undefined;
        const restVendors = Array.isArray(effectiveVendorOptions)
            ? effectiveVendorOptions.filter((_, i) => i !== currentVendorIndex)
            : [];
        const showVendorRestToggle = currentVendor != null && restVendors.length > 0;

        const clampedSelectedIdx = Math.min(selectedIdx, targets.length - 1);
        const selectedTarget = clampedSelectedIdx >= 0 ? targets[clampedSelectedIdx] : null;

        // Renders a single cc-switch vendor chip. Factored out so the collapse-rest layout can call it for
        // both the always-shown "current/selected" chip and each reflowed "rest" chip — identical styling,
        // identical selection semantics, identical badges. Same JSX the chip row rendered inline before.
        const renderVendorChip = (
            vendor: CcSwitchVendor,
            selectedVendorId: string | undefined,
            onSelectVendor: ((id: string | undefined) => void) | undefined
        ) => {
            const isSelected = selectedVendorId === vendor.id || (selectedVendorId == null && vendor.is_current);
            const selectVendor = () => onSelectVendor?.(vendor.is_current || isSelected ? undefined : vendor.id);
            return (
                <div
                    key={vendor.id}
                    className={clsx(
                        "group inline-flex items-center h-[30px] rounded-md transition-colors cursor-pointer",
                        isSelected ? "bg-accent/12 relative" : "hover:bg-surface-soft"
                    )}
                    onClick={selectVendor}
                >
                    {isSelected && <span className="absolute left-0 top-1 bottom-1 w-[2px] bg-accent rounded-full" />}
                    <button
                        type="button"
                        className="inline-flex items-center gap-1.5 h-full pl-2.5 pr-2 rounded-md text-xs font-medium border-none bg-transparent cursor-pointer"
                        onClick={(event) => {
                            event.stopPropagation();
                            selectVendor();
                        }}
                    >
                        <span
                            className={clsx(isSelected ? "text-foreground" : "text-muted group-hover:text-secondary")}
                        >
                            {vendor.name}
                        </span>
                        {vendor.is_current && (
                            <span className="text-[10px] px-1 py-0.5 rounded bg-accent/15 text-accent leading-none">
                                {t("workspace:agentLaunch.vendorCurrentChip")}
                            </span>
                        )}
                        {(vendor.category === "official" || vendor.provider_type === "official") && (
                            <span className="text-[10px] px-1 py-0.5 rounded bg-surface-soft text-muted leading-none">
                                {t("workspace:agentLaunch.vendorOfficialChip")}
                            </span>
                        )}
                    </button>
                </div>
            );
        };

        if (!isOpen) {
            return null;
        }

        return (
            <FloatingPortal>
                <div
                    ref={refs.setFloating}
                    style={
                        centered
                            ? {
                                  ...floatingStyles,
                                  transform: `${floatingStyles.transform ?? ""} translate(-50%, -50%)`.trim(),
                              }
                            : floatingStyles
                    }
                    {...getFloatingProps()}
                    onPointerEnter={onPointerEnter}
                    onPointerLeave={launchEnvLocked ? undefined : onPointerLeave}
                    className="bg-modalbg/80 backdrop-blur-2xl border border-border/70 rounded-xl shadow-2xl z-50 min-w-[400px] max-w-[520px] flex flex-col overflow-hidden"
                >
                    {/* header */}
                    <div className="shrink-0 flex items-center justify-between px-3 py-2 text-sm font-medium text-foreground border-b border-border/60">
                        <span>{t("workspace:agentLaunch.newAgent")}</span>
                        <button
                            type="button"
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-hoverbg hover:text-foreground transition-colors cursor-pointer"
                            aria-label={t("workspace:agentLaunch.hookSettings")}
                            title={t("workspace:agentLaunch.hookSettings")}
                            onClick={(event) => {
                                event.stopPropagation();
                                onClose();
                                if (!modalsModel.isModalOpen("AgentHookSettingsModal")) {
                                    modalsModel.pushModal("AgentHookSettingsModal", {
                                        initialAppType: isCodexProfileActive ? "codex" : "claude",
                                        initialVendorId: effectiveSelectedVendorId ?? currentVendor?.id ?? "",
                                    });
                                }
                            }}
                        >
                            <i className={makeIconClass("gear", false)} />
                        </button>
                    </div>

                    <div className="shrink-0 px-3 pt-2 pb-1.5 border-b border-border/60">
                        <div className="text-xxs text-muted mb-1.5">{t("workspace:agentLaunch.selectAgentType")}</div>
                        {profileOptions.length === 0 ? (
                            <div className="px-2 py-1.5 text-xs text-muted">
                                {t("workspace:agentLaunch.noDetectedAgents")}
                            </div>
                        ) : (
                            <div className="flex flex-wrap gap-0.5">
                                {profileOptions.map((profile) => {
                                    const isSelected = effectiveSelectedProfile === profile.name;
                                    const isDefault = (defaultProfileName ?? "") === profile.name;
                                    const color = AgentProfileColors[profile.name] ?? "#888";
                                    return (
                                        <div
                                            key={profile.name}
                                            className={clsx(
                                                "group inline-flex items-center h-[30px] rounded-md transition-colors cursor-pointer",
                                                isSelected ? "bg-accent/12 relative" : "hover:bg-surface-soft"
                                            )}
                                        >
                                            {isSelected && (
                                                <span className="absolute left-0 top-1 bottom-1 w-[2px] bg-accent rounded-full" />
                                            )}
                                            <button
                                                type="button"
                                                className="inline-flex items-center gap-1.5 h-full pl-2.5 pr-1 rounded-l-md text-xs font-medium border-none bg-transparent cursor-pointer"
                                                onClick={() => setSelectedProfile(profile.name)}
                                            >
                                                {(() => {
                                                    const ProfileIcon = profileIcon(profile.name);
                                                    if (ProfileIcon != null) {
                                                        return (
                                                            <span
                                                                className={clsx(
                                                                    "shrink-0 flex items-center justify-center transition-colors",
                                                                    isSelected
                                                                        ? "text-foreground"
                                                                        : "text-muted group-hover:text-secondary"
                                                                )}
                                                            >
                                                                {ProfileIcon}
                                                            </span>
                                                        );
                                                    }
                                                    // 自定义 profile fallback：保留原彩色圆点
                                                    return (
                                                        <span
                                                            className={clsx(
                                                                "w-[7px] h-[7px] rounded-full shrink-0 transition-all",
                                                                isSelected
                                                                    ? "opacity-100 scale-110"
                                                                    : "opacity-50 group-hover:opacity-80"
                                                            )}
                                                            style={{ background: color }}
                                                        />
                                                    );
                                                })()}
                                                <span
                                                    className={clsx(
                                                        isSelected
                                                            ? "text-foreground"
                                                            : "text-muted group-hover:text-secondary"
                                                    )}
                                                >
                                                    {profile.label}
                                                </span>
                                            </button>
                                            <DefaultCheckButton
                                                checked={isDefault}
                                                ariaLabel={i18n.t("workspace:agentLaunch.setDefaultAgentAria", {
                                                    profile: profile.label,
                                                })}
                                                title={t("workspace:agentLaunch.setDefaultAgent")}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    onSetDefaultProfile(profile.name);
                                                }}
                                            />
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* cc-switch vendor chips (claude OR codex profile) — from cc-switch, chips wrap horizontally, same style as the profile chips above */}
                    {(isClaudeProfileActive || isCodexProfileActive) &&
                        effectiveVendorDetected !== false &&
                        Array.isArray(effectiveVendorOptions) && (
                            <div className="shrink-0 px-3 pt-2 pb-1.5 border-b border-border/60">
                                <div className="flex items-center justify-between mb-1.5">
                                    <span className="text-xxs text-muted">{t("workspace:agentLaunch.vendorFromCcswitch")}</span>
                                    <button
                                        type="button"
                                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-hoverbg hover:text-foreground transition-colors cursor-pointer"
                                        aria-label={t("workspace:agentLaunch.refreshVendors")}
                                        title={t("common:common.refresh")}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            effectiveOnRefreshVendors?.();
                                        }}
                                    >
                                        <i className="fa-sharp fa-regular fa-rotate-right text-[10px]" />
                                    </button>
                                </div>
                                {effectiveVendorOptions.length === 0 ? (
                                    <div className="px-2 py-1.5 text-xs text-muted">{t("workspace:agentLaunch.noVendors")}</div>
                                ) : currentVendor == null ? (
                                    // No "current" chip found (cc-switch DB edge case). Lay the chips out fully
                                    // flat, identical to the pre-collapse behavior — degrade safely.
                                    <div className="flex flex-wrap gap-0.5">
                                        {effectiveVendorOptions.map((vendor) =>
                                            renderVendorChip(vendor, effectiveSelectedVendorId, effectiveOnSelectVendor)
                                        )}
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap gap-0.5">
                                        {/* The current vendor is the system default; only another explicit vendor is isolated. */}
                                        {renderVendorChip(
                                            currentVendor,
                                            effectiveSelectedVendorId,
                                            effectiveOnSelectVendor
                                        )}
                                        {showVendorRestToggle && (
                                            <button
                                                type="button"
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    setVendorRestExpanded((prev) => !prev);
                                                }}
                                                title={
                                                    vendorRestExpanded
                                                        ? t("workspace:agentLaunch.collapse")
                                                        : t("workspace:agentLaunch.expandVendors")
                                                }
                                                aria-expanded={vendorRestExpanded}
                                                className="inline-flex items-center gap-1.5 h-[30px] px-2.5 rounded-md text-xs font-medium text-secondary hover:bg-surface-soft hover:text-foreground transition-colors cursor-pointer"
                                            >
                                                <span className="text-[11px] font-semibold text-accent">{`+${restVendors.length}`}</span>
                                                <span className="text-[10px] opacity-85">
                                                    {vendorRestExpanded ? "▴" : "▾"}
                                                </span>
                                            </button>
                                        )}
                                        {/* When expanded, reflow the rest in place — same chip styling, no panel/border */}
                                        {vendorRestExpanded &&
                                            restVendors.map((vendor) =>
                                                renderVendorChip(
                                                    vendor,
                                                    effectiveSelectedVendorId,
                                                    effectiveOnSelectVendor
                                                )
                                            )}
                                    </div>
                                )}
                                {VendorModelPinningEnabled && effectiveSelectedVendor ? (
                                    <div className="mt-2 grid grid-cols-[72px_minmax(0,1fr)] items-center gap-2">
                                        <label htmlFor="agent-vendor-model" className="text-xxs font-medium text-muted">
                                            {t("workspace:agentLaunch.modelLabel")}
                                        </label>
                                        <input
                                            id="agent-vendor-model"
                                            value={effectiveVendorModel}
                                            onChange={(event) => setEffectiveVendorModel(event.target.value)}
                                            placeholder={t("workspace:agentLaunch.modelPlaceholder")}
                                            spellCheck={false}
                                            className="h-7 min-w-0 rounded border border-border bg-surface px-2 font-mono text-xs text-primary outline-none focus:border-accent"
                                        />
                                        <span className="col-start-2 text-[10px] text-secondary">
                                            {effectiveVendorModel
                                                ? i18n.t("workspace:agentLaunch.pinnedFor", {
                                                      vendor: effectiveSelectedVendor.name,
                                                  })
                                                : t("workspace:agentLaunch.notPinned")}
                                        </span>
                                    </div>
                                ) : null}
                            </div>
                        )}

                    {profileSupportsGuiChat ? (
                        <div className="shrink-0 px-1 pb-1">
                            <div className="px-2 pt-2 pb-1 text-xxs text-muted">
                                {t("workspace:agentLaunch.launchMode")}
                            </div>
                            <div className="mx-2 mb-1 inline-flex rounded-lg border border-border bg-surface p-0.5">
                                <button
                                    type="button"
                                    onClick={() => selectLaunchMode("tui")}
                                    className={clsx(
                                        "h-[24px] cursor-pointer rounded-md px-3 text-xs font-medium transition-colors",
                                        launchMode === "tui"
                                            ? "bg-accent/15 text-accent shadow-sm"
                                            : "text-secondary hover:text-foreground"
                                    )}
                                >
                                    {t("workspace:agentLaunch.launchModeTui")}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => selectLaunchMode("gui")}
                                    className={clsx(
                                        "h-[24px] cursor-pointer rounded-md px-3 text-xs font-medium transition-colors",
                                        launchMode === "gui"
                                            ? "bg-accent/15 text-accent shadow-sm"
                                            : "text-secondary hover:text-foreground"
                                    )}
                                >
                                    {t("workspace:agentLaunch.launchModeGui")}
                                </button>
                            </div>
                        </div>
                    ) : null}

                    {/* path list */}
                    <div className="px-1 pb-1 flex flex-col min-h-0">
                        <div className="shrink-0 px-2 pt-2 pb-1 text-xxs text-muted">
                            {t("workspace:agentLaunch.selectPath")}
                        </div>
                        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain max-h-[min(320px,40vh)]">
                            {targets.length === 0 ? (
                                <div className="px-3 py-4 text-xs text-muted text-center">
                                    {t("workspace:agentLaunch.noPaths")}
                                </div>
                            ) : (
                                targets.map((target, idx) => {
                                    const isSelected = idx === clampedSelectedIdx;
                                    const isDefault = getLaunchTargetDefaultKey(target) === defaultTargetKey;
                                    const canSetDefault = canSetLaunchTargetDefault(target);
                                    return (
                                        <div
                                            key={target.blockId}
                                            role="button"
                                            tabIndex={0}
                                            className={clsx(
                                                "group w-full text-left transition-colors cursor-pointer py-2 pl-3 pr-2 rounded-md mb-[1px]",
                                                isSelected ? "bg-accent/12 relative" : "hover:bg-hoverbg"
                                            )}
                                            onClick={() => setSelectedIdx(idx)}
                                            onFocus={() => setSelectedIdx(idx)}
                                            onKeyDown={(event) => {
                                                if (event.currentTarget !== event.target) return;
                                                if (event.key === "Enter" || event.key === " ") {
                                                    event.preventDefault();
                                                    setSelectedIdx(idx);
                                                }
                                            }}
                                        >
                                            {isSelected && (
                                                <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-accent rounded-full" />
                                            )}
                                            <div className="flex items-center gap-2.5">
                                                <div className="w-4 shrink-0 text-center text-muted">
                                                    {target.source === "home" ? (
                                                        <i className="fa-sharp fa-regular fa-house text-[11px]" />
                                                    ) : target.source === "terminal" || target.source === "agent" ? (
                                                        <i className="fa-sharp fa-regular fa-terminal text-[11px]" />
                                                    ) : (
                                                        <i className="fa-sharp fa-regular fa-folder text-[11px]" />
                                                    )}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <Tooltip
                                                        content={target.detail || target.label}
                                                        placement="top"
                                                        disable={isBlank(target.detail) && isBlank(target.label)}
                                                        divClassName="min-w-0"
                                                    >
                                                        <MiddleEllipsis
                                                            text={target.detail || target.label}
                                                            className="text-xs text-foreground"
                                                        />
                                                    </Tooltip>
                                                    {!target.isLocal ? (
                                                        <div className="mt-0.5 text-xxs text-secondary/70 whitespace-nowrap">
                                                            {target.label}
                                                        </div>
                                                    ) : null}
                                                </div>
                                                {canSetDefault ? (
                                                    <DefaultCheckButton
                                                        checked={isDefault}
                                                        ariaLabel={t("workspace:agentLaunch.setDefaultLaunchTarget")}
                                                        title={t("workspace:agentLaunch.setDefaultLaunchTarget")}
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            onSetDefaultTarget(target);
                                                        }}
                                                    />
                                                ) : null}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>

                    {selectedTarget != null ? (
                        <div className="shrink-0 border-t border-border/60 px-3 py-2 flex items-center justify-end gap-3">
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 text-xs font-medium h-[24px] px-2 rounded-md bg-transparent text-muted hover:bg-surface-soft hover:text-foreground active:scale-[0.97] transition-all cursor-pointer border-none p-0"
                                title={t("workspace:agentLaunch.envTitle")}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setLaunchEnvLocked(true);
                                    modalsModel.pushModal("EnvModalView", {
                                        blockId: "",
                                        connection: "",
                                        initialCustomEnv: launchEnv,
                                        onSaveCustomEnv: onLaunchEnvChange,
                                        existingBlockId: selectedTarget.blockId.startsWith("launch-target:")
                                            ? undefined
                                            : selectedTarget.blockId,
                                        existingConnection: selectedTarget.connection ?? "",
                                    });
                                }}
                            >
                                <i className="fa fa-solid fa-gears text-[10px]" />
                                {launchEnvCount > 0 ? (
                                    <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent/15 px-1 text-[9px] font-semibold leading-none text-accent">
                                        {launchEnvCount}
                                    </span>
                                ) : null}
                            </button>
                            <MiddleEllipsis
                                variant="tail"
                                text={selectedTarget.detail || selectedTarget.label}
                                className="text-xxs text-muted mr-auto max-w-[160px]"
                            />
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 text-xs font-medium h-[24px] px-2 rounded-md bg-transparent text-accent hover:bg-accent/12 hover:text-accenthover active:scale-[0.97] transition-all cursor-pointer border-none p-0 whitespace-nowrap"
                                onClick={() => {
                                    if (isBlank(effectiveSelectedProfile)) {
                                        showNoDetectedAgentError();
                                        return;
                                    }
                                    const isGuiLaunch = isGuiLaunchSelected;
                                    const blockDef = isGuiLaunch
                                        ? withLaunchEnv(
                                              createGuiChatBlockDef(selectedTarget, normalizedSelectedProfile),
                                              launchEnv
                                          )
                                        : withLaunchEnv(
                                              createAgentBlockDefForTarget(
                                                  settings,
                                                  selectedTarget,
                                                  effectiveSelectedProfile,
                                                  effectiveVendorOptions,
                                                  effectiveSelectedVendorId,
                                                  VendorModelPinningEnabled ? effectiveVendorModel : undefined
                                              ),
                                              launchEnv
                                          );
                                    fireAndForget(async () => {
                                        try {
                                            const resolvedBlockDef = isGuiLaunch
                                                ? blockDef
                                                : await prepareAgentBlockDef(blockDef);
                                            await createToCurrentTab(resolvedBlockDef, Boolean(magnified));
                                            onClose();
                                        } catch (error) {
                                            showLaunchError(t("workspace:errors.labelAgent"), error);
                                        }
                                    });
                                }}
                            >
                                <i className="fa-sharp fa-regular fa-plus text-[9px]" />
                                {currentTabLabel ?? t("workspace:agentLaunch.currentTab")}
                            </button>
                            <span className="w-[2px] h-[2px] rounded-full bg-border shrink-0" />
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 text-xs font-medium h-[24px] px-2 rounded-md bg-transparent text-secondary hover:bg-surface-soft hover:text-foreground active:scale-[0.97] transition-all cursor-pointer border-none p-0 whitespace-nowrap"
                                onClick={() => {
                                    if (isBlank(effectiveSelectedProfile)) {
                                        showNoDetectedAgentError();
                                        return;
                                    }
                                    const isGuiLaunchNewTab = isGuiLaunchSelected;
                                    const blockDef = isGuiLaunchNewTab
                                        ? withLaunchEnv(
                                              createGuiChatBlockDef(selectedTarget, normalizedSelectedProfile),
                                              launchEnv
                                          )
                                        : withLaunchEnv(
                                              createAgentBlockDefForTarget(
                                                  settings,
                                                  selectedTarget,
                                                  effectiveSelectedProfile,
                                                  effectiveVendorOptions,
                                                  effectiveSelectedVendorId,
                                                  VendorModelPinningEnabled ? effectiveVendorModel : undefined
                                              ),
                                              launchEnv
                                          );
                                    fireAndForget(async () => {
                                        try {
                                            const resolvedBlockDef = isGuiLaunchNewTab
                                                ? blockDef
                                                : await prepareAgentBlockDef(blockDef);
                                            await onCreateToNewTab(resolvedBlockDef, Boolean(magnified));
                                            onClose();
                                        } catch (error) {
                                            showLaunchError(t("workspace:errors.labelAgent"), error);
                                        }
                                    });
                                }}
                            >
                                <i className="fa-sharp fa-regular fa-arrow-right text-[9px]" />
                                {t("workspace:agentLaunch.newAction")}
                            </button>
                            <span className="w-[2px] h-[2px] rounded-full bg-border shrink-0" />
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 text-xs font-medium h-[24px] px-2 rounded-md bg-transparent text-secondary hover:bg-surface-soft hover:text-foreground active:scale-[0.97] transition-all cursor-pointer disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent disabled:active:scale-100 border-none p-0 whitespace-nowrap"
                                disabled={!canCreateToExistingTab}
                                onClick={() => {
                                    if (isBlank(effectiveSelectedProfile)) {
                                        showNoDetectedAgentError();
                                        return;
                                    }
                                    const isGuiLaunchExistingTab = isGuiLaunchSelected;
                                    const blockDef = isGuiLaunchExistingTab
                                        ? withLaunchEnv(
                                              createGuiChatBlockDef(selectedTarget, normalizedSelectedProfile),
                                              launchEnv
                                          )
                                        : withLaunchEnv(
                                              createAgentBlockDefForTarget(
                                                  settings,
                                                  selectedTarget,
                                                  effectiveSelectedProfile,
                                                  effectiveVendorOptions,
                                                  effectiveSelectedVendorId,
                                                  VendorModelPinningEnabled ? effectiveVendorModel : undefined
                                              ),
                                              launchEnv
                                          );
                                    fireAndForget(async () => {
                                        try {
                                            const resolvedBlockDef = isGuiLaunchExistingTab
                                                ? blockDef
                                                : await prepareAgentBlockDef(blockDef);
                                            onCreateToExistingTab({
                                                title: t("workspace:agentLaunch.createTitle"),
                                                subtitle: selectedTarget.detail || selectedTarget.label,
                                                blockDef: resolvedBlockDef,
                                                magnified: Boolean(magnified),
                                            });
                                            onClose();
                                        } catch (error) {
                                            showLaunchError(t("workspace:errors.labelAgent"), error);
                                        }
                                    });
                                }}
                            >
                                {t("workspace:agentLaunch.existingAction")}
                            </button>
                        </div>
                    ) : null}
                </div>
            </FloatingPortal>
        );
    }
);

const TerminalTargetFloatingWindow = memo(
    ({
        isOpen,
        onClose,
        referenceElement,
        targets,
        magnified,
        baseBlockDef,
        defaultTargetKey,
        canCreateToExistingTab,
        createToCurrentTab,
        onCreateToNewTab,
        onCreateToExistingTab,
        onSetDefaultTarget,
        launchEnv,
        onLaunchEnvChange,
        currentTabLabel,
        centered,
    }: TerminalTargetFloatingWindowProps) => {
        const { refs, floatingStyles, context } = useFloating({
            open: isOpen,
            onOpenChange: onClose,
            // 居中模式同 AgentTargetFloatingWindow。
            placement: centered ? "right-start" : "left-start",
            middleware: [
                offset(centered ? 0 : 8),
                ...(centered ? [] : [flip(), shift({ padding: 12, limiter: limitShift() })]),
                size({
                    padding: 12,
                    // ponytail: 120px floor keeps the panel scrollable in pathological viewports;
                    // it must stay well below real content height so the clamp actually wins.
                    // 浮窗不再承担滚动：内层路径列表自己滚（overscroll-contain），
                    // 标题 / footer 固定不动。640px 是内容自然高度的硬上限。
                    // overflowY 仍留 auto 作退化兜底：根节点是 flex 列 + 列表 flex-1/min-h-0，
                    // 正常情况下溢出量被列表吸收（根不滚）；只有视口矮到 chrome 段都放不下时，
                    // 根才会真的溢出并可滚，保证 footer 按钮仍可达。
                    apply({ availableHeight, elements }) {
                        elements.floating.style.maxHeight = `${Math.max(Math.min(availableHeight, 640), 120)}px`;
                        elements.floating.style.overflowY = "auto";
                    },
                }),
            ],
            whileElementsMounted: autoUpdate,
            elements: {
                reference: referenceElement as Element,
            },
        });
        const { t } = useTranslation("workspace");
        const dismiss = useDismiss(context);
        const { getFloatingProps } = useInteractions([dismiss]);

        const [selectedIdx, setSelectedIdx] = useState(0);
        // 本次启动自定义变量：状态由 Widgets 父组件持有（会话级保留，浮窗关闭/重开不丢失）
        const launchEnvCount = Object.keys(launchEnv).length;
        // 点过 [Env] 后本次浮窗打开期间禁用 hover-close：避免用户设置完 env、还没选 Tab 时浮窗被误关
        const [launchEnvLocked, setLaunchEnvLocked] = useState(false);

        const { onPointerEnter, onPointerLeave } = useOutsideHoverClose(isOpen, onClose);

        // 每次打开把选中刷新到最新默认 path；找不到默认 index 则保留上次手选，不强行重置到 0。
        useEffect(() => {
            if (!isOpen) {
                return;
            }
            if (defaultTargetKey) {
                const idx = targets.findIndex((t) => getLaunchTargetDefaultKey(t) === defaultTargetKey);
                if (idx >= 0) {
                    setSelectedIdx(idx);
                }
            }
        }, [isOpen, defaultTargetKey, targets]);

        const clampedSelectedIdx = Math.min(selectedIdx, targets.length - 1);
        const selectedTarget = clampedSelectedIdx >= 0 ? targets[clampedSelectedIdx] : null;

        if (!isOpen) {
            return null;
        }

        return (
            <FloatingPortal>
                <div
                    ref={refs.setFloating}
                    style={
                        centered
                            ? {
                                  ...floatingStyles,
                                  transform: `${floatingStyles.transform ?? ""} translate(-50%, -50%)`.trim(),
                              }
                            : floatingStyles
                    }
                    {...getFloatingProps()}
                    onPointerEnter={onPointerEnter}
                    onPointerLeave={launchEnvLocked ? undefined : onPointerLeave}
                    className="bg-modalbg/80 backdrop-blur-2xl border border-border/70 rounded-xl shadow-2xl z-50 min-w-[400px] max-w-[520px] flex flex-col overflow-hidden"
                >
                    {/* header */}
                    <div className="shrink-0 px-3 py-2 text-sm font-medium text-foreground border-b border-border/60">
                        {t("workspace:agentLaunch.newTerminal")}
                    </div>

                    {/* path list */}
                    <div className="px-1 pb-1 flex flex-col min-h-0">
                        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain max-h-[min(320px,40vh)]">
                            {targets.length === 0 ? (
                                <div className="px-3 py-4 text-xs text-muted text-center">
                                    {t("workspace:agentLaunch.noPaths")}
                                </div>
                            ) : (
                                targets.map((target, idx) => {
                                    const isSelected = idx === clampedSelectedIdx;
                                    const isDefault = getLaunchTargetDefaultKey(target) === defaultTargetKey;
                                    const canSetDefault = canSetLaunchTargetDefault(target);
                                    return (
                                        <div
                                            key={target.blockId}
                                            role="button"
                                            tabIndex={0}
                                            className={clsx(
                                                "group w-full text-left transition-colors cursor-pointer py-2 pl-3 pr-2 rounded-md mb-[1px]",
                                                isSelected ? "bg-accent/12 relative" : "hover:bg-hoverbg"
                                            )}
                                            onClick={() => setSelectedIdx(idx)}
                                            onFocus={() => setSelectedIdx(idx)}
                                            onKeyDown={(event) => {
                                                if (event.currentTarget !== event.target) return;
                                                if (event.key === "Enter" || event.key === " ") {
                                                    event.preventDefault();
                                                    setSelectedIdx(idx);
                                                }
                                            }}
                                        >
                                            {isSelected && (
                                                <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-accent rounded-full" />
                                            )}
                                            <div className="flex items-center gap-2.5">
                                                <div className="w-4 shrink-0 text-center text-muted">
                                                    {target.source === "home" ? (
                                                        <i className="fa-sharp fa-regular fa-house text-[11px]" />
                                                    ) : target.source === "terminal" || target.source === "agent" ? (
                                                        <i className="fa-sharp fa-regular fa-terminal text-[11px]" />
                                                    ) : (
                                                        <i className="fa-sharp fa-regular fa-folder text-[11px]" />
                                                    )}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <Tooltip
                                                        content={target.detail || target.label}
                                                        placement="top"
                                                        disable={isBlank(target.detail) && isBlank(target.label)}
                                                        divClassName="min-w-0"
                                                    >
                                                        <MiddleEllipsis
                                                            text={target.detail || target.label}
                                                            className="text-xs text-foreground"
                                                        />
                                                    </Tooltip>
                                                    {!target.isLocal ? (
                                                        <div className="mt-0.5 text-xxs text-secondary/70 whitespace-nowrap">
                                                            {target.label}
                                                        </div>
                                                    ) : null}
                                                </div>
                                                {canSetDefault ? (
                                                    <DefaultCheckButton
                                                        checked={isDefault}
                                                        ariaLabel={t("workspace:agentLaunch.setDefaultLaunchTarget")}
                                                        title={t("workspace:agentLaunch.setDefaultLaunchTarget")}
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            onSetDefaultTarget(target);
                                                        }}
                                                    />
                                                ) : null}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>

                    {selectedTarget != null ? (
                        <div className="shrink-0 border-t border-border/60 px-3 py-2 flex items-center justify-end gap-3">
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 text-xs font-medium h-[24px] px-2 rounded-md bg-transparent text-muted hover:bg-surface-soft hover:text-foreground active:scale-[0.97] transition-all cursor-pointer border-none p-0"
                                title={t("workspace:agentLaunch.envTitle")}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setLaunchEnvLocked(true);
                                    modalsModel.pushModal("EnvModalView", {
                                        blockId: "",
                                        connection: "",
                                        initialCustomEnv: launchEnv,
                                        onSaveCustomEnv: onLaunchEnvChange,
                                        existingBlockId: selectedTarget.blockId.startsWith("launch-target:")
                                            ? undefined
                                            : selectedTarget.blockId,
                                        existingConnection: selectedTarget.connection ?? "",
                                    });
                                }}
                            >
                                <i className="fa fa-solid fa-gears text-[10px]" />
                                {launchEnvCount > 0 ? (
                                    <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent/15 px-1 text-[9px] font-semibold leading-none text-accent">
                                        {launchEnvCount}
                                    </span>
                                ) : null}
                            </button>
                            <MiddleEllipsis
                                variant="tail"
                                text={selectedTarget.detail || selectedTarget.label}
                                className="text-xxs text-muted mr-auto max-w-[160px]"
                            />
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 text-xs font-medium h-[24px] px-2 rounded-md bg-transparent text-accent hover:bg-accent/12 hover:text-accenthover active:scale-[0.97] transition-all cursor-pointer border-none p-0 whitespace-nowrap"
                                onClick={() => {
                                    const blockDef = withLaunchEnv(
                                        createTerminalBlockDefForTarget(selectedTarget, baseBlockDef),
                                        launchEnv
                                    );
                                    fireAndForget(async () => {
                                        try {
                                            await createToCurrentTab(blockDef, Boolean(magnified));
                                            onClose();
                                        } catch (error) {
                                            showLaunchError(t("workspace:errors.labelTerminal"), error);
                                        }
                                    });
                                }}
                            >
                                <i className="fa-sharp fa-regular fa-plus text-[9px]" />
                                {currentTabLabel ?? t("workspace:agentLaunch.currentTab")}
                            </button>
                            <span className="w-[2px] h-[2px] rounded-full bg-border shrink-0" />
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 text-xs font-medium h-[24px] px-2 rounded-md bg-transparent text-secondary hover:bg-surface-soft hover:text-foreground active:scale-[0.97] transition-all cursor-pointer border-none p-0 whitespace-nowrap"
                                onClick={() => {
                                    const blockDef = withLaunchEnv(
                                        createTerminalBlockDefForTarget(selectedTarget, baseBlockDef),
                                        launchEnv
                                    );
                                    fireAndForget(async () => {
                                        try {
                                            await onCreateToNewTab(blockDef, Boolean(magnified));
                                            onClose();
                                        } catch (error) {
                                            showLaunchError(t("workspace:errors.labelTerminal"), error);
                                        }
                                    });
                                }}
                            >
                                <i className="fa-sharp fa-regular fa-arrow-right text-[9px]" />
                                {t("workspace:agentLaunch.newAction")}
                            </button>
                            <span className="w-[2px] h-[2px] rounded-full bg-border shrink-0" />
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 text-xs font-medium h-[24px] px-2 rounded-md bg-transparent text-secondary hover:bg-surface-soft hover:text-foreground active:scale-[0.97] transition-all cursor-pointer disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent disabled:active:scale-100 border-none p-0 whitespace-nowrap"
                                disabled={!canCreateToExistingTab}
                                onClick={() => {
                                    const blockDef = withLaunchEnv(
                                        createTerminalBlockDefForTarget(selectedTarget, baseBlockDef),
                                        launchEnv
                                    );
                                    onCreateToExistingTab({
                                        title: t("workspace:agentLaunch.createTerminalTitle"),
                                        subtitle: selectedTarget.detail || selectedTarget.label,
                                        blockDef,
                                        magnified: Boolean(magnified),
                                    });
                                    onClose();
                                }}
                            >
                                {t("workspace:agentLaunch.existingAction")}
                            </button>
                        </div>
                    ) : null}
                </div>
            </FloatingPortal>
        );
    }
);

const SettingsFloatingWindow = memo(
    ({ isOpen, onClose, referenceElement, hasConfigErrors }: FloatingWindowPropsType) => {
        const { t } = useTranslation("workspace");
        const env = useWaveEnv<WidgetsEnv>();
        const { refs, floatingStyles, context } = useFloating({
            open: isOpen,
            onOpenChange: onClose,
            placement: "left-start",
            middleware: [offset(8), shift({ padding: 12 })],
            whileElementsMounted: autoUpdate,
            elements: {
                reference: referenceElement,
            },
        });

        const dismiss = useDismiss(context);
        const { getFloatingProps } = useInteractions([dismiss]);

        // Keep `positionReference` synced if WidgetsBar swaps the settings button DOM node
        // across `mode` transitions while the menu is open (otherwise @floating-ui/react
        // stays frozen on the detached 0x0 element and renders the menu off-screen at x=-138px).
        useLayoutEffect(() => {
            if (refs.reference.current !== referenceElement) {
                refs.setPositionReference(referenceElement);
            }
        }, [referenceElement, refs]);

        if (!isOpen) return null;

        const menuItems = [
            {
                icon: "gear",
                labelKey: "workspace:settingsMenu.settings",
                hasError: hasConfigErrors,
                onClick: () => {
                    const blockDef: BlockDef = {
                        meta: {
                            view: "waveconfig",
                        },
                    };
                    env.createBlock(blockDef, false, true);
                    onClose();
                },
            },
            {
                icon: "lightbulb",
                labelKey: "workspace:settingsMenu.tips",
                onClick: () => {
                    const blockDef: BlockDef = {
                        meta: {
                            view: "tips",
                        },
                    };
                    env.createBlock(blockDef, true, true);
                    onClose();
                },
            },
            {
                icon: "lock",
                labelKey: "workspace:settingsMenu.secrets",
                onClick: () => {
                    const blockDef: BlockDef = {
                        meta: {
                            view: "waveconfig",
                            file: "secrets",
                        },
                    };
                    env.createBlock(blockDef, false, true);
                    onClose();
                },
            },
            {
                icon: "book-open",
                labelKey: "workspace:settingsMenu.releaseNotes",
                onClick: () => {
                    modalsModel.pushModal("UpgradeOnboardingPatch", { isReleaseNotes: true });
                    onClose();
                },
            },
            {
                icon: "circle-question",
                labelKey: "workspace:settingsMenu.help",
                onClick: () => {
                    const blockDef: BlockDef = {
                        meta: {
                            view: "help",
                        },
                    };
                    env.createBlock(blockDef);
                    onClose();
                },
            },
        ] as const;

        return (
            <FloatingPortal>
                <div
                    ref={refs.setFloating}
                    style={floatingStyles}
                    {...getFloatingProps()}
                    className="bg-modalbg border border-border rounded-lg shadow-xl p-2 z-50"
                >
                    {menuItems.map((item, idx) => (
                        <div
                            key={idx}
                            className="flex items-center gap-3 px-3 py-2 rounded hover:bg-hoverbg cursor-pointer transition-colors text-secondary"
                            onClick={item.onClick}
                        >
                            <div className="text-lg w-5 flex justify-center">
                                <i className={makeIconClass(item.icon, false)}></i>
                            </div>
                            <div className="text-sm whitespace-nowrap">{t(item.labelKey)}</div>
                            {"hasError" in item && item.hasError && (
                                <i className="fa fa-solid fa-circle-exclamation text-error text-[14px] ml-auto"></i>
                            )}
                        </div>
                    ))}
                </div>
            </FloatingPortal>
        );
    }
);

SettingsFloatingWindow.displayName = "SettingsFloatingWindow";

const Widgets = memo(() => {
    const { t } = useTranslation("workspace");
    const env = useWaveEnv<WidgetsEnv>();
    const fullConfig = useAtomValue(env.atoms.fullConfigAtom);
    const settings = fullConfig?.settings;
    const hasConfigErrors = useAtomValue(env.atoms.hasConfigErrors);
    const workspaceId = useAtomValue(env.atoms.workspaceId);
    const workspace = useAtomValue(env.atoms.workspace);
    const currentTabId = useAtomValue(env.atoms.staticTabId);
    const currentTab = useAtomValue(env.wos.getWaveObjectAtom<Tab>(WOS.makeORef("tab", currentTabId)));
    // Only resolved once at mount: the dev-runtime snapshot doesn't change for the lifetime of
    // the renderer process, so a useState initializer (gated by isDev) is sufficient.
    const [devRuntimeInfo] = useState<DevRuntimeInfo | null>(() =>
        env.isDev() ? env.electron.getDevRuntimeInfo() : null
    );
    const [mode, setMode] = useState<"normal" | "compact" | "supercompact">("normal");
    // 固定态：为 true 时按钮条常驻（占用 w-12 布局、把内容挤左），不受 hover/离开影响。
    const [pinned, setPinned] = useState<boolean>(() => loadWidgetsBarPinned());
    // ── listen for expand/collapse events from tabbar ──
    useEffect(() => {
        const onExpand = () => {
            setPinned(true);
            saveWidgetsBarPinned(true);
        };
        const onCollapse = () => {
            setPinned(false);
            saveWidgetsBarPinned(false);
        };
        window.addEventListener("widget-bar:expand", onExpand);
        window.addEventListener("widget-bar:collapse", onCollapse);
        return () => {
            window.removeEventListener("widget-bar:expand", onExpand);
            window.removeEventListener("widget-bar:collapse", onCollapse);
        };
    }, []);
    const containerRef = useRef<HTMLDivElement>(null);
    // 本次启动自定义变量（agent / terminal 各一份，浮窗关闭不清空——避免误关丢失）
    const [agentLaunchEnv, setAgentLaunchEnv] = useState<Record<string, string>>({});
    const [terminalLaunchEnv, setTerminalLaunchEnv] = useState<Record<string, string>>({});
    const measurementRef = useRef<HTMLDivElement>(null);

    const featureWaveAppBuilder = settings?.["feature:waveappbuilder"] ?? false;
    const widgetsMap = fullConfig?.widgets ?? {};
    const filteredWidgets = Object.fromEntries(
        Object.entries(widgetsMap).filter(([_key, widget]) => shouldIncludeWidgetForWorkspace(widget, workspaceId))
    );
    const widgets = sortByDisplayOrder(filteredWidgets);

    const [isAppsOpen, setIsAppsOpen] = useState(false);
    const [appsButtonEl, setAppsButtonEl] = useState<HTMLDivElement | null>(null);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [settingsButtonEl, setSettingsButtonEl] = useState<HTMLDivElement | null>(null);
    const [isAgentTargetOpen, setIsAgentTargetOpen] = useState(false);
    const [agentTargets, setAgentTargets] = useState<AgentLaunchTarget[]>([]);
    const [agentWidgetMagnified, setAgentWidgetMagnified] = useState<boolean>(false);
    const [agentReferenceElement, setAgentReferenceElement] = useState<LaunchPopupAnchor | null>(null);
    const [isTerminalTargetOpen, setIsTerminalTargetOpen] = useState(false);
    // 非 null 时，浮窗的入 tab 创建（createToCurrentTab 漏斗）改道进该 inline-tab 组 ——
    // 由 Blocks 组「＋」菜单经 launch-popup-bus 发起打开时设置，浮窗关闭时清空。
    const [terminalTargets, setTerminalTargets] = useState<AgentLaunchTarget[]>([]);
    const [terminalWidgetMagnified, setTerminalWidgetMagnified] = useState<boolean>(false);
    const [terminalReferenceElement, setTerminalReferenceElement] = useState<LaunchPopupAnchor | null>(null);
    const [terminalBaseBlockDef, setTerminalBaseBlockDef] = useState<BlockDef | undefined>(undefined);
    const [groupSinkNodeId, setGroupSinkNodeId] = useState<string | null>(null);
    const agentHoverTimerRef = useRef<number | null>(null);
    const terminalHoverTimerRef = useRef<number | null>(null);
    const [isFilesWindowOpen, setIsFilesWindowOpen] = useState(false);
    // 锚点：右侧 WidgetsBar 的 Files 按钮（HTMLElement）或组「＋」菜单的冻结锚点快照（VirtualElement）。
    const [filesReferenceElement, setFilesReferenceElement] = useState<LaunchPopupAnchor | null>(null);
    // 组场景的 connection 兜底：所选路径行自带 connection 时以行为准，只有 Home 这类
    // 无自带 connection 的行才用它（右侧 WidgetsBar 入口恒为 null）。
    const [filesFallbackConnection, setFilesFallbackConnection] = useState<string | null>(null);
    const filesUsageEntries = useAtomValue(pathUsageAtom);
    const filesPinnedDirs = useMemo(() => {
        const saved = settings?.["preview:pinned-directories"];
        return Array.isArray(saved) ? saved : [];
    }, [settings]);
    const filesHoverTimerRef = useRef<number | null>(null);
    // Hero stage-entry window (A3)：同 Agent/Files 一样 hover 定时打开，互斥其它浮窗。
    const [isHeroLaunchOpen, setIsHeroLaunchOpen] = useState(false);
    const [heroReferenceElement, setHeroReferenceElement] = useState<HTMLElement | null>(null);
    const heroHoverTimerRef = useRef<number | null>(null);
    // ponytail: bus 发起的（Blocks 组「＋」菜单 / Quick Launch）二级浮窗，需要把 open 状态回传给发起方，
    // 且其居中意图（centered）要透传给浮窗本身。两个 ref 在 subscribeLaunchPopup 命中时写入，
    // 浮窗关闭时回传 false 并复位。仅 bus 来源置位，右侧 WidgetsBar 自身 hover 不会误触回调。
    const launchPopupOnOpenChangeRef = useRef<((open: boolean) => void) | null>(null);
    const launchPopupCenteredRef = useRef<boolean>(false);
    const launchPopupBusOpenedRef = useRef<boolean>(false);
    const [agentCommandPaths, setAgentCommandPaths] = useState<Record<string, string | null>>({});
    const [createToExistingTabRequest, setCreateToExistingTabRequest] = useState<CreateToExistingTabRequest | null>(
        null
    );
    // cc-switch vendors (Claude Code providers). Loaded lazily when the New Agent floating window opens,
    // so the user doesn't pay for an SQLite read until they actually need to pick a vendor.
    const [ccSwitchVendors, setCcSwitchVendors] = useState<CcSwitchVendor[]>([]);
    const [ccSwitchDetected, setCcSwitchDetected] = useState<boolean>(false);
    const [ccSwitchSelectedVendorId, setCcSwitchSelectedVendorId] = useState<string | undefined>(undefined);
    // Codex mirror of the three claude pieces above. Independent state because the two app_types have
    // disjoint vendor id spaces in cc-switch — a user can simultaneously have picked "kimi" for claude
    // and "tabcode" for codex without the selections bleeding across profile switches.
    const [ccCodexVendors, setCcCodexVendors] = useState<CcSwitchVendor[]>([]);
    const [ccCodexDetected, setCcCodexDetected] = useState<boolean>(false);
    const [ccCodexSelectedVendorId, setCcCodexSelectedVendorId] = useState<string | undefined>(undefined);
    // opencode + pi vendor state — mirrors the claude/codex pattern. Pi is dormant until cc-switch
    // upstream adds "pi" to VisibleApps (see memory 'opencode-pi-ccswitch-no-pi-gap'), but the state
    // is wired so a row present in ~/.cc-switch/cc-switch.db renders correctly.
    const [ccOpencodeVendors, setCcOpencodeVendors] = useState<CcSwitchVendor[]>([]);
    const [ccOpencodeDetected, setCcOpencodeDetected] = useState<boolean>(false);
    const [ccOpencodeSelectedVendorId, setCcOpencodeSelectedVendorId] = useState<string | undefined>(undefined);
    const [ccPiVendors, setCcPiVendors] = useState<CcSwitchVendor[]>([]);
    const [ccPiDetected, setCcPiDetected] = useState<boolean>(false);
    const [ccPiSelectedVendorId, setCcPiSelectedVendorId] = useState<string | undefined>(undefined);

    const rawAgentProfileOptions = useMemo(
        () => getAgentProfileOptions(settings, agentCommandPaths),
        [settings, agentCommandPaths]
    );
    const configuredAgentDefaultProfileName = isBlank(settings?.["agent:defaultprofile"])
        ? undefined
        : settings!["agent:defaultprofile"]!.trim().toLowerCase();
    const agentDefaultProfileName = useMemo(() => {
        if (
            configuredAgentDefaultProfileName != null &&
            rawAgentProfileOptions.some((profile) => profile.name === configuredAgentDefaultProfileName)
        ) {
            return configuredAgentDefaultProfileName;
        }
        return rawAgentProfileOptions[0]?.name;
    }, [configuredAgentDefaultProfileName, rawAgentProfileOptions]);
    // 默认 agent 上浮到第一，传给弹窗的是重排后的顺序
    const agentProfileOptions = useMemo(
        () => moveDefaultProfileFirst(rawAgentProfileOptions, agentDefaultProfileName),
        [rawAgentProfileOptions, agentDefaultProfileName]
    );
    const agentDefaultTargetKey = currentTab?.meta?.[AgentDefaultLaunchTargetMetaKey];
    const terminalDefaultTargetKey = currentTab?.meta?.[TerminalDefaultLaunchTargetMetaKey];
    const canCreateToExistingTab = (workspace?.tabids ?? []).some((tabId) => tabId !== currentTabId);
    const sourceTabName = currentTab?.name || "Tab";

    useEffect(() => {
        const detectionCommands = getAgentProfileDetectionCommands(settings);
        const entries = Object.entries(detectionCommands);
        let cancelled = false;
        if (entries.length === 0) {
            setAgentCommandPaths({});
            return () => {
                cancelled = true;
            };
        }

        fireAndForget(async () => {
            const detectedEntries = await Promise.all(
                entries.map(async ([profileName, command]) => {
                    try {
                        const path = await env.services.client.FindCommand(command);
                        return [profileName, isBlank(path) ? null : path] as const;
                    } catch (error) {
                        console.warn(`Failed to detect agent command ${command}:`, error);
                        return [profileName, null] as const;
                    }
                })
            );
            if (!cancelled) {
                setAgentCommandPaths(Object.fromEntries(detectedEntries));
            }
        });

        return () => {
            cancelled = true;
        };
    }, [env.services.client, settings]);

    // Load cc-switch vendors when the New Agent floating window opens (lazy + module-cached in ccswitch-vendors.ts).
    // Soft-degrades — if cc-switch isn't installed, we just get an empty vendor list + detected=false and the UI
    // hides the vendor row entirely (graceful, never blocks agent launch). Both app_types are loaded eagerly so
    // a profile switch inside the window doesn't pay a fresh SQLite read on chip-row reveal.
    const refreshCcSwitchVendors = useCallback((appType: CcSwitchAppType, force: boolean) => {
        fireAndForget(async () => {
            const list = await loadCcSwitchVendors(appType, force);
            switch (appType) {
                case "codex":
                    setCcCodexVendors(list.vendors ?? []);
                    setCcCodexDetected(Boolean(list.detected));
                    break;
                case "opencode":
                    setCcOpencodeVendors(list.vendors ?? []);
                    setCcOpencodeDetected(Boolean(list.detected));
                    break;
                case "pi":
                    setCcPiVendors(list.vendors ?? []);
                    setCcPiDetected(Boolean(list.detected));
                    break;
                default:
                    setCcSwitchVendors(list.vendors ?? []);
                    setCcSwitchDetected(Boolean(list.detected));
                    break;
            }
        });
    }, []);

    useEffect(() => {
        if (!isAgentTargetOpen) {
            return;
        }
        refreshCcSwitchVendors("claude", false);
        refreshCcSwitchVendors("codex", false);
        refreshCcSwitchVendors("opencode", false);
        refreshCcSwitchVendors("pi", false);
    }, [isAgentTargetOpen, refreshCcSwitchVendors]);

    // notifyBus：是否回传 bus 发起方「二级已关闭」。
    // 默认 true = 真正的关闭（用户关掉浮窗 / Esc / 点外面）→ 一级菜单该收起。
    // false = 「只是因为要打开另一个二级浮窗而顺手关掉这个」→ 不能回传 false，
    // 否则一级菜单会误以为二级已关（提前收起 + Esc 一次关两层）。
    const closeAgentTargetSelector = useCallback((notifyBus = true) => {
        setIsAgentTargetOpen(false);
        setAgentReferenceElement(null);
        setAgentTargets([]);
        // Reset the per-launch vendor pick when the floating window closes: next open defaults to
        // cc-switch's "is_current" vendor (highlighted chip), not whatever the user picked last time.
        // Reset both app_types — neither selection leaks to the next open.
        setCcSwitchSelectedVendorId(undefined);
        setCcCodexSelectedVendorId(undefined);
        setCcOpencodeSelectedVendorId(undefined);
        setCcPiSelectedVendorId(undefined);
        // 回传 bus 发起方：二级已关闭（用于其一级菜单收起协调）。仅 bus 来源置位才会触发。
        if (notifyBus && launchPopupBusOpenedRef.current) {
            launchPopupOnOpenChangeRef.current?.(false);
            launchPopupBusOpenedRef.current = false;
            launchPopupOnOpenChangeRef.current = null;
        }
        setGroupSinkNodeId(null);
    }, []);

    const closeTerminalTargetSelector = useCallback((notifyBus = true) => {
        setIsTerminalTargetOpen(false);
        setTerminalReferenceElement(null);
        setTerminalTargets([]);
        setTerminalBaseBlockDef(undefined);
        if (notifyBus && launchPopupBusOpenedRef.current) {
            launchPopupOnOpenChangeRef.current?.(false);
            launchPopupBusOpenedRef.current = false;
            launchPopupOnOpenChangeRef.current = null;
        }
        setGroupSinkNodeId(null);
    }, []);

    // 路径中枢浮窗（Files）：右侧 WidgetsBar 的悬浮入口与 Blocks 组「＋」菜单共用同一面板。
    // 组入口经 launch-popup-bus 发起，sinkNodeId 非空时创建结果落回发起组（见 createBlockInGroupSink）。
    const openFilesWindowAt = useCallback(
        (referenceElement: LaunchPopupAnchor, sinkNodeId: string | null, fallbackConnection: string | null) => {
            // 先关两个 target selector：它们会把 groupSinkNodeId 置 null，所以必须先关再设。
            // notifyBus=false：这里只是「换一个二级浮窗」，不是二级被用户关掉，
            // 回传 false 会让一级菜单误判二级已关（提前收起 + Esc 一次关两层）。
            closeAgentTargetSelector(false);
            closeTerminalTargetSelector(false);
            setFilesReferenceElement(referenceElement);
            setFilesFallbackConnection(fallbackConnection);
            setGroupSinkNodeId(sinkNodeId);
            setIsFilesWindowOpen(true);
        },
        [closeAgentTargetSelector, closeTerminalTargetSelector]
    );

    // notifyBus 语义同 closeAgentTargetSelector：false = 只是换浮窗，不是二级被用户关掉。
    const closeFilesWindow = useCallback((notifyBus = true) => {
        setIsFilesWindowOpen(false);
        setFilesReferenceElement(null);
        setFilesFallbackConnection(null);
        // 回传 bus 发起方：二级已关闭（用于其一级菜单收起协调）。仅 bus 来源置位才会触发。
        if (notifyBus && launchPopupBusOpenedRef.current) {
            launchPopupOnOpenChangeRef.current?.(false);
            launchPopupBusOpenedRef.current = false;
            launchPopupOnOpenChangeRef.current = null;
        }
        setGroupSinkNodeId(null);
    }, []);

    // Hero stage-entry window (A3)：互斥其它三个浮窗。notifyBus 语义同上三个 close。
    const closeHeroLaunchWindow = useCallback(() => {
        setIsHeroLaunchOpen(false);
        setHeroReferenceElement(null);
        if (heroHoverTimerRef.current != null) {
            window.clearTimeout(heroHoverTimerRef.current);
            heroHoverTimerRef.current = null;
        }
    }, []);

    const openHeroLaunchWindow = useCallback(
        (referenceElement: HTMLElement) => {
            closeAgentTargetSelector(false);
            closeTerminalTargetSelector(false);
            closeFilesWindow(false);
            setHeroReferenceElement(referenceElement);
            setIsHeroLaunchOpen(true);
        },
        [closeAgentTargetSelector, closeTerminalTargetSelector, closeFilesWindow]
    );

    const createBlockInCurrentTab = useCallback(
        (blockDef: BlockDef, magnified: boolean) => env.createBlock(blockDef, magnified),
        [env]
    );

    // 组 sink 模式：创建后追加进发起「＋」菜单的 inline-tab 组并激活。
    // 组已被关（addBlockToInlineTab 失败）则回退为普通入 tab 插入 —— 不丢用户在浮窗里选好的目标/Env。
    const createBlockInGroupSink = useCallback(
        async (blockDef: BlockDef, magnified: boolean): Promise<string> => {
            const sinkNodeId = groupSinkNodeId;
            const layoutModel = getLayoutModelForStaticTab();
            const newBlockId = await env.services.object.CreateBlock(blockDef, DefaultCreateBlockRuntimeOpts);
            if (sinkNodeId != null && layoutModel?.addBlockToInlineTab(sinkNodeId, newBlockId)) {
                return newBlockId;
            }
            if (layoutModel != null) {
                const insertNodeAction: LayoutTreeInsertNodeAction = {
                    type: LayoutTreeActionType.InsertNode,
                    node: newLayoutNode(undefined, undefined, undefined, { blockId: newBlockId }),
                    magnified,
                    focused: true,
                };
                layoutModel.treeReducer(insertNodeAction);
            }
            return newBlockId;
        },
        [env, groupSinkNodeId]
    );

    // 浮窗的入 tab 创建漏斗：无 sink 时行为与原来完全一致（env.createBlock）。
    const createToCurrentTabForWindows = groupSinkNodeId == null ? createBlockInCurrentTab : createBlockInGroupSink;

    const createBlockInNewTab = useCallback(
        async (blockDef: BlockDef, magnified: boolean) => {
            if (isBlank(workspace?.oid)) {
                throw new Error("No workspace available");
            }
            const result = await env.services.object.CreateBlockInNewTab(
                workspace.oid,
                sourceTabName,
                blockDef,
                DefaultCreateBlockRuntimeOpts,
                magnified
            );
            env.electron.setActiveTab(result.tabid);
        },
        [env, workspace?.oid, sourceTabName]
    );

    const createBlockInExistingTab = useCallback(
        async (targetTabId: string, request: CreateToExistingTabRequest) => {
            await env.services.object.CreateBlockInTab(
                targetTabId,
                request.blockDef,
                DefaultCreateBlockRuntimeOpts,
                false,
                request.magnified
            );
            env.electron.setActiveTab(targetTabId);
        },
        [env]
    );

    const openCreateToExistingTabModal = useCallback((request: CreateToExistingTabRequest) => {
        setCreateToExistingTabRequest(request);
    }, []);

    const closeCreateToExistingTabModal = useCallback(() => {
        setCreateToExistingTabRequest(null);
    }, []);

    const prepareAgentBlockDef = useCallback(
        (blockDef: BlockDef) =>
            resolveAgentBlockCommandForLaunch(blockDef, (command, connection, cwd) =>
                env.services.client.FindCommandForConnection(command, connection, cwd)
            ),
        [env.services.client]
    );

    const launchTerminalTarget = useCallback(
        (target: AgentLaunchTarget | null, baseBlockDef: BlockDef | undefined, magnified: boolean) => {
            const blockDef = target == null ? baseBlockDef : createTerminalBlockDefForTarget(target, baseBlockDef);
            if (blockDef == null) {
                console.warn("Terminal widget has no blockdef");
                return;
            }
            fireAndForget(async () => {
                try {
                    await createBlockInCurrentTab(blockDef, magnified);
                } catch (error) {
                    showLaunchError(t("workspace:errors.labelTerminal"), error);
                }
            });
        },
        [createBlockInCurrentTab]
    );

    const launchAgentTarget = useCallback(
        (target: AgentLaunchTarget | null, magnified: boolean, profileName?: string) => {
            const selectedProfileName = profileName ?? agentDefaultProfileName;
            if (selectedProfileName == null) {
                showNoDetectedAgentError();
                return;
            }
            const blockDef =
                target == null
                    ? createAgentBlockDefForProfile(selectedProfileName, settings)
                    : createAgentBlockDefForTarget(settings, target, selectedProfileName);
            fireAndForget(async () => {
                try {
                    const resolvedBlockDef = await prepareAgentBlockDef(blockDef);
                    await createBlockInCurrentTab(resolvedBlockDef, magnified);
                } catch (error) {
                    showLaunchError(t("workspace:errors.labelAgent"), error);
                }
            });
        },
        [agentDefaultProfileName, createBlockInCurrentTab, prepareAgentBlockDef, settings]
    );

    const setDefaultAgentTarget = useCallback(
        (target: AgentLaunchTarget) => {
            if (!canSetLaunchTargetDefault(target)) {
                return;
            }
            const targetKey = getLaunchTargetDefaultKey(target);
            const isCurrentlyDefault = targetKey === agentDefaultTargetKey;
            fireAndForget(async () => {
                try {
                    await env.services.object.UpdateObjectMeta(WOS.makeORef("tab", currentTabId), {
                        [AgentDefaultLaunchTargetMetaKey]: isCurrentlyDefault ? (null as unknown as string) : targetKey,
                    } as MetaType);
                } catch (error) {
                    showSettingsError(t("workspace:errors.labelAgentDefaultTarget"), error);
                }
            });
        },
        [currentTabId, env, agentDefaultTargetKey]
    );

    const setDefaultTerminalTarget = useCallback(
        (target: AgentLaunchTarget) => {
            if (!canSetLaunchTargetDefault(target)) {
                return;
            }
            const targetKey = getLaunchTargetDefaultKey(target);
            const isCurrentlyDefault = targetKey === terminalDefaultTargetKey;
            fireAndForget(async () => {
                try {
                    await env.services.object.UpdateObjectMeta(WOS.makeORef("tab", currentTabId), {
                        [TerminalDefaultLaunchTargetMetaKey]: isCurrentlyDefault
                            ? (null as unknown as string)
                            : targetKey,
                    } as MetaType);
                } catch (error) {
                    showSettingsError(t("workspace:errors.labelTerminalDefaultTarget"), error);
                }
            });
        },
        [currentTabId, env, terminalDefaultTargetKey]
    );

    const setDefaultAgentProfile = useCallback(
        (profileName: string) => {
            fireAndForget(async () => {
                try {
                    await env.rpc.SetConfigCommand(TabRpcClient, {
                        "agent:defaultprofile": profileName,
                    } as SettingsType);
                } catch (error) {
                    showSettingsError(t("workspace:errors.labelAgentDefaultProfile"), error);
                }
            });
        },
        [env]
    );

    // Shared open path: the widget-bar buttons and the Blocks-group "+" menu (via
    // launch-popup-bus) both land here. sinkNodeId != null redirects in-tab creation into that
    // inline-tab group (see createBlockInGroupSink).
    const openAgentTargetsAt = useCallback(
        (referenceElement: LaunchPopupAnchor, magnified: boolean, sinkNodeId: string | null) => {
            // notifyBus=false：只是「换一个二级浮窗」，不是二级被用户关掉（见 closeAgentTargetSelector 注释）。
            closeTerminalTargetSelector(false);
            closeFilesWindow(false);
            const launchTargets = moveDefaultTargetFirst(
                getLaunchCreatableTargets(getCurrentTabAgentLaunchTargets()),
                agentDefaultTargetKey
            );
            setAgentTargets(launchTargets);
            setAgentWidgetMagnified(magnified);
            setAgentReferenceElement(referenceElement);
            setGroupSinkNodeId(sinkNodeId);
            setIsAgentTargetOpen(true);
        },
        [closeFilesWindow, closeTerminalTargetSelector, agentDefaultTargetKey]
    );

    const openAgentTargetPopup = useCallback(
        (widget: WidgetConfigType, referenceElement: HTMLElement) => {
            openAgentTargetsAt(referenceElement, Boolean(widget.magnified), null);
        },
        [openAgentTargetsAt]
    );

    const openTerminalTargetsAt = useCallback(
        (
            referenceElement: LaunchPopupAnchor,
            magnified: boolean,
            baseBlockDef: BlockDef | undefined,
            sinkNodeId: string | null
        ) => {
            // notifyBus=false：只是「换一个二级浮窗」，不是二级被用户关掉（见 closeAgentTargetSelector 注释）。
            closeAgentTargetSelector(false);
            closeFilesWindow(false);
            const launchTargets = moveDefaultTargetFirst(
                getLaunchCreatableTargets(getCurrentTabTerminalLaunchTargets()),
                terminalDefaultTargetKey
            );
            setTerminalTargets(launchTargets);
            setTerminalWidgetMagnified(magnified);
            setTerminalReferenceElement(referenceElement);
            setTerminalBaseBlockDef(baseBlockDef);
            setGroupSinkNodeId(sinkNodeId);
            setIsTerminalTargetOpen(true);
        },
        [closeAgentTargetSelector, closeFilesWindow, terminalDefaultTargetKey]
    );

    const openTerminalTargetPopup = useCallback(
        (widget: WidgetConfigType, referenceElement: HTMLElement) => {
            openTerminalTargetsAt(referenceElement, Boolean(widget.magnified), widget.blockdef, null);
        },
        [openTerminalTargetsAt]
    );

    // Blocks 组「＋」菜单 → 打开同款浮窗，创建漏斗改道进组（sink）。
    // 命中时记录发起方的 onOpenChange / centered 意图，供下方浮窗渲染与关闭回传使用。
    useEffect(() => {
        return subscribeLaunchPopup((req) => {
            launchPopupBusOpenedRef.current = true;
            launchPopupOnOpenChangeRef.current = req.onOpenChange ?? null;
            launchPopupCenteredRef.current = req.centered ?? false;
            if (req.mode === "agent") {
                openAgentTargetsAt(req.anchorEl, false, req.nodeId);
            } else if (req.mode === "terminal") {
                openTerminalTargetsAt(req.anchorEl, false, undefined, req.nodeId);
            } else {
                openFilesWindowAt(req.anchorEl, req.nodeId ?? null, req.fallbackConnection ?? null);
            }
        });
    }, [openAgentTargetsAt, openTerminalTargetsAt, openFilesWindowAt]);

    const handleWidgetSelect = useCallback(
        (widgetId: string, widget: WidgetConfigType, e: React.MouseEvent<HTMLDivElement>) => {
            if (widget.action === NoteWidgetAction) {
                closeAgentTargetSelector();
                closeTerminalTargetSelector();
                const blockDef = makeNoteBlockDef(getNoteDirectory());
                fireAndForget(async () => {
                    await env.createBlock(blockDef, widget.magnified);
                });
                return;
            }
            if (runWidgetAction(widget.action)) {
                closeAgentTargetSelector();
                closeTerminalTargetSelector();
                // 点击 hero 开的是与 hover 并列的另一条入口：命名册弹窗时把还挂着的
                // 登场浮窗收起来，避免浮窗压在弹窗上。
                if (widgetId === HeroWidgetId) {
                    closeHeroLaunchWindow();
                }
                return;
            }

            const shouldCreateDefault = isAgentTargetOpen || isTerminalTargetOpen;

            if (widgetId === DefaultTerminalWidgetId) {
                const launchTargets = getCurrentTabTerminalLaunchTargets();
                const defaultTarget = resolveDefaultLaunchTarget(launchTargets, terminalDefaultTargetKey);
                if (!shouldCreateDefault) {
                    openTerminalTargetPopup(widget, e.currentTarget);
                    return;
                }
                closeAgentTargetSelector();
                closeTerminalTargetSelector();
                launchTerminalTarget(defaultTarget, widget.blockdef, Boolean(widget.magnified));
                return;
            }

            // 🎭 Hero（A4 + 12-08-hero-widget-modal）：点击 = 打开名册弹窗（与 CommonText
            // widget 同款行为，不建 Block）；hover 仍然打开登场浮窗（见下方 hover 分支）。
            // 这条分支同时是老存档（widgets.json 里 hero 没有 action 字段）的兜底路径。
            if (widgetId === HeroWidgetId) {
                closeAgentTargetSelector();
                closeTerminalTargetSelector();
                closeFilesWindow();
                closeHeroLaunchWindow();
                modalsModel.pushModal("HeroRosterModal", {});
                return;
            }

            if (widgetId === DefaultAgentWidgetId) {
                const launchTargets = getCurrentTabAgentLaunchTargets();
                const defaultTarget = resolveDefaultLaunchTarget(launchTargets, agentDefaultTargetKey);
                if (agentProfileOptions.length === 0) {
                    closeAgentTargetSelector();
                    closeTerminalTargetSelector();
                    showNoDetectedAgentError();
                    return;
                }
                if (!shouldCreateDefault) {
                    openAgentTargetPopup(widget, e.currentTarget);
                    return;
                }
                closeAgentTargetSelector();
                closeTerminalTargetSelector();
                launchAgentTarget(defaultTarget, Boolean(widget.magnified));
                return;
            }

            closeAgentTargetSelector();
            closeTerminalTargetSelector();
            // 点击 Files widget 是「建默认 Block」的主行为；悬浮已弹开的路径中枢面板
            // 顺手收起，避免建完块后还留一个悬浮窗飘在界面上。
            closeFilesWindow();
            const blockDef = widget.blockdef;
            if (blockDef == null) {
                console.warn(`Widget ${widgetId} has no blockdef`);
                return;
            }
            fireAndForget(async () => {
                await env.createBlock(blockDef, widget.magnified);
            });
        },
        [
            agentDefaultTargetKey,
            agentProfileOptions.length,
            closeAgentTargetSelector,
            closeFilesWindow,
            closeHeroLaunchWindow,
            closeTerminalTargetSelector,
            env,
            isAgentTargetOpen,
            isTerminalTargetOpen,
            launchAgentTarget,
            launchTerminalTarget,
            openAgentTargetPopup,
            openTerminalTargetPopup,
            terminalDefaultTargetKey,
        ]
    );

    const handleWidgetContextMenu = useCallback(
        (widgetId: string, widget: WidgetConfigType, e: React.MouseEvent<HTMLDivElement>) => {
            if (widgetId === DefaultTerminalWidgetId) {
                e.preventDefault();
                e.stopPropagation();
                openTerminalTargetPopup(widget, e.currentTarget);
                return;
            }

            if (widgetId === DefaultAgentWidgetId) {
                e.preventDefault();
                e.stopPropagation();
                if (agentProfileOptions.length === 0) {
                    showNoDetectedAgentError();
                    return;
                }
                openAgentTargetPopup(widget, e.currentTarget);
                return;
            }

            const widgetAny = widget as any;
            if (widgetAny._defaultContextMenu == null) {
                return;
            }
            env.showContextMenu(widgetAny._defaultContextMenu, e);
        },
        [agentProfileOptions.length, openAgentTargetPopup, openTerminalTargetPopup, env]
    );

    const handleWidgetHover = useCallback(
        (widgetId: string, widget: WidgetConfigType, e: React.PointerEvent<HTMLDivElement>) => {
            const referenceElement = e.currentTarget;

            if (widgetId === DefaultTerminalWidgetId) {
                if (terminalHoverTimerRef.current != null) {
                    window.clearTimeout(terminalHoverTimerRef.current);
                }
                terminalHoverTimerRef.current = window.setTimeout(() => {
                    openTerminalTargetPopup(widget, referenceElement);
                }, WidgetHoverOpenDelayMs);
                return;
            }

            if (widgetId === DefaultAgentWidgetId) {
                if (agentHoverTimerRef.current != null) {
                    window.clearTimeout(agentHoverTimerRef.current);
                }
                // 预热 cc-switch vendor 列表：hover 意图一出现就开始拉，等 LaunchHoverOpenDelayMs
                // 后开窗时通常已命中 module cache，省掉首次打开的额外卡顿。
                refreshCcSwitchVendors("claude", false);
                refreshCcSwitchVendors("codex", false);
                refreshCcSwitchVendors("opencode", false);
                refreshCcSwitchVendors("pi", false);
                agentHoverTimerRef.current = window.setTimeout(() => {
                    if (agentProfileOptions.length > 0) {
                        openAgentTargetPopup(widget, referenceElement);
                    }
                }, WidgetHoverOpenDelayMs);
                return;
            }

            if (widgetId === DefaultFilesWidgetId) {
                if (filesHoverTimerRef.current != null) {
                    window.clearTimeout(filesHoverTimerRef.current);
                }
                filesHoverTimerRef.current = window.setTimeout(() => {
                    setFilesReferenceElement(referenceElement);
                    // 右侧 WidgetsBar 入口无组 sink，也没有 connection 兜底。
                    setFilesFallbackConnection(null);
                    setGroupSinkNodeId(null);
                    setIsFilesWindowOpen(true);
                }, WidgetHoverOpenDelayMs);
            }

            if (widgetId === HeroWidgetId) {
                if (heroHoverTimerRef.current != null) {
                    window.clearTimeout(heroHoverTimerRef.current);
                }
                heroHoverTimerRef.current = window.setTimeout(() => {
                    openHeroLaunchWindow(referenceElement);
                }, WidgetHoverOpenDelayMs);
            }
        },
        [
            agentProfileOptions.length,
            openAgentTargetPopup,
            openTerminalTargetPopup,
            openHeroLaunchWindow,
            refreshCcSwitchVendors,
        ]
    );

    // Cancel any pending hover-open timer when the pointer leaves the launch card.
    // Without this, a quick sweep across the widget would still fire the popup
    // after the pointer has already moved away.
    const handleWidgetHoverEnd = useCallback(() => {
        if (agentHoverTimerRef.current != null) {
            window.clearTimeout(agentHoverTimerRef.current);
            agentHoverTimerRef.current = null;
        }
        if (terminalHoverTimerRef.current != null) {
            window.clearTimeout(terminalHoverTimerRef.current);
            terminalHoverTimerRef.current = null;
        }
        if (filesHoverTimerRef.current != null) {
            window.clearTimeout(filesHoverTimerRef.current);
            filesHoverTimerRef.current = null;
        }
        if (heroHoverTimerRef.current != null) {
            window.clearTimeout(heroHoverTimerRef.current);
            heroHoverTimerRef.current = null;
        }
    }, []);

    const checkModeNeeded = useCallback(() => {
        if (!containerRef.current || !measurementRef.current) return;

        const containerHeight = containerRef.current.clientHeight;
        const normalHeight = measurementRef.current.scrollHeight;
        const gracePeriod = 10;

        let newMode: "normal" | "compact" | "supercompact" = "normal";

        if (normalHeight > containerHeight - gracePeriod) {
            newMode = "compact";

            // Calculate total widget count for supercompact check
            const totalWidgets = (widgets?.length || 0) + 1;
            const minHeightPerWidget = 32;
            const requiredHeight = totalWidgets * minHeightPerWidget;

            if (requiredHeight > containerHeight) {
                newMode = "supercompact";
            }
        }

        if (newMode !== mode) {
            setMode(newMode);
        }
    }, [mode, widgets]);

    useEffect(() => {
        const resizeObserver = new ResizeObserver(() => {
            checkModeNeeded();
        });

        if (containerRef.current) {
            resizeObserver.observe(containerRef.current);
        }

        return () => {
            resizeObserver.disconnect();
        };
    }, [checkModeNeeded]);

    useEffect(() => {
        checkModeNeeded();
    }, [widgets, checkModeNeeded]);

    useEffect(() => {
        return () => {
            if (agentHoverTimerRef.current != null) {
                window.clearTimeout(agentHoverTimerRef.current);
            }
            if (terminalHoverTimerRef.current != null) {
                window.clearTimeout(terminalHoverTimerRef.current);
            }
            if (filesHoverTimerRef.current != null) {
                window.clearTimeout(filesHoverTimerRef.current);
            }
        };
    }, []);

    const handleWidgetsBarContextMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        const menu: ContextMenuItem[] = [
            {
                label: i18n.t("workspace:contextMenu.editWidgets"),
                click: () => {
                    fireAndForget(async () => {
                        const blockDef: BlockDef = {
                            meta: {
                                view: "waveconfig",
                                file: "widgets.json",
                            },
                        };
                        await env.createBlock(blockDef, false, true);
                    });
                },
            },
            {
                label: i18n.t("workspace:contextMenu.quickLaunchWidgets"),
                click: () => {
                    openWidgetQuickLaunch();
                },
            },
        ];
        env.showContextMenu(menu, e);
    };

    const anyFloatingOpen =
        isAppsOpen ||
        isSettingsOpen ||
        isHeroLaunchOpen ||
        (isAgentTargetOpen && groupSinkNodeId == null) ||
        (isTerminalTargetOpen && groupSinkNodeId == null);
    const expanded = pinned || anyFloatingOpen;

    return (
        <>
            <div
                ref={containerRef}
                onContextMenu={handleWidgetsBarContextMenu}
                className={clsx("relative shrink-0 select-none", pinned ? "w-12" : "w-0")}
            >
                {/* 悬浮层：absolute 覆盖在内容上方；收起态不占布局空间（w-0 外层），固定态外层改为 w-12 占布局、把内容挤左。
                    展开/收起只做 transform+opacity
                    合成器过渡，TabContent 尺寸零变化（不再挤压触发整行 relayout / 终端 refit）。
                    ponytail: 常驻挂载 + 收起态 pointer-events-none，换取滑入滑出动画。
                    内联 transform 而非 Tailwind translate 类：TW v4 的 translate 走独立 CSS 属性，
                    transition-transform 不会对其生效。 */}
                <div
                    className={clsx(
                        // 毛玻璃浮层：与 Agent/Terminal 启动弹窗同一套视觉语言（modalbg token，亮暗主题自适应）
                        "absolute right-0 top-0 z-50 h-full w-12 overflow-hidden py-1 bg-modalbg/85 backdrop-blur-xl border-l border-border/60 shadow-2xl rounded-l-xl",
                        !expanded && "pointer-events-none"
                    )}
                    style={{
                        transform: expanded ? "translateX(0)" : "translateX(100%)",
                        opacity: expanded ? 1 : 0,
                        transition: "transform 200ms ease-out, opacity 200ms ease-out",
                    }}
                >
                    <div className="flex flex-col w-12 overflow-hidden h-full">
                        {mode === "supercompact" ? (
                            <>
                                <div className="grid grid-cols-2 gap-0 w-full">
                                    {widgets?.map((data) => (
                                        <Widget
                                            key={`widget-${data.id}`}
                                            widgetId={data.id}
                                            widget={data.config}
                                            mode={mode}
                                            onWidgetSelect={handleWidgetSelect}
                                            onWidgetContextMenu={handleWidgetContextMenu}
                                            onWidgetHover={handleWidgetHover}
                                            onWidgetHoverEnd={handleWidgetHoverEnd}
                                        />
                                    ))}
                                </div>
                                <div className="flex-grow" />
                                <div className="grid grid-cols-2 gap-0 w-full">
                                    {env.isDev() || featureWaveAppBuilder ? (
                                        <div
                                            ref={setAppsButtonEl}
                                            className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-secondary text-sm overflow-hidden rounded-sm hover:bg-hoverbg hover:text-white cursor-pointer"
                                            onClick={() => setIsAppsOpen(!isAppsOpen)}
                                        >
                                            <Tooltip
                                                content={t("workspace:apps.localWaveApps")}
                                                placement="left"
                                                disable={isAppsOpen}
                                            >
                                                <div>
                                                    <i className={makeIconClass("cube", true)}></i>
                                                </div>
                                            </Tooltip>
                                        </div>
                                    ) : null}
                                    <div
                                        ref={setSettingsButtonEl}
                                        className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-secondary text-sm overflow-hidden rounded-sm hover:bg-hoverbg hover:text-white cursor-pointer"
                                        onClick={() => setIsSettingsOpen(!isSettingsOpen)}
                                    >
                                        <Tooltip
                                            content={<SettingsTooltipContent hasConfigErrors={hasConfigErrors} />}
                                            placement="left"
                                            disable={isSettingsOpen}
                                        >
                                            <div className="relative">
                                                <i className={makeIconClass("gear", true)}></i>
                                                {hasConfigErrors && (
                                                    <i className="fa fa-solid fa-circle-exclamation text-error absolute top-0 right-0 text-[10px] pointer-events-none"></i>
                                                )}
                                            </div>
                                        </Tooltip>
                                    </div>
                                </div>
                            </>
                        ) : (
                            <>
                                {widgets?.map((data) => (
                                    <Widget
                                        key={`widget-${data.id}`}
                                        widgetId={data.id}
                                        widget={data.config}
                                        mode={mode}
                                        onWidgetSelect={handleWidgetSelect}
                                        onWidgetContextMenu={handleWidgetContextMenu}
                                        onWidgetHover={handleWidgetHover}
                                        onWidgetHoverEnd={handleWidgetHoverEnd}
                                    />
                                ))}
                                <div className="flex-grow" />
                                {env.isDev() || featureWaveAppBuilder ? (
                                    <div
                                        ref={setAppsButtonEl}
                                        className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-secondary text-lg overflow-hidden rounded-sm hover:bg-hoverbg hover:text-white cursor-pointer"
                                        onClick={() => setIsAppsOpen(!isAppsOpen)}
                                    >
                                        <Tooltip
                                            content={t("workspace:apps.localWaveApps")}
                                            placement="left"
                                            disable={isAppsOpen}
                                        >
                                            <div className="flex flex-col items-center w-full">
                                                <div>
                                                    <i className={makeIconClass("cube", true)}></i>
                                                </div>
                                                {mode === "normal" && (
                                                    <div className="text-xxs mt-0.5 w-full px-0.5 text-center whitespace-nowrap overflow-hidden text-ellipsis">
                                                        {t("workspace:widgetsBar.appsLabel")}
                                                    </div>
                                                )}
                                            </div>
                                        </Tooltip>
                                    </div>
                                ) : null}
                                <div
                                    ref={setSettingsButtonEl}
                                    className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-secondary text-lg overflow-hidden rounded-sm hover:bg-hoverbg hover:text-white cursor-pointer"
                                    onClick={() => setIsSettingsOpen(!isSettingsOpen)}
                                >
                                    <Tooltip
                                        content={<SettingsTooltipContent hasConfigErrors={hasConfigErrors} />}
                                        placement="left"
                                        disable={isSettingsOpen}
                                    >
                                        <div className="flex flex-col items-center w-full">
                                            <div className="relative">
                                                <i className={makeIconClass("gear", true)}></i>
                                                {hasConfigErrors && (
                                                    <i
                                                        className={`fa fa-solid fa-circle-exclamation text-error absolute top-0 right-[-4px] pointer-events-none ${mode === "normal" ? "text-[14px]" : "text-[12px]"}`}
                                                    ></i>
                                                )}
                                            </div>
                                            {mode === "normal" && (
                                                <div className="text-xxs mt-0.5 w-full px-0.5 text-center whitespace-nowrap overflow-hidden text-ellipsis">
                                                    {t("workspace:widgetsBar.settingsLabel")}
                                                </div>
                                            )}
                                        </div>
                                    </Tooltip>
                                </div>
                            </>
                        )}
                        {devRuntimeInfo != null ? <DevRuntimeButton runtime={devRuntimeInfo} mode={mode} /> : null}
                    </div>
                </div>
                {!expanded && (
                    /* 隐形热区：贴窗口右缘约 8px 即滑出按钮条；仅收起态存在，展开后移除。 */
                    <div className="absolute right-0 top-0 h-full w-2" aria-hidden="true" />
                )}
            </div>
            {(env.isDev() || featureWaveAppBuilder) && isAppsOpen && appsButtonEl != null && (
                <AppsFloatingWindow
                    isOpen={isAppsOpen}
                    onClose={() => setIsAppsOpen(false)}
                    referenceElement={appsButtonEl}
                />
            )}
            {isSettingsOpen && settingsButtonEl != null && (
                <SettingsFloatingWindow
                    isOpen={isSettingsOpen}
                    onClose={() => setIsSettingsOpen(false)}
                    referenceElement={settingsButtonEl}
                    hasConfigErrors={hasConfigErrors}
                />
            )}
            {agentReferenceElement != null && (
                <AgentTargetFloatingWindow
                    isOpen={isAgentTargetOpen}
                    onClose={closeAgentTargetSelector}
                    referenceElement={agentReferenceElement}
                    targets={agentTargets}
                    settings={settings}
                    magnified={agentWidgetMagnified}
                    profileOptions={agentProfileOptions}
                    defaultTargetKey={agentDefaultTargetKey}
                    defaultProfileName={agentDefaultProfileName}
                    canCreateToExistingTab={canCreateToExistingTab}
                    prepareAgentBlockDef={prepareAgentBlockDef}
                    createToCurrentTab={createToCurrentTabForWindows}
                    currentTabLabel={groupSinkNodeId != null ? "Add to Group" : undefined}
                    onCreateToNewTab={createBlockInNewTab}
                    onCreateToExistingTab={openCreateToExistingTabModal}
                    onSetDefaultTarget={setDefaultAgentTarget}
                    onSetDefaultProfile={setDefaultAgentProfile}
                    launchEnv={agentLaunchEnv}
                    onLaunchEnvChange={setAgentLaunchEnv}
                    vendorOptions={ccSwitchVendors}
                    vendorDetected={ccSwitchDetected}
                    selectedVendorId={ccSwitchSelectedVendorId}
                    onSelectVendor={setCcSwitchSelectedVendorId}
                    onRefreshVendors={() => refreshCcSwitchVendors("claude", true)}
                    codexVendorOptions={ccCodexVendors}
                    codexVendorDetected={ccCodexDetected}
                    codexSelectedVendorId={ccCodexSelectedVendorId}
                    onCodexSelectVendor={setCcCodexSelectedVendorId}
                    onCodexRefreshVendors={() => refreshCcSwitchVendors("codex", true)}
                    opencodeVendorOptions={ccOpencodeVendors}
                    opencodeVendorDetected={ccOpencodeDetected}
                    opencodeSelectedVendorId={ccOpencodeSelectedVendorId}
                    onOpencodeSelectVendor={setCcOpencodeSelectedVendorId}
                    onOpencodeRefreshVendors={() => refreshCcSwitchVendors("opencode", true)}
                    piVendorOptions={ccPiVendors}
                    piVendorDetected={ccPiDetected}
                    piSelectedVendorId={ccPiSelectedVendorId}
                    onPiSelectVendor={setCcPiSelectedVendorId}
                    onPiRefreshVendors={() => refreshCcSwitchVendors("pi", true)}
                    centered={launchPopupCenteredRef.current}
                />
            )}
            {terminalReferenceElement != null && (
                <TerminalTargetFloatingWindow
                    isOpen={isTerminalTargetOpen}
                    onClose={closeTerminalTargetSelector}
                    referenceElement={terminalReferenceElement}
                    targets={terminalTargets}
                    settings={settings}
                    magnified={terminalWidgetMagnified}
                    baseBlockDef={terminalBaseBlockDef}
                    defaultTargetKey={terminalDefaultTargetKey}
                    canCreateToExistingTab={canCreateToExistingTab}
                    createToCurrentTab={createToCurrentTabForWindows}
                    currentTabLabel={groupSinkNodeId != null ? "Add to Group" : undefined}
                    onCreateToNewTab={createBlockInNewTab}
                    onCreateToExistingTab={openCreateToExistingTabModal}
                    onSetDefaultTarget={setDefaultTerminalTarget}
                    launchEnv={terminalLaunchEnv}
                    onLaunchEnvChange={setTerminalLaunchEnv}
                    centered={launchPopupCenteredRef.current}
                />
            )}
            {heroReferenceElement != null && (
                <HeroLaunchFloatingWindow
                    isOpen={isHeroLaunchOpen}
                    onClose={closeHeroLaunchWindow}
                    referenceElement={heroReferenceElement}
                    settings={settings}
                    profileOptions={agentProfileOptions}
                    fetchRoster={async () => {
                        const roster = await env.services.aisessions.HeroRoster({});
                        return { root: roster?.root ?? "", heroes: roster?.heroes ?? [] };
                    }}
                    getMainWorkdir={() => {
                        const target = resolveDefaultLaunchTarget(
                            getCurrentTabAgentLaunchTargets(),
                            agentDefaultTargetKey
                        );
                        return target?.cwd ?? null;
                    }}
                    onLaunch={(blockDef) => {
                        fireAndForget(async () => {
                            // Hero 块的 cmd 也是裸命令名（hero 实例常由调度/弹窗创建），
                            // 同样要解析成绝对路径，否则 GUI 裸 PATH 下会 command not found。
                            const resolvedBlockDef = await prepareAgentBlockDef(blockDef);
                            await env.createBlock(resolvedBlockDef, false);
                        });
                    }}
                />
            )}
            {filesReferenceElement != null && (
                <NewFilesFloatingWindow
                    isOpen={isFilesWindowOpen}
                    onClose={closeFilesWindow}
                    referenceElement={filesReferenceElement}
                    pinnedDirs={filesPinnedDirs}
                    usageEntries={filesUsageEntries}
                    onSelect={(selection: PathSelection) => {
                        fireAndForget(async () => {
                            const blockDef: BlockDef = {
                                meta: {
                                    view: "preview",
                                    file: selection.path,
                                    // 路径行自带 connection 时以行为准；否则用组内活跃终端的
                                    // connection 兜底（右侧 WidgetsBar 入口无兜底，恒为 local）。
                                    connection: selection.connection ?? filesFallbackConnection ?? "local",
                                },
                            };
                            // 走正常插入而不是 ephemeral 节点：ephemeral 是「浮在所有节点之上、
                            // 不属于布局树」的悬浮层（见 layoutModel.ephemeralNode），
                            // 从路径中枢选一个路径应该是普通的切分 Block。
                            // 组「＋」菜单来源时走 sink 漏斗，创建结果落回发起组。
                            await createToCurrentTabForWindows(blockDef, false);
                            closeFilesWindow();
                        });
                    }}
                    onTogglePin={(selection: PathSelection, label?: string) => {
                        const exists = filesPinnedDirs.some((p) => p.path === selection.path);
                        const next = exists
                            ? filesPinnedDirs.filter((p) => p.path !== selection.path)
                            : [
                                  ...filesPinnedDirs,
                                  {
                                      path: selection.path,
                                      label: label ?? basename(selection.path),
                                      addedAt: Date.now(),
                                  },
                              ];
                        fireAndForget(() =>
                            env.rpc.SetConfigCommand(TabRpcClient, { "preview:pinned-directories": next })
                        );
                    }}
                    onRemoveUsage={(selection: PathSelection) => {
                        removePathUsage(selection);
                    }}
                />
            )}
            {createToExistingTabRequest != null ? (
                <TabTargetModal
                    workspace={workspace}
                    currentTabId={currentTabId}
                    title={createToExistingTabRequest.title}
                    subtitle={createToExistingTabRequest.subtitle || sourceTabName}
                    actionLabel={t("workspace:agentLaunch.create")}
                    workingLabel={t("workspace:agentLaunch.creating")}
                    onClose={closeCreateToExistingTabModal}
                    onSelect={(targetTabId) => createBlockInExistingTab(targetTabId, createToExistingTabRequest)}
                />
            ) : null}
            <div
                ref={measurementRef}
                className="flex flex-col w-12 py-1 -ml-1 select-none absolute -z-10 opacity-0 pointer-events-none"
            >
                {widgets?.map((data) => (
                    <Widget
                        key={`measurement-widget-${data.id}`}
                        widgetId={data.id}
                        widget={data.config}
                        mode="normal"
                        onWidgetSelect={handleWidgetSelect}
                        onWidgetContextMenu={handleWidgetContextMenu}
                        onWidgetHover={handleWidgetHover}
                        onWidgetHoverEnd={handleWidgetHoverEnd}
                    />
                ))}
                <div className="flex-grow" />
                <div className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-lg">
                    <div>
                        <i className={makeIconClass("gear", true)}></i>
                    </div>
                    <div className="text-xxs mt-0.5 w-full px-0.5 text-center">
                        {t("workspace:widgetsBar.settingsLabel")}
                    </div>
                </div>
                {env.isDev() ? (
                    <div className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-lg">
                        <div>
                            <i className={makeIconClass("cube", true)}></i>
                        </div>
                        <div className="text-xxs mt-0.5 w-full px-0.5 text-center">
                            {t("workspace:widgetsBar.appsLabel")}
                        </div>
                    </div>
                ) : null}
            </div>
        </>
    );
});

export { Widgets };
