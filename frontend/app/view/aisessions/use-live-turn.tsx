// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// useLiveTurn: accumulates in-flight chat SSE events (user echo / assistant
// text / tool runs) into a single "live turn" view model so the message list
// can render streaming output inline. Cleared by the caller once the
// post-turn DetailDelta refresh lands (see handleTurnEnd below).
//
// 时间线模型：事件按真实到达顺序追加为有序 items（thinking / text / tool
// 交替分段），与落盘渲染（消息 + ToolCallCard 按时间线交错）天然对齐——
// 旧版把事件分桶后按固定顺序 thinking→tools→text 渲染，会在工具插队时把
// 已到达正文推到底部、落盘瞬间又跳回，造成视觉断裂。
//
// ponytail: steer turns ride a second, silently-drained SSE connection and do
// NOT feed this hook; their content appears via the next DetailDelta refresh.
// Upgrade path: multiplex both connections through one event reducer.

import { WaveStreamdown } from "@/app/element/streamdown";
import { i18n } from "@/i18n/config";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AskUserCard, type AskUserResponse } from "./ask-user-card";
import { ChangedFilesStrip, extractChangedFiles, type ChangedFileEntry } from "./changed-files-strip";
import { ThinkingDisclosure, ToolCallRow } from "./session-message";
import { ImageLightbox, MessageImageGrid, type MessageImage } from "./image-lightbox";
import { ToolGroup } from "./tool-group";
import { ToolDiffView, parseToolDiff } from "./tool-diff-view";
import type { ChatEvent } from "./use-chat-stream";
import type { SessionDetailTimelineItem } from "./utils";

export type LiveToolRun = {
    id?: string;
    name: string;
    /** undefined = 仍在运行 */
    status?: string;
    /** preparing = 参数流式生成中；executing = 工具实际执行中 */
    phase?: "preparing" | "executing";
    /** 调用参数（tool_call_start 的 detail），用于行预览，对齐落盘 ToolCall.summary */
    args?: string;
    /** 执行结果（update/end 的 detail），放展开区，对齐落盘 ToolCall.output */
    result?: string;
};

export type LiveItem =
    | { kind: "thinking"; text: string }
    | { kind: "text"; text: string }
    | { kind: "tool"; tool: LiveToolRun };

export type LiveTurnError = {
    message: string;
    retryable: boolean;
};

/** B5-A: 终端类工具（实时尾部滚动输出）的判定集合。 */
const TerminalToolNames = new Set(["bash", "shell", "exec"]);

/**
 * B5-A: LiveBashOutput —— 终端类工具运行中的展开区输出：detail 每次变化自动
 * 滚到底部（尾部跟随），非运行态仍走普通 <pre>（renderToolDetail 内分流）。
 * Diff 类工具不进入这里（ToolDiffView 优先）。
 */
export function LiveBashOutput({ content }: { content: string }) {
    const preRef = useRef<HTMLPreElement>(null);
    useEffect(() => {
        const el = preRef.current;
        if (el != null) el.scrollTop = el.scrollHeight;
    }, [content]);
    return (
        <pre
            ref={preRef}
            data-testid="live-bash-output"
            className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded bg-panel p-2 text-[11px] leading-4 text-primary"
        >
            {content}
        </pre>
    );
}

/** 发送时附带的图片（完整 data: URL），落盘消息接手前在 live 用户气泡内回显 */
export type LiveTurnUserImage = {
    dataUrl: string;
    mimeType: string;
    name?: string;
};

/** ask_user 权限/确认/选择请求（B4-C）：按 askUserId 幂等 upsert，决策经 AskUserCard 写回。 */
export type LiveAskUser = {
    askUserId: string;
    body: Record<string, unknown>;
};

export type LiveTurn = {
    userText: string;
    userMessageSeqFloor: number;
    items: LiveItem[];
    error?: LiveTurnError;
    userImages?: LiveTurnUserImage[];
    askUsers?: LiveAskUser[];
};

