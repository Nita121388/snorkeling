// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 会话最近消息方块条的**共享取数与打开管线**（F-1203 从 agentcardmodal 迁出）。
//
// 为什么单独一个文件：整卡弹窗（AgentCardModal）与 agent 悬浮卡（AgentHoverCard）
// 都要「最近 N 条消息方块 + 点某条开消息详情」。这条管线里藏着四条纪律，复制一份
// 就意味着将来某一边忘了其中一条：
//   1. **同步缓存初值**：先用 `getCachedSessionDetail` 同步给值，避免每次打开闪一下空态；
//   2. **缓存优先**：`loadCachedSessionDetail` 自带 TTL + single-flight + 队列，
//      fresh 时直接 resolve（零 RPC），所以取数口只留这一个；
//   3. **停留门限**（`dwellMs`）：悬浮卡是 pointerenter 即开的高频瞬态表面，
//      卡开不足门限就划过的人不该产生任何请求；弹窗是刻意打开的，`dwellMs = 0` 立即取；
//   4. **卸载即取消**：pending 的 setState 必须被 cancelled 挡住（卡关了不该再渲染）。
//
// 点击语义同样收口在 `openSessionMessageDetail`：点的是**那条消息**，缓存里已经滚出
// 窗口时退回整会话详情（不留死点击）。

import { modalsModel } from "@/app/store/modalmodel";
import { AISessionsServiceType } from "@/app/store/services";
import * as React from "react";
import {
    buildRecentMessageSquares,
    readableMessages,
} from "@/app/session-overview/session-message-items";
import type { SessionMessageSquareItem } from "@/app/session-overview/session-message-squares";
import {
    getCachedSessionDetail,
    loadCachedSessionDetail,
} from "@/app/session-overview/session-overview-session-cache";

/**
 * 悬浮卡停留门限（ms）：卡开不足该时长不发任何 Detail 请求。
 * 实测划过 header 通常在 200ms 内；250ms 留一点余量，同时缓存命中时观感零延迟。
 */
export const HoverSquaresDwellMs = 250;

/** 悬浮卡方块上限：比看板（10）更窄的卡面，只留「瞥一眼」够用的几条。 */
export const HoverSquaresLimit = 8;

export type SessionRecentMessages = {
    items: SessionMessageSquareItem[];
    overflow: number;
};

/**
 * 最近消息方块（与看板卡 / 整卡弹窗同一份缓存与裁断管线）。
 *
 * @param sessionId  空串表示未绑定会话：不取数、给空态。
 * @param opts.dwellMs  >0 时先等门限（悬浮卡），0 立即取（弹窗）。
 * @param opts.limit    方块上限，默认看板的 10 条。
 */
export function useSessionRecentMessages(
    sessionId: string,
    opts: { dwellMs?: number; limit?: number } = {}
): SessionRecentMessages {
    const { dwellMs = 0, limit } = opts;
    const service = React.useMemo(() => new AISessionsServiceType(), []);
    const [detail, setDetail] = React.useState<SessionDetail | null>(() =>
        sessionId !== "" ? getCachedSessionDetail(sessionId) : null
    );

    React.useEffect(() => {
        if (sessionId === "") {
            setDetail(null);
            return;
        }
        // 同步缓存初值：避免每次打开都闪一下空态。
        setDetail(getCachedSessionDetail(sessionId));
        let cancelled = false;
        const load = () => {
            loadCachedSessionDetail(service, sessionId, { tail: 100 })
                .then((loaded) => {
                    if (!cancelled) setDetail(loaded);
                })
                .catch(() => {
                    // 会话不存在 / 加载失败：保留缓存值（可能为 null）→ 空态不渲染。
                });
        };
        if (dwellMs > 0) {
            // 停留门限：快速划过（组件先卸载）根本不会走到这里，零请求。
            const timer = setTimeout(load, dwellMs);
            return () => {
                cancelled = true;
                clearTimeout(timer);
            };
        }
        load();
        return () => {
            cancelled = true;
        };
    }, [sessionId, service, dwellMs]);

    return React.useMemo(() => buildRecentMessageSquares(detail, limit), [detail, limit]);
}

/**
 * 点方块 = 打开「你点中的那条消息」。
 *
 * 消息本体从同一份会话缓存按 seq 取（方块条就是从这份缓存裁出来的，正常必命中）；
 * 取不到（缓存已滚出窗口 / TTL 过期且 detail 被换空）才退回整会话详情 —— 不留死点击。
 */
export function openSessionMessageDetail(opts: {
    sessionId: string;
    connection: string;
    seq: number;
    title?: string;
    onJump?: () => void;
}): void {
    const { sessionId, connection, seq, title, onJump } = opts;
    if (sessionId === "") return;
    const message = readableMessages(getCachedSessionDetail(sessionId)).find((item) => item.seq === seq) ?? null;
    if (message == null) {
        modalsModel.pushModal("AISessionDetailModal", {
            sessionId,
            connection: connection !== "" ? connection : undefined,
        });
        return;
    }
    modalsModel.pushModal("AISessionMessageDetailModal", {
        sessionId,
        connection: connection !== "" ? connection : undefined,
        message,
        title,
        onJump,
    });
}
