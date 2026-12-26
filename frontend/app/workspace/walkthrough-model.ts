// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure model for the app-wide draggable AI Walkthrough Card (L65 Option 2 Step 1).
//
// Zero React / Jotai / Electron imports — directly unit-testable.
// Handles viewport clamping, edge snap/docking, persistence, breadcrumb state,
// replay detection, and structured "Ask AI about this step" context formatting.

export type WalkthroughVar = {
    name: string;
    value: string;
    prev?: string;
    changed?: boolean;
};

export type WalkthroughStep = {
    id: string;
    title?: string;
    file: string;
    line: number;
    endLine?: number;
    note?: string;
    explanation: string;
    vars?: WalkthroughVar[];
    timestamp?: string;
};

export type WalkthroughSession = {
    sessionId: string;
    title?: string;
    steps: WalkthroughStep[];
    /** Index of the newest/live step driven by the Agent. */
    currentIndex: number;
};

export type WalkthroughEventPayload = {
    action: "show" | "clear" | "goto";
    sessionId?: string;
    title?: string;
    step?: WalkthroughStep;
    index?: number;
    total?: number;
    steps?: WalkthroughStep[];
};

export type WalkthroughSnapEdge = "left" | "right" | "top" | "bottom" | null;

export type WalkthroughCardBounds = {
    x: number;
    y: number;
    width: number;
    height: number;
    minimized: boolean;
    snappedEdge: WalkthroughSnapEdge;
};

export type ViewportSize = {
    width: number;
    height: number;
};

export type StorageLike = {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
};

export const WALKTHROUGH_STORAGE_KEY = "snorkeling.walkthrough.cardBounds";
export const WALKTHROUGH_MIN_WIDTH = 320;
export const WALKTHROUGH_MAX_WIDTH = 640;
export const WALKTHROUGH_MIN_HEIGHT = 160;
export const WALKTHROUGH_MAX_HEIGHT = 520;
export const WALKTHROUGH_DEFAULT_WIDTH = 420;
export const WALKTHROUGH_DEFAULT_HEIGHT = 240;
export const WALKTHROUGH_VIEWPORT_MARGIN = 12;
export const WALKTHROUGH_SNAP_THRESHOLD = 22;

export function defaultWalkthroughBounds(viewport: ViewportSize): WalkthroughCardBounds {
    const width = Math.min(WALKTHROUGH_DEFAULT_WIDTH, Math.max(WALKTHROUGH_MIN_WIDTH, viewport.width - 24));
    const height = Math.min(WALKTHROUGH_DEFAULT_HEIGHT, Math.max(WALKTHROUGH_MIN_HEIGHT, viewport.height - 24));
    return clampWalkthroughBounds(
        {
            x: viewport.width - width - 20,
            y: viewport.height - height - 28,
            width,
            height,
            minimized: false,
            snappedEdge: null,
        },
        viewport
    );
}

export function clampWalkthroughBounds(bounds: WalkthroughCardBounds, viewport: ViewportSize): WalkthroughCardBounds {
    const vw = Math.max(360, viewport.width);
    const vh = Math.max(240, viewport.height);
    const width = Math.min(WALKTHROUGH_MAX_WIDTH, Math.max(WALKTHROUGH_MIN_WIDTH, Math.round(bounds.width)));
    const height = Math.min(WALKTHROUGH_MAX_HEIGHT, Math.max(WALKTHROUGH_MIN_HEIGHT, Math.round(bounds.height)));
    const effW = bounds.minimized ? Math.min(260, vw - WALKTHROUGH_VIEWPORT_MARGIN * 2) : width;
    const effH = bounds.minimized ? 36 : height;
    const maxX = Math.max(WALKTHROUGH_VIEWPORT_MARGIN, vw - effW - WALKTHROUGH_VIEWPORT_MARGIN);
    const maxY = Math.max(WALKTHROUGH_VIEWPORT_MARGIN, vh - effH - WALKTHROUGH_VIEWPORT_MARGIN);
    const x = Math.min(maxX, Math.max(WALKTHROUGH_VIEWPORT_MARGIN, Math.round(bounds.x)));
    const y = Math.min(maxY, Math.max(WALKTHROUGH_VIEWPORT_MARGIN, Math.round(bounds.y)));
    return { ...bounds, x, y, width, height };
}

export function detectSnapEdge(
    bounds: WalkthroughCardBounds,
    viewport: ViewportSize,
    threshold: number = WALKTHROUGH_SNAP_THRESHOLD
): WalkthroughSnapEdge {
    const effW = bounds.minimized ? 220 : bounds.width;
    const effH = bounds.minimized ? 36 : bounds.height;
    const leftDist = bounds.x;
    const rightDist = viewport.width - (bounds.x + effW);
    const topDist = bounds.y;
    const bottomDist = viewport.height - (bounds.y + effH);
    const candidates: Array<{ edge: Exclude<WalkthroughSnapEdge, null>; dist: number }> = [
        { edge: "left", dist: leftDist },
        { edge: "right", dist: rightDist },
        { edge: "top", dist: topDist },
        { edge: "bottom", dist: bottomDist },
    ];
    candidates.sort((a, b) => a.dist - b.dist);
    return candidates[0].dist <= threshold ? candidates[0].edge : null;
}

