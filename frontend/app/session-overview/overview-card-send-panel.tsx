// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Overview 卡片 composer（列表行内 variant="inline" + 看板浮层 variant="popover" 共用，
// 11-23-board-card-actions 从 session-overview.tsx 整段搬出，列表行为零变化）。
//
// 为什么单独成模块：看板卡与列表行要发同一句话给同一个 agent。复制一份 composer 意味着
// 「等回复 / 失败重试 / 改为不等待 / 继续等」四条链路会有两份实现，修一处必然漏另一处。
// 这里只管交互与渲染；请求组装（buildCardSendRequest）、超时（cardSendRpcTimeoutMs）、
// 结果映射（outcomeFromSend）、E_AGENT_NOT_READY 逃生口（isAgentNotReadyCode）全部
// 来自 `overview-card-send.ts` 纯函数，不复制逻辑。
//
// 状态挂在面板级（design §4）：`expandedBlockId` 互斥（同时只有一张列表卡展开）、
// `draftByBlock` 存草稿、`sendByBlock` 存行程/结果、`waitReply` 是「发送后等回复」勾选，
// 全部不持久化。看板浮层与列表行共享同一份草稿/行程（同一个 blockId 同一份）。
//
// 契约来源：`11-22-overview-card-send` design §4、`11-23-board-card-actions` design §4；
// roundtrip 语义见 `.trellis/spec/snorkeling-docs/backend/agent-roundtrip-contract.md`
// （超时不是错误）。

import { pickPastedImages, spliceTextAtRange } from "@/app/commontext/commontext-paste-image";
import { upsertCommonTextItem } from "@/app/commontext/commontext-model";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { i18n } from "@/i18n/config";
import { cn, makeIconClass } from "@/util/util";
import * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { atom, useAtomValue, useSetAtom, useStore, type PrimitiveAtom } from "jotai";
import { useTranslation } from "react-i18next";
import {
    getSessionOverviewCacheSnapshot,
    subscribeSessionOverviewCache,
} from "./session-overview-session-cache";
import {
    clearSendDraft,
    getSafeLocalStorage,
    readAllSendDrafts,
    writeSendDraft,
} from "./overview-input-memory";
import { materializeOverviewSendImages } from "./overview-send-paste";
import {
    buildCardSendRequest,
    cardSendRpcTimeoutMs,
    cardSendWaitingLabelKey,
    CardSendPhaseLabelKey,
    CardSendPhaseTone,
    isAgentNotReadyCode,
    outcomeFromSend,
    type CardSendResult,
} from "./overview-card-send";

/** composer 只需要「发到哪个块 / 继续等哪个会话」，不需要整只 OverviewBlock。 */
export type CardSendTarget = {
    blockId: string;
    sessionId: string;
};

type CardSendEntry = CardSendResult | "sending";

/** 异步派发回执（R7，11-24-agentsend-status）：进程内存态，重启即丢（D4）。 */
export type CardSendDispatchEntry = {
    dispatchId: string;
    state: string;
    updatedAt: number;
    /** waiting_user 的门元数据（F-1207）：徽章文案与提示条据此渲染。 */
    gateKind?: string | null;
    gateSummary?: string | null;
    screenExcerpt?: string[];
};

type CardSendSubmitOverrides = {
    /** 显式覆盖「等回复」勾选（失败重试用同一值，「改为不等待」用 false+dispatch）。 */
    waitReply?: boolean;
    /** 异步派发（失败逃生口「改为不等待」）：async:true，立即返回 queued。 */
    dispatch?: boolean;
};

export type CardSendState = {
    expandedBlockId: string | null;
    /**
     * 全板草稿（同步 getter）。
     *
     * W2-2：草稿态存在 `draftAtom`（jotai）里，**不再进 React state** —— 否则每敲一个字都会
     * 换 `CardSendContext` 的 value 引用，把全板每一张卡的 `SendStatusChip` 带着重渲
     * （`BoardCard` 的 memo 被 context 直接击穿）。
     * 仍保留该字段给同步读取场景（测试/回调）使用；需要响应式草稿的组件用 `useCardSendDraft`。
     */
    readonly draftByBlock: Record<string, string>;
    /** 草稿原子（composer 用 `useCardSendDraft` 订阅它，与 context 传播解耦）。 */
    draftAtom: PrimitiveAtom<Record<string, string>>;
    sendByBlock: Record<string, CardSendEntry>;
    sendingStartedAt: Record<string, number>;
    /** 异步派发行程（R7）：blockId → 最近一次派发回执；仅应用存活期内有效。 */
    dispatchByBlock: Record<string, CardSendDispatchEntry>;
    waitReply: boolean;
    setWaitReply: (value: boolean) => void;
    toggleExpanded: (blockId: string) => void;
    collapse: () => void;
    setDraft: (blockId: string, text: string) => void;
    submit: (target: CardSendTarget, text: string, overrides?: CardSendSubmitOverrides) => void;
    retry: (target: CardSendTarget, overrides?: CardSendSubmitOverrides) => void;
    continueWait: (target: CardSendTarget) => void;
    /** unknown 态的 [查状态]：先读派发回执，无记录则强刷会话比对回合数增长。 */
    checkUnknown: (target: CardSendTarget) => void;
    cancelWait: (target: CardSendTarget) => void;
    retryRead: (target: CardSendTarget) => void;
    /** R7：建块后立刻建立本地「正在派发」行程（卡片常驻可见，投递不再隐形）。 */
    markDispatching: (blockId: string) => void;
    /** R7：AgentSendCommand(queued) 回来后记录 dispatchId / state（含 waiting_user 门元数据）。 */
    markDispatchReceipt: (
        blockId: string,
        receipt: {
            dispatchId?: string;
            state?: string;
            gateKind?: string | null;
            gateSummary?: string | null;
            screenExcerpt?: string[];
        }
    ) => void;
    /** R7：SendStatusChip 轮询到回执后应用（confirmed→submitted 清稿 / failed→failed / waiting_user→挂起提醒）。 */
    applyDispatchReceipt: (
        blockId: string,
        record: {
            dispatchid?: string;
            state?: string;
            error?: string;
            gatekind?: string;
            gatesummary?: string;
            screenexcerpt?: string[];
        } | null
    ) => void;
};

