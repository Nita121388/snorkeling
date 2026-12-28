// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// useStickyScroll: intent-aware auto-follow for streaming chat timelines.
//
// Only explicit user upward-scroll intent (wheel up, touch drag, scrollbar
// track pointerdown, or PageUp/ArrowUp/Home) unlocks follow mode. Content
// growth during streaming never breaks follow; ResizeObserver + useLayoutEffect
// snap scrollTop before paint so the bottom edge never lags or jitters.

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { isNearBottom } from "./timeline-virtual";

export type UseStickyScrollOptions = {
    scrollRef: RefObject<HTMLDivElement | null>;
    /** True while streaming / live turn is active (enables ResizeObserver snap). */
    active: boolean;
    /** Pixel threshold considered "at bottom" for re-locking follow mode. */
    threshold?: number;
    /** Optional virtualizer total height getter when the scroll container is virtualized. */
    getContentHeight?: () => number;
    /** Callback invoked whenever pinned state changes (e.g. jump pill visibility). */
    onPinnedChange?: (pinned: boolean) => void;
    /** Optional dependency key to re-attach listeners when the scroll container mounts. */
    attachKey?: string | number | boolean;
};

export function isUpwardScrollKey(key: string): boolean {
    return key === "ArrowUp" || key === "PageUp" || key === "Home";
}

export function shouldUnlockOnPointerDown(
    clientX: number,
    rectLeft: number,
    clientWidth: number
): boolean {
    return clientX >= rectLeft + clientWidth - 2;
}

export function useStickyScroll({
    scrollRef,
    active,
    threshold = 120,
    getContentHeight,
    onPinnedChange,
    attachKey,
}: UseStickyScrollOptions) {
    const pinnedRef = useRef(true);
    const [pinned, setPinnedState] = useState(true);
    const getContentHeightRef = useRef(getContentHeight);
    getContentHeightRef.current = getContentHeight;
    const onPinnedChangeRef = useRef(onPinnedChange);
    onPinnedChangeRef.current = onPinnedChange;

    const setPinned = useCallback((next: boolean) => {
        if (pinnedRef.current === next) return;
        pinnedRef.current = next;
        setPinnedState(next);
        onPinnedChangeRef.current?.(next);
    }, []);

    const scrollToBottom = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        const height = getContentHeightRef.current?.() ?? 0;
        const target = height > 0 ? Math.max(height, el.scrollHeight) : el.scrollHeight;
        el.scrollTop = target;
    }, [scrollRef]);

    const jumpToBottom = useCallback(() => {
        setPinned(true);
        scrollToBottom();
    }, [scrollToBottom, setPinned]);

    const checkNearBottom = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return true;
        const measured = getContentHeightRef.current?.() ?? 0;
        const contentHeight = measured > 0 ? measured : el.scrollHeight;
        const near = isNearBottom(contentHeight, el.scrollTop, el.clientHeight, threshold);
        if (near) {
            setPinned(true);
        }
        return near;
    }, [scrollRef, setPinned, threshold]);

    // Track explicit user upward intent on the scroll container.
    useLayoutEffect(() => {
        const el = scrollRef.current;
        if (!el) return;

        let touchStartY: number | null = null;

        const handleWheel = (evt: WheelEvent) => {
            if (evt.deltaY < 0) {
                setPinned(false);
            }
        };
        const handleTouchStart = (evt: TouchEvent) => {
            touchStartY = evt.touches[0]?.clientY ?? null;
        };
        const handleTouchMove = (evt: TouchEvent) => {
            const y = evt.touches[0]?.clientY;
            if (touchStartY != null && y != null && y > touchStartY + 4) {
                setPinned(false);
            }
        };
        const handleTouchEnd = () => {
            touchStartY = null;
        };
        const handlePointerDown = (evt: PointerEvent) => {
            const rect = el.getBoundingClientRect();
            if (shouldUnlockOnPointerDown(evt.clientX, rect.left, el.clientWidth)) {
                setPinned(false);
            }
        };
        const handleKeyDown = (evt: KeyboardEvent) => {
            if (isUpwardScrollKey(evt.key)) {
                setPinned(false);
            }
        };

        el.addEventListener("wheel", handleWheel, { passive: true });
        el.addEventListener("touchstart", handleTouchStart, { passive: true });
        el.addEventListener("touchmove", handleTouchMove, { passive: true });
        el.addEventListener("touchend", handleTouchEnd, { passive: true });
        el.addEventListener("pointerdown", handlePointerDown, { passive: true });
        el.addEventListener("keydown", handleKeyDown);
        return () => {
            el.removeEventListener("wheel", handleWheel);
            el.removeEventListener("touchstart", handleTouchStart);
            el.removeEventListener("touchmove", handleTouchMove);
            el.removeEventListener("touchend", handleTouchEnd);
            el.removeEventListener("pointerdown", handlePointerDown);
            el.removeEventListener("keydown", handleKeyDown);
        };
    }, [scrollRef, setPinned, attachKey]);

    // Snap to bottom pre-paint whenever content grows while pinned & active.
    useLayoutEffect(() => {
        if (!active) return;
        const el = scrollRef.current;
        if (!el) return;
        if (pinnedRef.current) {
            scrollToBottom();
        }
        if (typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(() => {
            if (pinnedRef.current) {
                scrollToBottom();
            }
        });
        ro.observe(el);
        const child = el.firstElementChild;
        if (child) ro.observe(child);
        return () => ro.disconnect();
    }, [active, scrollRef, scrollToBottom, attachKey]);

    return {
        pinned,
        pinnedRef,
        setPinned,
        scrollToBottom,
        jumpToBottom,
        checkNearBottom,
    };
}
