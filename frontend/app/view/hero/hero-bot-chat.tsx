// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Hero Bot Conversation Panel (Phase 2): always-on headless conversation backed
// by pkg/agentrun and HeroThreadStore, eliminating the need to spawn a PTY/TUI
// block for routine Q&A or status checks while allowing one-click TUI handoff.

import {
    materializePastedImages,
    pickPastedImages,
    spliceTextAtRange,
    type PasteImageInsertResult,
} from "@/app/commontext/commontext-paste-image";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { MarkdownReadonly } from "@/app/element/markdown-readonly";
import { WaveStreamdown } from "@/app/element/streamdown";
import { i18n } from "@/i18n/config";
import { fireAndForget } from "@/util/util";
import clsx from "clsx";
import * as React from "react";
import { useTranslation } from "react-i18next";

export type HeroBotClient = {
    get: (heroId: string) => Promise<HeroChatState>;
    send: (req: HeroChatSendRequest) => Promise<HeroChatState>;
    reset: (heroId: string) => Promise<HeroChatState>;
    abortRun: (runId: string) => Promise<unknown>;
};

const DefaultHeroBotClient: HeroBotClient = {
    get: (heroId) => RpcApi.HeroChatGetCommand(TabRpcClient, { heroId }),
    send: (req) => RpcApi.HeroChatSendCommand(TabRpcClient, req, { timeout: 60000 }),
    reset: (heroId) => RpcApi.HeroChatResetCommand(TabRpcClient, { heroId }),
    abortRun: (runId) => RpcApi.AgentRunAbortCommand(TabRpcClient, { runId }),
};

export type HeroBotSessionInfo = {
    sessionId: string;
    source: string;
    runId?: string;
};

export type HeroBotChatPanelProps = {
    heroId: string;
    heroName: string;
    heroEmoji?: string;
    client?: HeroBotClient;
    variant?: "full" | "compact";
    sourceOverride?: string;
    modelOverride?: string;
    projectPathOverride?: string;
    pendingApprovalCount?: number;
    onJumpToApprovals?: () => void;
    systemNotices?: Array<{ id: string; text: string }>;
    onSessionChange?: (info: HeroBotSessionInfo | null) => void;
    onBusyChange?: (busy: boolean) => void;
    /**
     * Overrides the paste-image pipeline (test injection); the default writes
     * clipboard images to the attachment dir via commontext-paste-image.
     */
    pasteImageHandler?: (images: Blob[]) => Promise<PasteImageInsertResult>;
};

function continuedBadgeText(continued: string | undefined): string {
    switch (continued) {
        case "warm-run":
            return i18n.t("hero:bot.statusWarm");
        case "resumed-session":
            return i18n.t("hero:bot.statusResumed");
        case "fresh-with-digest":
            return i18n.t("hero:bot.statusDigest");
        case "fresh":
            return i18n.t("hero:bot.statusFresh");
        default:
            return "";
    }
}

// Module-level draft store keyed by heroId so closing/reopening the hover popup
// never loses an unsent message (INBOX L79).
const heroDraftStore = new Map<string, string>();

export function __clearHeroDraftStoreForTests(): void {
    heroDraftStore.clear();
}