export const CardSendContext = React.createContext<CardSendState | null>(null);

/** 无面板时的空草稿原子（hook 仍可无条件调用 useAtomValue，保持 hook 顺序稳定）。 */
const EmptyDraftsAtom = atom<Record<string, string>>({});

/**
 * 响应式读取单张卡的草稿（W2-2）。
 *
 * 草稿存在 `CardSendState.draftAtom` 里：只有 composer 等真正需要草稿的组件订阅它；
 * 常驻的 `SendStatusChip` 只消费 `CardSendContext`，不再被每个按键带着重渲。
 */
export function useCardSendDraft(blockId: string): string {
    const cardSend = React.useContext(CardSendContext);
    const drafts = useAtomValue(cardSend?.draftAtom ?? EmptyDraftsAtom);
    return drafts[blockId] ?? "";
}

/** 草稿落盘防抖（design §3.2：400ms；逐键写 storage 会卡主线程）。 */
export const SendDraftDebounceMs = 400;

function removeRecordKey<T>(record: Record<string, T>, key: string): Record<string, T> {
    if (!(key in record)) return record;
    const next = { ...record };
    delete next[key];
    return next;
}

export function useCardSendState(reload: () => void): CardSendState {
    const [expandedBlockId, setExpandedBlockId] = useState<string | null>(null);
    // 草稿初值来自 localStorage（11-24 R4）：重开面板 / 切视图 / 重启应用都还在。
    // 存在 jotai atom 里（W2-2）：草稿变化不重渲 CardSendContext 消费者。
    const [draftAtom] = useState<PrimitiveAtom<Record<string, string>>>(() => {
        const storage = getSafeLocalStorage();
        return atom<Record<string, string>>(storage == null ? {} : readAllSendDrafts(storage));
    });
    const draftStore = useStore();
    const updateDrafts = useSetAtom(draftAtom);
    const [sendByBlock, setSendByBlock] = useState<Record<string, CardSendEntry>>({});
    const [sendingStartedAt, setSendingStartedAt] = useState<Record<string, number>>({});
    const [waitReply, setWaitReply] = useState(true);
    const [dispatchByBlock, setDispatchByBlock] = useState<Record<string, CardSendDispatchEntry>>({});
    // 引用镜像：回调里要读最新值，但不想为此每次渲染都换函数引用。
    const waitReplyRef = useRef(waitReply);
    waitReplyRef.current = waitReply;
    // 每次发送一个序号：只认最后一次结果（用户可能失败后立即「改为不等待」重发）。
    const sendSeqRef = useRef<Record<string, number>>({});

    // 草稿防抖写盘 / 清除（storage 是外部系统，读写都走 overview-input-memory 纯函数）。
    const draftTimersRef = useRef<Record<string, number>>({});
    const clearDraft = React.useCallback((blockId: string) => {
        updateDrafts((current) => removeRecordKey(current, blockId));
        const storage = getSafeLocalStorage();
        if (storage != null) clearSendDraft(storage, blockId);
        const timer = draftTimersRef.current[blockId];
        if (timer != null) {
            window.clearTimeout(timer);
            delete draftTimersRef.current[blockId];
        }
    }, [updateDrafts]);
    const setDraft = React.useCallback((blockId: string, text: string) => {
        updateDrafts((current) => ({ ...current, [blockId]: text }));
        const storage = getSafeLocalStorage();
        if (storage == null) return;
        const prev = draftTimersRef.current[blockId];
        if (prev != null) window.clearTimeout(prev);
        draftTimersRef.current[blockId] = window.setTimeout(() => {
            delete draftTimersRef.current[blockId];
            writeSendDraft(storage, blockId, text);
        }, SendDraftDebounceMs);
    }, [updateDrafts]);

    const applyOutcome = React.useCallback((blockId: string, outcome: CardSendResult) => {
        setSendByBlock((current) => ({ ...current, [blockId]: outcome }));
        setSendingStartedAt((current) => removeRecordKey(current, blockId));
    }, []);

    const runSend = React.useCallback(
        (target: CardSendTarget, text: string, overrides?: CardSendSubmitOverrides) => {
            const blockId = target.blockId;
            const useWaitReply = overrides?.waitReply ?? waitReplyRef.current;
            const built = buildCardSendRequest({
                blockId,
                text,
                waitReply: useWaitReply,
                dispatch: overrides?.dispatch === true,
            });
            // 空文本在 UI 层就被禁发；这里再兑底一次（纯函数返回 ok:false，不投递）。
            if (!built.ok) return;
            const seq = (sendSeqRef.current[blockId] ?? 0) + 1;
            sendSeqRef.current[blockId] = seq;
            setSendByBlock((current) => ({ ...current, [blockId]: "sending" }));
            setSendingStartedAt((current) => ({ ...current, [blockId]: Date.now() }));
            // RPC timeout 必须覆盖服务端全预算（30s 安静等待 + 180s 提交确认 + 可选等回复窗口），
            // 否则提交确认还在路上就被客户端假杀成「发送失败」（R8 假失败事故根因）。
            const timeout = cardSendRpcTimeoutMs(built.req.replywaitms, useWaitReply);
            RpcApi.AgentSendCommand(TabRpcClient, built.req, { timeout })
                .then((rtn) => {
                    if (sendSeqRef.current[blockId] !== seq) return;
                    const outcome = outcomeFromSend(rtn ?? null);
                    applyOutcome(blockId, outcome);
                    // 只有真发出去才清稿：失败保留给 [重试]；unknown 保留给用户核实后再处置（防重复投递）。
                    if (outcome.phase !== "failed" && outcome.phase !== "unknown") {
                        clearDraft(blockId);
                    }
                    if (outcome.phase === "replied" || outcome.phase === "timeout") {
                        reload();
                    }
                })
                .catch((error) => {
                    if (sendSeqRef.current[blockId] !== seq) return;
                    const outcome = outcomeFromSend(null, error);
                    console.warn("[overview-card-send] 发送未完成", {
                        blockId,
                        phase: outcome.phase,
                        code: outcome.errorCode,
                        error,
                    });
                    applyOutcome(blockId, outcome);
                });
        },
        [applyOutcome, clearDraft, reload]
    );

    const retry = React.useCallback(
        (target: CardSendTarget, overrides?: CardSendSubmitOverrides) => {
            // 失败时草稿未清（见 runSend），原样重发；「改为不等待」只换投递模式。
            runSend(target, draftStore.get(draftAtom)[target.blockId] ?? "", overrides);
        },
        [runSend]
    );

    const continueWait = React.useCallback(
        (target: CardSendTarget) => {
            const blockId = target.blockId;
            const sessionId = target.sessionId;
            if (!sessionId) return;
            setSendingStartedAt((current) => ({ ...current, [blockId]: Date.now() }));
            // 超时后的「继续等」只等状态落回 idle，不重发消息（重发 = 重复投递）。
            RpcApi.SessionWaitCommand(
                TabRpcClient,
                { identifier: sessionId, blockid: blockId, until: "idle", timeoutms: 60_000 },
                { timeout: 75_000 }
            )
                .then((rtn) => {
                    setSendingStartedAt((current) => removeRecordKey(current, blockId));
                    if (rtn?.matched !== true) return;
                    setSendByBlock((current) => {
                        const prev = current[blockId];
                        const base = prev != null && prev !== "sending" ? prev : outcomeFromSend(null);
                        return {
                            ...current,
                            [blockId]: {
                                ...base,
                                phase: "replied",
                                warnings: [],
                                waitedMs: rtn.waitedms ?? base.waitedMs,
                            },
                        };
                    });
                    reload();
                })
                .catch((error) => {
                    console.warn("[overview-card-send] 继续等失败", { blockId, error });
                    setSendingStartedAt((current) => removeRecordKey(current, blockId));
                });
        },
        [reload]
    );

    // unknown 态的 [查状态]（design §5.4）：
    //   1) async 派发路径：读派发回执（AgentDispatchListCommand，内存态，重启即丢）；
    //   2) 无记录（waitreply 同步路径 / 内存已丢）：强刷会话，比对 messageCount 增长
    //      —— 涨了 = 已送达（转 submitted 并清稿）；没涨维持 unknown（诚实，不谎报）。
    const checkUnknown = React.useCallback(
        (target: CardSendTarget) => {
            const blockId = target.blockId;
            const sessionId = target.sessionId;
            void (async () => {
                try {
                    const records = await RpcApi.AgentDispatchListCommand(TabRpcClient, { blockid: blockId, limit: 1 });
                    const record = Array.isArray(records) && records.length > 0 ? records[0] : null;
                    const state =
                        record != null ? ((record as Record<string, unknown>).state as string | undefined) : undefined;
                    if (state === "confirmed") {
                        setSendByBlock((current) => {
                            const prev = current[blockId];
                            const base = prev != null && prev !== "sending" ? prev : outcomeFromSend(null);
                            return { ...current, [blockId]: { ...base, phase: "submitted", warnings: [] } };
                        });
                        clearDraft(blockId);
                        reload();
                        return;
                    }
                    if (state === "failed") {
                        const message = String((record as Record<string, unknown>).error ?? "");
                        setSendByBlock((current) => {
                            const prev = current[blockId];
                            const base = prev != null && prev !== "sending" ? prev : outcomeFromSend(null);
                            return { ...current, [blockId]: { ...base, phase: "failed", errorMessage: message } };
                        });
                        return;
                    }
                    if (state === "pending" || state === "delivering") {
                        // 派发仍在途：维持 unknown，回执可再查。
                        return;
                    }
                } catch (e) {
                    console.warn("[overview-card-send] 查派发回执失败", { blockId, e });
                }
                if (sessionId == null || sessionId === "") return;
                // 无派发记录：刷新会话比对回合数。
                const before =
                    getSessionOverviewCacheSnapshot([sessionId]).summaries[sessionId]?.messageCount ?? null;
                reload();
                let settled = false;
                const unsubscribe = subscribeSessionOverviewCache(() => {
                    if (settled) return;
                    const after =
                        getSessionOverviewCacheSnapshot([sessionId]).summaries[sessionId]?.messageCount ?? null;
                    if (after == null || before == null) return;
                    if (after > before) {
                        settled = true;
                        unsubscribe();
                        setSendByBlock((current) => {
                            const prev = current[blockId];
                            const base = prev != null && prev !== "sending" ? prev : outcomeFromSend(null);
                            return { ...current, [blockId]: { ...base, phase: "submitted", warnings: [] } };
                        });
                        clearDraft(blockId);
                    }
                });
                window.setTimeout(() => unsubscribe(), 15_000);
            })();
        },
        [clearDraft, reload]
    );

    const cancelWait = React.useCallback((target: CardSendTarget) => {
        setSendByBlock((current) => removeRecordKey(current, target.blockId));
        setSendingStartedAt((current) => removeRecordKey(current, target.blockId));
    }, []);

    const retryRead = React.useCallback(
        (target: CardSendTarget) => {
            // reply-empty：答复存在但索引没跟上；強刷 detail（refreshSeq → forceRefresh）。
            setSendByBlock((current) => {
                const prev = current[target.blockId];
                if (prev == null || prev === "sending") return current;
                return {
                    ...current,
                    [target.blockId]: {
                        ...prev,
                        warnings: prev.warnings.filter((warning) => warning !== "reply-empty"),
                    },
                };
            });
            reload();
        },
        [reload]
    );

    // ── R7 异步派发可追溯（11-24-agentsend-status）──
    // pkg/agentdispatch 是纯内存 Store，重启即丢（决策 D4：v1 不落盘）。
    // 重启后卡片不显示历史派发状态，也绝不能因此显示「未发送」。
    const markDispatching = React.useCallback((blockId: string) => {
        setSendByBlock((current) => ({ ...current, [blockId]: "sending" }));
        setSendingStartedAt((current) => ({ ...current, [blockId]: Date.now() }));
    }, []);

    const markDispatchReceipt = React.useCallback(
        (
            blockId: string,
            receipt: {
                dispatchId?: string;
                state?: string;
                gateKind?: string | null;
                gateSummary?: string | null;
                screenExcerpt?: string[];
            }
        ) => {
            if (receipt.state == null || receipt.state === "") return;
            setDispatchByBlock((current) => ({
                ...current,
                [blockId]: {
                    dispatchId: receipt.dispatchId ?? current[blockId]?.dispatchId ?? "",
                    state: receipt.state,
                    updatedAt: Date.now(),
                    gateKind: receipt.gateKind ?? current[blockId]?.gateKind ?? null,
                    gateSummary: receipt.gateSummary ?? current[blockId]?.gateSummary ?? null,
                    screenExcerpt: receipt.screenExcerpt ?? current[blockId]?.screenExcerpt ?? [],
                },
            }));
        },
        []
    );

    const applyDispatchReceipt = React.useCallback(
        (
            blockId: string,
            record: {
                dispatchid?: string;
                state?: string;
                error?: string;
                gatekind?: string;
                gatesummary?: string;
                screenexcerpt?: string[];
            } | null
        ) => {
            const state = record?.state;
            if (state == null || state === "") return;
            markDispatchReceipt(blockId, {
                dispatchId: record?.dispatchid,
                state,
                gateKind: record?.gatekind ?? null,
                gateSummary: record?.gatesummary ?? null,
                screenExcerpt: record?.screenexcerpt ?? [],
            });
            if (state === "waiting_user") {
                // 启动门挂起：不是失败，草稿与消息都还在（后端保留 Text64），
                // 绝不弹错误、绝不清稿；徽章常驻直到用户处理/自动续投。
                setSendByBlock((current) => {
                    const prev = current[blockId];
                    const base = prev != null && prev !== "sending" ? prev : outcomeFromSend(null);
                    return {
                        ...current,
                        [blockId]: {
                            ...base,
                            phase: "waiting_user",
                            gateKind: record?.gatekind ?? "unknown",
                            gateSummary: record?.gatesummary ?? "",
                            screenExcerpt: record?.screenexcerpt ?? [],
                        },
                    };
                });
                return;
            }
            if (state === "confirmed") {
                setSendByBlock((current) => {
                    const prev = current[blockId];
                    const base = prev != null && prev !== "sending" ? prev : outcomeFromSend(null);
                    return { ...current, [blockId]: { ...base, phase: "submitted", warnings: [] } };
                });
                clearDraft(blockId);
                return;
            }
            if (state === "failed") {
                setSendByBlock((current) => {
                    const prev = current[blockId];
                    const base = prev != null && prev !== "sending" ? prev : outcomeFromSend(null);
                    return {
                        ...current,
                        [blockId]: { ...base, phase: "failed", errorMessage: record?.error ?? "" },
                    };
                });
            }
        },
        [clearDraft, markDispatchReceipt]
    );

    const toggleExpanded = React.useCallback((blockId: string) => {
        // 互斥：再点同一张卡 = 收起；面板同一时刻只有一张卡展开。
        setExpandedBlockId((current) => (current === blockId ? null : blockId));
    }, []);

    return useMemo<CardSendState>(
        () => ({
            expandedBlockId,
            // 同步 getter（W2-2）：读 atom 现值，不进 useMemo deps —— 草稿变化不换 context value。
            get draftByBlock(): Record<string, string> {
                return draftStore.get(draftAtom);
            },
            draftAtom,
            sendByBlock,
            sendingStartedAt,
            dispatchByBlock,
            waitReply,
            setWaitReply,
            toggleExpanded,
            collapse: () => setExpandedBlockId(null),
            setDraft,
            submit: (target, text, overrides) => runSend(target, text, overrides),
            retry,
            continueWait,
            checkUnknown,
            cancelWait,
            retryRead,
            markDispatching,
            markDispatchReceipt,
            applyDispatchReceipt,
        }),
        [
            expandedBlockId,
            draftAtom,
            draftStore,
            sendByBlock,
            sendingStartedAt,
            dispatchByBlock,
            waitReply,
            setWaitReply,
            runSend,
            retry,
            continueWait,
            checkUnknown,
            cancelWait,
            retryRead,
            markDispatching,
            markDispatchReceipt,
            applyDispatchReceipt,
            toggleExpanded,
        ]
    );
}

