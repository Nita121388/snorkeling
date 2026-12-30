// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Agent Block — 独立的 agent 聊天界面，只包含聊天详情，不包含 session 列表。
// 用于右侧 Widgets 中点击 Agent 时创建。

import type { BlockNodeModel } from "@/app/block/blocktypes";
import { AISessionsServiceType } from "@/app/store/services";
import type { TabModel } from "@/app/store/tab-model";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { WaveEnv } from "@/app/waveenv/waveenv";
import { getCurrentWorkspaceContextMeta } from "@/app/workspace/agent-launch";
import { globalStore } from "@/store/jotaiStore";
import * as jotai from "jotai";
import { useCallback, useEffect, useState } from "react";
import { isSameSessionSummary } from "../../session-overview/session-overview-session-cache";
import { SessionDetailPane, type SessionDetailController } from "./session-detail";
import {
    AiSessionNoteUpdatedEvent,
    dispatchAISessionNoteUpdated,
    isAISessionNoteUpdatedEvent,
} from "./session-note-events";
import { mergeSessionTimeline } from "./session-timeline-sync";
import { defaultChatSource } from "./sources";
import { NewSessionKey } from "./types";
import {
    getErrorMessage,
    isSessionNotFoundError,
    restoreMetaForSession,
    type RestoreSessionTarget,
} from "./utils";

export class AgentViewModel implements ViewModel {
    blockId: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    env: WaveEnv;
    service: AISessionsServiceType;
    blockAtom: jotai.Atom<Block>;
    viewType = "agent";
    viewIcon = jotai.atom("robot");
    viewName = jotai.atom((get) => {
        const detail = get(this.detailAtom);
        return detail?.summary?.title || "Agent";
    });
    viewText = jotai.atom((get) => {
        const detail = get(this.detailAtom);
        return detail?.summary?.title || "";
    });
    noPadding = jotai.atom(true);

    // 会话详情相关状态
    detailAtom: jotai.PrimitiveAtom<SessionDetail | null> = jotai.atom(
        null
    ) as jotai.PrimitiveAtom<SessionDetail | null>;
    selectedKeyAtom = jotai.atom<string>("");
    loadingAtom = jotai.atom<boolean>(false);
    detailLoadingAtom = jotai.atom<boolean>(false);
    detailDeltaLoadingAtom = jotai.atom<boolean>(false);
    toolCallsLoadingAtom = jotai.atom<boolean>(false);
    errorAtom = jotai.atom<string>("");
    historySyncErrorAtom = jotai.atom<string>("");
    restoringAtom = jotai.atom<boolean>(false);
    deletingAtom = jotai.atom<boolean>(false);
    newSessionAtom: jotai.PrimitiveAtom<SessionSummary | null> = jotai.atom(
        null
    ) as jotai.PrimitiveAtom<SessionSummary | null>;
    newChatEpochAtom = jotai.atom(0);

    // 用于 SessionDetailController 的加载序列
    detailLoadSeq = 0;
    detailToolsLoadSeq = 0;
    // N-1230-aisessions-agent-dispose-gate：dispose 后闸门 + promote 重试定时器句柄。
    disposed = false;
    promoteRetryTimer: number | null = null;

    constructor({ blockId, nodeModel, tabModel, waveEnv }: ViewModelInitType) {
        this.blockId = blockId;
        this.nodeModel = nodeModel;
        this.tabModel = tabModel;
        this.env = waveEnv;
        this.service = new AISessionsServiceType(waveEnv);
        this.blockAtom = this.env.wos.getWaveObjectAtom<Block>(`block:${blockId}`);
    }

    get viewComponent(): ViewComponent {
        return AgentView;
    }

    getConnection(): string {
        const blockData = globalStore.get(this.blockAtom);
        const connection = blockData?.meta?.connection;
        return typeof connection === "string" ? connection.trim() : "";
    }

