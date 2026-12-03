// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// PreviewRail：消息右缘的波浪药丸大纲轨。移植自 Paseo chat-outline（rail.web.tsx +
// hover-intent.ts）+ .mockup/aisessions-chat-redesign 的右缘布局。
//
// - 药丸几何：静止 10px / 激活 18px / 放大 26px 宽，高 2→3px，左对齐向右生长
// - 余弦衰减放大：(1+cos(π·d/3))/2，半径 3
// - hover-intent：150ms 延迟激活；横向掠过重置计时
// - 动效：140ms ease-out CSS transition（Paseo web 同款，不用 rAF 弹簧）

import { i18n } from "@/i18n/config";
import { formatDateTimeToSecond } from "@/util/datetimeutil";
import { cn } from "@/util/util";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

const RAIL_WIDTH = 36;
const SLOT_HEIGHT = 8;
const RESTING_PILL_HEIGHT = 2;
const MAGNIFIED_PILL_HEIGHT = 3;
const RESTING_PILL_WIDTH = 10;
const ACTIVE_PILL_WIDTH = 18;
const MAGNIFIED_PILL_WIDTH = 26;
const PREVIEW_WIDTH = 260;
const MAGNIFY_RADIUS = 3;

export type OutlinePrompt = {
    seq: number;
    preview: string;
    /** 该条用户消息的发生时间（秒或毫秒），预览气泡头部展示；缺省则不显示时间。 */
    timestamp?: number | null;
};

/** Dock 式余弦衰减：指针处 1，半径处平滑到 0。 */
export function tickMagnification(slotDistance: number): number {
    const distance = Math.abs(slotDistance);
    if (!Number.isFinite(distance) || distance >= MAGNIFY_RADIUS) return 0;
    return (1 + Math.cos((Math.PI * distance) / MAGNIFY_RADIUS)) / 2;
}

/**
 * 预览气泡头部的「会话级序号/总数」。outline 只回最近 N 条，需要把未进轨的
 * 旧消息数补到序号上（第 51 条 / 共 100 条），而不是轨内序号（1/50）。
 */
export function outlinePreviewPosition(
    index: number,
    railPromptCount: number,
    totalCount?: number | null
): { ordinal: number; total: number } {
    const total = Math.max(totalCount ?? railPromptCount, railPromptCount);
    return { ordinal: index + 1 + (total - railPromptCount), total };
}

// —— hover-intent（Paseo 原版逐行移植）——
interface PointerPoint {
    x: number;
    y: number;
}

const INITIAL_ACTIVATION_DELAY_MS = 150;
const HORIZONTAL_TRANSIT_DISTANCE_PX = 4;

function createHoverIntent(input: {
    activate: (index: number | null) => void;
    schedule: (callback: () => void, delayMs: number) => number;
    cancel: (timerId: number) => void;
}) {
    let timerId: number | null = null;
    let candidateIndex: number | null = null;
    let motionAnchor: PointerPoint | null = null;
    let active = false;

    function cancelTimer(): void {
        if (timerId === null) return;
        input.cancel(timerId);
        timerId = null;
    }

    function scheduleActivation(): void {
        if (candidateIndex === null) return;
        cancelTimer();
        timerId = input.schedule(() => {
            timerId = null;
            active = true;
            if (candidateIndex !== null) input.activate(candidateIndex);
        }, INITIAL_ACTIVATION_DELAY_MS);
    }

    return {
        enter(point: PointerPoint): void {
            motionAnchor = point;
        },
        pointAt(index: number): void {
            candidateIndex = index;
            if (active) {
                input.activate(index);
                return;
            }
            if (timerId !== null) return;
            scheduleActivation();
        },
        move(point: PointerPoint): void {
            if (active || motionAnchor === null) return;
            const deltaX = point.x - motionAnchor.x;
            const deltaY = point.y - motionAnchor.y;
            if (Math.abs(deltaY) >= Math.abs(deltaX)) {
                motionAnchor = point;
                return;
            }
            if (Math.abs(deltaX) < HORIZONTAL_TRANSIT_DISTANCE_PX) return;
            motionAnchor = point;
            scheduleActivation();
        },
        leave(): void {
            cancelTimer();
            candidateIndex = null;
            motionAnchor = null;
            active = false;
            input.activate(null);
        },
        dispose(): void {
            cancelTimer();
            candidateIndex = null;
            motionAnchor = null;
            active = false;
        },
    };
}