export type LiveTurns = Record<string, LiveTurn>;

const emptyTurn = (
    userText = "",
    userMessageSeqFloor = 0,
    userImages?: LiveTurn["userImages"]
): LiveTurn => ({
    userText,
    userMessageSeqFloor,
    items: [],
    // 空数组不落键，保持既有 toEqual 契约（无图 turn 与旧结构完全一致）。
    ...(userImages != null && userImages.length > 0 ? { userImages } : {}),
    error: undefined,
});
const LiveTurnFallbackFlushMs = 100;

/** 后端 previewArgs 给 tool_call_start 的 detail 带 "args " 前缀，落盘 summary 没有，去掉对齐。 */
function stripArgsPrefix(detail?: string): string | undefined {
    if (detail == null) return detail;
    return detail.startsWith("args ") ? detail.slice("args ".length) : detail;
}

function matchesTool(tool: LiveToolRun, evt: ChatEvent): boolean {
    return evt.toolCallId ? tool.id === evt.toolCallId : tool.name === evt.toolName;
}

/** 从尾部找最近一个匹配的工具 item 并更新（工具可能同名/乱序结束）。 */
function updateLastMatchingTool(
    items: LiveItem[],
    evt: ChatEvent,
    patch: (tool: LiveToolRun) => LiveToolRun
): LiveItem[] {
    for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        if (item.kind === "tool" && matchesTool(item.tool, evt)) {
            const next = [...items];
            next[i] = { kind: "tool", tool: patch(item.tool) };
            return next;
        }
    }
    return items;
}

export function reduceLiveTurn(base: LiveTurn, evt: ChatEvent): LiveTurn {
    const items = base.items;
    const last = items.length > 0 ? items[items.length - 1] : null;
    switch (evt.type) {
        case "message_start":
            return evt.role === "user" ? { ...base, userText: evt.text ?? "" } : base;
        case "assistant_delta": {
            const delta = evt.text ?? "";
            if (last != null && last.kind === "text") {
                const next = [...items];
                next[items.length - 1] = { kind: "text", text: last.text + delta };
                return { ...base, items: next };
            }
            // 新文本段：落盘按消息切分，这里按工具/思考边界切分，顺序与落盘一致。
            return { ...base, items: [...items, { kind: "text", text: delta }] };
        }
        case "thinking_delta": {
            const delta = evt.text ?? "";
            if (last != null && last.kind === "thinking") {
                const next = [...items];
                next[items.length - 1] = { kind: "thinking", text: last.text + delta };
                return { ...base, items: next };
            }
            return { ...base, items: [...items, { kind: "thinking", text: delta }] };
        }
        case "tool_call_start": {
            const incomingArgs = stripArgsPrefix(evt.detail);
            // If toolcall_start already opened this toolCallId in preparing phase,
            // transition the existing item to executing instead of duplicating rows.
            if (evt.toolCallId) {
                for (let i = items.length - 1; i >= 0; i--) {
                    const item = items[i];
                    if (item.kind === "tool" && item.tool.id === evt.toolCallId) {
                        const next = [...items];
                        next[i] = {
                            kind: "tool",
                            tool: {
                                ...item.tool,
                                name: evt.toolName || item.tool.name,
                                status: evt.toolStatus ?? item.tool.status ?? "running",
                                phase: evt.toolPhase ?? item.tool.phase,
                                args: incomingArgs ?? item.tool.args,
                            },
                        };
                        return { ...base, items: next };
                    }
                }
            }
            return {
                ...base,
                items: [
                    ...items,
                    {
                        kind: "tool",
                        tool: {
                            ...(evt.toolCallId ? { id: evt.toolCallId } : {}),
                            name: evt.toolName ?? "",
                            ...(evt.toolPhase ? { phase: evt.toolPhase } : {}),
                            args: incomingArgs,
                        },
                    },
                ],
            };
        }
        case "tool_call_update":
            return {
                ...base,
                items: updateLastMatchingTool(items, evt, (tool) =>
                    evt.toolPhase === "preparing"
                        ? {
                              ...tool,
                              name: evt.toolName || tool.name,
                              status: evt.toolStatus ?? tool.status,
                              phase: "preparing",
                              args: stripArgsPrefix(evt.detail) ?? tool.args,
                          }
                        : {
                              ...tool,
                              name: evt.toolName || tool.name,
                              status: evt.toolStatus ?? tool.status,
                              phase: evt.toolPhase ?? tool.phase,
                              result: evt.detail ?? tool.result,
                          }
                ),
            };
        case "tool_call_end":
            return {
                ...base,
                items: updateLastMatchingTool(items, evt, (tool) => ({
                    ...tool,
                    status: evt.toolStatus,
                    phase: undefined,
                    result: evt.detail,
                })),
            };
        case "ask_user": {
            // B4-C：ask_user 按 askUserId 幂等 upsert（重放/重发刷新同一条，不重复出卡）。
            const askUserId = (evt.askUserId ?? "").trim();
            if (askUserId === "") return base;
            const entry: LiveAskUser = { askUserId, body: evt.askUserBody ?? {} };
            const existing = base.askUsers ?? [];
            const idx = existing.findIndex((a) => a.askUserId === askUserId);
            const askUsers = idx >= 0 ? existing.map((a, i) => (i === idx ? entry : a)) : [...existing, entry];
            return { ...base, askUsers };
        }
        default:
            return base;
    }
}