export function HeroBotChatPanel({
    heroId,
    heroName,
    heroEmoji,
    client,
    variant = "full",
    sourceOverride,
    modelOverride,
    projectPathOverride,
    pendingApprovalCount = 0,
    onJumpToApprovals,
    systemNotices,
    onSessionChange,
    onBusyChange,
    pasteImageHandler,
}: HeroBotChatPanelProps): React.JSX.Element {
    useTranslation("hero");
    const isCompact = variant === "compact";
    const activeClient = client ?? (TabRpcClient != null ? DefaultHeroBotClient : null);
    const [chatState, setChatState] = React.useState<HeroChatState | null>(null);
    const [draft, setDraftState] = React.useState(() => (heroId ? (heroDraftStore.get(heroId) ?? "") : ""));
    const setDraft = React.useCallback(
        (next: React.SetStateAction<string>) => {
            setDraftState((prev) => {
                const value = typeof next === "function" ? next(prev) : next;
                if (heroId !== "") {
                    if (value === "") {
                        heroDraftStore.delete(heroId);
                    } else {
                        heroDraftStore.set(heroId, value);
                    }
                }
                return value;
            });
        },
        [heroId]
    );
    React.useEffect(() => {
        setDraftState(heroId ? (heroDraftStore.get(heroId) ?? "") : "");
    }, [heroId]);
    const [focused, setFocused] = React.useState(false);
    const [sending, setSending] = React.useState(false);
    const [errMsg, setErrMsg] = React.useState("");
    const [streamingSnapshot, setStreamingSnapshot] = React.useState<AgentRunSnapshot | null>(null);
    const scrollRef = React.useRef<HTMLDivElement>(null);
    const textareaRef = React.useRef<HTMLTextAreaElement>(null);

    // Auto-growing textarea: reset to content height, capped per variant
    // (compact 160px / full 240px); the min-h classes keep the floor.
    React.useLayoutEffect(() => {
        const ta = textareaRef.current;
        if (ta == null) return;
        ta.style.height = "auto";
        const maxHeight = isCompact ? 160 : 240;
        ta.style.height = `${Math.min(ta.scrollHeight, maxHeight)}px`;
    }, [draft, isCompact]);

    const refreshThread = React.useCallback(async () => {
        if (activeClient == null || heroId === "") {
            return;
        }
        try {
            const state = await activeClient.get(heroId);
            setChatState(state ?? null);
            setStreamingSnapshot(state?.activeRun ?? null);
            setErrMsg("");
        } catch (e) {
            setErrMsg(e instanceof Error ? e.message : String(e));
        }
    }, [activeClient, heroId]);

    React.useEffect(() => {
        setChatState(null);
        setStreamingSnapshot(null);
        setErrMsg("");
        fireAndForget(refreshThread);
    }, [heroId, refreshThread]);

    // Propagate resumable session info so Header's "Open TUI" can hand off seamlessly.
    React.useEffect(() => {
        if (onSessionChange == null) {
            return;
        }
        const sessionId = chatState?.lastSessionId || chatState?.activeRun?.sessionId || "";
        const source = chatState?.source || chatState?.activeRun?.source || "pi";
        if (sessionId !== "") {
            onSessionChange({
                sessionId,
                source,
                runId: chatState?.activeRun?.runId,
            });
        } else {
            onSessionChange(null);
        }
    }, [chatState, onSessionChange]);

    // Subscribe to live Event_AgentRun state changes when running inside live Electron app.
    React.useEffect(() => {
        if (activeClient == null || heroId === "" || (client == null && TabRpcClient == null)) {
            return;
        }
        let unsub: (() => void) | null = null;
        try {
            unsub = waveEventSubscribeSingle({
                eventType: "agentrun",
                handler: (ev) => {
                    const snap = ev?.data as AgentRunSnapshot | undefined;
                    if (snap == null || snap.heroId !== heroId) {
                        return;
                    }
                    setStreamingSnapshot(snap);
                    if (
                        snap.state === "idle" ||
                        snap.state === "error" ||
                        snap.state === "aborted" ||
                        snap.state === "closed"
                    ) {
                        fireAndForget(refreshThread);
                    }
                },
            });
        } catch {
            // Ignored inside headless vitest environments without WPS client.
        }
        return () => {
            try {
                unsub?.();
            } catch {
                // Ignore cleanup in test environments.
            }
        };
    }, [activeClient, client, heroId, refreshThread]);

    const effectiveRun = streamingSnapshot ?? chatState?.activeRun ?? null;
    const isRunning =
        effectiveRun?.state === "sending" || effectiveRun?.state === "streaming" || effectiveRun?.state === "queued";
    const liveStreamText = isRunning ? effectiveRun?.lastAssistantText || chatState?.streamingText || "" : "";
    const runErrorText = effectiveRun?.state === "error" ? effectiveRun.error || "" : "";

    // Resilient polling fallback while the headless run is active so UI never
    // freezes if a WPS push frame is dropped or delayed.
    React.useEffect(() => {
        if ((!isRunning && !sending) || activeClient == null || heroId === "") {
            return;
        }
        const timer = window.setInterval(() => {
            fireAndForget(refreshThread);
        }, 1500);
        return () => window.clearInterval(timer);
    }, [activeClient, heroId, isRunning, refreshThread, sending]);

    React.useEffect(() => {
        onBusyChange?.(focused || draft.trim() !== "" || sending || isRunning);
    }, [focused, draft, sending, isRunning, onBusyChange]);

    React.useEffect(() => {
        if (scrollRef.current != null) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [chatState?.turns?.length, liveStreamText, systemNotices?.length]);

    const handleSend = React.useCallback(async () => {
        const msg = draft.trim();
        if (msg === "" || activeClient == null || sending) {
            return;
        }
        setSending(true);
        setErrMsg("");
        try {
            const req: HeroChatSendRequest = { heroId, message: msg };
            if (sourceOverride && sourceOverride.trim() !== "") {
                req.source = sourceOverride.trim();
            }
            if (modelOverride && modelOverride.trim() !== "") {
                req.model = modelOverride.trim();
            }
            if (projectPathOverride && projectPathOverride.trim() !== "") {
                req.projectPath = projectPathOverride.trim();
            }
            const nextState = await activeClient.send(req);
            setChatState(nextState ?? null);
            setStreamingSnapshot(nextState?.activeRun ?? null);
            setDraft("");
        } catch (e) {
            setErrMsg(e instanceof Error ? e.message : String(e));
        } finally {
            setSending(false);
        }
    }, [activeClient, draft, heroId, modelOverride, projectPathOverride, sending, sourceOverride]);

    // Paste images: intercept only when the clipboard carries supported image
    // files; they go through the commontext-paste-image pipeline (write to the
    // attachment dir, insert the markdown reference into the draft). Plain-text
    // pastes fall through to the browser default untouched.
    const handlePaste = React.useCallback(
        async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
            const images = pickPastedImages(e.clipboardData?.items);
            if (images.length === 0) {
                return;
            }
            e.preventDefault();
            const handler = pasteImageHandler ?? ((imgs: Blob[]) => materializePastedImages(imgs));
            try {
                const result = await handler(images);
                if (result.markdown !== "") {
                    const ta = textareaRef.current;
                    if (ta != null) {
                        const { text } = spliceTextAtRange(draft, ta.selectionStart, ta.selectionEnd, result.markdown);
                        setDraft(text);
                    } else {
                        setDraft((prev) => (prev === "" ? result.markdown : `${prev}\n${result.markdown}`));
                    }
                }
                if (result.failures.length > 0) {
                    setErrMsg(result.failures.join("\n"));
                }
            } catch (err) {
                setErrMsg(err instanceof Error ? err.message : String(err));
            }
        },
        [draft, pasteImageHandler]
    );

    const handleReset = React.useCallback(async () => {
        if (activeClient == null || sending) {
            return;
        }
        try {
            const nextState = await activeClient.reset(heroId);
            setChatState(nextState ?? null);
            setStreamingSnapshot(null);
            setErrMsg("");
        } catch (e) {
            setErrMsg(e instanceof Error ? e.message : String(e));
        }
    }, [activeClient, heroId, sending]);

    const handleAbort = React.useCallback(async () => {
        const runId = effectiveRun?.runId;
        if (activeClient == null || !runId) {
            return;
        }
        try {
            await activeClient.abortRun(runId);
            await refreshThread();
        } catch (e) {
            setErrMsg(e instanceof Error ? e.message : String(e));
        }
    }, [activeClient, effectiveRun?.runId, refreshThread]);

    const turns = chatState?.turns ?? [];
    const continuedLabel = continuedBadgeText(chatState?.continued);
    const fullSessionId = chatState?.lastSessionId || effectiveRun?.sessionId || "";
    const shortSession = fullSessionId.slice(0, 8);
    const shortRunId = effectiveRun?.runId ? effectiveRun.runId.slice(0, 10) : "";
    const linkedSource = effectiveRun?.source || chatState?.source || sourceOverride || "";

    const sessionStateLabel = (() => {
        switch (effectiveRun?.state) {
            case "queued":
            case "sending":
            case "streaming":
                return i18n.t("hero:bot.sessionStrip.stateRunning");
            case "idle":
                return i18n.t("hero:bot.sessionStrip.stateIdle");
            case "aborted":
                return i18n.t("hero:bot.sessionStrip.stateAborted");
            case "error":
                return i18n.t("hero:bot.sessionStrip.stateError");
            case "closed":
                return i18n.t("hero:bot.sessionStrip.stateClosed");
            default:
                return fullSessionId !== ""
                    ? i18n.t("hero:bot.sessionStrip.stateIdle")
                    : i18n.t("hero:bot.sessionStrip.noSession");
        }
    })();

    const sessionDotClass = (() => {
        if (isRunning) return "bg-warning animate-pulse";
        if (effectiveRun?.state === "error") return "bg-error";
        if (effectiveRun?.state === "aborted") return "bg-muted";
        if (effectiveRun != null || fullSessionId !== "") return "bg-success";
        return "bg-muted/50";
    })();

    const livePhaseLabel = (() => {
        if (!isRunning) return "";
        if (effectiveRun?.phase === "tool" && effectiveRun.toolName) {
            return `🔧 ${i18n.t("hero:bot.tool", { tool: effectiveRun.toolName })}`;
        }
        if (effectiveRun?.phase === "reply") {
            return `✍️ ${i18n.t("hero:bot.sessionStrip.phaseReply")}`;
        }
        return `💭 ${i18n.t("hero:bot.sessionStrip.phaseThinking")}`;
    })();

    return (
        <section
            className={clsx(
                "flex flex-col overflow-hidden",
                isCompact ? "min-h-0 flex-1 bg-transparent" : "mb-4 rounded-md border border-border bg-surface"
            )}
            data-testid="hero-bot-chat-panel"
        >
            <div
                className={clsx(
                    "flex flex-wrap items-center gap-1.5 border-b border-border/60 bg-surface-soft px-3",
                    isCompact ? "py-1.5" : "gap-2 py-2"
                )}
            >
                {!isCompact && (
                    <>
                        <span className="text-[12px] font-medium text-primary">🤖 {i18n.t("hero:bot.title")}</span>
                        <span className="text-[10px] text-secondary">{i18n.t("hero:bot.subtitle")}</span>
                    </>
                )}
                {continuedLabel !== "" && (
                    <span className="rounded bg-accentbg px-1.5 py-0.5 text-[10px] text-accent">{continuedLabel}</span>
                )}
                <div className="ml-auto flex items-center gap-1.5">
                    {isRunning && effectiveRun?.runId && (
                        <button
                            type="button"
                            onClick={() => fireAndForget(handleAbort)}
                            className="cursor-pointer rounded border border-error/40 bg-error/10 px-2 py-0.5 text-[10px] text-error hover:bg-error/20"
                        >
                            {i18n.t("hero:bot.stop")}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => fireAndForget(handleReset)}
                        disabled={activeClient == null || sending}
                        className="cursor-pointer rounded border border-border/70 px-2 py-0.5 text-[10px] text-secondary hover:bg-hover hover:text-primary disabled:opacity-40"
                    >
                        {i18n.t("hero:bot.reset")}
                    </button>
                </div>
            </div>

            {/* Linked Session Live Status Strip */}
            <div
                data-testid="hero-bot-session-strip"
                className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/50 bg-surface px-3 py-1 text-[10px] text-secondary"
            >
                <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                    <span className={clsx("h-1.5 w-1.5 rounded-full", sessionDotClass)} />
                    <span>{sessionStateLabel}</span>
                </span>
                {livePhaseLabel !== "" && (
                    <span className="rounded bg-warning/15 px-1.5 py-0.5 text-warning">{livePhaseLabel}</span>
                )}
                {linkedSource !== "" && (
                    <span className="rounded border border-border/60 px-1 py-0.2 font-mono text-muted">
                        {linkedSource}
                    </span>
                )}
                {shortSession !== "" ? (
                    <span
                        title={fullSessionId}
                        className="rounded border border-border/60 px-1 py-0.2 font-mono text-muted"
                    >
                        #{shortSession}
                    </span>
                ) : isRunning ? (
                    <span className="text-muted/80">{i18n.t("hero:bot.sessionStrip.sessionPending")}</span>
                ) : null}
                {shortRunId !== "" && (
                    <span title={effectiveRun?.runId} className="font-mono text-muted/75">
                        {shortRunId}
                    </span>
                )}
                {(effectiveRun?.turnCount ?? 0) > 0 && (
                    <span className="font-mono text-muted">
                        {i18n.t("hero:bot.sessionStrip.turns", { count: effectiveRun?.turnCount ?? 0 })}
                    </span>
                )}
                {(effectiveRun?.lastSeq ?? 0) > 0 && (
                    <span className="font-mono text-muted/75">
                        {i18n.t("hero:bot.sessionStrip.events", { count: effectiveRun?.lastSeq ?? 0 })}
                    </span>
                )}
            </div>

            <div
                ref={scrollRef}
                className={clsx(
                    "flex flex-col gap-2 overflow-y-auto px-3 py-2.5",
                    isCompact ? "min-h-0 flex-1" : "max-h-[220px] min-h-[110px]"
                )}
            >
                {turns.length === 0 && liveStreamText === "" && (systemNotices?.length ?? 0) === 0 ? (
                    <div className="my-auto text-center text-[11px] leading-relaxed text-secondary">
                        {i18n.t("hero:bot.empty")}
                    </div>
                ) : (
                    <>
                        {turns.map((turn, idx) => {
                            const isUser = turn.role === "user";
                            return (
                                <div
                                    key={`${turn.timestamp}-${idx}`}
                                    className={clsx(
                                        "max-w-[88%] whitespace-pre-wrap break-words rounded-md px-2.5 py-1.5 text-[12px] leading-relaxed",
                                        isUser
                                            ? "self-end border border-accent/30 bg-accentbg text-primary"
                                            : "self-start border border-border/70 bg-surface-soft text-primary"
                                    )}
                                >
                                    {!isUser && heroEmoji && (
                                        <span className="mr-1.5 text-[11px]">{heroEmoji}</span>
                                    )}
                                    {isUser ? (
                                        turn.text
                                    ) : (
                                        <MarkdownReadonly text={turn.text} compact testId="hero-bot-turn-markdown" />
                                    )}
                                </div>
                            );
                        })}
                        {(systemNotices ?? []).map((note) => (
                            <div
                                key={note.id}
                                className="self-center rounded-md border border-dashed border-accent/40 bg-accentbg px-2.5 py-1 text-[11px] text-accent"
                            >
                                {note.text}
                            </div>
                        ))}
                        {liveStreamText !== "" && (
                            <div className="max-w-[88%] self-start rounded-md border border-accent/40 bg-surface-soft px-2.5 py-1.5 text-[12px] leading-relaxed text-primary">
                                {heroEmoji && <span className="mr-1.5 text-[11px]">{heroEmoji}</span>}
                                <WaveStreamdown text={liveStreamText} parseIncompleteMarkdown className="min-w-0" />
                            </div>
                        )}
                    </>
                )}
            </div>

            {pendingApprovalCount > 0 && onJumpToApprovals && (
                <button
                    type="button"
                    onClick={onJumpToApprovals}
                    className="mx-3 mb-2 cursor-pointer rounded border border-warning/40 bg-warning/10 px-2.5 py-1 text-left text-[11px] text-warning transition-colors hover:bg-warning/20"
                >
                    ⚡ {i18n.t("workspace:heroLaunch.companion.pendingCrossRef", { count: pendingApprovalCount })}
                </button>
            )}

            {(errMsg !== "" || runErrorText !== "") && (
                <div className="border-t border-error/30 bg-error/10 px-3 py-1 text-[11px] text-error">
                    {errMsg || runErrorText}
                </div>
            )}

            <div className="flex items-end gap-2 border-t border-border/60 bg-surface-soft px-3 py-2">
                <textarea
                    ref={textareaRef}
                    rows={isCompact ? 1 : 2}
                    value={draft}
                    disabled={activeClient == null}
                    placeholder={i18n.t("hero:bot.placeholder", { name: heroName })}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    onChange={(e) => setDraft(e.target.value)}
                    onPaste={(e) => fireAndForget(() => handlePaste(e))}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            fireAndForget(handleSend);
                        }
                    }}
                    className={clsx(
                        "flex-1 resize-none rounded border border-border bg-surface px-2.5 py-1.5 text-[12px] text-primary outline-none focus:border-accent",
                        isCompact ? "min-h-[34px]" : "min-h-[42px]"
                    )}
                />
                <button
                    type="button"
                    disabled={activeClient == null || sending || draft.trim() === ""}
                    onClick={() => fireAndForget(handleSend)}
                    className={clsx(
                        "shrink-0 rounded px-3 py-1.5 text-[11px] font-medium transition-opacity",
                        activeClient == null || sending || draft.trim() === ""
                            ? "cursor-not-allowed bg-action/40 text-actiontext/70"
                            : "cursor-pointer bg-action text-actiontext hover:bg-actionhover"
                    )}
                >
                    {sending ? i18n.t("hero:bot.sending") : i18n.t("hero:bot.send")}
                </button>
            </div>
        </section>
    );
}