    async changeEmptyChatDirectory(): Promise<string | null> {
        if (this.getBoundSessionId() !== "" || !this.shouldAutoStartNewChat()) return null;
        const picker = (window as Window & { api?: { pickDirectory?: () => Promise<string | null> } }).api
            ?.pickDirectory;
        if (picker == null) return null;
        const selected = (await picker())?.trim() ?? "";
        if (selected === "") return null;
        await RpcApi.SetMetaCommand(TabRpcClient, {
            oref: `block:${this.blockId}`,
            meta: { "cmd:cwd": selected, connection: null } as MetaType,
        });
        return selected;
    }

    getBoundSessionId(): string {
        const blockData = globalStore.get(this.blockAtom);
        const meta = (blockData?.meta ?? {}) as Record<string, unknown>;
        const sessionId = meta["aisessions:sessionid"] ?? meta["agent:sessionid"];
        return typeof sessionId === "string" ? sessionId.trim() : "";
    }

    shouldAutoStartNewChat(): boolean {
        const blockData = globalStore.get(this.blockAtom);
        return (blockData?.meta as Record<string, unknown> | undefined)?.["aisessions:newchat"] === true;
    }

    getInitialChatSource(): string {
        const blockData = globalStore.get(this.blockAtom);
        const provider = (blockData?.meta as Record<string, unknown> | undefined)?.["agent:provider"];
        return typeof provider === "string" ? provider.trim().toLowerCase() : "";
    }

    // 获取当前块绑定的项目路径（cmd:cwd），用于 GUI 新会话创建时传给 pi。
    // 块自身可能不带 cmd:cwd（例如 New Agent GUI 对话块），此时回退到工作区上下文
    //（活跃终端的 cwd），保证 GitStatusBar 仍能展示项目/分支/改动。
    getProjectPath(): string {
        const blockData = globalStore.get(this.blockAtom);
        const meta = (blockData?.meta ?? {}) as Record<string, unknown>;
        const cwd = meta["cmd:cwd"];
        if (typeof cwd === "string" && cwd.trim() !== "") {
            return cwd.trim();
        }
        try {
            const contextMeta = getCurrentWorkspaceContextMeta() as Record<string, unknown> | null | undefined;
            const parentCwd = contextMeta?.["cmd:cwd"];
            if (typeof parentCwd === "string" && parentCwd.trim() !== "") {
                return parentCwd.trim();
            }

            // GUI Agent block may sit beside a project preview rather than a terminal.
            // Use that preview's directory as the same workspace context.
            const tab = globalStore.get(this.tabModel.tabAtom);
            for (const blockId of tab?.blockids ?? []) {
                const sibling = globalStore.get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", blockId)));
                const file = sibling?.meta?.file;
                if (sibling?.meta?.view === "preview" && typeof file === "string" && file.trim() !== "") {
                    return file.trim();
                }
            }
        } catch {
            // 回退失败时静默返回空
        }
        return "";
    }

    // 启动新会话
    startNewSession(): void {
        const existing = globalStore.get(this.newSessionAtom);
        globalStore.set(this.newChatEpochAtom, globalStore.get(this.newChatEpochAtom) + 1);
        if (existing != null) {
            globalStore.set(this.selectedKeyAtom, NewSessionKey);
            globalStore.set(this.detailAtom, null);
            return;
        }
        globalStore.set(this.newSessionAtom, {
            key: NewSessionKey,
            id: "",
            source: this.getInitialChatSource() || defaultChatSource().id,
            title: "New Chat",
        });
        globalStore.set(this.selectedKeyAtom, NewSessionKey);
        globalStore.set(this.detailAtom, null);
    }

    // 当聊天流报告新分配的 session id 时调用
    bindNewSession(sessionId: string): void {
        const placeholder = globalStore.get(this.newSessionAtom);
        if (placeholder == null || placeholder.id !== "" || sessionId === "") return;
        globalStore.set(this.newSessionAtom, { ...placeholder, id: sessionId });
        void RpcApi.SetMetaCommand(TabRpcClient, {
            oref: `block:${this.blockId}`,
            meta: {
                "aisessions:sessionid": sessionId,
                "aisessions:newchat": null,
            } as MetaType,
        }).catch(() => undefined);
        // Session promotion is deliberately fire-and-forget: the live turn remains
        // the primary UI while history catches up in the background.
        void this.promoteNewSession(sessionId);
    }