export function reduceLiveTurns(turns: LiveTurns, key: string, evt: ChatEvent): LiveTurns {
    return { ...turns, [key]: reduceLiveTurn(turns[key] ?? emptyTurn(), evt) };
}

export function moveLiveTurn(turns: LiveTurns, fromKey: string, toKey: string): LiveTurns {
    const turn = turns[fromKey];
    if (turn == null || fromKey === toKey) return turns;
    const next = { ...turns, [toKey]: turn };
    delete next[fromKey];
    return next;
}

export function useLiveTurns() {
    const [liveTurns, setLiveTurns] = useState<LiveTurns>({});
    const pendingEventsRef = useRef(new Map<string, ChatEvent[]>());
    const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const flushRafRef = useRef<number | null>(null);

    const cancelScheduledFlush = useCallback(() => {
        if (flushTimerRef.current != null) {
            clearTimeout(flushTimerRef.current);
            flushTimerRef.current = null;
        }
        if (flushRafRef.current != null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(flushRafRef.current);
            flushRafRef.current = null;
        }
    }, []);

    const flushPending = useCallback(() => {
        cancelScheduledFlush();
        const pending = pendingEventsRef.current;
        pendingEventsRef.current = new Map();
        if (pending.size === 0) return;
        setLiveTurns((current) => {
            let next = current;
            for (const [key, events] of pending) {
                for (const evt of events) {
                    next = reduceLiveTurns(next, key, evt);
                }
            }
            return next;
        });
    }, [cancelScheduledFlush]);

    const scheduleFlush = useCallback(() => {
        if (flushRafRef.current != null || flushTimerRef.current != null) return;
        const canUseRaf =
            typeof requestAnimationFrame === "function" &&
            (typeof document === "undefined" || document.visibilityState !== "hidden");
        if (canUseRaf) {
            flushRafRef.current = requestAnimationFrame(() => {
                flushRafRef.current = null;
                flushPending();
            });
            // Safety fallback for throttled/backgrounded frames.
            flushTimerRef.current = setTimeout(flushPending, LiveTurnFallbackFlushMs);
        } else {
            flushTimerRef.current = setTimeout(flushPending, LiveTurnFallbackFlushMs);
        }
    }, [flushPending]);

    useEffect(() => {
        return () => {
            cancelScheduledFlush();
            pendingEventsRef.current.clear();
        };
    }, [cancelScheduledFlush]);

    const startLiveTurn = useCallback(
        (key: string, userText = "", userMessageSeqFloor = 0, userImages?: LiveTurn["userImages"]) => {
            if (key === "") return;
            pendingEventsRef.current.delete(key);
            setLiveTurns((current) => ({ ...current, [key]: emptyTurn(userText, userMessageSeqFloor, userImages) }));
        },
        []
    );

    const clearLiveTurn = useCallback((key: string) => {
        if (key === "") return;
        pendingEventsRef.current.delete(key);
        setLiveTurns((current) => {
            if (current[key] == null) return current;
            const next = { ...current };
            delete next[key];
            return next;
        });
    }, []);

    const moveLiveTurnState = useCallback((fromKey: string, toKey: string) => {
        if (fromKey === "" || toKey === "" || fromKey === toKey) return;
        const pending = pendingEventsRef.current.get(fromKey);
        if (pending != null) {
            pendingEventsRef.current.set(toKey, [...(pendingEventsRef.current.get(toKey) ?? []), ...pending]);
            pendingEventsRef.current.delete(fromKey);
        }
        setLiveTurns((current) => moveLiveTurn(current, fromKey, toKey));
    }, []);

    const flushLiveTurn = useCallback(
        (key: string) => {
            if (key === "") return;
            cancelScheduledFlush();
            const pending = pendingEventsRef.current.get(key);
            if (pending == null || pending.length === 0) {
                if (pendingEventsRef.current.size > 0) scheduleFlush();
                return;
            }
            pendingEventsRef.current.delete(key);
            setLiveTurns((current) => {
                let next = current;
                for (const evt of pending) {
                    next = reduceLiveTurns(next, key, evt);
                }
                return next;
            });
            if (pendingEventsRef.current.size > 0) scheduleFlush();
        },
        [cancelScheduledFlush, scheduleFlush]
    );

    const handleChatEvent = useCallback(
        (key: string, evt: ChatEvent) => {
            if (key === "" || evt.type === "turn_end" || evt.type === "turn_failed") return;
            const pending = pendingEventsRef.current.get(key) ?? [];
            pending.push(evt);
            pendingEventsRef.current.set(key, pending);
            // Flush immediately on tool lifecycle transitions so spinners and results feel instant.
            if (evt.type === "tool_call_start" || evt.type === "tool_call_end") {
                flushLiveTurn(key);
                return;
            }
            scheduleFlush();
        },
        [flushLiveTurn, scheduleFlush]
    );

    const setTurnError = useCallback((key: string, error: LiveTurnError) => {
        if (key === "") return;
        setLiveTurns((current) => {
            const turn = current[key];
            if (turn == null) return current;
            return { ...current, [key]: { ...turn, error } };
        });
    }, []);

    return {
        liveTurns,
        startLiveTurn,
        handleChatEvent,
        clearLiveTurn,
        moveLiveTurn: moveLiveTurnState,
        flushLiveTurn,
        setTurnError,
    };
}

