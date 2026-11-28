// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Singleton state for the Tab agent-status mode picker. Right-clicking a tab
 * ("Agent 状态显示…") calls `openTabModePicker({x, y})` with the captured
 * pointer position; one global `<TabModePickerHost />` at the app root renders
 * the floating panel with real mini-Tab previews.
 *
 * Native Electron menus cannot render custom views on macOS, so the choice
 * between the three encodings happens in this in-app floating panel.
 */

export type TabModePickerState = {
    anchor: { x: number; y: number };
} | null;

let pickerSnapshot: TabModePickerState = null;
const listeners = new Set<() => void>();

export function getTabModePickerSnapshot(): TabModePickerState {
    return pickerSnapshot;
}

function emit(): void {
    for (const listener of [...listeners]) {
        listener();
    }
}

export function subscribeTabModePicker(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function openTabModePicker(x: number, y: number): void {
    if (typeof window === "undefined") return;
    pickerSnapshot = { anchor: { x, y } };
    emit();
}

export function closeTabModePicker(): void {
    if (pickerSnapshot == null) return;
    pickerSnapshot = null;
    emit();
}