export function applySnapBounds(
    bounds: WalkthroughCardBounds,
    edge: WalkthroughSnapEdge,
    viewport: ViewportSize
): WalkthroughCardBounds {
    if (edge == null) {
        return clampWalkthroughBounds({ ...bounds, snappedEdge: null }, viewport);
    }
    const effW = bounds.minimized ? 220 : bounds.width;
    const effH = bounds.minimized ? 36 : bounds.height;
    const next: WalkthroughCardBounds = { ...bounds, snappedEdge: edge };
    if (edge === "left") next.x = WALKTHROUGH_VIEWPORT_MARGIN;
    if (edge === "right") next.x = viewport.width - effW - WALKTHROUGH_VIEWPORT_MARGIN;
    if (edge === "top") next.y = WALKTHROUGH_VIEWPORT_MARGIN;
    if (edge === "bottom") next.y = viewport.height - effH - WALKTHROUGH_VIEWPORT_MARGIN;
    return clampWalkthroughBounds(next, viewport);
}

export function readWalkthroughBounds(storage: StorageLike | null, viewport: ViewportSize): WalkthroughCardBounds {
    const fallback = defaultWalkthroughBounds(viewport);
    if (storage == null) return fallback;
    try {
        const raw = storage.getItem(WALKTHROUGH_STORAGE_KEY);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw) as Partial<WalkthroughCardBounds>;
        if (parsed == null || typeof parsed !== "object") return fallback;
        const edge: WalkthroughSnapEdge =
            parsed.snappedEdge === "left" ||
            parsed.snappedEdge === "right" ||
            parsed.snappedEdge === "top" ||
            parsed.snappedEdge === "bottom"
                ? parsed.snappedEdge
                : null;
        return clampWalkthroughBounds(
            {
                x: typeof parsed.x === "number" && Number.isFinite(parsed.x) ? parsed.x : fallback.x,
                y: typeof parsed.y === "number" && Number.isFinite(parsed.y) ? parsed.y : fallback.y,
                width: typeof parsed.width === "number" && Number.isFinite(parsed.width) ? parsed.width : fallback.width,
                height: typeof parsed.height === "number" && Number.isFinite(parsed.height) ? parsed.height : fallback.height,
                minimized: parsed.minimized === true,
                snappedEdge: edge,
            },
            viewport
        );
    } catch {
        return fallback;
    }
}

export function writeWalkthroughBounds(storage: StorageLike | null, bounds: WalkthroughCardBounds): void {
    if (storage == null) return;
    try {
        storage.setItem(WALKTHROUGH_STORAGE_KEY, JSON.stringify(bounds));
    } catch {
        // Ignore storage quota/access errors.
    }
}

export function stepBasename(filePath: string): string {
    if (!filePath) return "";
    const parts = filePath.replace(/\\/g, "/").split("/");
    return parts[parts.length - 1] || filePath;
}

export function stepLocationLabel(step: Pick<WalkthroughStep, "file" | "line">): string {
    const base = stepBasename(step.file);
    return step.line > 0 ? `${base}:${step.line}` : base;
}

export function formatWalkthroughAskContext(step: WalkthroughStep, index: number, total: number): string {
    const lines = [
        `[${index + 1}/${total}] ${step.file}${step.line > 0 ? `:${step.line}` : ""}${step.title ? ` — ${step.title}` : ""}`,
        step.explanation,
    ];
    if (step.vars && step.vars.length > 0) {
        const varText = step.vars
            .map((v) => (v.prev != null && v.prev !== "" ? `${v.name}: ${v.prev} -> ${v.value}` : `${v.name}: ${v.value}`))
            .join(", ");
        lines.push(`Vars: ${varText}`);
    }
    return lines.join("\n");
}

export function upsertWalkthroughSession(
    prev: WalkthroughSession | null,
    payload: WalkthroughEventPayload
): { session: WalkthroughSession | null; viewIndex: number } {
    if (payload.action === "clear") {
        return { session: null, viewIndex: 0 };
    }
    if (payload.action === "goto") {
        if (!prev || prev.steps.length === 0) {
            return { session: prev, viewIndex: 0 };
        }
        const idx = Math.max(0, Math.min(prev.steps.length - 1, payload.index ?? prev.currentIndex));
        return { session: prev, viewIndex: idx };
    }
    // action === "show"
    if (payload.steps && payload.steps.length > 0) {
        const idx = Math.max(0, Math.min(payload.steps.length - 1, payload.index ?? payload.steps.length - 1));
        return {
            session: {
                sessionId: payload.sessionId || prev?.sessionId || "default",
                title: payload.title ?? prev?.title,
                steps: payload.steps,
                currentIndex: idx,
            },
            viewIndex: idx,
        };
    }
    if (!payload.step) {
        return { session: prev, viewIndex: prev?.currentIndex ?? 0 };
    }
    const sid = payload.sessionId || prev?.sessionId || "default";
    const sameSession = prev != null && prev.sessionId === sid;
    const baseSteps = sameSession ? [...prev.steps] : [];
    const existingIdx = baseSteps.findIndex((s) => s.id === payload.step!.id);
    let nextIdx: number;
    if (existingIdx >= 0) {
        baseSteps[existingIdx] = payload.step;
        nextIdx = existingIdx;
    } else if (payload.index != null && payload.index >= 0 && payload.index < baseSteps.length) {
        baseSteps[payload.index] = payload.step;
        nextIdx = payload.index;
    } else {
        baseSteps.push(payload.step);
        nextIdx = baseSteps.length - 1;
    }
    return {
        session: {
            sessionId: sid,
            title: payload.title ?? (sameSession ? prev?.title : undefined),
            steps: baseSteps,
            currentIndex: nextIdx,
        },
        viewIndex: nextIdx,
    };
}
