// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import {
    getTabAgentStatusEntriesAtom,
    getTabsWithUnreadDotsAtom,
    useAcquireWorkspaceBlockStatuses,
} from "@/app/agent-status/agent-status-tab-aggregate";
import { Tooltip } from "@/app/element/tooltip";
import { SessionOverviewButton } from "@/app/session-overview/session-overview";
import {
    filterSessionOverviewTabIds,
    mergeVisibleTabIdsWithSessionOverview,
} from "@/app/session-overview/session-overview-model";
import { getTabBadgeAtom } from "@/app/store/badge";
import { confirmCloseTabIfHasContent, confirmCurrentTabClose } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { getTabModelByTabId } from "@/app/store/tab-model";
import { makeORef } from "@/app/store/wos";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useWaveEnv } from "@/app/waveenv/waveenv";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import { validateCssColor } from "@/util/color-validator";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { collapsedTabIdsAtom, collapseTabIds } from "./tab-collapse-state";
import { pickCollapseSwitchTarget, selectBarVisibleTabIds } from "./tab-more-model";
import { TabMoreMenu } from "./tab-more-menu";
import { markTabOpenedThisLaunch, openedThisLaunchTabIdsAtom, wasTabOpenedThisLaunch } from "./tab-open-state";
import {
    clearOptimisticActiveTab,
    optimisticActiveTabIdAtom,
    setOptimisticActiveTab,
    useHighlightTabId,
} from "./tab-optimistic-active";
import { tabRecencyBumpAtom } from "./tab-recency-store";
import { buildTabBarContextMenu, buildTabContextMenu } from "./tabcontextmenu";
import { UpdateStatusBanner } from "./updatebanner";
import { normalizeTabAgentStatusMode, TabAgentStatusModeConfigKey } from "./tab-agent-status-mode";
import { openTabModePicker } from "./tab-mode-picker-host";
import { VTab, VTabItem } from "./vtab";
import { VTabBarEnv } from "./vtabbarenv";
import { WorkspaceSwitcher } from "./workspaceswitcher";
export type { VTabItem } from "./vtab";