/** 与落盘 formatToolCallPreview 同款：折叠空白 + 120 字符截断。 */
function liveToolPreview(text?: string): string {
    if (text == null) return "";
    const collapsed = text.replace(/\s+/g, " ").trim();
    if (collapsed.length <= 120) return collapsed;
    return `${collapsed.slice(0, 120)}...`;
}

// 实时项分配一个稳定的、不会与真实落盘 seq 冲突的加密基准。
// 真实消息 seq 均为小正整数；这里从高基准递增，渲染/合并互不干扰。
const LiveSeqBase = 10_000_000;

/**
 * 把实时 turn 转成与历史完全相同的 timeline 项（Message / ToolCall），
 * 使实时内容复用历史的 MessageCard / ToolCallCard 渲染。
 *
 * 数据模型：
 *  - user echo → 一条 user Message（若尚未落盘）；
 *  - thinking 段 → 一条 assistant Message，thinking 字段写入（历史同款折叠展开）；
 *  - text 段 → assistant Message 的正文（连续 text 合并为一条，避免实时碎块）；
 *  - tool 项 → ToolCall 项，带 liveStatus 以保留 running/完成态。
 */
export function liveTurnToTimelineItems(turn: LiveTurn, userMessagePersisted = false): SessionDetailTimelineItem[] {
    const items: SessionDetailTimelineItem[] = [];
    let seq = LiveSeqBase;

    if (turn.userText && !userMessagePersisted) {
        items.push({
            kind: "message",
            message: { role: "user", text: turn.userText, seq: seq++, charCount: turn.userText.length },
        });
    }

    // 连续 text 段合并为一条 assistant 消息（与落盘一致：一条消息 = 一段正文）。
    const flushText = () => {
        if (openText.length === 0 && openThinking.trim() === "") return;
        const text = openText.join("\n");
        items.push({
            kind: "message",
            message: {
                role: "assistant",
                text,
                seq: seq++,
                thinking: openThinking.trim() || undefined,
                charCount: text.length,
            },
        });
        openText = [];
        openThinking = "";
    };
    let openText: string[] = [];
    let openThinking = "";

    for (const item of turn.items) {
        if (item.kind === "thinking") {
            openThinking += item.text;
        } else if (item.kind === "text") {
            openText.push(item.text);
        } else {
            flushText(); // 工具前先收掉已到正文（与到达顺序一致）
            const tool = item.tool;
            const running = tool.status == null || tool.status === "running";
            items.push({
                kind: "tool",
                toolCall: {
                    seq: seq++,
                    name: tool.name || "tool",
                    summary: tool.args,
                    output: tool.result,
                },
                anchorSeq: seq, // 占位锚点（live 不参与历史锚定）
                liveStatus: running ? "running" : tool.status === "failed" ? "failed" : "completed",
            });
            seq++; // 锚点与 tool call seq 分离，避免与后续 text 冲突
        }
    }
    flushText();
    return items;
}