type RailTickProps = {
    index: number;
    prompt: OutlinePrompt;
    isActive: boolean;
    attentionIndex: number | null;
    onHover: (index: number) => void;
    onJump: (seq: number) => void;
};

const RailTick = memo(function RailTick({ index, prompt, isActive, attentionIndex, onHover, onJump }: RailTickProps) {
    const hasAttention = index === attentionIndex;
    const magnification =
        attentionIndex === null ? 0 : prefersReducedMotionCached() ? 0 : tickMagnification(index - attentionIndex);
    const restingWidth = isActive ? ACTIVE_PILL_WIDTH : RESTING_PILL_WIDTH;
    const pillWidth = restingWidth + magnification * (MAGNIFIED_PILL_WIDTH - restingWidth);
    const pillHeight = RESTING_PILL_HEIGHT + magnification * (MAGNIFIED_PILL_HEIGHT - RESTING_PILL_HEIGHT);

    return (
        <div
            className="pointer-events-auto relative flex w-full shrink-0 items-center justify-start"
            // 宽度随内容盒收缩：出现竖滚动条时内容区 36-4=32px，若刻度仍固定 36px 会
            // 横向溢出（即使 overflow-x:hidden 也会让 scrollWidth/clientWidth 分家）。
            style={{ maxWidth: RAIL_WIDTH, height: SLOT_HEIGHT }}
            onMouseEnter={() => onHover(index)}
        >
            <button
                type="button"
                aria-label={`${index + 1}/${prompt.preview}`}
                onClick={() => onJump(prompt.seq)}
                className="flex h-full w-full cursor-pointer items-center justify-start rounded-sm pl-1 outline-none"
            >
                <span
                    className={cn(
                        "rounded-full transition-[width,height,background-color] duration-150 ease-out",
                        isActive ? "bg-primary/55" : hasAttention ? "bg-primary" : "bg-border"
                    )}
                    style={{ width: pillWidth, height: pillHeight }}
                />
            </button>
        </div>
    );
});

// matchMedia 每帧调用太贵；组件级缓存一次即可（ponytail: 不监听变化，刷新生效）
let reducedMotionCache: boolean | null = null;
function prefersReducedMotionCached(): boolean {
    if (reducedMotionCache == null) {
        reducedMotionCache = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    }
    return reducedMotionCache;
}

/**
 * 右缘波浪大纲轨。挂载在消息滚动容器的 relative 父层内；
 * activeSeq 由父层滚动位置推导（见 useActiveOutlineSeq）。
 */
