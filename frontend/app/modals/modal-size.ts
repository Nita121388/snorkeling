// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 弹窗尺寸偏好的通用小工具（localStorage + ResizeObserver + 防抖提交）。
//
// 背景：CommonText compose 弹窗（commontext-compose-modal.tsx）内联实现了同一套逻辑：
// CSS `resize: both` 打开右下角手柄 → ResizeObserver 读 offsetWidth/Height → 150ms
// 静默提交写 localStorage。本模块把那套「读/写/提交」抽成可复用单元，供
// HeroRosterModal 使用。
//
// 本批不改 CommonText：它的实现与 2824 行的搜索/编辑热路径耦合、有专门的 perf 测试，
// 单独切换风险大于收益。等第二/第三个弹窗接入本模块后再统一回填。
//
// 契约：
//   - 拖拽期间只写 inline style（视觉即时跟随），不 setState；
//   - 150ms 防抖后才写 localStorage + setState；
//   - 关闭/卸载落在防抖窗口内：最后一次尺寸仍要落盘；
//   - 任何 localStorage 异常（隐私模式 / 配额满）静默忽略，不影响本次会话 resize。

import { useCallback, useEffect, useRef, useState } from "react";

export type ModalSize = { w: string; h: string };
export type ModalSizeBounds = { minW: number; minH: number };

/** 从 localStorage 读上次尺寸；缺失或结构不合法返回 null。 */
export function loadModalSize(storageKey: string): ModalSize | null {
    try {
        const raw = localStorage.getItem(storageKey);
        if (raw == null || raw === "") {
            return null;
        }
        const parsed = JSON.parse(raw) as Partial<ModalSize>;
        if (typeof parsed?.w !== "string" || parsed?.w === "") {
            return null;
        }
        if (typeof parsed?.h !== "string" || parsed?.h === "") {
            return null;
        }
        return { w: parsed.w, h: parsed.h };
    } catch {
        return null;
    }
}

/** 写 localStorage；异常静默（隐私模式 / 配额满）。 */
export function saveModalSize(storageKey: string, size: ModalSize): void {
    try {
        localStorage.setItem(storageKey, JSON.stringify(size));
    } catch {
        // 忽略：下次打开用默认尺寸，本次 resize 仍有效。
    }
}

/**
 * 弹窗尺寸 state + 拖拽持久化。
 *
 * 返回 `size`（写进 `<Modal style>`）/ `modalRef`（挂到 Modal 的 ref，用于测量与
 * 写 inline 尺寸）/ `commitNow`（关闭时强制落盘）。
 */
export function usePersistedModalSize(
    storageKey: string,
    fallback: ModalSize,
    bounds: ModalSizeBounds,
    options: { commitMs?: number } = {}
) {
    const commitMs = options.commitMs ?? 150;
    const [size, setSize] = useState<ModalSize>(() => loadModalSize(storageKey) ?? fallback);
    const modalRef = useRef<HTMLDivElement>(null);
    const pendingRef = useRef<ModalSize | null>(null);
    const timerRef = useRef<number | null>(null);

    const commitPending = useCallback(() => {
        timerRef.current = null;
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending == null) {
            return;
        }
        saveModalSize(storageKey, pending);
        setSize((cur) => (cur.w === pending.w && cur.h === pending.h ? cur : pending));
    }, [storageKey]);

    /** 防抖窗口内的最后一次尺寸立即落盘（关闭 / 卸载时调用）。 */
    const commitNow = useCallback(() => {
        if (timerRef.current != null) {
            window.clearTimeout(timerRef.current);
        }
        commitPending();
    }, [commitPending]);

    useEffect(() => {
        const node = modalRef.current;
        if (node == null) {
            return;
        }
        const applyInline = (w: number, h: number) => {
            node.style.width = `${w}px`;
            node.style.height = `${h}px`;
        };
        const ro = new ResizeObserver(() => {
            const w = node.offsetWidth;
            const h = node.offsetHeight;
            // 小于下限说明是布局抖动（或样式尚未生效），不写回：
            // 下限的真值由调用方的 min-w/min-h 负责。
            if (w < bounds.minW || h < bounds.minH) {
                return;
            }
            const pending: ModalSize = { w: `${w}px`, h: `${h}px` };
            pendingRef.current = pending;
            applyInline(w, h);
            if (timerRef.current != null) {
                window.clearTimeout(timerRef.current);
            }
            timerRef.current = window.setTimeout(commitPending, commitMs);
        });
        ro.observe(node);
        return () => {
            ro.disconnect();
            if (timerRef.current != null) {
                window.clearTimeout(timerRef.current);
                timerRef.current = null;
                // 关闭/卸载落在静默窗口内：最后一次尺寸不丢（只落盘，不 setState）。
                saveModalSize(storageKey, pendingRef.current ?? size);
                pendingRef.current = null;
            }
            // 交还 inline 控制权给 React style prop，避免残留写死的 px。
            node.style.width = "";
            node.style.height = "";
        };
        // size 只用于卸载兜底，不进依赖：尺寸变化不能重建 ResizeObserver。
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storageKey, bounds.minW, bounds.minH, commitMs, commitPending]);

    return { size, modalRef, commitNow };
}