export function useSendingSeconds(startedAt: number | undefined): number {
    const [elapsed, setElapsed] = useState(0);
    useEffect(() => {
        if (startedAt == null) {
            setElapsed(0);
            return;
        }
        const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
        tick();
        const timer = window.setInterval(tick, 1000);
        return () => window.clearInterval(timer);
    }, [startedAt]);
    return elapsed;
}

export type CardSendPanelVariant = "inline" | "popover";

export type CardSendPanelProps = {
    blockId: string;
    /** 继续等（SessionWaitCommand）需要会话标识；恢复/发送链路本身只用 blockId。 */
    sessionId: string;
    /** inline = 列表行内展开体（行为与 11-22 版零变化）；popover = 看板浮层（320px，浮在卡上）。 */
    variant: CardSendPanelVariant;
    /** popover 的「发送后等回复」初值（默认 true）；inline 恒跟随面板级勾选。 */
    defaultWaitReply?: boolean;
    /** 挂载后聚焦输入框（不切激活块 / 不切 Tab）。 */
    autoFocus?: boolean;
    /** Esc / 收起回调：popover 传 onClose 关浮层；inline 不传则收起展开体。 */
    onClose?: () => void;
    /**
     * 该块所属连接（11-24 R9）：非空 = 远端块，图片粘贴不生效（落盘路径在 agent 侧不存在），
     * 给内联提示。不传/空串 = 本地块（默认）。
     */
    connection?: string | null;
};

