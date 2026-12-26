// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { getTabBadgeAtom } from "@/app/store/badge";
import { getTabAgentStatusEntriesAtom, getTabsWithUnreadDotsAtom } from "@/app/agent-status/agent-status-tab-aggregate";
import type { TabAgentStatusEntry, TabAgentStatusDot } from "@/app/agent-status/agent-status-tab-aggregate";
import { refocusNode } from "@/app/store/global";
import { getTabModelByTabId } from "@/app/store/tab-model";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { WaveEnv, WaveEnvSubset, useWaveEnv } from "@/app/waveenv/waveenv";
import { Button } from "@/element/button";
import { validateCssColor } from "@/util/color-validator";
import { fireAndForget } from "@/util/util";
import clsx from "clsx";
import { useAtomValue } from "jotai";
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { makeORef } from "../store/wos";
import { openedThisLaunchTabIdsAtom, wasTabOpenedThisLaunch } from "./tab-open-state";
import { useInfoCardHover, InfoCardPortal } from "@/app/element/info-card/info-card-hover";
import { TabInfoCard } from "./tab-info-card";
import "./tab.scss";
import { TabBadges } from "./tabbadges";
import { normalizeTabAgentStatusMode, TabAgentStatusModeConfigKey, type TabAgentStatusMode } from "./tab-agent-status-mode";
import { avatarBudgetForWidth, MaxTabNameLength, normalizeTabWidthMode } from "./tab-width";
import { openTabModePicker } from "./tab-mode-picker-host";
import { buildTabContextMenu } from "./tabcontextmenu";

export type TabEnv = WaveEnvSubset<{
    electron: {
        moveTabToNewWindow: WaveEnv["electron"]["moveTabToNewWindow"];
        moveTabBack: WaveEnv["electron"]["moveTabBack"];
        /** 收起激活 Tab 时先把激活态切给相邻 Tab (见 pickCollapseSwitchTarget). */
        setActiveTab: WaveEnv["electron"]["setActiveTab"];
    };
    rpc: {
        ActivityCommand: WaveEnv["rpc"]["ActivityCommand"];
        SetConfigCommand: WaveEnv["rpc"]["SetConfigCommand"];
        SetMetaCommand: WaveEnv["rpc"]["SetMetaCommand"];
        UpdateTabNameCommand: WaveEnv["rpc"]["UpdateTabNameCommand"];
    };
    atoms: {
        fullConfigAtom: WaveEnv["atoms"]["fullConfigAtom"];
    };
    wos: WaveEnv["wos"];
    getSettingsKeyAtom: WaveEnv["getSettingsKeyAtom"];
    showContextMenu: WaveEnv["showContextMenu"];
}>;

