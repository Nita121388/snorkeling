// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// App-wide draggable, edge-snappable, resizable AI Walkthrough Card (L65 Option 2 Step 1).
//
// Mounted once at Workspace level (outside individual blocks & tabs) so the card stays
// parked wherever the user drags it while jumping between `fileutil.go`, `preview-model.tsx`,
// or even across tabs. Renders `null` (0px) when no walkthrough session is active.

import { getApi } from "@/app/store/global";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import * as React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    applySnapBounds,
    clampWalkthroughBounds,
    detectSnapEdge,
    formatWalkthroughAskContext,
    readWalkthroughBounds,
    stepLocationLabel,
    WALKTHROUGH_MIN_HEIGHT,
    WALKTHROUGH_MIN_WIDTH,
    writeWalkthroughBounds,
    type WalkthroughCardBounds,
    type WalkthroughSnapEdge,
} from "./walkthrough-model";
import {
    clearWalkthrough,
    initWalkthroughSubscription,
    jumpToWalkthroughStep,
    setWalkthroughViewIndex,
    walkthroughSessionAtom,
    walkthroughViewIndexAtom,
} from "./walkthrough-store";

function getViewport() {
    if (typeof window === "undefined") {
        return { width: 1280, height: 800 };
    }
    return { width: window.innerWidth, height: window.innerHeight };
}

function getStorage() {
    if (typeof window === "undefined") return null;
    try {
        return window.localStorage ?? null;
    } catch {
        return null;
    }
}