    async promoteNewSession(sessionId: string, attempt = 0): Promise<void> {
        // N-1230：dispose 后零动作（块已销毁，不再发 Summary / 级联加载）。
        if (this.disposed) return;
        try {
            const summary = await this.service.Summary({
                id: sessionId,
                connection: this.getConnection(),
                refresh: true,
            });
            const placeholder = globalStore.get(this.newSessionAtom);
            if (placeholder == null || placeholder.id !== sessionId) return;
            globalStore.set(this.newSessionAtom, null);
            globalStore.set(this.selectedKeyAtom, summary.key);
            globalStore.set(this.detailAtom, null);
            void this.loadDetail(summary, true);
        } catch (error) {
            const placeholder = globalStore.get(this.newSessionAtom);
            if (placeholder == null || placeholder.id !== sessionId) return;
            globalStore.set(this.historySyncErrorAtom, getErrorMessage(error));
            if (attempt >= 5) return;
            const delayMs = Math.min(500 * 2 ** attempt, 8000);
            if (this.promoteRetryTimer != null) window.clearTimeout(this.promoteRetryTimer);
            this.promoteRetryTimer = window.setTimeout(() => {
                this.promoteRetryTimer = null;
                void this.promoteNewSession(sessionId, attempt + 1);
            }, delayMs);
        }
    }

    /**
     * 块卸载时调用（N-1230-aisessions-agent-dispose-gate）：置 disposed 闸门并清
     * promote 重试定时器——此前该类没有 dispose()，block.tsx 的 viewModel?.dispose?.()
     * 对它是 no-op，挂起的退避重试链（最长 8s）在块关闭后仍对已销毁 VM 发 Summary/Detail RPC。
     */
    dispose(): void {
        this.disposed = true;
        if (this.promoteRetryTimer != null) {
            window.clearTimeout(this.promoteRetryTimer);
            this.promoteRetryTimer = null;
        }
    }

    async loadDetail(session: SessionSummary, refresh = false): Promise<void> {
        if (!session?.key) {
            globalStore.set(this.detailAtom, null);
            return;
        }
        const loadSeq = ++this.detailLoadSeq;
        globalStore.set(this.selectedKeyAtom, session.key);
        globalStore.set(this.detailLoadingAtom, true);
        globalStore.set(this.errorAtom, "");
        try {
            const detail = await this.service.Detail({
                id: session.key,
                connection: this.getConnection(),
                refresh,
                includeTools: true,
                loadAll: true,
            });
            if (loadSeq !== this.detailLoadSeq || globalStore.get(this.selectedKeyAtom) !== session.key) {
                return;
            }
            // The first LoadAll frame intentionally carries only the EARLIEST
            // messages, so it can be shorter than the detail already on screen;
            // accept it instead of treating it as a stale-detail regression.
            if (!this.commitDetail(detail, { allowFewer: true })) return;
            globalStore.set(this.historySyncErrorAtom, "");
            // A LoadAll frame reports hasMore when the session was cut into
            // frames. Continue appending frames so the timeline reaches the end
            // without the user hitting a "load more" control.
            if (detail.hasMore) {
                void this.loadDetailFullFrames(session.key);
            }
        } catch (e) {
            if (loadSeq === this.detailLoadSeq) {
                globalStore.set(this.historySyncErrorAtom, getErrorMessage(e));
            }
        } finally {
            if (loadSeq === this.detailLoadSeq) {
                globalStore.set(this.detailLoadingAtom, false);
            }
        }
    }