export const SessionOutlineRail = memo(function SessionOutlineRail({
    prompts,
    activeSeq,
    totalCount,
    onJump,
}: {
    prompts: OutlinePrompt[];
    activeSeq: number | null;
    /**
     * 可选：该会话用户消息总数（含未进轨的旧消息）。
     * outline RPC 只回最近 N 条（limit），传入 userMessageCount 后预览头部的
     * 「序号/总数」才是会话级真实序号（如 51/100 而不是 1/50）。缺省 = 轨上条数。
     */
    totalCount?: number | null;
    /**
     * 可选：点击 tick 跳转消息位置（GUI 会话详情）。
     * 缺省时（如 TUI 消息轨）点击 = 固定/取消固定该消息的完整预览气泡。
     */
    onJump?: (seq: number) => void;
}) {
    // 自身订阅：memo 组件不会跟着父级重渲染（药丸几何依赖 props，未变即跳过），
    // 复制按钮的 aria-label / title 需要跟随 ui:locale 变化。
    useTranslation("common");
    const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
    const [pinnedSeq, setPinnedSeq] = useState<number | null>(null);
    const [previewState, setPreviewState] = useState<{
        rect: DOMRect;
        index: number;
        preview: string;
        timestamp: number | null;
        pinned: boolean;
    } | null>(null);
    const railRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const closeTimerRef = useRef<number | null>(null);
    const previewHoveredRef = useRef(false);
    const [copied, setCopied] = useState(false);

    const hoverIntent = useRef(
        createHoverIntent({
            activate: setHoveredIndex,
            schedule: (cb, delay) => window.setTimeout(cb, delay),
            cancel: (id) => window.clearTimeout(id),
        })
    );
    useEffect(
        () => () => {
            hoverIntent.current.dispose();
            if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
        },
        []
    );
    useEffect(() => {
        if (pinnedSeq == null) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setPinnedSeq(null);
                hoverIntent.current.leave();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [pinnedSeq]);
    const cancelClose = useCallback(() => {
        if (closeTimerRef.current != null) {
            window.clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    }, []);
    const scheduleClose = useCallback(() => {
        cancelClose();
        closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = null;
            if (!previewHoveredRef.current && pinnedSeq == null) hoverIntent.current.leave();
        }, 500);
    }, [cancelClose, pinnedSeq]);
    const handleHover = useCallback(
        (index: number) => {
            cancelClose();
            hoverIntent.current.pointAt(index);
        },
        [cancelClose]
    );
    const handleJump = useCallback(
        (seq: number) => {
            if (onJump != null) {
                onJump(seq);
                return;
            }
            setPinnedSeq((current) => {
                const newPinned = current === seq ? null : seq;
                // 当取消固定时，同时清除 hover 状态，确保 ToolTip 关闭
                if (newPinned === null) {
                    hoverIntent.current.leave();
                }
                return newPinned;
            });
        },
        [onJump]
    );

    // 当 hoveredIndex / pinnedSeq 变化时，直接从 DOM 读取 pill 位置来设置预览。
    // 固定点击优先于悬浮，保证点击后气泡不随指针离开消失。
    useEffect(() => {
        let index: number | null = null;
        let pinned = false;
        if (onJump == null && pinnedSeq != null) {
            const found = prompts.findIndex((p) => p.seq === pinnedSeq);
            if (found >= 0) {
                index = found;
                pinned = true;
            }
        }
        if (index == null) {
            index = hoveredIndex;
        }
        if (index == null || !scrollRef.current) {
            setPreviewState(null);
            return;
        }
        const pill = scrollRef.current.children[index] as HTMLElement;
        if (!pill) {
            setPreviewState(null);
            return;
        }
        const rect = pill.getBoundingClientRect();
        setPreviewState({
            rect,
            index,
            preview: prompts[index]?.preview ?? "",
            timestamp: prompts[index]?.timestamp ?? null,
            pinned,
        });
    }, [hoveredIndex, pinnedSeq, prompts, onJump]);

    // 滚动/resize 时刷新预览位置
    useEffect(() => {
        const index =
            onJump == null && pinnedSeq != null ? prompts.findIndex((p) => p.seq === pinnedSeq) : hoveredIndex;
        if (index == null || index < 0) return;
        const refresh = () => {
            if (!scrollRef.current) return;
            const pill = scrollRef.current.children[index] as HTMLElement;
            if (!pill) return;
            const rect = pill.getBoundingClientRect();
            setPreviewState((prev) => (prev ? { ...prev, rect } : prev));
        };
        const onFrame = () => requestAnimationFrame(refresh);
        window.addEventListener("scroll", onFrame, true);
        window.addEventListener("resize", onFrame);
        return () => {
            window.removeEventListener("scroll", onFrame, true);
            window.removeEventListener("resize", onFrame);
        };
    }, [hoveredIndex, pinnedSeq, prompts, onJump]);

    // 轨从「第一条用户消息」起就渲染（>=1），而不是等到第二条。
    // 旧阈值 <2 会让「刚发出一条消息」的新建会话完全不显示消息轨，
    // 而恢复的老会话通常 >=2 条消息一直显示 —— 两者在 TUI 右侧中间出现可见的不一致。
    if (prompts.length < 1) return null;
    const attentionIndex = hoveredIndex;
    const previewPosition =
        previewState == null ? null : outlinePreviewPosition(previewState.index, prompts.length, totalCount);

    return (
        <>
            <div
                ref={railRef}
                className="pointer-events-none absolute right-0 top-1/2 z-20 -translate-y-1/2 flex flex-col justify-center py-1"
                style={{ width: RAIL_WIDTH }}
                onMouseEnter={(e) => {
                    cancelClose();
                    hoverIntent.current.enter({ x: e.clientX, y: e.clientY });
                }}
                onMouseMove={(e) => hoverIntent.current.move({ x: e.clientX, y: e.clientY })}
                onMouseLeave={scheduleClose}
            >
                <div
                    ref={scrollRef}
                    className="overflow-y-auto overflow-x-hidden max-h-[300px] scrollbar-hide-until-hover"
                    style={{ width: RAIL_WIDTH }}
                >
                    {prompts.map((prompt, index) => (
                        <RailTick
                            key={prompt.seq}
                            index={index}
                            prompt={prompt}
                            isActive={prompt.seq === activeSeq}
                            attentionIndex={attentionIndex}
                            onHover={handleHover}
                            onJump={handleJump}
                        />
                    ))}
                </div>
            </div>
            {/* 预览气泡走 portal: rail 可能挂在带 transform 的祖先(如 TUI 消息轨)下,
                position:fixed 会被 transform 捕获而定位错乱。 */}
            {previewState &&
                createPortal(
                    <div
                        className={cn(
                            // 浮层用不透明主题底（modalbg）+ 背景模糊：旧写法 bg-panel 是半透明色，
                            // 盖在深色终端文字上会透底，浅色主题里显灰显脏。
                            "pointer-events-auto fixed z-50 flex max-h-[340px] flex-col overflow-hidden rounded-xl border border-border/70 bg-modalbg/95 text-primary shadow-2xl backdrop-blur-2xl",
                            "select-text",
                            previewState.pinned && "ring-1 ring-primary/25"
                        )}
                        onMouseEnter={() => {
                            previewHoveredRef.current = true;
                            cancelClose();
                        }}
                        onMouseLeave={() => {
                            previewHoveredRef.current = false;
                            scheduleClose();
                        }}
                        tabIndex={-1}
                        style={{
                            width: PREVIEW_WIDTH,
                            right: window.innerWidth - previewState.rect.left + 6,
                            top: previewState.rect.top + previewState.rect.height / 2,
                            transform: "translateY(-50%)",
                        }}
                    >
                        <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-1.5">
                            <span className="text-[10px] font-semibold leading-none tabular-nums text-secondary">
                                {previewPosition.ordinal}/{previewPosition.total}
                            </span>
                            {previewState.timestamp ? (
                                <span className="text-[10px] leading-none tabular-nums text-muted">
                                    {formatDateTimeToSecond(previewState.timestamp)}
                                </span>
                            ) : null}
                            <span className="min-w-0 flex-1" />
                            {previewState.pinned ? (
                                <button
                                    type="button"
                                    className="-mr-1 shrink-0 rounded p-1 text-secondary transition-colors hover:bg-hover hover:text-primary"
                                    aria-label={
                                        copied ? i18n.t("common:common.copied") : i18n.t("common:common.copyMessage")
                                    }
                                    title={
                                        copied ? i18n.t("common:common.copied") : i18n.t("common:common.copyMessage")
                                    }
                                    onClick={() => {
                                        void (async () => {
                                            try {
                                                if (navigator.clipboard == null) return;
                                                await navigator.clipboard.writeText(previewState.preview);
                                                setCopied(true);
                                                window.setTimeout(() => setCopied(false), 1200);
                                            } catch {
                                                // Clipboard 权限被拒绝时保持 Tooltip 打开，用户仍可手动选择复制。
                                            }
                                        })();
                                    }}
                                >
                                    <i
                                        className={cn("fa-sharp fa-solid text-[11px]", copied ? "fa-check" : "fa-copy")}
                                    />
                                </button>
                            ) : null}
                        </div>
                        <div className="min-h-0 overflow-y-auto px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words">
                            {previewState.preview}
                        </div>
                    </div>,
                    document.body
                )}
        </>
    );
});

