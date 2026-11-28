// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Global mount point for the Tab agent-status mode picker (right-click
 * "Agent 状态显示…"). Shows three real mini-Tab previews so the user can see
 * what each encoding actually looks like instead of reading design codes
 * like "B / C / G".
 */

import type { TabAgentStatusEntry } from "@/app/agent-status/agent-status-tab-aggregate";
import type { AgentStatus, AgentDisplayState } from "@/app/agent-status/agent-status-types";
import type { AgentStatusView } from "@/app/agent-status/agent-status-view";
import { i18n } from "@/i18n/config";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useWaveEnv } from "@/app/waveenv/waveenv";
import { fireAndForget } from "@/util/util";
import {
    autoUpdate,
    FloatingPortal,
    offset,
    shift,
    useDismiss,
    useFloating,
    useInteractions,
} from "@floating-ui/react";
import { useAtomValue } from "jotai";
import { memo, useCallback, useMemo, useSyncExternalStore } from "react";
import { TabBadges } from "./tabbadges";
import { TabAgentStatusModeConfigKey, normalizeTabAgentStatusMode, type TabAgentStatusMode } from "./tab-agent-status-mode";
import { avatarBudgetForWidth, normalizeTabWidthMode, resolveTabMaxWidth } from "./tab-width";
import {
    closeTabModePicker,
    getTabModePickerSnapshot,
    subscribeTabModePicker,
} from "./tab-mode-picker-host";
import "./tab-mode-picker.scss";

const Modes: TabAgentStatusMode[] = ["avatars", "rail", "hybrid"];

// i18next 类型增强只接受资源里的字面量 key，不能用模板字符串拼。
const LabelKeys: Record<TabAgentStatusMode, "tab:contextMenu.agentStatusAvatars" | "tab:contextMenu.agentStatusRail" | "tab:contextMenu.agentStatusHybrid"> = {
    avatars: "tab:contextMenu.agentStatusAvatars",
    rail: "tab:contextMenu.agentStatusRail",
    hybrid: "tab:contextMenu.agentStatusHybrid",
};
const HintKeys: Record<TabAgentStatusMode, "tab:contextMenu.agentStatusHintAvatars" | "tab:contextMenu.agentStatusHintRail" | "tab:contextMenu.agentStatusHintHybrid"> = {
    avatars: "tab:contextMenu.agentStatusHintAvatars",
    rail: "tab:contextMenu.agentStatusHintRail",
    hybrid: "tab:contextMenu.agentStatusHintHybrid",
};

function previewEntry(blockId: string, state: AgentDisplayState, read: "seen" | "unread" = "unread"): TabAgentStatusEntry {
    const status: AgentStatus = {
        blockId,
        provider: blockId === "p1" ? "pi" : blockId === "p2" ? "codex" : "claude",
        state,
        phase: state === "working" ? "thinking" : "none",
        source: "manual",
        confidence: "high",
        updatedAt: Date.now(),
    };
    const view: AgentStatusView = {
        state,
        phase: status.phase,
        label: state,
        tone: state,
        read,
        elapsedText: "",
        title: `${state} — ${status.provider}`,
        ackable: read === "unread",
        inferred: false,
    };
    return { blockId, status, view, provider: status.provider, meta: null };
}

const PreviewEntries = [
    previewEntry("p1", "working"),
    previewEntry("p2", "done", "seen"),
    previewEntry("p3", "blocked"),
    previewEntry("p4", "idle", "seen"),
];

const ModeOption = memo(function ModeOption({
    mode,
    active,
    widthPx,
    budget,
    onPick,
}: {
    mode: TabAgentStatusMode;
    active: boolean;
    widthPx: number;
    budget: number;
    onPick: (mode: TabAgentStatusMode) => void;
}) {
    const labelKey = LabelKeys[mode];
    const hintKey = HintKeys[mode];
    return (
        <button
            type="button"
            className={`tab-mode-option${active ? " is-active" : ""}`}
            onClick={() => onPick(mode)}
            aria-pressed={active}
        >
            <div className="tab-mode-preview-wrap">
                <div className="tab-mode-preview" style={{ width: widthPx }}>
                    <span className="name">Tab</span>
                    <TabBadges
                        agentStatuses={PreviewEntries}
                        agentStatusMode={mode}
                        maxAgentTokens={budget}
                    />
                </div>
            </div>
            <div className="tab-mode-copy">
                <span className="tab-mode-label">{i18n.t(labelKey)}</span>
                <span className="tab-mode-hint">{i18n.t(hintKey)}</span>
            </div>
            <span className="tab-mode-check" aria-hidden="true">{active ? "✓" : ""}</span>
        </button>
    );
});

const TabModePickerHostInner = memo(function TabModePickerHostInner({
    anchor,
}: {
    anchor: { x: number; y: number };
}) {
    const env = useWaveEnv();
    const currentMode = normalizeTabAgentStatusMode(
        useAtomValue(env.getSettingsKeyAtom(TabAgentStatusModeConfigKey))
    );
    const widthMode = normalizeTabWidthMode(useAtomValue(env.getSettingsKeyAtom("tab:width")));
    const widthPx = resolveTabMaxWidth(widthMode);
    const budget = avatarBudgetForWidth(widthMode);

    // 虚拟锚点：右键坐标是纯数字，不是 DOM 元素。
    const reference = useMemo(
        () => ({
            getBoundingClientRect: () => ({
                x: anchor.x,
                y: anchor.y,
                top: anchor.y,
                bottom: anchor.y,
                left: anchor.x,
                right: anchor.x,
                width: 0,
                height: 0,
            }),
        }) as unknown as Element, // floating-ui 的 virtual reference：只有 getBoundingClientRect
        [anchor.x, anchor.y]
    );
    const { refs, floatingStyles, context } = useFloating({
        open: true,
        onOpenChange: (open) => {
            if (!open) closeTabModePicker();
        },
        placement: "bottom-start",
        middleware: [offset(6), shift({ padding: 12 })],
        whileElementsMounted: autoUpdate,
        elements: { reference },
    });
    const dismiss = useDismiss(context);
    const { getFloatingProps } = useInteractions([dismiss]);

    const pick = useCallback(
        (mode: TabAgentStatusMode) => {
            fireAndForget(() =>
                env.rpc.SetConfigCommand(TabRpcClient, { [TabAgentStatusModeConfigKey]: mode })
            );
            closeTabModePicker();
        },
        [env]
    );

    return (
        <FloatingPortal>
            <div
                ref={refs.setFloating}
                style={floatingStyles}
                className="tab-mode-picker"
                role="dialog"
                aria-label={i18n.t("tab:contextMenu.agentStatusPickerTitle")}
                {...getFloatingProps()}
            >
                <div className="tab-mode-picker-title">{i18n.t("tab:contextMenu.agentStatusPickerTitle")}</div>
                {Modes.map((mode) => (
                    <ModeOption
                        key={mode}
                        mode={mode}
                        active={currentMode === mode}
                        widthPx={widthPx}
                        budget={budget}
                        onPick={pick}
                    />
                ))}
            </div>
        </FloatingPortal>
    );
});

export function TabModePickerHost() {
    const state = useSyncExternalStore(
        subscribeTabModePicker,
        getTabModePickerSnapshot,
        getTabModePickerSnapshot
    );
    if (state == null) return null;
    return <TabModePickerHostInner anchor={state.anchor} />;
}