    // Appends LoadAll continuation frames until hasMore is false. Frames come from
    // the canonical message list, so they are plain appends — no byte-cursor
    // merge, which is why this does not reuse applyDetailDelta.
    async loadDetailFullFrames(sessionKey: string): Promise<void> {
        // Only guard against a second continuation loop. Do NOT check
        // detailLoadingAtom here: loadDetail kicks this off while its own
        // finally block has not yet cleared that flag.
        if (globalStore.get(this.detailDeltaLoadingAtom)) {
            return;
        }
        const loadSeq = this.detailLoadSeq;
        globalStore.set(this.detailDeltaLoadingAtom, true);
        try {
            for (;;) {
                const detail = globalStore.get(this.detailAtom);
                if (detail?.summary?.key !== sessionKey || !detail.hasMore) {
                    return;
                }
                const messageOffset = detail.nextMessageOffset ?? detail.messages?.length ?? 0;
                const delta = await this.service.DetailDelta({
                    id: sessionKey,
                    connection: this.getConnection(),
                    source: detail.summary.source,
                    filePath: detail.summary.filePath,
                    messageCount: detail.summary.messageCount,
                    loadAll: true,
                    messageOffset,
                    includeTools: true,
                    // LoadAll 分帧按消息下标推进，字节游标不参与；类型要求必填。
                    cursor: { byteOffset: 0, fileSize: 0, mtime: 0, lastSeq: 0 },
                });
                if (loadSeq !== this.detailLoadSeq || globalStore.get(this.selectedKeyAtom) !== sessionKey) {
                    return;
                }
                const frameMessages = delta.messages ?? [];
                if (frameMessages.length === 0 && !delta.hasMore) {
                    // Provider reported nothing left: close the stream so the
                    // detail stops advertising hasMore.
                    globalStore.set(this.detailAtom, { ...detail, hasMore: false });
                    return;
                }
                globalStore.set(this.detailAtom, {
                    ...detail,
                    messages: [...(detail.messages ?? []), ...frameMessages],
                    toolCalls: [...(detail.toolCalls ?? []), ...(delta.toolCalls ?? [])],
                    summary: {
                        ...detail.summary,
                        messageCount:
                            typeof delta.summary?.messageCount === "number"
                                ? delta.summary.messageCount
                                : detail.summary.messageCount,
                    },
                    cursor: delta.cursor ?? detail.cursor,
                    hasMore: delta.hasMore,
                    nextMessageOffset: delta.nextMessageOffset ?? messageOffset + frameMessages.length,
                });
            }
        } catch (e) {
            if (loadSeq === this.detailLoadSeq) {
                globalStore.set(this.historySyncErrorAtom, getErrorMessage(e));
            }
        } finally {
            if (loadSeq === this.detailLoadSeq) {
                globalStore.set(this.detailDeltaLoadingAtom, false);
            }
        }
    }

    async loadDetailDelta(reason: "manual" | "bottom" = "manual"): Promise<boolean> {
        // N-1230：dispose 后零动作（挡底部续拉链的 setTimeout(0) 自续）。
        if (this.disposed) return false;
        const currentDetail = globalStore.get(this.detailAtom);
        const currentSummary = currentDetail?.summary;
        const cursor = currentDetail?.cursor;
        if (!currentSummary?.key || cursor == null) {
            if (currentSummary != null) {
                await this.loadDetail(currentSummary, true);
                return true;
            }
            return false;
        }
        if (globalStore.get(this.detailDeltaLoadingAtom) || globalStore.get(this.detailLoadingAtom)) {
            return false;
        }
        const loadSeq = this.detailLoadSeq;
        globalStore.set(this.detailDeltaLoadingAtom, true);
        globalStore.set(this.errorAtom, "");
        globalStore.set(this.historySyncErrorAtom, "");
        try {
            const delta = await this.service.DetailDelta({
                id: currentSummary.key,
                connection: this.getConnection(),
                source: currentSummary.source,
                filePath: currentSummary.filePath,
                cursor,
                messageCount: currentSummary.messageCount,
            });
            if (loadSeq !== this.detailLoadSeq || globalStore.get(this.selectedKeyAtom) !== currentSummary.key) {
                return false;
            }
            if (delta.resetRequired) {
                await this.loadDetail(currentSummary, true);
                return true;
            }
            const deltaMessages = delta.messages ?? [];
            const cursorAdvanced = (delta.cursor?.byteOffset ?? cursor.byteOffset ?? 0) > (cursor.byteOffset ?? 0);
            this.applyDetailDelta(currentSummary.key, delta);
            if (delta.hasMore && reason === "bottom" && (cursorAdvanced || deltaMessages.length > 0)) {
                window.setTimeout(() => {
                    void this.loadDetailDelta("bottom");
                }, 0);
            }
            return true;
        } catch (e) {
            if (loadSeq === this.detailLoadSeq) {
                globalStore.set(this.historySyncErrorAtom, getErrorMessage(e));
            }
            return false;
        } finally {
            globalStore.set(this.detailDeltaLoadingAtom, false);
        }
    }