const VTabBarAIButton = memo(() => {
    const { t } = useTranslation("tab");
    const env = useWaveEnv<VTabBarEnv>();
    const aiPanelOpen = useAtomValue(WorkspaceLayoutModel.getInstance().panelVisibleAtom);
    const hideAiButton = useAtomValue(env.getSettingsKeyAtom("app:hideaibutton"));

    const onClick = () => {
        const currentVisible = WorkspaceLayoutModel.getInstance().getAIPanelVisible();
        WorkspaceLayoutModel.getInstance().setAIPanelVisible(!currentVisible);
    };

    if (hideAiButton) {
        return null;
    }

    return (
        <Tooltip
            content={t("tab:tabbar.toggleWaveAIPanel")}
            placement="bottom"
            hideOnClick
            divClassName={`flex h-[22px] px-3.5 justify-end mb-1 items-center rounded-md mr-1 box-border cursor-pointer bg-hover hover:bg-hoverbg transition-colors text-[12px] ${aiPanelOpen ? "text-accent" : "text-secondary"}`}
            divStyle={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
            divOnClick={onClick}
        >
            <i className="fa fa-sparkles" />
        </Tooltip>
    );
});
VTabBarAIButton.displayName = "VTabBarAIButton";

const MacOSHeader = memo(() => {
    const { t } = useTranslation("tab");
    const env = useWaveEnv<VTabBarEnv>();
    const isFullScreen = useAtomValue(env.atoms.isFullScreen);
    return (
        <>
            {!isFullScreen && (
                <div
                    className="w-full shrink-0"
                    style={
                        {
                            height: "calc(25px * var(--zoomfactor-inv))",
                            WebkitAppRegion: "drag",
                        } as React.CSSProperties
                    }
                />
            )}
            <div
                className="flex shrink-0 flex-row flex-wrap items-end px-1 pb-1 pl-2"
                style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
            >
                <VTabBarAIButton />
                <Tooltip
                    content={t("tab:tabbar.workspaceSwitcher")}
                    placement="bottom"
                    hideOnClick
                    divClassName="flex items-center"
                >
                    <WorkspaceSwitcher />
                </Tooltip>
                <UpdateStatusBanner />
            </div>
        </>
    );
});
MacOSHeader.displayName = "MacOSHeader";

interface VTabBarProps {
    workspace: Workspace;
    className?: string;
    /** 当前悬浮的 tabId (用于内容区预挂载, 消除切到隐藏 tab 的黑屏). */
    onHoveredTabChange?: (tabId: string | null) => void;
}

interface VTabWrapperProps {
    tabId: string;
    active: boolean;
    showDivider: boolean;
    isDragging: boolean;
    isReordering: boolean;
    hoverResetVersion: number;
    index: number;
    onSelect: () => void;
    onClose: () => void;
    onRename: (newName: string) => void;
    onDragStart: (event: React.DragEvent<HTMLDivElement>) => void;
    onDragOver: (event: React.DragEvent<HTMLDivElement>) => void;
    onDrop: (event: React.DragEvent<HTMLDivElement>) => void;
    onDragEnd: () => void;
    onHoverChanged: (isHovered: boolean) => void;
    /** 收起本 (激活) Tab 时应先切到的 Tab；由 VTabBar 解析后下传。 */
    collapseSwitchTarget?: string | null;
}

function VTabWrapper({
    tabId,
    active,
    showDivider,
    isDragging,
    isReordering,
    hoverResetVersion,
    onSelect,
    onClose,
    onRename,
    onDragStart,
    onDragOver,
    onDrop,
    onDragEnd,
    onHoverChanged,
    collapseSwitchTarget,
}: VTabWrapperProps) {
    const env = useWaveEnv<VTabBarEnv>();
    const [tabData] = env.wos.useWaveObjectValue<Tab>(makeORef("tab", tabId));
    const badges = useAtomValue(getTabBadgeAtom(tabId, env));
    const agentStatuses = useAtomValue(getTabAgentStatusEntriesAtom(tabId));
    const agentStatusMode = normalizeTabAgentStatusMode(
        useAtomValue(env.getSettingsKeyAtom(TabAgentStatusModeConfigKey))
    );
    const renameRef = useRef<(() => void) | null>(null);
    const tabModel = getTabModelByTabId(tabId, env);
    const openedThisLaunchTabIds = useAtomValue(openedThisLaunchTabIdsAtom);
    const unopenedThisLaunch = !wasTabOpenedThisLaunch(openedThisLaunchTabIds, tabId);
    const unreadTabsAtom = useMemo(() => getTabsWithUnreadDotsAtom([tabId]), [tabId]);
    const unreadTabIds = useAtomValue(unreadTabsAtom);

    useEffect(() => {
        const cb = () => renameRef.current?.();
        tabModel.startRenameCallback = cb;
        return () => {
            if (tabModel.startRenameCallback === cb) {
                tabModel.startRenameCallback = null;
            }
        };
    }, [tabModel]);

    const rawFlagColor = tabData?.meta?.["tab:flagcolor"];
    let flagColor: string | null = null;
    if (rawFlagColor) {
        try {
            validateCssColor(rawFlagColor);
            flagColor = rawFlagColor;
        } catch {
            flagColor = null;
        }
    }

    const tab: VTabItem = {
        id: tabId,
        name: tabData?.name ?? "",
        badges,
        agentStatuses,
        agentStatusMode,
        flagColor,
    };

    const handleContextMenu = useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            e.preventDefault();
            e.stopPropagation();
            const anchor = { x: e.clientX, y: e.clientY };
            const menu = buildTabContextMenu(tabId, renameRef, () => onClose(), env, {
                active,
                hasUnreadDot: unreadTabIds.has(tabId),
                switchTargetTabId: collapseSwitchTarget,
            }, {
                anchor,
                openStatusPicker: (a) => openTabModePicker(a.x, a.y),
            });
            env.showContextMenu(menu, e);
        },
        [tabId, onClose, env, active, unreadTabIds, collapseSwitchTarget]
    );

    return (
        <VTab
            key={`${tabId}:${hoverResetVersion}`}
            tab={tab}
            active={active}
            showDivider={showDivider}
            isDragging={isDragging}
            isReordering={isReordering}
            unopenedThisLaunch={unopenedThisLaunch}
            onSelect={onSelect}
            onClose={onClose}
            onRename={onRename}
            onContextMenu={handleContextMenu}
            onDragStart={onDragStart}
            onDragOver={onDragOver}
            onDrop={onDrop}
            onDragEnd={onDragEnd}
            onHoverChanged={onHoverChanged}
            renameRef={renameRef}
        />
    );
}