/**
 * 视口内最后一个 user 消息 seq 作为激活药丸。挂在滚动容器上，
 * 用 useSyncExternalStore 的思路简化为节流 state（消息数有限，计算便宜）。
 */
export function useActiveOutlineSeq(
    containerRef: React.RefObject<HTMLDivElement | null>,
    prompts: OutlinePrompt[],
    enabled = true
): number | null {
    const [activeSeq, setActiveSeq] = useState<number | null>(null);
    const promptSeqs = useMemo(() => prompts.map((p) => p.seq), [prompts]);

    useEffect(() => {
        // 虚拟化路径由调用方按可见项推导（不可视行没有 DOM 节点可探测）。
        if (!enabled) return;
        const container = containerRef.current;
        if (container == null || promptSeqs.length === 0) return;
        let raf = 0;
        const update = () => {
            raf = 0;
            const rect = container.getBoundingClientRect();
            const probeY = rect.top + rect.height * 0.25;
            let current: number | null = null;
            for (const seq of promptSeqs) {
                const node = document.getElementById(`aisession-message-${seq}`);
                if (node == null) continue;
                if (node.getBoundingClientRect().top <= probeY) {
                    current = seq;
                } else {
                    break;
                }
            }
            setActiveSeq(current ?? promptSeqs[0]);
        };
        const onScroll = () => {
            if (raf === 0) raf = window.requestAnimationFrame(update);
        };
        update();
        container.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            container.removeEventListener("scroll", onScroll);
            if (raf !== 0) window.cancelAnimationFrame(raf);
        };
    }, [containerRef, promptSeqs, enabled]);

    return activeSeq;
}