/**
 * 卡片 composer：textarea（Enter 发送 / Shift+Enter 换行 / Esc 收起）+ 等回复勾选 +
 * 行程徽章 + 失败重试（E_AGENT_NOT_READY 额外给「改为不等待」）+ 超时继续等 + reply-empty 重读。
 * variant 只切根类名（is-inline / is-popover），行为同一条链路。
 */
export function CardSendPanel({
    blockId,
    sessionId,
    variant,
    defaultWaitReply = true,
    autoFocus,
    onClose,
    connection,
}: CardSendPanelProps) {
    const { t } = useTranslation("session-overview");
    const cardSend = React.useContext(CardSendContext);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    // 草稿走 atom 订阅（W2-2）：只有这个 composer 随输入重渲，不惊动全板。
    const draft = useCardSendDraft(blockId);
    const entry = cardSend?.sendByBlock[blockId];
    const sending = entry === "sending";
    const result = entry != null && entry !== "sending" ? entry : null;
    const elapsedSecs = useSendingSeconds(cardSend?.sendingStartedAt[blockId]);
    // 浮层自己记「等回复」勾选（初值 defaultWaitReply）；行内沿用面板级共享勾选（行为零变化）。
    const [localWaitReply, setLocalWaitReply] = useState<boolean | null>(
        variant === "popover" ? defaultWaitReply : null
    );
    const waitReply = localWaitReply ?? (cardSend?.waitReply ?? true);
    const target = useMemo<CardSendTarget>(() => ({ blockId, sessionId }), [blockId, sessionId]);
    const draftEmpty = draft.trim() === "";
    const isRemoteBlock = connection != null && connection !== "";
    // Esc 收起：popover 只关浮层；inline 沿用原行为（collapse 展开体）。
    const closePanel = () => {
        if (onClose != null) {
            onClose();
        } else {
            cardSend?.collapse();
        }
    };
    const submitDraft = () => {
        if (cardSend == null || draftEmpty) return;
        cardSend.submit(target, draft, { waitReply });
    };
    // ── 存到 CommonText（11-24 R5）：不发送、不清草稿、不弹窗；重复内联提示 ──
    const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
    useEffect(() => {
        if (saveFeedback == null) return;
        const timer = window.setTimeout(() => setSaveFeedback(null), 3000);
        return () => window.clearTimeout(timer);
    }, [saveFeedback]);
    // ── 粘贴图片（11-24 R9）：落盘 overview-send-images → 光标处插 markdown ──
    const [pasteWarning, setPasteWarning] = useState<string | null>(null);
    useEffect(() => {
        if (pasteWarning == null) return;
        const timer = window.setTimeout(() => setPasteWarning(null), 4000);
        return () => window.clearTimeout(timer);
    }, [pasteWarning]);
    const insertImagesAtCaret = (blobs: Blob[]) => {
        const node = textareaRef.current;
        const start = node?.selectionStart ?? draft.length;
        const end = node?.selectionEnd ?? start;
        void materializeOverviewSendImages(blobs)
            .then(({ markdown, failures }) => {
                if (markdown !== "") {
                    const next = spliceTextAtRange(draft, start, end, markdown);
                    // 走 R4 的持久化通道：插入后天然落盘。
                    cardSend?.setDraft(blockId, next.text);
                    window.requestAnimationFrame(() => {
                        const target = textareaRef.current;
                        target?.focus();
                        target?.setSelectionRange(next.caret, next.caret);
                    });
                }
                // 落盘失败不留半截引用：失败项只给内联提示。
                if (failures.length > 0) setPasteWarning(failures[0]);
            })
            .catch((error: unknown) => {
                setPasteWarning(error instanceof Error ? error.message : String(error));
            });
    };
    const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const blobs = pickPastedImages(event.clipboardData?.items);
        // 非图片粘贴（纯文本/HTML）零变化：不 preventDefault，交浏览器默认。
        if (blobs.length === 0) return;
        event.preventDefault();
        if (isRemoteBlock) {
            setPasteWarning(i18n.t("session-overview:panel.cardSendPasteImageRemote"));
            return;
        }
        insertImagesAtCaret(blobs);
    };
    const saveToCommonText = () => {
        if (draftEmpty) return;
        void upsertCommonTextItem({ title: "", text: draft })
            .then(() => setSaveFeedback("saved"))
            .catch((error: unknown) => {
                const message = error instanceof Error ? error.message : String(error);
                setSaveFeedback(message.includes("Common text already exists") ? "duplicate" : "failed");
                if (!message.includes("Common text already exists")) {
                    console.warn("[overview-card-send] 存 CommonText 失败", { blockId, error });
                }
            });
    };
    // 展开即聚焦输入框，但不切激活块/不切 Tab：只 focus，不碰 layout/focus API。
    useEffect(() => {
        if (!autoFocus) return;
        const node = textareaRef.current;
        if (node == null) return;
        const timer = window.setTimeout(() => node.focus({ preventScroll: true }), 0);
        return () => window.clearTimeout(timer);
    }, [autoFocus, blockId]);

    // ── 启动门提示条（F-1207 Pack 4）：挂起不是失败，三个动作都在原地 ──
    const [gateScreenOpen, setGateScreenOpen] = useState(false);
    const [gateCopied, setGateCopied] = useState(false);
    const [gateBusy, setGateBusy] = useState<null | "jump" | "diagnostic" | "sendnow">(null);
    const [gateError, setGateError] = useState<string | null>(null);
    const waitingUser = result?.phase === "waiting_user";
    const gateDispatchId = cardSend?.dispatchByBlock[blockId]?.dispatchId ?? "";

    const jumpToTerminal = React.useCallback(async () => {
        if (gateBusy != null) return;
        setGateBusy("jump");
        setGateError(null);
        try {
            // 块 → tab 解析走既有 observe RPC（ui state 每块都带 tabid），不新增后端命令。
            const snapshot = await RpcApi.UIStateCommand(TabRpcClient, {});
            const tabId = snapshot?.blocks?.find((blk) => blk.blockid === blockId)?.tabid ?? "";
            // 动态导入：跳转链路带 layout/global store，别让 composer 静态依赖它（也被测试隔离）。
            const model = await import("./session-overview-model");
            model.jumpToOverviewBlock(tabId, blockId);
        } catch (error) {
            console.warn("[overview-card-send] 跳转终端失败", { blockId, error });
            setGateError(i18n.t("session-overview:panel.gateJumpFailed"));
        } finally {
            setGateBusy(null);
        }
    }, [blockId, gateBusy]);

    const copyDiagnostic = React.useCallback(async () => {
        if (gateBusy != null || gateDispatchId === "") return;
        setGateBusy("diagnostic");
        setGateError(null);
        try {
            const res = await RpcApi.AgentDispatchDiagnosticCommand(TabRpcClient, { dispatchid: gateDispatchId });
            await navigator.clipboard.writeText(res?.diagnostictext ?? "");
            setGateCopied(true);
            window.setTimeout(() => setGateCopied(false), 2000);
        } catch (error) {
            console.warn("[overview-card-send] 复制诊断失败", { blockId, error });
            setGateError(i18n.t("session-overview:panel.gateCopyFailed"));
        } finally {
            setGateBusy(null);
        }
    }, [blockId, gateBusy, gateDispatchId]);

    const sendNow = React.useCallback(async () => {
        if (gateBusy != null || gateDispatchId === "") return;
        setGateBusy("sendnow");
        setGateError(null);
        try {
            // 后端对 waiting_user 的 Retry = 通知原 worker 立即续投（不新建 goroutine，不双投）。
            await RpcApi.AgentDispatchRetryCommand(TabRpcClient, { dispatchid: gateDispatchId });
            cardSend?.markDispatching(blockId);
        } catch (error) {
            console.warn("[overview-card-send] 立即发送失败", { blockId, error });
            setGateError(error instanceof Error ? error.message : String(error));
        } finally {
            setGateBusy(null);
        }
    }, [blockId, cardSend, gateBusy, gateDispatchId]);

    return (
        <div
            className={cn("session-overview-card-send-panel", variant === "popover" ? "is-popover" : "is-inline")}
            data-overview-card-send-panel={variant}
        >
            {/* 启动门挂起（F-1207）：原因摘要 + 折叠屏幕 + 三个动作（不是失败，草稿/消息都在） */}
            {waitingUser && result != null ? (
                <div
                    className="session-overview-card-send-gate"
                    data-overview-send-gate-banner={blockId}
                    role="status"
                >
                    <div className="session-overview-card-send-gate-head">
                        <i className={makeIconClass("hand", false)} />
                        <span className="session-overview-card-send-gate-label">
                            {t(cardSendWaitingLabelKey(result.gateKind))}
                        </span>
                    </div>
                    <span className="session-overview-card-send-gate-text">
                        {result.gateSummary ? `${result.gateSummary} ` : ""}
                        {t("session-overview:panel.gateBannerTitle")}
                    </span>
                    {result.screenExcerpt.length > 0 ? (
                        <div className="session-overview-card-send-gate-screen-wrap">
                            <button
                                type="button"
                                className="session-overview-card-send-gate-toggle"
                                data-overview-send-gate-screen-toggle={blockId}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setGateScreenOpen((open) => !open);
                                }}
                            >
                                {gateScreenOpen
                                    ? t("session-overview:panel.gateBannerScreenHide")
                                    : t("session-overview:panel.gateBannerScreenShow")}
                            </button>
                            {gateScreenOpen ? (
                                <pre
                                    className="session-overview-card-send-gate-screen"
                                    data-overview-send-gate-screen={blockId}
                                    aria-label={t("session-overview:panel.gateScreenPreviewHeading")}
                                >
                                    {result.screenExcerpt.join("\n")}
                                </pre>
                            ) : null}
                        </div>
                    ) : null}
                    <div className="session-overview-card-send-gate-actions">
                        <button
                            type="button"
                            className="session-overview-card-send-gate-action"
                            data-overview-send-gate-jump={blockId}
                            disabled={gateBusy != null}
                            onClick={(event) => {
                                event.stopPropagation();
                                void jumpToTerminal();
                            }}
                        >
                            {t("session-overview:panel.gateJumpToTerminal")}
                        </button>
                        <button
                            type="button"
                            className="session-overview-card-send-gate-action"
                            data-overview-send-gate-diagnostic={blockId}
                            disabled={gateBusy != null || gateDispatchId === ""}
                            onClick={(event) => {
                                event.stopPropagation();
                                void copyDiagnostic();
                            }}
                        >
                            {gateCopied
                                ? t("session-overview:panel.gateCopyDiagnosticDone")
                                : t("session-overview:panel.gateCopyDiagnostic")}
                        </button>
                        <button
                            type="button"
                            className="session-overview-card-send-gate-action is-primary"
                            data-overview-send-gate-sendnow={blockId}
                            disabled={gateBusy != null || gateDispatchId === ""}
                            onClick={(event) => {
                                event.stopPropagation();
                                void sendNow();
                            }}
                        >
                            {t("session-overview:panel.gateSendNow")}
                        </button>
                    </div>
                    {gateError != null ? (
                        <span className="session-overview-card-send-gate-error" role="alert">
                            {"⚠ "}
                            {gateError}
                        </span>
                    ) : null}
                </div>
            ) : null}
            {/* composer：Enter 发送 / Shift+Enter 换行 / Esc 收起 */}
            <textarea
                ref={textareaRef}
                className="session-overview-card-send-input"
                data-overview-card-send-input={blockId}
                placeholder={t("session-overview:panel.cardSendPlaceholder")}
                value={draft}
                spellCheck={false}
                aria-label={t("session-overview:panel.cardSendPlaceholder")}
                onChange={(event) => cardSend?.setDraft(blockId, event.target.value)}
                onPaste={(event) => {
                    event.stopPropagation();
                    handlePaste(event);
                }}
                onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Escape") {
                        closePanel();
                        return;
                    }
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        submitDraft();
                    }
                }}
            />
            <div className="session-overview-card-send-footer">
                <label className="session-overview-card-send-wait">
                    <input
                        type="checkbox"
                        data-overview-card-send-wait={blockId}
                        checked={waitReply}
                        onChange={(event) => {
                            // inline 写回面板级共享勾选（原行为）；popover 只改本地。
                            if (variant === "inline") {
                                cardSend?.setWaitReply(event.target.checked);
                            } else {
                                setLocalWaitReply(event.target.checked);
                            }
                        }}
                    />
                    <span>{t("session-overview:panel.cardSendWaitReply")}</span>
                </label>
                {/* 行程徽章：发送中显秒数，结果按 phase 上色（replied 绿 / timeout 黄 / failed 红 / unconfirmed 橙） */}
                {sending ? (
                    <span className="session-overview-card-send-badge is-pending">
                        <i className={makeIconClass("spinner", false)} />
                        <span>{i18n.t("session-overview:panel.cardSendSending", { secs: elapsedSecs })}</span>
                    </span>
                ) : result != null ? (
                    <span className={cn("session-overview-card-send-badge", `is-${CardSendPhaseTone[result.phase]}`)}>
                        <span>{i18n.t(CardSendPhaseLabelKey[result.phase])}</span>
                        {result.phase === "timeout" ? (
                            <span className="session-overview-card-send-badge-note">
                                {Math.floor(result.waitedMs / 1000)}s
                            </span>
                        ) : null}
                    </span>
                ) : null}
                {saveFeedback != null ? (
                    <span
                        className={cn(
                            "session-overview-card-send-badge",
                            saveFeedback === "saved" && "is-ok",
                            saveFeedback === "duplicate" && "is-warn",
                            saveFeedback === "failed" && "is-danger"
                        )}
                        data-overview-card-send-save-feedback={saveFeedback}
                    >
                        <span>
                            {saveFeedback === "saved"
                                ? i18n.t("session-overview:panel.cardSaveCommonText_saved")
                                : saveFeedback === "duplicate"
                                  ? i18n.t("session-overview:panel.cardSaveCommonText_duplicate")
                                  : i18n.t("session-overview:panel.cardSaveCommonText_failed")}
                        </span>
                    </span>
                ) : null}
                <button
                    type="button"
                    className="session-overview-card-send-save-commontext"
                    data-overview-card-send-save-commontext={blockId}
                    disabled={draftEmpty}
                    title={t("session-overview:panel.cardSendSaveCommonText")}
                    aria-label={t("session-overview:panel.cardSendSaveCommonText")}
                    onClick={(event) => {
                        event.stopPropagation();
                        saveToCommonText();
                    }}
                >
                    <i className={makeIconClass("bookmark", false)} />
                </button>
                <button
                    type="button"
                    className="session-overview-card-send-submit"
                    data-overview-card-send-submit={blockId}
                    disabled={sending || draftEmpty}
                    onClick={(event) => {
                        event.stopPropagation();
                        submitDraft();
                    }}
                >
                    <span>{t("session-overview:panel.cardSendSubmit")}</span>
                </button>
            </div>
            {/* R3.3 失败不弹窗：原地 ⚠ <code> <msg> [重试]；E_AGENT_NOT_READY 额外给 [改为不等待] */}
            {result?.phase === "failed" ? (
                <div className="session-overview-card-send-alert is-danger" role="alert">
                    <span className="session-overview-card-send-alert-text">
                        {"⚠ "}
                        {result.errorCode ? `${result.errorCode} ` : ""}
                        {result.errorMessage ?? ""}
                    </span>
                    <button
                        type="button"
                        className="session-overview-card-send-alert-button"
                        data-overview-card-send-retry={blockId}
                        onClick={(event) => {
                            event.stopPropagation();
                            cardSend?.retry(target, { waitReply });
                        }}
                    >
                        {t("session-overview:panel.cardSendRetry")}
                    </button>
                    {isAgentNotReadyCode(result.errorCode) ? (
                        <button
                            type="button"
                            className="session-overview-card-send-alert-button"
                            onClick={(event) => {
                                event.stopPropagation();
                                cardSend?.retry(target, { waitReply: false, dispatch: true });
                            }}
                        >
                            {t("session-overview:panel.cardSendNoWait")}
                        </button>
                    ) : null}
                </div>
            ) : null}
            {/* 粘贴图片失败 / 远端块禁用：内联提示，不弹窗 */}
            {pasteWarning != null ? (
                <div className="session-overview-card-send-alert is-warn" data-overview-card-send-paste-warning>
                    <span className="session-overview-card-send-alert-text">
                        {"⚠ "}
                        {pasteWarning}
                    </span>
                </div>
            ) : null}
            {/* unknown（客户端超时/取消）：结果未知，绝不给 [重试]（防重复投递），只给 [查状态] [继续等] */}
            {result?.phase === "unknown" ? (
                <div className="session-overview-card-send-alert is-warn" data-overview-card-send-unknown={blockId}>
                    <span className="session-overview-card-send-alert-text">
                        {"⚠ "}
                        {t("session-overview:panel.cardSendUnknown")}
                    </span>
                    <button
                        type="button"
                        className="session-overview-card-send-alert-button"
                        data-overview-card-send-check-status={blockId}
                        onClick={(event) => {
                            event.stopPropagation();
                            cardSend?.checkUnknown(target);
                        }}
                    >
                        {t("session-overview:panel.cardSendCheckStatus")}
                    </button>
                    <button
                        type="button"
                        className="session-overview-card-send-alert-button"
                        onClick={(event) => {
                            event.stopPropagation();
                            cardSend?.continueWait(target);
                        }}
                    >
                        {t("session-overview:panel.cardSendContinueWait")}
                    </button>
                </div>
            ) : null}
            {/* 超时不算失败（agent-roundtrip-contract §3）：停在等回复，给 [继续等] [取消] */}
            {result?.phase === "timeout" ? (
                <div className="session-overview-card-send-alert is-warn">
                    <button
                        type="button"
                        className="session-overview-card-send-alert-button"
                        onClick={(event) => {
                            event.stopPropagation();
                            cardSend?.continueWait(target);
                        }}
                    >
                        {t("session-overview:panel.cardSendContinueWait")}
                    </button>
                    <button
                        type="button"
                        className="session-overview-card-send-alert-button"
                        onClick={(event) => {
                            event.stopPropagation();
                            cardSend?.cancelWait(target);
                        }}
                    >
                        {t("session-overview:panel.cardSendCancelWait")}
                    </button>
                </div>
            ) : null}
            {/* reply-empty：答复存在但索引没跟上，给 [重试读取] */}
            {result != null && result.warnings.includes("reply-empty") ? (
                <div className="session-overview-card-send-alert is-warn">
                    <span className="session-overview-card-send-alert-text">{"⚠ reply-empty"}</span>
                    <button
                        type="button"
                        className="session-overview-card-send-alert-button"
                        onClick={(event) => {
                            event.stopPropagation();
                            cardSend?.retryRead(target);
                        }}
                    >
                        {t("session-overview:panel.cardSendRetryRead")}
                    </button>
                </div>
            ) : null}
        </div>
    );
}