    applyDetailDelta(sessionKey: string, delta: MessageDelta): void {
        const detail = globalStore.get(this.detailAtom);
        if (detail?.summary?.key !== sessionKey) {
            return;
        }
        const merged = mergeSessionTimeline(detail.messages ?? [], detail.cursor, delta.messages ?? [], delta.cursor);
        if (merged.resetRequired) {
            void this.loadDetail(detail.summary, true);
            return;
        }
        const nextSummary = {
            ...detail.summary,
            source: delta.summary?.source || detail.summary.source,
            filePath: delta.summary?.filePath || detail.summary.filePath,
            messageCount:
                typeof delta.summary?.messageCount === "number"
                    ? delta.summary.messageCount
                    : detail.summary.messageCount,
        };
        const nextDetail: SessionDetail = {
            ...detail,
            summary: nextSummary,
            messages: merged.messages,
            cursor: merged.cursor,
        };
        globalStore.set(this.detailAtom, nextDetail);
    }

    // turn_end 后只刷新工具调用：保留已渲染的消息列表（delta 已增量合并），
    // 仅把 ToolCalls 更新为正式数据，避免整块 Detail 替换造成旧内容闪烁/丢失。
    async refreshToolCallsOnly(): Promise<boolean> {
        const currentDetail = globalStore.get(this.detailAtom);
        const currentSummary = currentDetail?.summary;
        if (!currentSummary?.key) {
            return false;
        }
        const loadSeq = ++this.detailToolsLoadSeq;
        globalStore.set(this.toolCallsLoadingAtom, true);
        try {
            const detail = await this.service.Detail({
                id: currentSummary.key,
                connection: this.getConnection(),
                refresh: false,
                includeTools: true,
            });
            const latest = globalStore.get(this.detailAtom);
            if (loadSeq !== this.detailToolsLoadSeq || latest?.summary?.key !== currentSummary.key) {
                return false;
            }
            globalStore.set(this.detailAtom, { ...latest, toolCalls: detail.toolCalls ?? [] });
            return true;
        } catch (e) {
            return false;
        } finally {
            if (loadSeq === this.detailToolsLoadSeq) {
                globalStore.set(this.toolCallsLoadingAtom, false);
            }
        }
    }

    async loadDetailTools(refresh = false): Promise<boolean> {
        const currentDetail = globalStore.get(this.detailAtom);
        const currentSummary = currentDetail?.summary;
        if (!currentSummary?.key) {
            return false;
        }
        const loadSeq = ++this.detailToolsLoadSeq;
        const selectedKey = globalStore.get(this.selectedKeyAtom);
        globalStore.set(this.toolCallsLoadingAtom, true);
        globalStore.set(this.errorAtom, "");
        try {
            const detail = await this.service.Detail({
                id: currentSummary.key,
                connection: this.getConnection(),
                refresh,
                includeTools: true,
            });
            const latest = globalStore.get(this.detailAtom);
            if (
                loadSeq !== this.detailToolsLoadSeq ||
                globalStore.get(this.selectedKeyAtom) !== selectedKey ||
                latest?.summary?.key !== currentSummary.key
            ) {
                return false;
            }
            if (!this.commitDetail(detail)) return false;
            return true;
        } catch (e) {
            if (loadSeq === this.detailToolsLoadSeq && globalStore.get(this.selectedKeyAtom) === selectedKey) {
                globalStore.set(this.errorAtom, getErrorMessage(e));
            }
            return false;
        } finally {
            if (loadSeq === this.detailToolsLoadSeq) {
                globalStore.set(this.toolCallsLoadingAtom, false);
            }
        }
    }