/**
 * 与 `useActiveOutlineSeq` 同构，但直接以任意消息 seq 列表做探针（不要求是 user 消息）。
 *
 * 用于批注时间线跟随滚动高亮：批注可能落在 assistant 消息上，只探 user 消息会
 * 在两条 user 消息之间“卡住”。调用方需传入引用稳定的 seqs 数组（useMemo）。
 */
export function useActiveMessageSeq(
    containerRef: React.RefObject<HTMLDivElement | null>,
    seqs: number[],
    enabled = true
): number | null {
    const [activeSeq, setActiveSeq] = useState<number | null>(null);

    useEffect(() => {
        if (!enabled) return;
        const container = containerRef.current;
        if (container == null || seqs.length === 0) return;
        let raf = 0;
        const update = () => {
            raf = 0;
            const rect = container.getBoundingClientRect();
            const probeY = rect.top + rect.height * 0.25;
            let current: number | null = null;
            for (const seq of seqs) {
                const node = document.getElementById(`aisession-message-${seq}`);
                if (node == null) continue;
                if (node.getBoundingClientRect().top <= probeY) {
                    current = seq;
                } else {
                    break;
                }
            }
            setActiveSeq(current ?? seqs[0] ?? null);
        };
        const onScroll = () => {
            if (raf === 0) raf = window.requestAnimationFrame(update);
        };
        update();
        container.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            container.removeEventListener("scroll", onScroll);
            if (raf !== 0) window.cancelAnimationFrame(raf);
        };
    }, [containerRef, seqs, enabled]);

    return activeSeq;
}
