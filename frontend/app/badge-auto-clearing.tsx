// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import {
    clearBadgesForBlockOnFocus,
    clearBadgesForTabOnFocus,
    getBadgeAtom,
    getBlockBadgeAtom,
} from "@/app/store/badge";
import { globalStore } from "@/app/store/jotaiStore";
import { getLayoutModelForStaticTab } from "@/layout/index";
import type { LayoutNode } from "@/layout/lib/types";
import { atoms } from "@/store/global";
import { NullAtom } from "@/util/util";
import { Atom, useAtomValue } from "jotai";
import { useEffect, useRef } from "react";

/**
 * 聚焦/停留一段时间后自动清掉当前块与当前 Tab 的徽章。
 *
 * 必须容忍「布局模型还没就绪」：新 Tab 首屏时 tabData 尚未加载完，
 * `getLayoutModelForStaticTab()` 会直接 `return;`（undefined）。旧实现无条件
 * `useAtomValue(layoutModel.focusedNode)`，整个 App 被 RootErrorBoundary 接住
 * → 首屏崩塌黑屏（2026-12-07 09:04:53 真机日志 root-render-error，E4①）。
 * 现在用 NullAtom 兜底 + effect 守卫：模型没就绪时安静返回 null。
 */
export const BadgeAutoClearing = () => {
    const tabId = useAtomValue(atoms.staticTabId);
    const documentHasFocus = useAtomValue(atoms.documentHasFocus);
    const layoutModel = getLayoutModelForStaticTab();
    const focusedNode = useAtomValue((layoutModel?.focusedNode ?? NullAtom) as Atom<LayoutNode | null>);
    const focusedBlockId = focusedNode?.data?.blockId;
    const badge = useAtomValue(getBlockBadgeAtom(focusedBlockId));
    const tabTransientBadge = useAtomValue(getBadgeAtom(tabId != null ? `tab:${tabId}` : null));
    const prevFocusedBlockIdRef = useRef<string>(null);
    const prevDocHasFocusRef = useRef<boolean>(false);
    const prevTabDocHasFocusRef = useRef<boolean>(false);

    useEffect(() => {
        if (layoutModel == null) {
            return;
        }
        if (!focusedBlockId || !badge || !documentHasFocus) {
            prevFocusedBlockIdRef.current = focusedBlockId;
            prevDocHasFocusRef.current = documentHasFocus;
            return;
        }
        const focusSwitched =
            prevFocusedBlockIdRef.current !== focusedBlockId || prevDocHasFocusRef.current !== documentHasFocus;
        prevFocusedBlockIdRef.current = focusedBlockId;
        prevDocHasFocusRef.current = documentHasFocus;
        const delay = focusSwitched ? 500 : 3000;
        const timeoutId = setTimeout(() => {
            if (!document.hasFocus()) {
                return;
            }
            const currentFocusedNode = globalStore.get(layoutModel.focusedNode);
            if (currentFocusedNode?.data?.blockId === focusedBlockId) {
                clearBadgesForBlockOnFocus(focusedBlockId);
            }
        }, delay);
        return () => clearTimeout(timeoutId);
    }, [focusedBlockId, badge, documentHasFocus, layoutModel]);

    useEffect(() => {
        if (!tabId || !tabTransientBadge || !documentHasFocus) {
            prevTabDocHasFocusRef.current = documentHasFocus;
            return;
        }
        const focusSwitched = prevTabDocHasFocusRef.current !== documentHasFocus;
        prevTabDocHasFocusRef.current = documentHasFocus;
        const delay = focusSwitched ? 500 : 3000;
        const timeoutId = setTimeout(() => {
            if (!document.hasFocus()) {
                return;
            }
            clearBadgesForTabOnFocus(tabId);
        }, delay);
        return () => clearTimeout(timeoutId);
    }, [tabId, tabTransientBadge, documentHasFocus]);

    return null;
};