interface TabVProps {
    tabId: string;
    tabName: string;
    active: boolean;
    showDivider: boolean;
    isDragging: boolean;
    tabWidth: number;
    isNew: boolean;
    unopenedThisLaunch: boolean;
    isSwitching?: boolean;
    hidden?: boolean;
    badges?: Badge[] | null;
    agentDots?: TabAgentStatusDot[] | null;
    agentStatuses?: TabAgentStatusEntry[] | null;
    agentStatusMode?: TabAgentStatusMode;
    maxAgentTokens?: number;
    flagColor?: string | null;
    onClick: () => void;
    onClose: (event: React.MouseEvent<HTMLButtonElement, MouseEvent> | null) => void;
    onDragStart: (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
    onContextMenu: (e: React.MouseEvent<HTMLDivElement>) => void;
    onRename: (newName: string) => void;
    /** Optional ref that TabV populates with a startRename() function for external callers */
    renameRef?: React.RefObject<(() => void) | null>;
    /** 所属 workspace 的 id（用于 Tab 悬浮卡）。 */
    workspaceId?: string;
}

const TabV = forwardRef<HTMLDivElement, TabVProps>((props, ref) => {
    const {
        tabId,
        tabName,
        active,
        showDivider,
        isDragging,
        tabWidth,
        isNew,
        unopenedThisLaunch,
        isSwitching = false,
        hidden: isHidden = false,
        badges,
        agentDots,
        agentStatuses,
        agentStatusMode,
        maxAgentTokens,
        flagColor,
        onClick,
        onClose,
        onDragStart,
        onContextMenu,
        onRename,
        renameRef,
        workspaceId,
    } = props;
    const { t } = useTranslation("tab");
    const truncateTabName = (name: string) => [...(name ?? "")].slice(0, MaxTabNameLength).join("");
    const displayName = truncateTabName(tabName);
    const [originalName, setOriginalName] = useState(displayName);
    const [isEditable, setIsEditable] = useState(false);

    const editableRef = useRef<HTMLDivElement>(null);
    const editableTimeoutRef = useRef<NodeJS.Timeout>(null);
    const tabRef = useRef<HTMLDivElement>(null);
    const hover = useInfoCardHover({ placement: "bottom", targetRef: tabRef, hideDelayMs: 200 });

    useImperativeHandle(ref, () => tabRef.current as HTMLDivElement);

    useEffect(() => {
        setOriginalName(truncateTabName(tabName));
    }, [tabName]);

    useEffect(() => {
        return () => {
            if (editableTimeoutRef.current) {
                clearTimeout(editableTimeoutRef.current);
            }
        };
    }, []);

    const selectEditableText = useCallback(() => {
        if (!editableRef.current) {
            return;
        }
        editableRef.current.focus();
        const range = document.createRange();
        const selection = window.getSelection();
        if (!selection) {
            return;
        }
        range.selectNodeContents(editableRef.current);
        selection.removeAllRanges();
        selection.addRange(range);
    }, []);

    const startRename = useCallback(() => {
        setIsEditable(true);
        editableTimeoutRef.current = setTimeout(() => {
            selectEditableText();
        }, 50);
    }, [selectEditableText]);

    const handleRenameTab: React.MouseEventHandler<HTMLDivElement> = useCallback(
        (event) => {
            event?.stopPropagation();
            startRename();
        },
        [startRename]
    );

    // Expose startRename to external callers (e.g. context menu in TabInner)
    if (renameRef != null) {
        renameRef.current = startRename;
    }

    const handleBlur = () => {
        if (!editableRef.current) return;
        let newText = editableRef.current.innerText.trim();
        newText = newText || originalName;
        editableRef.current.innerText = newText;
        setIsEditable(false);
        onRename(newText);
    };

    const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = (event) => {
        // IME 合成期守卫（三口径，同 tag-editor / editable-title / inline-rename-input / modal）：
        // 中文输入法确认候选的 Enter 会被当成「提交重命名」把半成品拼音写进 Tab 名，
        // 取消候选的 Escape 会被当成「还原+退出」——一律交回输入法处理。
        const native = event.nativeEvent as KeyboardEvent & { isComposing?: boolean };
        if (native?.isComposing || event.keyCode === 229 || (event.key as string) === "Process") {
            return;
        }
        if ((event.metaKey || event.ctrlKey) && event.key === "a") {
            event.preventDefault();
            selectEditableText();
            return;
        }
        if (!editableRef.current) return;
        const curLen = Array.from(editableRef.current.innerText).length;
        if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            if (editableRef.current.innerText.trim() === "") {
                editableRef.current.innerText = originalName;
            }
            editableRef.current.blur();
        } else if (event.key === "Escape") {
            editableRef.current.innerText = originalName;
            editableRef.current.blur();
            event.preventDefault();
            event.stopPropagation();
        } else if (curLen >= MaxTabNameLength && !["Backspace", "Delete", "ArrowLeft", "ArrowRight"].includes(event.key)) {
            const selection = window.getSelection();
            if (!selection || selection.isCollapsed) {
                event.preventDefault();
                event.stopPropagation();
            }
        }
    };

    useEffect(() => {
        if (tabRef.current && isNew) {
            const initialWidth = `${(tabWidth / 3) * 2}px`;
            tabRef.current.style.setProperty("--initial-tab-width", initialWidth);
            tabRef.current.style.setProperty("--final-tab-width", `${tabWidth}px`);
        }
    }, [isNew, tabWidth]);

    const handleMouseDownOnClose = (event: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
        event.stopPropagation();
    };

    return (
        <div
            ref={tabRef}
            className={clsx("tab", {
                active,
                dragging: isDragging,
                "new-tab": isNew,
                "unopened-this-launch": unopenedThisLaunch,
                "is-switching": isSwitching,
                hidden: isHidden,
            })}
            onMouseDown={onDragStart}
            onClick={onClick}
            onContextMenu={onContextMenu}
            {...hover.targetProps}
            data-tab-id={tabId}
            data-agent-status-mode={agentStatusMode}
            data-agent-count={agentStatuses?.length ?? 0}
        >
            {showDivider && <div className="tab-divider" />}
            <div className="tab-inner">
                <div
                    ref={editableRef}
                    className={clsx("name", { focused: isEditable })}
                    contentEditable={isEditable}
                    onDoubleClick={handleRenameTab}
                    onBlur={handleBlur}
                    onKeyDown={handleKeyDown}
                    suppressContentEditableWarning={true}
                >
                    {displayName}
                </div>
                <TabBadges
                    badges={badges}
                    agentDots={agentDots}
                    agentStatuses={agentStatuses}
                    agentStatusMode={agentStatusMode}
                    maxAgentTokens={maxAgentTokens}
                    flagColor={flagColor}
                />
                <Button
                    className="ghost grey close"
                    onClick={onClose}
                    onMouseDown={handleMouseDownOnClose}
                    title={t("tab:tab.closeTab")}
                >
                    <i className="fa fa-solid fa-xmark" />
                </Button>
            </div>
            <InfoCardPortal hover={hover}>
                <TabInfoCard tabId={tabId} workspaceId={workspaceId} />
            </InfoCardPortal>
        </div>
    );
});