    commitDetail(detail: SessionDetail, opts?: { allowFewer?: boolean }): boolean {
        const current = globalStore.get(this.detailAtom);
        if (
            !opts?.allowFewer &&
            current?.summary?.key === detail.summary?.key &&
            (detail.messages?.length ?? 0) < (current.messages?.length ?? 0)
        ) {
            console.debug("aisessions: refused stale detail regression", {
                key: detail.summary?.key,
                current: current.messages?.length ?? 0,
                incoming: detail.messages?.length ?? 0,
            });
            return false;
        }
        globalStore.set(this.detailAtom, detail);
        return true;
    }

    async refreshBoundSessionSummary(): Promise<void> {
        const boundSessionId = this.getBoundSessionId();
        if (boundSessionId === "") return;
        try {
            const summary = await this.service.Summary({
                id: boundSessionId,
                connection: this.getConnection(),
                refresh: false,
            });
            this.replaceSession(summary);
        } catch {
            return;
        }
    }

    // 清掉 block meta 里失效的会话绑定（孤儿 id：未落盘/已删除/已移动的会话）。
    // SetMetaCommand 的 meta 值传 null 即删除键（与 bindNewSession 清 newchat 标志同样用法）。
    private async clearBoundSessionMeta(): Promise<void> {
        try {
            await RpcApi.SetMetaCommand(TabRpcClient, {
                oref: `block:${this.blockId}`,
                meta: {
                    "aisessions:sessionid": null,
                    "agent:sessionid": null,
                } as MetaType,
            });
        } catch {
            // 清绑失败不致命：下次恢复还会重试同样的降级路径
        }
    }

    // 重启恢复入口：尝试加载绑定的会话；若绑定已失效（session not found）则静默清绑并回落
    // New Chat 空态，而不是把内部错误横幅留给用户。其他失败（连接/网络/瞬时）保持报错行为。
    async restoreBoundSession(): Promise<void> {
        const boundSessionId = this.getBoundSessionId();
        if (boundSessionId === "") {
            this.startNewSession();
            return;
        }
        const ok = await this.loadDetailById(boundSessionId);
        if (ok) return;
        if (!isSessionNotFoundError(globalStore.get(this.errorAtom), boundSessionId)) return;
        await this.clearBoundSessionMeta();
        globalStore.set(this.errorAtom, "");
        globalStore.set(this.detailAtom, null);
        globalStore.set(this.detailLoadingAtom, false);
        this.startNewSession();
    }

    async loadDetailById(sessionId: string, refresh = false): Promise<boolean> {
        const trimmedSessionId = sessionId.trim();
        if (trimmedSessionId === "") return false;
        globalStore.set(this.selectedKeyAtom, trimmedSessionId);
        globalStore.set(this.detailLoadingAtom, true);
        globalStore.set(this.errorAtom, "");
        try {
            const detail = await this.service.Detail({
                id: trimmedSessionId,
                connection: this.getConnection(),
                refresh,
                includeTools: true,
            });
            globalStore.set(this.selectedKeyAtom, detail.summary.key);
            if (!this.commitDetail(detail)) return false;
            return true;
        } catch (e) {
            globalStore.set(this.errorAtom, getErrorMessage(e));
            return false;
        } finally {
            globalStore.set(this.detailLoadingAtom, false);
        }
    }

    async toggleMark(session: SessionSummary): Promise<void> {
        if (!session?.key) return;
        const currentDetail = globalStore.get(this.detailAtom);
        const currentSession = currentDetail?.summary?.key === session.key ? currentDetail.summary : session;
        const nextMarked = !currentSession.marked;
        globalStore.set(this.errorAtom, "");
        try {
            const updated = await this.service.Mark(session.key, nextMarked, "");
            this.replaceSession(updated);
        } catch (e) {
            globalStore.set(this.errorAtom, getErrorMessage(e));
        }
    }

    async updateNote(session: SessionSummary, note: string, tags?: string[]): Promise<boolean> {
        if (!session?.key) return false;
        try {
            const updated =
                tags == null
                    ? await this.service.Note(session.key, note, "")
                    : await this.service.NoteAndTags({ id: session.key, note, tags, origin: "" });
            this.replaceSession(updated);
            dispatchAISessionNoteUpdated(updated);
            return true;
        } catch (e) {
            globalStore.set(this.errorAtom, getErrorMessage(e));
            return false;
        }
    }