export function VTabBar({ workspace, className, onHoveredTabChange }: VTabBarProps) {
    const { t } = useTranslation("tab");
    const env = useWaveEnv<VTabBarEnv>();
    const activeTabId = useAtomValue(env.atoms.staticTabId);
    // R9.1: 乐观高亮（仅视觉；非视觉逻辑继续用 activeTabId）
    const highlightTabId = useHighlightTabId(activeTabId);
    const optimisticActiveTabId = useAtomValue(optimisticActiveTabIdAtom);
    const reinitVersion = useAtomValue(env.atoms.reinitVersion);
    const documentHasFocus = useAtomValue(env.atoms.documentHasFocus);
    const openedThisLaunchTabIds = useAtomValue(openedThisLaunchTabIdsAtom);
    // 订阅 recency bump: markTabOpened 后强制重算 renderOrderedTabIds, 避免切 Tab 期间 stale.
    useAtomValue(tabRecencyBumpAtom);
    const tabIds = filterSessionOverviewTabIds(workspace?.tabids ?? [], (tabId) =>
        globalStore.get(env.wos.getWaveObjectAtom<Tab>(makeORef("tab", tabId)))
    );
    // 让本工作区所有 tab (含 inline-tab 子 block) 在 AgentStatusStore 都持有订阅,
    // 非激活 tab 的 agent 状态点才能在 VTab 栏渲染.
    useAcquireWorkspaceBlockStatuses(tabIds);
    // 有未阅状态点的 tab 集合: 这些 tab 必须强制 keep (不被折叠), 否则 VTabWrapper 不挂载,
    // 用户不切过去就永远看不到状态 (本次修复的核心).
    const tabsWithUnreadDots = useAtomValue(getTabsWithUnreadDotsAtom(tabIds));
    const collapsedTabIds = useAtomValue(collapsedTabIdsAtom);
    // 与「更多」下拉共用同一份可见性判定, 避免两处口径漂移.
    const visibilityCtx = useMemo(
        () => ({
            activeTabId,
            openedThisLaunch: openedThisLaunchTabIds,
            unreadTabIds: tabsWithUnreadDots,
            collapsedTabIds,
        }),
        [activeTabId, openedThisLaunchTabIds, tabsWithUnreadDots, collapsedTabIds]
    );

    const [orderedTabIds, setOrderedTabIds] = useState<string[]>(tabIds);
    const [dragTabId, setDragTabId] = useState<string | null>(null);
    const [dropIndex, setDropIndex] = useState<number | null>(null);
    const [dropLineTop, setDropLineTop] = useState<number | null>(null);
    const [hoverResetVersion, setHoverResetVersion] = useState(0);
    const [hoveredTabId, setHoveredTabId] = useState<string | null>(null);
    const [isNewTabHovered, setIsNewTabHovered] = useState(false);
    // 「更多」下拉打开期间强制 Tab 栏按展开态渲染, 否则面板刚开出来, 它下方的 Tab 就缩没了.
    const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
    const dragSourceRef = useRef<string | null>(null);
    // FLIP 平稳换位: 记录上一次布局中每个 tab 的 top 位置, 顺序变化时用 translateY
    // 从旧位置滑到新位置, 消除"点开新 tab 硬跳到顶部"的跳动.
    const flipPrevPositionsRef = useRef<Map<string, number> | null>(null);
    const didResetHoverForDragRef = useRef(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const scrollAnimFrameRef = useRef<number | null>(null);
    const scrollDirectionRef = useRef<number>(0);
    const scrollSpeedRef = useRef<number>(0);

    useEffect(() => {
        setOrderedTabIds(tabIds);
    }, [workspace?.tabids]);

    useEffect(() => {
        if (reinitVersion > 0) {
            setOrderedTabIds(
                filterSessionOverviewTabIds(workspace?.tabids ?? [], (tabId) =>
                    globalStore.get(env.wos.getWaveObjectAtom<Tab>(makeORef("tab", tabId)))
                )
            );
        }
    }, [reinitVersion]);

    useEffect(() => {
        if (activeTabId == null || scrollContainerRef.current == null) {
            return;
        }
        const el = scrollContainerRef.current.querySelector(`[data-tabid="${activeTabId}"]`);
        el?.scrollIntoView({ block: "nearest" });
    }, [activeTabId]);

    useEffect(() => {
        if (!documentHasFocus || activeTabId == null || scrollContainerRef.current == null) {
            return;
        }
        const el = scrollContainerRef.current.querySelector(`[data-tabid="${activeTabId}"]`);
        el?.scrollIntoView({ block: "nearest" });
    }, [documentHasFocus]);

    const stopScrollLoop = useCallback(() => {
        if (scrollAnimFrameRef.current != null) {
            cancelAnimationFrame(scrollAnimFrameRef.current);
            scrollAnimFrameRef.current = null;
        }
        scrollDirectionRef.current = 0;
    }, []);

    const startScrollLoop = useCallback(() => {
        if (scrollAnimFrameRef.current != null) {
            return;
        }
        const loop = () => {
            const container = scrollContainerRef.current;
            if (container == null || scrollDirectionRef.current === 0) {
                scrollAnimFrameRef.current = null;
                return;
            }
            container.scrollTop += scrollDirectionRef.current * scrollSpeedRef.current;
            scrollAnimFrameRef.current = requestAnimationFrame(loop);
        };
        scrollAnimFrameRef.current = requestAnimationFrame(loop);
    }, []);

    const updateScrollFromDragY = useCallback(
        (clientY: number) => {
            const container = scrollContainerRef.current;
            if (container == null) {
                return;
            }
            const EdgeZone = 60;
            const MaxScrollSpeed = 12;
            const rect = container.getBoundingClientRect();
            const relY = clientY - rect.top;
            const height = rect.height;
            if (relY < EdgeZone) {
                scrollDirectionRef.current = -1;
                scrollSpeedRef.current = MaxScrollSpeed * (1 - relY / EdgeZone);
                startScrollLoop();
            } else if (relY > height - EdgeZone) {
                scrollDirectionRef.current = 1;
                scrollSpeedRef.current = MaxScrollSpeed * (1 - (height - relY) / EdgeZone);
                startScrollLoop();
            } else {
                scrollDirectionRef.current = 0;
                stopScrollLoop();
            }
        },
        [startScrollLoop, stopScrollLoop]
    );

    const clearDragState = () => {
        stopScrollLoop();
        if (dragSourceRef.current != null && !didResetHoverForDragRef.current) {
            didResetHoverForDragRef.current = true;
            setHoverResetVersion((version) => version + 1);
        }
        dragSourceRef.current = null;
        setDragTabId(null);
        setDropIndex(null);
        setDropLineTop(null);
    };

    const markTabOpened = useCallback((tabId: string) => {
        markTabOpenedThisLaunch(tabId);
    }, []);

    const closeVTab = useCallback(
        (tabId: string) => {
            fireAndForget(async () => {
                if (tabId === activeTabId && !(await confirmCurrentTabClose())) {
                    return;
                }
                if (!(await confirmCloseTabIfHasContent(tabId))) {
                    return;
                }
                await env.electron.closeTab(workspace.oid, tabId, false);
            });
        },
        [activeTabId, env, workspace.oid]
    );

    /** 「收起未使用的 Tab」: 非激活 + 本次启动已打开 + 无未读点 的全部折叠进「更多」. */
    const collectVTabCollapseTargets = useCallback(() => {
        const targets: string[] = [];
        for (const tabId of orderedTabIds) {
            if (tabId === activeTabId) {
                continue;
            }
            if (!wasTabOpenedThisLaunch(openedThisLaunchTabIds, tabId)) {
                continue;
            }
            if (tabsWithUnreadDots.has(tabId)) {
                continue;
            }
            targets.push(tabId);
        }
        return targets;
    }, [activeTabId, openedThisLaunchTabIds, orderedTabIds, tabsWithUnreadDots]);

    useEffect(() => {
        if (activeTabId != null) {
            markTabOpened(activeTabId);
        }
    }, [activeTabId, markTabOpened]);

    // R9.1: 后端确认（activetabid 广播到达）后清掉乐观高亮；安全超时在模块内兜底。
    useEffect(() => {
        if (optimisticActiveTabId != null && workspace?.activetabid === optimisticActiveTabId) {
            clearOptimisticActiveTab();
        }
    }, [optimisticActiveTabId, workspace?.activetabid]);

    const renderOrderedTabIds = useMemo(() => {
        // 默认隐藏的 Tab (本次启动未打开 / 手动收起 / 无未阅点) 只存在于「更多」下拉,
        // 不再进 Tab 栏 — hover / 菜单展开 / 拖拽都不把它捞回主栏.
        return selectBarVisibleTabIds(orderedTabIds, visibilityCtx);
    }, [orderedTabIds, visibilityCtx]);

    // 「收起激活 Tab」= 收起并切走: 按物理顺序解析切换目标 (右邻优先), 仅对激活 Tab 生效.
    const collapseSwitchTarget = useMemo(
        () => (activeTabId != null ? pickCollapseSwitchTarget(orderedTabIds, activeTabId, visibilityCtx) : null),
        [orderedTabIds, activeTabId, visibilityCtx]
    );

    // FLIP: 当 renderOrderedTabIds / 悬停状态变化导致布局重排后, 把每个 tab 从它的
    // 上—个 top 位置平滑滑动到新位置. 只在非拖拽时启用, 首次挂载不播动画.
    useLayoutEffect(() => {
        const container = scrollContainerRef.current;
        if (container == null || dragTabId != null) {
            return;
        }
        const els = container.querySelectorAll<HTMLElement>("[data-tabid]");
        const next = new Map<string, number>();
        els.forEach((el) => {
            const id = el.dataset.tabid;
            if (id != null) {
                next.set(id, el.offsetTop);
            }
        });
        const prev = flipPrevPositionsRef.current;
        if (prev != null) {
            next.forEach((top, id) => {
                const prevTop = prev.get(id);
                if (prevTop == null || prevTop === top) {
                    return;
                }
                const el = container.querySelector<HTMLElement>(`[data-tabid="${CSS.escape(id)}"]`);
                if (el == null) {
                    return;
                }
                el.style.transform = `translateY(${prevTop - top}px)`;
                // 强制 reflow, 让浏览器拿到"旧位置"作为过渡起点
                void el.offsetHeight;
                el.style.transform = "";
            });
        }
        flipPrevPositionsRef.current = next;
    }, [renderOrderedTabIds, dragTabId]);

    // 向上层汇报当前悬浮的 tab, 便于内容区提前挂载该 tab (消除切换黑屏).
    useEffect(() => {
        onHoveredTabChange?.(hoveredTabId);
    }, [hoveredTabId, onHoveredTabChange]);

    const reorder = (targetIndex: number) => {
        const sourceTabId = dragSourceRef.current;
        if (sourceTabId == null) {
            return;
        }
        const sourceIndex = orderedTabIds.findIndex((id) => id === sourceTabId);
        if (sourceIndex === -1) {
            return;
        }
        const boundedTargetIndex = Math.max(0, Math.min(targetIndex, orderedTabIds.length));
        const adjustedTargetIndex = sourceIndex < boundedTargetIndex ? boundedTargetIndex - 1 : boundedTargetIndex;
        if (sourceIndex === adjustedTargetIndex) {
            return;
        }
        const nextTabIds = [...orderedTabIds];
        const [movedId] = nextTabIds.splice(sourceIndex, 1);
        nextTabIds.splice(adjustedTargetIndex, 0, movedId);
        const mergedTabIds = mergeVisibleTabIdsWithSessionOverview(workspace.tabids ?? [], nextTabIds, (tabId) =>
            globalStore.get(env.wos.getWaveObjectAtom<Tab>(makeORef("tab", tabId)))
        );
        setOrderedTabIds(nextTabIds);
        fireAndForget(() => env.rpc.UpdateWorkspaceTabIdsCommand(TabRpcClient, workspace.oid, mergedTabIds));
    };

    const handleTabBarContextMenu = useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            e.preventDefault();
            const menu = buildTabBarContextMenu(env);
            env.showContextMenu(menu, e);
        },
        [env]
    );

    return (
        <div
            className={cn("flex h-full flex-col overflow-hidden", className)}
            style={{ backdropFilter: "blur(20px)", background: "var(--tabbar-bg-color)" }}
            onContextMenu={handleTabBarContextMenu}
        >
            {env.isMacOS() && <MacOSHeader />}
            <SessionOverviewButton vertical />
            <div
                ref={scrollContainerRef}
                className="relative flex min-h-0 flex-col overflow-y-auto"
                onDragOver={(event) => {
                    event.preventDefault();
                    updateScrollFromDragY(event.clientY);
                    if (event.target === event.currentTarget) {
                        setDropIndex(orderedTabIds.length);
                        setDropLineTop(event.currentTarget.scrollHeight);
                    }
                }}
                onDrop={(event) => {
                    event.preventDefault();
                    if (dropIndex != null) {
                        reorder(dropIndex);
                    }
                    clearDragState();
                }}
            >
                {renderOrderedTabIds.map((tabId, index) => {
                    const isActive = tabId === highlightTabId;
                    const isHovered = tabId === hoveredTabId;
                    const isLast = index === renderOrderedTabIds.length - 1;
                    const nextTabId = renderOrderedTabIds[index + 1];
                    const isNextActive = nextTabId === highlightTabId;
                    const isNextHovered = nextTabId === hoveredTabId;
                    return (
                        <div key={tabId}>
                            <VTabWrapper
                                tabId={tabId}
                                active={isActive}
                                showDivider={
                                    !isActive &&
                                    !isNextActive &&
                                    !isHovered &&
                                    !isNextHovered &&
                                    !(isLast && isNewTabHovered)
                                }
                                isDragging={dragTabId === tabId}
                                isReordering={dragTabId != null}
                                hoverResetVersion={hoverResetVersion}
                                index={index}
                                onSelect={() => {
                                    // R9.1: 乐观高亮，主栏 active 立即跟随点击
                                    setOptimisticActiveTab(tabId);
                                    markTabOpened(tabId);
                                    env.electron.setActiveTab(tabId);
                                }}
                                onClose={() =>
                                    fireAndForget(async () => {
                                        if (tabId === activeTabId && !(await confirmCurrentTabClose())) {
                                            return;
                                        }
                                        if (!(await confirmCloseTabIfHasContent(tabId))) {
                                            return;
                                        }
                                        await env.electron.closeTab(workspace.oid, tabId, false);
                                    })
                                }
                                onRename={(newName) =>
                                    fireAndForget(() => env.rpc.UpdateTabNameCommand(TabRpcClient, tabId, newName))
                                }
                                onDragStart={(event) => {
                                    didResetHoverForDragRef.current = false;
                                    dragSourceRef.current = tabId;
                                    event.dataTransfer.effectAllowed = "move";
                                    event.dataTransfer.setData("text/plain", tabId);
                                    setDragTabId(tabId);
                                    setDropIndex(index);
                                    setDropLineTop(event.currentTarget.offsetTop);
                                }}
                                onDragOver={(event) => {
                                    event.preventDefault();
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    const relativeY = event.clientY - rect.top;
                                    const midpoint = event.currentTarget.offsetHeight / 2;
                                    const insertBefore = relativeY < midpoint;
                                    setDropIndex(insertBefore ? index : index + 1);
                                    setDropLineTop(
                                        insertBefore
                                            ? event.currentTarget.offsetTop
                                            : event.currentTarget.offsetTop + event.currentTarget.offsetHeight
                                    );
                                }}
                                onDrop={(event) => {
                                    event.preventDefault();
                                    if (dropIndex != null) {
                                        reorder(dropIndex);
                                    }
                                    clearDragState();
                                }}
                                onDragEnd={clearDragState}
                                onHoverChanged={(isHovered) => setHoveredTabId(isHovered ? tabId : null)}
                                collapseSwitchTarget={isActive ? collapseSwitchTarget : undefined}
                            />
                        </div>
                    );
                })}
                {dragTabId != null && dropIndex != null && dropLineTop != null && (
                    <div
                        className="pointer-events-none absolute left-0 right-0 border-t-2 border-accent/80"
                        style={{ top: dropLineTop, transform: "translateY(-1px)" }}
                    />
                )}
            </div>
            <div className="flex h-9 w-full shrink-0 items-center">
                <TabMoreMenu
                    tabIds={orderedTabIds}
                    placement="top-start"
                    variant="vertical"
                    onOpenChange={setIsMoreMenuOpen}
                    onActivateTab={(tabId) => {
                        markTabOpened(tabId);
                        env.electron.setActiveTab(tabId);
                    }}
                    onCloseTab={closeVTab}
                    onNewTab={() => env.electron.createTab()}
                    onCollapseInactive={() => {
                        const targets = collectVTabCollapseTargets();
                        collapseTabIds(targets);
                        // 收起后主栏宽度不变, 但 hidden 组内容会消失; 直接触发一次 hover reset
                        // 让 max-h-0 过渡正常播放.
                        setHoverResetVersion((version) => version + 1);
                    }}
                />
                <button
                    type="button"
                    className="group relative flex h-full w-9 shrink-0 cursor-pointer items-center justify-center text-xs text-secondary/60 transition-colors hover:text-primary select-none"
                    onClick={() => env.electron.createTab()}
                    onMouseEnter={() => setIsNewTabHovered(true)}
                    onMouseLeave={() => setIsNewTabHovered(false)}
                    aria-label={t("tab:tab.newTab")}
                    title={t("tab:tab.newTab")}
                    style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
                >
                    <div className="pointer-events-none absolute inset-x-1 inset-y-[4px] rounded-sm bg-transparent transition-colors group-hover:bg-hover" />
                    <i className="fa fa-solid fa-plus relative" style={{ fontSize: "10px" }} />
                </button>
            </div>
        </div>
    );
}