export function WalkthroughCard(): React.JSX.Element | null {
    const { t } = useTranslation("workspace");
    const session = useAtomValue(walkthroughSessionAtom);
    const viewIndex = useAtomValue(walkthroughViewIndexAtom);

    const [bounds, setBounds] = useState<WalkthroughCardBounds>(() =>
        readWalkthroughBounds(getStorage(), getViewport())
    );
    const [snapHint, setSnapHint] = useState<WalkthroughSnapEdge>(null);
    const [copied, setCopied] = useState(false);

    const dragRef = useRef<{
        mode: "move" | "resize";
        startX: number;
        startY: number;
        orig: WalkthroughCardBounds;
    } | null>(null);

    useEffect(() => {
        initWalkthroughSubscription();
    }, []);

    // Keep card inside viewport on window resize.
    useEffect(() => {
        const onResize = () => {
            setBounds((prev) => clampWalkthroughBounds(prev, getViewport()));
        };
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    // Persist bounds whenever they settle (not during every drag frame).
    const persistBounds = useCallback((next: WalkthroughCardBounds) => {
        writeWalkthroughBounds(getStorage(), next);
    }, []);

    // Keyboard navigation when a walkthrough is visible: Alt+Left / Alt+Right.
    useEffect(() => {
        if (!session || session.steps.length <= 1) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (!e.altKey || e.ctrlKey || e.metaKey) return;
            if (e.key === "ArrowLeft") {
                e.preventDefault();
                setWalkthroughViewIndex(viewIndex - 1);
            } else if (e.key === "ArrowRight") {
                e.preventDefault();
                setWalkthroughViewIndex(viewIndex + 1);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [session, viewIndex]);

    const beginDrag = useCallback(
        (mode: "move" | "resize", e: React.PointerEvent) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            const startBounds = bounds;
            dragRef.current = {
                mode,
                startX: e.clientX,
                startY: e.clientY,
                orig: startBounds,
            };

            const onMove = (ev: PointerEvent) => {
                const drag = dragRef.current;
                if (!drag) return;
                const dx = ev.clientX - drag.startX;
                const dy = ev.clientY - drag.startY;
                const vp = getViewport();
                if (drag.mode === "move") {
                    const moved = clampWalkthroughBounds(
                        { ...drag.orig, x: drag.orig.x + dx, y: drag.orig.y + dy, snappedEdge: null },
                        vp
                    );
                    setBounds(moved);
                    setSnapHint(detectSnapEdge(moved, vp));
                } else {
                    const resized = clampWalkthroughBounds(
                        {
                            ...drag.orig,
                            width: Math.max(WALKTHROUGH_MIN_WIDTH, drag.orig.width + dx),
                            height: Math.max(WALKTHROUGH_MIN_HEIGHT, drag.orig.height + dy),
                            snappedEdge: null,
                        },
                        vp
                    );
                    setBounds(resized);
                }
            };

            const onUp = () => {
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
                const drag = dragRef.current;
                dragRef.current = null;
                setSnapHint(null);
                if (!drag) return;
                setBounds((cur) => {
                    const vp = getViewport();
                    const finalBounds =
                        drag.mode === "move" ? applySnapBounds(cur, detectSnapEdge(cur, vp), vp) : cur;
                    persistBounds(finalBounds);
                    return finalBounds;
                });
            };

            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
        },
        [bounds, persistBounds]
    );

    const toggleMinimize = useCallback(() => {
        setBounds((prev) => {
            const next = clampWalkthroughBounds({ ...prev, minimized: !prev.minimized }, getViewport());
            persistBounds(next);
            return next;
        });
    }, [persistBounds]);

    if (!session || session.steps.length === 0) {
        return null;
    }

    const safeIndex = Math.max(0, Math.min(session.steps.length - 1, viewIndex));
    const step = session.steps[safeIndex];
    const total = session.steps.length;
    const isReplay = safeIndex !== session.currentIndex;
    const locLabel = stepLocationLabel(step);

    const handleAskCopy = () => {
        const text = formatWalkthroughAskContext(step, safeIndex, total);
        if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(text).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
            });
        }
    };

    const handleOpenVSCode = () => {
        if (!step.file) return;
        fireAndForget(async () => {
            try {
                await getApi().openInVSCode(step.file);
            } catch {
                // ignore
            }
        });
    };

    const snapGuide = snapHint != null && (
        <div
            data-testid={`walkthrough-snap-${snapHint}`}
            className={cn(
                "fixed pointer-events-none z-[89] rounded-lg border-2 border-[var(--accent-color)] bg-[rgb(from_var(--accent-color)_r_g_b_/_0.08)]",
                snapHint === "left" && "left-2 top-12 bottom-12 w-[360px] max-w-[40vw]",
                snapHint === "right" && "right-2 top-12 bottom-12 w-[360px] max-w-[40vw]",
                snapHint === "top" && "top-2 left-12 right-12 h-[180px]",
                snapHint === "bottom" && "bottom-2 left-12 right-12 h-[200px]"
            )}
        />
    );

    if (bounds.minimized) {
        return (
            <>
                {snapGuide}
                <div
                    data-testid="walkthrough-card-pill"
                    style={{ left: bounds.x, top: bounds.y }}
                    onPointerDown={(e) => beginDrag("move", e)}
                    onDoubleClick={toggleMinimize}
                    className="fixed z-[90] flex items-center gap-2 rounded-full border border-[var(--accent-color)] bg-[var(--overlay-bg-color)] px-3 py-1.5 text-xs text-[var(--main-text-color)] shadow-[0_12px_32px_var(--modal-shadow-color)] cursor-grab active:cursor-grabbing select-none"
                >
                    <span className="text-[11px] opacity-60">⋮⋮</span>
                    <span className="font-mono text-[11px] text-[var(--accent-color)]">
                        {safeIndex + 1}/{total}
                    </span>
                    <span className="max-w-[140px] truncate font-mono text-[11px]">{locLabel}</span>
                    <button
                        type="button"
                        data-testid="walkthrough-expand-btn"
                        aria-label={t("workspace:walkthrough.expand")}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={toggleMinimize}
                        className="rounded px-1 text-[11px] text-secondary hover:text-white cursor-pointer"
                    >
                        ▢
                    </button>
                </div>
            </>
        );
    }

    return (
        <>
            {snapGuide}
            <div
                data-testid="walkthrough-card"
                data-step-index={safeIndex}
                data-snapped-edge={bounds.snappedEdge ?? ""}
                style={{ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }}
                className="fixed z-[90] flex flex-col rounded-xl border border-[var(--border-color)] bg-[var(--overlay-bg-color)] text-[var(--main-text-color)] shadow-[0_18px_48px_var(--modal-shadow-color)] overflow-hidden"
            >
                {/* Header (drag handle) */}
                <div
                    data-testid="walkthrough-drag-handle"
                    onPointerDown={(e) => beginDrag("move", e)}
                    onDoubleClick={toggleMinimize}
                    className="flex items-center gap-2 px-3 py-2 border-b border-[var(--border-color)] bg-[var(--surface-soft-color)] cursor-grab active:cursor-grabbing select-none shrink-0"
                >
                    <span className="text-[11px] text-muted" title={t("workspace:walkthrough.dragHint")}>
                        ⋮⋮
                    </span>
                    <span className="rounded-full px-1.5 py-0.5 font-mono text-[10.5px] font-semibold bg-[rgb(from_var(--accent-color)_r_g_b_/_0.16)] text-[var(--accent-color)] tabular-nums">
                        {safeIndex + 1}/{total}
                    </span>
                    <button
                        type="button"
                        data-testid="walkthrough-location-btn"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => void jumpToWalkthroughStep(step)}
                        className="min-w-0 truncate font-mono text-[11.5px] font-semibold hover:underline cursor-pointer text-left"
                        title={step.file}
                    >
                        {locLabel}
                    </button>
                    {isReplay && (
                        <button
                            type="button"
                            data-testid="walkthrough-replay-badge"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => setWalkthroughViewIndex(session.currentIndex)}
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[rgb(from_var(--warning-color)_r_g_b_/_0.18)] text-[var(--warning-color)] cursor-pointer"
                            title={t("workspace:walkthrough.backToLive")}
                        >
                            {t("workspace:walkthrough.replayBadge")}
                        </button>
                    )}
                    <div className="ml-auto flex items-center gap-1 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
                        <button
                            type="button"
                            data-testid="walkthrough-minimize-btn"
                            aria-label={t("workspace:walkthrough.minimize")}
                            onClick={toggleMinimize}
                            className="h-6 w-6 rounded text-xs text-secondary hover:bg-[var(--surface-color)] hover:text-white cursor-pointer"
                        >
                            —
                        </button>
                        <button
                            type="button"
                            data-testid="walkthrough-close-btn"
                            aria-label={t("workspace:walkthrough.close")}
                            onClick={clearWalkthrough}
                            className="h-6 w-6 rounded text-xs text-secondary hover:bg-[var(--surface-color)] hover:text-white cursor-pointer"
                        >
                            ✕
                        </button>
                    </div>
                </div>

                {/* Clickable step breadcrumbs */}
                {total > 1 && (
                    <div className="flex items-center gap-1 px-3 py-1.5 border-b border-[var(--border-color)] overflow-x-auto shrink-0">
                        {session.steps.map((s, idx) => (
                            <button
                                key={s.id}
                                type="button"
                                data-testid={`walkthrough-crumb-${idx}`}
                                onClick={() => setWalkthroughViewIndex(idx)}
                                className={cn(
                                    "shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-mono cursor-pointer border transition-colors",
                                    idx === safeIndex
                                        ? "border-[var(--accent-color)] bg-[rgb(from_var(--accent-color)_r_g_b_/_0.16)] text-[var(--accent-color)] font-semibold"
                                        : "border-transparent bg-[var(--surface-soft-color)] text-secondary hover:text-white"
                                )}
                                title={stepLocationLabel(s)}
                            >
                                {idx + 1}. {s.title || stepLocationLabel(s)}
                            </button>
                        ))}
                    </div>
                )}

                {/* Explanation + key variables */}
                <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 flex flex-col gap-2">
                    {step.title && <div className="text-[12.5px] font-semibold leading-snug">{step.title}</div>}
                    <div data-testid="walkthrough-explanation" className="text-[12.5px] leading-relaxed text-[var(--main-text-color)] whitespace-pre-wrap select-text">
                        {step.explanation}
                    </div>
                    {step.vars && step.vars.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5" data-testid="walkthrough-vars">
                            {step.vars.map((v) => {
                                const isChanged = v.changed || (v.prev != null && v.prev !== "" && v.prev !== v.value);
                                return (
                                    <span
                                        key={v.name}
                                        className={cn(
                                            "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]",
                                            isChanged
                                                ? "border-[var(--accent-color)] bg-[rgb(from_var(--accent-color)_r_g_b_/_0.12)] text-[var(--main-text-color)]"
                                                : "border-[var(--border-color)] bg-[var(--surface-soft-color)] text-secondary"
                                        )}
                                    >
                                        <span className="text-muted">{v.name} =</span>
                                        {v.prev != null && v.prev !== "" && v.prev !== v.value ? (
                                            <>
                                                <span className="line-through opacity-60">{v.prev}</span>
                                                <span className="opacity-60">→</span>
                                                <span className="font-semibold text-[var(--accent-color)]">{v.value}</span>
                                            </>
                                        ) : (
                                            <span className="font-semibold">{v.value}</span>
                                        )}
                                    </span>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Footer controls */}
                <div className="relative flex items-center gap-1.5 px-3 py-2 border-t border-[var(--border-color)] bg-[var(--surface-soft-color)] shrink-0">
                    <button
                        type="button"
                        data-testid="walkthrough-prev-btn"
                        disabled={safeIndex <= 0}
                        onClick={() => setWalkthroughViewIndex(safeIndex - 1)}
                        className="rounded-md border border-[var(--border-color)] px-2 py-1 text-[11.5px] disabled:opacity-40 hover:bg-[var(--surface-color)] cursor-pointer disabled:cursor-default"
                    >
                        {t("workspace:walkthrough.prev")}
                    </button>
                    <button
                        type="button"
                        data-testid="walkthrough-next-btn"
                        disabled={safeIndex >= total - 1}
                        onClick={() => setWalkthroughViewIndex(safeIndex + 1)}
                        className="rounded-md border border-[var(--border-color)] px-2 py-1 text-[11.5px] disabled:opacity-40 hover:bg-[var(--surface-color)] cursor-pointer disabled:cursor-default"
                    >
                        {t("workspace:walkthrough.next")}
                    </button>
                    <button
                        type="button"
                        data-testid="walkthrough-ask-btn"
                        onClick={handleAskCopy}
                        className="ml-auto rounded-md border border-[var(--accent-color)] bg-[rgb(from_var(--accent-color)_r_g_b_/_0.14)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent-color)] hover:bg-[rgb(from_var(--accent-color)_r_g_b_/_0.22)] cursor-pointer"
                    >
                        {copied ? t("workspace:walkthrough.copied") : t("workspace:walkthrough.askStep")}
                    </button>
                    <button
                        type="button"
                        data-testid="walkthrough-vscode-btn"
                        onClick={handleOpenVSCode}
                        className="rounded-md border border-[var(--border-color)] px-2 py-1 text-[11px] text-secondary hover:text-white hover:bg-[var(--surface-color)] cursor-pointer"
                        title={t("workspace:walkthrough.openVSCode")}
                    >
                        {t("workspace:walkthrough.vscodeLabel")}
                    </button>
                    {/* Bottom-right resize handle */}
                    <div
                        data-testid="walkthrough-resize-handle"
                        onPointerDown={(e) => beginDrag("resize", e)}
                        className="absolute right-0 bottom-0 h-3.5 w-3.5 cursor-nwse-resize"
                        title={t("workspace:walkthrough.resizeHint")}
                    />
                </div>
            </div>
        </>
    );
}
