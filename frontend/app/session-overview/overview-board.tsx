// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cn } from "@/util/util";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { groupBlocksByStatus, type OverviewBoardStatus, type OverviewBoardStatusInput } from "./overview-board-model";
import {
    diffBoardLayout,
    OVERVIEW_BOARD_MOTION_ENABLED,
    type BoardMotionKind,
    type BoardSnapshot,
} from "./overview-board-motion";
import "./session-overview.scss";

/**
 * Structural shape the board needs from `OverviewBlock`. Kept local to avoid importing
 * the panel module (and creating a runtime import cycle).
 */
export type OverviewBoardItem = {
    tabId: string;
    tabName: string;
    blockId: string;
    view: string;
    title: string;
    isAgentLike: boolean;
    agentProvider: string;
    sessionId: string;
};

export type OverviewBoardProps = {
    blocks: readonly OverviewBoardItem[];
    presentedStatuses: Readonly<Record<string, OverviewBoardStatusInput>>;
    /** Total card cap, applied across columns in fixed order. */
    maxTotal?: number;
    now: number;
    /** Note or last-message preview for a card (already flattened by the caller). */
    getPreview?: (block: OverviewBoardItem) => string | null | undefined;
    /** Recent-activity timestamp in ms; `0`/missing hides the age label. */
    getUpdatedAt?: (block: OverviewBoardItem) => number | null | undefined;
    onOpenSession: (block: OverviewBoardItem) => void;
};

/** Card-motion timings (ms) — mirrors the parameter table in the task design doc. */
const MotionTiming: Record<BoardMotionKind, { duration: number; easing: string }> = {
    move: { duration: 260, easing: "cubic-bezier(0.2, 0.9, 0.16, 1)" },
    reflow: { duration: 160, easing: "cubic-bezier(0.2, 0.9, 0.16, 1)" },
    enter: { duration: 180, easing: "cubic-bezier(0.2, 0.9, 0.16, 1)" },
};

/** How long the destination column keeps its `is-landing` highlight (CSS animation is 700ms). */
const LandingResetMs = 780;

type BoardLanding = {
    statuses: readonly OverviewBoardStatus[];
    tick: number;
};

const EmptyLanding: BoardLanding = { statuses: [], tick: 0 };