    async updateTitle(session: SessionSummary, title: string): Promise<boolean> {
        if (!session?.key) return false;
        try {
            const updated = await this.service.Title(session.key, title, "");
            this.replaceSession(updated);
            return true;
        } catch (e) {
            globalStore.set(this.errorAtom, getErrorMessage(e));
            return false;
        }
    }

    async deleteSession(session: SessionSummary): Promise<void> {
        if (!session?.key) return;
        globalStore.set(this.deletingAtom, true);
        globalStore.set(this.errorAtom, "");
        try {
            await this.service.Delete(session.key, "");
            globalStore.set(this.detailAtom, null);
            globalStore.set(this.selectedKeyAtom, "");
            globalStore.set(this.newSessionAtom, null);
            // 启动新会话
            this.startNewSession();
        } catch (e) {
            globalStore.set(this.errorAtom, getErrorMessage(e));
        } finally {
            globalStore.set(this.deletingAtom, false);
        }
    }

    async restoreSession(session: SessionSummary, target?: RestoreSessionTarget): Promise<void> {
        if (!session?.id || !session?.source) return;
        globalStore.set(this.restoringAtom, true);
        globalStore.set(this.errorAtom, "");
        try {
            const context = await this.service.RestoreContext({
                id: session.key || session.id,
                connection: this.getConnection(),
                origin: "",
            });
            const meta = restoreMetaForSession(context);
            const { createBlock } = await import("@/store/global");
            const blockId = await createBlock({ meta });
            // Pack TB-2 (L40): keep default left-click on current tab; when a
            // caller picks an explicit target tab / new tab / inline group, route
            // through BlockMoveCommand (or MoveBlockToTab / MoveBlockToNewTab) so
            // cmd:* / agent:* meta keys remain intact.
            if (target != null && blockId) {
                if (target.joinBlockId?.trim()) {
                    await RpcApi.BlockMoveCommand(TabRpcClient, {
                        blockId,
                        tab: target.tabId?.trim() || undefined,
                        join: target.joinBlockId.trim(),
                    });
                } else if (target.newTab) {
                    const targetTabId = await this.env.services.object.MoveBlockToNewTab(
                        blockId,
                        session.title || "Session"
                    );
                    this.env.electron.setActiveTab(targetTabId);
                } else if (target.tabId?.trim()) {
                    await this.env.services.object.MoveBlockToTab(blockId, target.tabId.trim(), true);
                    this.env.electron.setActiveTab(target.tabId.trim());
                }
            }
        } catch (e) {
            globalStore.set(this.errorAtom, getErrorMessage(e));
        } finally {
            globalStore.set(this.restoringAtom, false);
        }
    }

    async openProjectDirectory(summary: SessionSummary): Promise<void> {
        const projectDirectory = summary.projectPath?.trim() ?? "";
        if (!projectDirectory) return;
        const blockDef: BlockDef = {
            meta: {
                view: "preview",
                file: projectDirectory,
            },
        };
        const connection = this.getConnection();
        if (connection !== "") {
            blockDef.meta.connection = connection;
        }
        const { createBlockSplitHorizontally } = await import("@/store/global");
        try {
            await createBlockSplitHorizontally(blockDef, this.blockId, "after");
        } catch (e) {
            const { createBlock } = await import("@/store/global");
            await createBlock(blockDef);
        }
    }

    async openSessionFile(summary: SessionSummary): Promise<void> {
        const sessionFilePath = summary.filePath?.trim() ?? "";
        if (!sessionFilePath) return;
        this.env.electron.openNativePath(sessionFilePath);
    }

    replaceSession(updated: SessionSummary): void {
        const detail = globalStore.get(this.detailAtom);
        if (detail?.summary?.key === updated.key && !isSameSessionSummary(detail.summary, updated)) {
            globalStore.set(this.detailAtom, { ...detail, summary: { ...detail.summary, ...updated } });
        }
    }