TabV.displayName = "TabV";

interface TabProps {
    id: string;
    active: boolean;
    showDivider: boolean;
    isDragging: boolean;
    tabWidth: number;
    isNew: boolean;
    isSwitching?: boolean;
    hidden?: boolean;
    /** 所属 workspace 的 id（用于 Tab 悬浮卡的 workspace 图标/颜色/名称）。 */
    workspaceId?: string;
    onSelect: () => void;
    onClose: (event: React.MouseEvent<HTMLButtonElement, MouseEvent> | null) => void;
    onDragStart: (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
    onLoaded: () => void;
    /** 收起本 (激活) Tab 时应先切到的 Tab；由 TabBar 按物理顺序解析后下传。 */
    collapseSwitchTarget?: string | null;
}

const TabInner = forwardRef<HTMLDivElement, TabProps>((props, ref) => {
    const { id, active, showDivider, isDragging, tabWidth, isNew, isSwitching = false, hidden: isHidden, workspaceId, onLoaded, onSelect, onClose, onDragStart, collapseSwitchTarget } = props;
    const env = useWaveEnv<TabEnv>();
    const [tabData, _] = env.wos.useWaveObjectValue<Tab>(makeORef("tab", id));
    const badges = useAtomValue(getTabBadgeAtom(id, env));
    // C 层 agent-status：未阅判定仍走旧 atom；B / C / G 展示走全量 entries。
    const agentStatuses = useAtomValue(getTabAgentStatusEntriesAtom(id));
    const agentStatusMode = normalizeTabAgentStatusMode(
        useAtomValue(env.getSettingsKeyAtom(TabAgentStatusModeConfigKey))
    );
    const tabWidthMode = normalizeTabWidthMode(useAtomValue(env.getSettingsKeyAtom("tab:width")));
    const openedThisLaunchTabIds = useAtomValue(openedThisLaunchTabIdsAtom);
    const unreadTabsAtom = useMemo(() => getTabsWithUnreadDotsAtom([id]), [id]);
    const unreadTabIds = useAtomValue(unreadTabsAtom);

    const rawFlagColor = tabData?.meta?.["tab:flagcolor"];
    const unopenedThisLaunch = !wasTabOpenedThisLaunch(openedThisLaunchTabIds, id);
    let flagColor: string | null = null;
    if (rawFlagColor) {
        try {
            validateCssColor(rawFlagColor);
            flagColor = rawFlagColor;
        } catch {
            flagColor = null;
        }
    }

    const loadedRef = useRef(false);
    const renameRef = useRef<(() => void) | null>(null);
    const tabModel = getTabModelByTabId(id, env);

    useEffect(() => {
        if (!loadedRef.current) {
            onLoaded();
            loadedRef.current = true;
        }
    }, [onLoaded]);

    useEffect(() => {
        const cb = () => renameRef.current?.();
        tabModel.startRenameCallback = cb;
        return () => {
            if (tabModel.startRenameCallback === cb) {
                tabModel.startRenameCallback = null;
            }
        };
    }, [tabModel]);

    const handleTabClick = () => {
        onSelect();
    };

    const handleContextMenu = useCallback(
        (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
            e.preventDefault();
            // 原生菜单 click  IPC 回传时 React 事件已失效——现在同步捕获坐标。
            const anchor = { x: e.clientX, y: e.clientY };
            const menu = buildTabContextMenu(id, renameRef, onClose, env, {
                active,
                hasUnreadDot: unreadTabIds.has(id),
                switchTargetTabId: collapseSwitchTarget,
            }, {
                anchor,
                openStatusPicker: (a) => openTabModePicker(a.x, a.y),
            });
            env.showContextMenu(menu, e);
        },
        [id, onClose, env, active, unreadTabIds, collapseSwitchTarget]
    );

    const handleRename = useCallback(
        (newName: string) => {
            fireAndForget(() => env.rpc.UpdateTabNameCommand(TabRpcClient, id, newName));
            setTimeout(() => refocusNode(null), 10);
        },
        [id, env]
    );

    return (
        <TabV
            ref={ref}
            tabId={id}
            tabName={tabData?.name ?? ""}
            active={active}
            showDivider={showDivider}
            isDragging={isDragging}
            tabWidth={tabWidth}
            isNew={isNew}
            unopenedThisLaunch={unopenedThisLaunch}
            isSwitching={isSwitching}
            hidden={isHidden}
            badges={badges}
            agentStatuses={agentStatuses}
            agentStatusMode={agentStatusMode}
            maxAgentTokens={avatarBudgetForWidth(tabWidthMode)}
            flagColor={flagColor}
            onClick={handleTabClick}
            onClose={onClose}
            onDragStart={onDragStart}
            onContextMenu={handleContextMenu}
            onRename={handleRename}
            renameRef={renameRef}
            workspaceId={workspaceId}
        />
    );
});
const Tab = memo(TabInner);
Tab.displayName = "Tab";

export { Tab, TabV };