/**
 * Inline streaming block rendered at the bottom of the message list: user
 * echo bubble, then the turn's ordered timeline (thinking / text / tool
 * segments in real arrival order). Text segments use the same open-prose
 * style as persisted MessageCard (no bubble) so the turn_end handoff does
 * not shift layout; tool rows share ToolCallRow with persisted ToolCallCard.
 */
export function LiveTurnBlock({
    turn,
    userMessagePersisted = false,
    streaming = true,
    initialOpenTools,
    onRetry,
    onContinue,
    onRespondAskUser,
    onOpenFile,
}: {
    turn: LiveTurn;
    userMessagePersisted?: boolean;
    streaming?: boolean;
    /** 初始展开的 live 工具（key = items 下标）；仅测试/特殊入口用，默认全折叠。 */
    initialOpenTools?: Record<number, boolean>;
    onRetry?: () => void;
    onContinue?: () => void;
    /** ask_user 决策回调（B4-C）：session-detail 接 HubActCommand 写回，reject 时卡片显示错误。 */
    onRespondAskUser?: (askUserId: string, response: AskUserResponse) => void | Promise<void>;
    /** 改动文件芯片点击回调：复用 preview 的文件打开能力。 */
    onOpenFile?: (path: string) => void;
}) {
    // live 工具行展开状态（key = items 数组下标；items 只追加，顺序稳定）
    const [openLiveTools, setOpenLiveTools] = useState<Record<number, boolean>>(initialOpenTools ?? {});
    // 用户气泡内图片的灯箱预览状态
    const [lightboxImage, setLightboxImage] = useState<MessageImage | null>(null);
    const { t } = useTranslation("aisessions");
    const items = turn.items;
    const formatLiveToolPreview = (tool: LiveToolRun) => {
        if (tool.phase === "preparing") {
            return tool.args ? liveToolPreview(tool.args) : "preparing…";
        }
        return liveToolPreview(tool.args);
    };
    // 纯图片发送（userText 为空）也要出用户回显气泡。
    const showUserEcho =
        !userMessagePersisted && (turn.userText !== "" || (turn.userImages?.length ?? 0) > 0);
    // B4-C：工具展开区 —— edit/write 类工具优先解析结构化 diff，不命中再回退 <pre>；
    // B5-A：终端类工具（bash/shell/exec）运行中改走 LiveBashOutput（实时尾部滚动）。
    const renderToolDetail = (tool: LiveToolRun) => {
        const detailParts = [
            tool.args ? `${i18n.t("aisessions:liveTurn.input")}\n${tool.args}` : "",
            tool.result ? `${i18n.t("aisessions:liveTurn.output")}\n${tool.result}` : "",
        ].filter(Boolean);
        const diff = parseToolDiff(tool.name, tool.args, tool.result);
        if (diff != null) return <ToolDiffView diff={diff} />;
        if (detailParts.length > 0) {
            const running = tool.status == null || tool.status === "running";
            if (running && TerminalToolNames.has(tool.name)) {
                return <LiveBashOutput content={detailParts.join("\n\n")} />;
            }
            return (
                <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded bg-panel p-2 text-[11px] leading-4 text-primary">
                    {detailParts.join("\n\n")}
                </pre>
            );
        }
        return <div className="text-secondary">{t("aisessions:liveTurn.noToolDetail")}</div>;
    };
    // B4-C：回合底部改动文件汇总条（同一文件多次改动计数累加）。
    const changedFiles: ChangedFileEntry[] = extractChangedFiles(
        items.flatMap((item) =>
            item.kind === "tool" ? [{ name: item.tool.name, args: item.tool.args, output: item.tool.result }] : []
        )
    );
    return (
        <div className="mt-2 flex flex-col gap-2" data-testid="aisessions-live-turn">
            {showUserEcho ? (
                <div className="flex justify-end">
                    <div className="max-w-[78%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-accent/25 bg-accent/10 px-3.5 py-2.5 text-[12px] leading-relaxed text-primary">
                        {turn.userText}
                        {!userMessagePersisted && (turn.userImages?.length ?? 0) > 0 ? (
                            <MessageImageGrid
                                images={turn.userImages}
                                onPreview={setLightboxImage}
                                className={turn.userText !== "" ? "mt-1.5" : undefined}
                            />
                        ) : null}
                    </div>
                </div>
            ) : null}
            {lightboxImage != null ? (
                <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
            ) : null}
            {/* 将连续的 tool items 分组渲染 ToolGroup */}
            {(() => {
                const groups: ReactNode[] = [];
                let toolBuf: { item: Extract<LiveItem, { kind: "tool" }>; idx: number }[] = [];
                const flushToolBuf = () => {
                    if (toolBuf.length === 0) return;
                    if (toolBuf.length === 1) {
                        // 单个工具不包装 ToolGroup，直接渲染 ToolCallRow
                        const { item, idx } = toolBuf[0];
                        const tool = item.tool;
                        const running = tool.status == null || tool.status === "running";
                        groups.push(
                            <ToolCallRow
                                key={`live-tool-${idx}`}
                                name={tool.name}
                                preview={formatLiveToolPreview(tool)}
                                status={running ? "running" : tool.status === "failed" ? "failed" : "completed"}
                                animateStatus={!running}
                                expanded={openLiveTools[idx] ?? false}
                                onToggle={() => setOpenLiveTools((current) => ({ ...current, [idx]: !current[idx] }))}
                            >
                                {renderToolDetail(tool)}
                            </ToolCallRow>
                        );
                    } else {
                        // 多个连续工具：包装 ToolGroup
                        const isAnyRunning = toolBuf.some(
                            ({ item }) => item.tool.status == null || item.tool.status === "running"
                        );
                        const toolNames = toolBuf.map(({ item }) => item.tool.name);
                        const toolArgsList = toolBuf.map(({ item }) => {
                            try {
                                return item.tool.args ? JSON.parse(item.tool.args) : undefined;
                            } catch {
                                return undefined;
                            }
                        });
                        groups.push(
                            <ToolGroup
                                key={`live-tool-group-${toolBuf[0].idx}`}
                                toolNames={toolNames}
                                toolArgs={toolArgsList}
                                running={isAnyRunning}
                            >
                                {toolBuf.map(({ item, idx }) => {
                                    const tool = item.tool;
                                    const running = tool.status == null || tool.status === "running";
                                    return (
                                        <ToolCallRow
                                            key={`live-tool-${idx}`}
                                            name={tool.name}
                                            preview={formatLiveToolPreview(tool)}
                                            status={
                                                running ? "running" : tool.status === "failed" ? "failed" : "completed"
                                            }
                                            animateStatus={!running}
                                            expanded={openLiveTools[idx] ?? false}
                                            onToggle={() =>
                                                setOpenLiveTools((current) => ({ ...current, [idx]: !current[idx] }))
                                            }
                                        >
                                            {renderToolDetail(tool)}
                                        </ToolCallRow>
                                    );
                                })}
                            </ToolGroup>
                        );
                    }
                    toolBuf = [];
                };
                items.forEach((item, idx) => {
                    if (item.kind === "tool") {
                        toolBuf.push({ item, idx });
                    } else {
                        flushToolBuf();
                        const isLast = idx === items.length - 1;
                        if (item.kind === "thinking") {
                            groups.push(
                                <ThinkingDisclosure
                                    key={`live-thinking-${idx}`}
                                    text={item.text}
                                    streaming={streaming && isLast}
                                />
                            );
                        } else {
                            groups.push(
                                <div key={`live-text-${idx}`} className="w-full min-w-0 px-1 py-0.5 text-[12px]">
                                    <WaveStreamdown
                                        text={item.text}
                                        parseIncompleteMarkdown={streaming && isLast}
                                    />
                                    {streaming && isLast ? <span className="ly-cursor" /> : null}
                                </div>
                            );
                        }
                    }
                });
                flushToolBuf();
                return groups;
            })()}
            {turn.askUsers != null && turn.askUsers.length > 0
                ? turn.askUsers.map((ask) => (
                      <AskUserCard
                          key={ask.askUserId}
                          askUserId={ask.askUserId}
                          body={ask.body}
                          onRespond={onRespondAskUser}
                      />
                  ))
                : null}
            {items.length === 0 && !turn.error && streaming ? (
                <div className="flex items-center gap-1.5 px-1 py-2" role="status" aria-live="polite">
                    <span className="ly-flow-dot" />
                    <span className="ly-flow-dot" />
                    <span className="ly-flow-dot" />
                </div>
            ) : null}
            {turn.error ? (
                <div className="mt-1 flex flex-col gap-1.5 rounded-xl border border-error/25 bg-error/10 px-3.5 py-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-error">
                        <i className="fa-sharp fa-solid fa-triangle-exclamation text-[11px]" />
                        <span>{t("aisessions:liveTurn.errorTitle")}</span>
                    </div>
                    <div className="whitespace-pre-wrap break-words text-xs leading-5 text-primary">
                        {turn.error.message}
                    </div>
                    <div className="flex items-center gap-2 pt-0.5">
                        <button
                            type="button"
                            className="flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-secondary hover:bg-hover hover:text-primary"
                            onClick={onContinue}
                        >
                            <i className="fa-sharp fa-solid fa-forward text-[10px]" />
                            <span>{t("aisessions:liveTurn.continue")}</span>
                        </button>
                        <button
                            type="button"
                            className="flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-secondary hover:bg-hover hover:text-primary"
                            onClick={onRetry}
                        >
                            <i className="fa-sharp fa-solid fa-rotate-right text-[10px]" />
                            <span>{t("aisessions:liveTurn.retry")}</span>
                        </button>
                    </div>
                </div>
            ) : null}
            {changedFiles.length > 0 ? (
                <div className="px-1">
                    <ChangedFilesStrip files={changedFiles} onOpenFile={onOpenFile} />
                </div>
            ) : null}
        </div>
    );
}