    // 实现 SessionDetailController 接口
    get detailController(): SessionDetailController {
        return {
            loadDetail: this.loadDetail.bind(this),
            loadDetailDelta: this.loadDetailDelta.bind(this),
            loadDetailTools: this.loadDetailTools.bind(this),
            refreshToolCallsOnly: this.refreshToolCallsOnly.bind(this),
            updateNote: this.updateNote.bind(this),
            updateTitle: this.updateTitle.bind(this),
            deleteSession: this.deleteSession.bind(this),
            restoreSession: this.restoreSession.bind(this),
            openProjectDirectory: this.openProjectDirectory.bind(this),
            openSessionFile: this.openSessionFile.bind(this),
            toggleMark: this.toggleMark.bind(this),
        };
    }
}

function AgentView({ model }: ViewComponentProps<AgentViewModel>) {
    const detail = jotai.useAtomValue(model.detailAtom);
    const newChatEpoch = jotai.useAtomValue(model.newChatEpochAtom);
    const selectedKey = jotai.useAtomValue(model.selectedKeyAtom);
    const loading = jotai.useAtomValue(model.loadingAtom);
    const detailLoading = jotai.useAtomValue(model.detailLoadingAtom);
    const detailDeltaLoading = jotai.useAtomValue(model.detailDeltaLoadingAtom);
    const toolCallsLoading = jotai.useAtomValue(model.toolCallsLoadingAtom);
    const error = jotai.useAtomValue(model.errorAtom);
    const historySyncError = jotai.useAtomValue(model.historySyncErrorAtom);
    const restoring = jotai.useAtomValue(model.restoringAtom);
    const deleting = jotai.useAtomValue(model.deletingAtom);
    const [emptyChatDirectory, setEmptyChatDirectory] = useState(() => model.getProjectPath());
    const [emptyChatConnection, setEmptyChatConnection] = useState(() => model.getConnection());

    const isNewChat = selectedKey === NewSessionKey;

    // 初始化：如果绑定了 session，加载详情（绑定失效时降级为 New Chat）；否则启动新会话
    useEffect(() => {
        void model.restoreBoundSession();
    }, [model]);

    // 监听笔记更新事件
    useEffect(() => {
        const handleNoteUpdated = (event: Event) => {
            if (isAISessionNoteUpdatedEvent(event)) {
                model.replaceSession(event.detail.summary);
            }
        };
        window.addEventListener(AiSessionNoteUpdatedEvent, handleNoteUpdated);
        return () => window.removeEventListener(AiSessionNoteUpdatedEvent, handleNoteUpdated);
    }, [model]);

    const handleBound = useCallback(
        (sessionId: string) => {
            model.bindNewSession(sessionId);
        },
        [model]
    );
    const handleChangeDirectory = useCallback(async () => {
        const selected = await model.changeEmptyChatDirectory();
        if (selected != null) {
            setEmptyChatDirectory(selected);
            setEmptyChatConnection("");
        }
    }, [model]);

    return (
        <div className="flex h-full w-full min-h-0 flex-col bg-block text-primary">
            {(error || (historySyncError && detail == null)) && !isNewChat ? (
                <div className="shrink-0 border-b border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
                    {error || historySyncError}
                </div>
            ) : null}
            <SessionDetailPane
                model={model.detailController}
                detail={detail}
                isNewChat={isNewChat}
                newChatEpoch={newChatEpoch}
                defaultSource={model.getInitialChatSource()}
                projectPath={isNewChat ? emptyChatDirectory : model.getProjectPath()}
                connection={isNewChat ? emptyChatConnection : model.getConnection()}
                canChangeDirectory={isNewChat && model.getBoundSessionId() === ""}
                onChangeDirectory={handleChangeDirectory}
                loading={error === "" && historySyncError === "" && detailLoading && detail == null && !isNewChat}
                deltaLoading={detailDeltaLoading}
                toolCallsLoading={toolCallsLoading}
                restoring={restoring}
                deleting={deleting}
                error={error}
                historySyncError={historySyncError}
                onBound={handleBound}
            />
        </div>
    );
}