function formatBoardAge(updatedAtMs: number, nowMs: number): string {
    if (!updatedAtMs || updatedAtMs <= 0) return "";
    const diffMs = Math.max(0, nowMs - updatedAtMs);
    const minutes = Math.floor(diffMs / 60_000);
    if (minutes < 1) return "now";
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h`;
    return `${Math.floor(hours / 24)}d`;
}

function truncatePreview(text: string | null | undefined): string {
    const normalized = text?.replace(/\s+/g, " ").trim() ?? "";
    if (!normalized) return "";
    if (normalized.length <= 120) return normalized;
    return `${normalized.slice(0, 117)}...`;
}

function prefersReducedMotion(): boolean {
    if (typeof window === "undefined") return true;
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * Layout box of a card, in viewport coordinates.
 *
 * `getBoundingClientRect()` returns the *composited* position, so a card that is still flying
 * reports an interpolated rect. For those we reuse the last committed layout rect instead —
 * it is the position the card will settle at, which is what the next diff must measure from.
 */
function measureLayoutRect(
    element: HTMLElement,
    fallback: { left: number; top: number; width: number; height: number } | undefined
): { left: number; top: number; width: number; height: number } {
    const measured = element.getBoundingClientRect();
    if (fallback != null && element.getAnimations().length > 0) {
        return fallback;
    }
    return { left: measured.left, top: measured.top, width: measured.width, height: measured.height };
}

function BoardCard({
    block,
    status,
    now,
    preview,
    updatedAt,
    onOpenSession,
}: {
    block: OverviewBoardItem;
    status: OverviewBoardStatus;
    now: number;
    preview: string;
    updatedAt: number;
    onOpenSession: (block: OverviewBoardItem) => void;
}) {
    const age = formatBoardAge(updatedAt, now);
    const chips: string[] = [];
    if (block.agentProvider) chips.push(block.agentProvider);
    if (block.tabName) chips.push(block.tabName);
    if (block.view && block.view !== "term") chips.push(block.view);
    const visibleChips = chips.slice(0, 3);

    return (
        <button
            type="button"
            className="session-overview-board-card"
            // Consumed by the FLIP motion layer (`useLayoutEffect` in `OverviewBoard`).
            data-board-block-id={block.blockId}
            data-board-status={status}
            onClick={() => onOpenSession(block)}
            title={preview ? `${block.title}\n${preview}` : block.title}
            aria-label={`Open session ${block.title}`}
        >
            <span className="session-overview-board-card-head">
                <span
                    className={cn("session-overview-board-card-dot", `is-${status}`)}
                    aria-hidden="true"
                />
                <span className="session-overview-board-card-title">{block.title}</span>
                {age ? <span className="session-overview-board-card-age">{age}</span> : null}
            </span>
            {preview ? <span className="session-overview-board-card-preview">{preview}</span> : null}
            {visibleChips.length > 0 ? (
                <span className="session-overview-board-card-chips">
                    {visibleChips.map((chip, index) => (
                        <span key={`${chip}-${index}`} className="session-overview-board-chip">
                            {chip}
                        </span>
                    ))}
                </span>
            ) : null}
        </button>
    );
}

export function OverviewBoard({
    blocks,
    presentedStatuses,
    maxTotal,
    now,
    getPreview,
    getUpdatedAt,
    onOpenSession,
}: OverviewBoardProps) {
    const columns = groupBlocksByStatus(blocks, presentedStatuses, { maxTotal });
    const boardRef = useRef<HTMLDivElement | null>(null);
    const prevSnapshotRef = useRef<BoardSnapshot | null>(null);
    const armedRef = useRef(false);
    const [landing, setLanding] = useState<BoardLanding>(EmptyLanding);

    // Value-equal signature: a `now` tick re-renders the board without re-running the motion pass.
    const layoutSignature = useMemo(
        () => columns.map((column) => `${column.status}:${column.blocks.map((b) => b.blockId).join(",")}`).join("|"),
        [columns]
    );

    useLayoutEffect(() => {
        if (!OVERVIEW_BOARD_MOTION_ENABLED) return;
        const container = boardRef.current;
        if (container == null) return;

        // Pass 1 — read every rect before writing anything: a mid-loop `animate()` would
        // otherwise poison the remaining samples with its own transform.
        const cards = Array.from(container.querySelectorAll<HTMLElement>("[data-board-block-id]"));
        const previousItems = prevSnapshotRef.current?.items;
        const items: BoardSnapshot["items"] = {};
        for (const element of cards) {
            const blockId = element.dataset.boardBlockId;
            if (!blockId) continue;
            items[blockId] = {
                rect: measureLayoutRect(element, previousItems?.[blockId]?.rect),
                status: element.dataset.boardStatus ?? "",
            };
        }
        const next: BoardSnapshot = { containerWidth: container.clientWidth, items };

        // First paint after mount only records: switching list -> board must not replay motion.
        if (!armedRef.current) {
            armedRef.current = true;
            prevSnapshotRef.current = next;
            return;
        }

        const prev = prevSnapshotRef.current;
        prevSnapshotRef.current = next;
        if (prev == null) return;
        if (prefersReducedMotion()) return;

        const movements = diffBoardLayout(prev, next, {
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
        });
        if (movements.length === 0) return;

        // Pass 2 — write.
        const elementById = new Map<string, HTMLElement>();
        for (const element of cards) {
            const blockId = element.dataset.boardBlockId;
            if (blockId) elementById.set(blockId, element);
        }

        const landedStatuses = new Set<OverviewBoardStatus>();
        for (const movement of movements) {
            const element = elementById.get(movement.blockId);
            if (element == null) continue;
            // Idempotent: never stack a new flight on top of a running one.
            for (const running of element.getAnimations()) running.cancel();

            const timing = MotionTiming[movement.kind];
            if (movement.kind === "enter") {
                element.animate(
                    [
                        { opacity: 0, transform: "translateY(6px) scale(0.98)" },
                        { opacity: 1, transform: "none" },
                    ],
                    { duration: timing.duration, easing: timing.easing }
                );
                const status = next.items[movement.blockId]?.status as OverviewBoardStatus | undefined;
                if (status) landedStatuses.add(status);
                continue;
            }

            const from =
                movement.kind === "move"
                    ? { transform: `translate(${movement.dx}px, ${movement.dy}px) scale(0.97)`, opacity: 0.6 }
                    : { transform: `translate(${movement.dx}px, ${movement.dy}px)`, opacity: 1 };
            const animation = element.animate([from, { transform: "none", opacity: 1 }], {
                duration: timing.duration,
                easing: timing.easing,
            });

            if (movement.kind === "move") {
                element.classList.add("is-flying");
                const clearFlying = () => element.classList.remove("is-flying");
                animation.finished.then(clearFlying, clearFlying);
                const status = next.items[movement.blockId]?.status as OverviewBoardStatus | undefined;
                if (status) landedStatuses.add(status);
            }
        }

        if (landedStatuses.size > 0) {
            const statuses = Array.from(landedStatuses);
            setLanding((current) => ({
                statuses,
                tick: current.tick + 1,
            }));
        }
    }, [layoutSignature]);

    // One-shot landing highlight; clearing it keeps a later re-render from replaying the pulse.
    useEffect(() => {
        if (landing.statuses.length === 0) return;
        const timer = setTimeout(() => {
            setLanding((current) => (current.tick === landing.tick ? EmptyLanding : current));
        }, LandingResetMs);
        return () => clearTimeout(timer);
    }, [landing]);

    if (columns.length === 0) {
        return <div className="session-overview-empty">No agent sessions match the current filters.</div>;
    }

    const isLanding = (status: OverviewBoardStatus) => landing.statuses.includes(status);

    return (
        <div className="session-overview-board" role="group" aria-label="Overview board" ref={boardRef}>
            {columns.map((column) => (
                <section key={column.status} className="session-overview-board-column">
                    <h3
                        className="session-overview-board-column-head"
                        aria-label={`${column.title}，${column.blocks.length} 个会话`}
                    >
                        <span
                            key={`dot-${column.status}-${isLanding(column.status) ? landing.tick : 0}`}
                            className={cn(
                                "session-overview-board-card-dot",
                                `is-${column.status}`,
                                isLanding(column.status) && "is-landing"
                            )}
                            aria-hidden="true"
                        />
                        <span className="session-overview-board-column-title">{column.title}</span>
                        <span
                            key={`count-${column.status}-${isLanding(column.status) ? landing.tick : 0}`}
                            className={cn(
                                "session-overview-board-column-count",
                                isLanding(column.status) && "is-bumping"
                            )}
                            role="status"
                        >
                            {column.blocks.length}
                        </span>
                    </h3>
                    <div className="session-overview-board-cards">
                        {column.blocks.map((block) => (
                            <BoardCard
                                key={block.blockId}
                                block={block}
                                status={column.status}
                                now={now}
                                preview={truncatePreview(getPreview?.(block))}
                                updatedAt={getUpdatedAt?.(block) ?? 0}
                                onOpenSession={onOpenSession}
                            />
                        ))}
                    </div>
                </section>
            ))}
        </div>
    );
}
