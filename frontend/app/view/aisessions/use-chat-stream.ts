// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat streaming client for /api/aisessions-chat (SSE, one POST per turn).
//
// runChatStream is a pure async function (no React) so the SSE parsing logic
// is unit-testable; useChatStream is a thin React wrapper that maps events to
// state and exposes abort().

import { useCallback, useEffect, useRef, useState } from "react";

/** A single SSE data frame the backend emits. */
export type ChatEvent = {
    type: string;
    text?: string;
    role?: string;
    toolName?: string;
    toolCallId?: string;
    toolStatus?: string;
    toolPhase?: "preparing" | "executing";
    detail?: string;
    error?: string;
    notice?: string;
    persisted?: boolean;
    usage?: { it?: number; ot?: number; cr?: number; cw?: number; cost?: number };
    turnId?: string;
    state?: any; // session_state shape
    // command_result frames
    command?: string;
    data?: any;
    // ask_user permission/confirm/select request (B4-C): id + structured body
    askUserId?: string;
    askUserBody?: Record<string, unknown>;
    // Per-session sequence number (headless follow resume cursor).
    seq?: number;
};

/** One inline image attachment (base64). */
export type ChatImage = { data: string; mimeType: string };

export type ChatStreamStatus = "idle" | "sending" | "streaming" | "error";

type ChatStreamCallbacks = {
    onEvent?: (evt: ChatEvent) => void;
    onDone?: () => void;
};

export type ChatCommandResult = {
    ok: boolean;
    error?: string;
    data?: any;
    state?: any; // follow-up session_state snapshot if emitted
};

/**
 * Run one allowlisted agent control call (get_commands/set_model/compact…)
 * against the chat endpoint and collect the short-lived SSE result frames.
 */
export async function runChatCommand(
    endpoint: string,
    body: ChatRequestBody & { command: { name: string; args?: Record<string, unknown> } }
): Promise<ChatCommandResult> {
    const result: ChatCommandResult = { ok: false };
    const ac = new AbortController();
    await runChatStream(
        endpoint,
        body,
        {
            onEvent: (evt) => {
                if (evt.type === "command_result") {
                    result.ok = evt.error == null;
                    result.error = evt.error;
                    result.data = evt.data;
                } else if (evt.type === "session_state") {
                    result.state = evt.state;
                } else if (evt.type === "error") {
                    result.ok = false;
                    result.error = evt.error ?? "unknown error";
                }
            },
        },
        ac.signal
    );
    return result;
}

/**
 * POST one chat turn and parse the SSE response stream, invoking onEvent for
 * every data frame. Resolves when the stream ends; rejects on abort or fetch
 * errors (AbortError is surfaced for the caller's abort handling).
 */
export type ChatRequestBody = {
    source: string;
    sessionId?: string;
    clientKey?: string;
    projectPath?: string;
    provider?: string;
    model?: string;
    sessionDir?: string;
    message?: string;
    images?: ChatImage[];
    streamingBehavior?: "steer" | "followUp";
    command?: { name: string; args?: Record<string, unknown> };
    // Read-only mount on an already-live session (headless follow, Pack 5):
    // replay buffered events after sinceSeq, then stream live. The backend
    // never spawns a subprocess and never aborts on disconnect.
    follow?: boolean;
    sinceSeq?: number;
    // Keep the turn running when this SSE client disconnects (headless sends).
    detachOnDisconnect?: boolean;
};

export async function runChatStream(
    endpoint: string,
    body: ChatRequestBody,
    callbacks: ChatStreamCallbacks,
    signal: AbortSignal
): Promise<void> {
    const resp = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
    });
    if (!resp.ok) {
        throw new Error(`chat stream ${resp.status}: ${resp.statusText}`);
    }
    if (!resp.body) {
        throw new Error("chat stream: empty response body");
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let lineBuf = "";

    const handleFrame = (evt: ChatEvent) => callbacks.onEvent?.(evt);

    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        lineBuf += decoder.decode(value, { stream: true });

        // Split on LF only (pi RPC spec: U+2028/2029 are valid inside JSON strings).
        const parts = lineBuf.split("\n");
        lineBuf = parts.pop() ?? "";

        for (const rawLine of parts) {
            const evt = parseSseDataLine(rawLine);
            if (evt) handleFrame(evt);
        }
    }
    // Flush any trailing line without a final newline.
    const last = parseSseDataLine(lineBuf);
    if (last) handleFrame(last);

    callbacks.onDone?.();
}

/**
 * Parse a single SSE line into a ChatEvent, or null if it is not a data frame
 * (blank, comment, non-data). Malformed JSON frames are tolerated (null).
 */
export function parseSseDataLine(rawLine: string): ChatEvent | null {
    const line = rawLine.trim();
    if (line === "" || line.startsWith(":")) return null;
    if (!line.startsWith("data: ")) return null;
    try {
        const event = JSON.parse(line.slice(6)) as ChatEvent & { errorText?: string };
        if (event.type === "error") {
            return { type: "turn_failed", error: event.errorText ?? event.error ?? "Chat request failed" };
        }
        return event;
    } catch {
        return null;
    }
}

type UseChatStreamOptions = {
    endpoint: string;
    onEvent?: (evt: ChatEvent) => void;
};

export function useChatStream({ endpoint, onEvent }: UseChatStreamOptions) {
    const [status, setStatus] = useState<ChatStreamStatus>("idle");
    const [lastSeq, setLastSeq] = useState(0);
    const abortRef = useRef<AbortController | null>(null);
    const followRef = useRef<AbortController | null>(null);
    const lastSeqRef = useRef(0);
    lastSeqRef.current = lastSeq;

    const abort = useCallback(() => {
        abortRef.current?.abort();
        abortRef.current = null;
        setStatus("idle");
    }, []);

    const send = useCallback(
        (body: ChatRequestBody) => {
            const steering = body.streamingBehavior != null;
            if (!steering) {
                abort(); // kill any in-flight turn
            }
            const ac = new AbortController();
            abortRef.current = ac;
            setStatus(steering ? "streaming" : "sending");

            runChatStream(
                endpoint,
                body,
                {
                    onEvent: (evt) => {
                        onEvent?.(evt);
                    },
                    onDone: () => setStatus("idle"),
                },
                ac.signal
            )
                .catch((err: Error) => {
                    if (err.name === "AbortError") {
                        setStatus("idle");
                    } else {
                        setStatus("error");
                        onEvent?.({ type: "turn_failed", error: err.message });
                        console.error("chat stream error", err);
                    }
                })
                .finally(() => {
                    abortRef.current = null;
                });
        },
        [endpoint, onEvent, abort]
    );

    /**
     * Queue a steering message on the running turn without disturbing the
     * active event stream. ponytail: the second SSE connection is drained
     * silently — events between steer acceptance and the final turn end are
     * not rendered live; the post-turn DetailDelta refresh reconciles.
     * Upgrade path: multiplex both connections through one event reducer.
     */
    const steer = useCallback(
        (body: ChatRequestBody) => {
            void runChatStream(
                endpoint,
                { ...body, streamingBehavior: "steer" },
                {},
                new AbortController().signal
            ).catch((err: Error) => console.error("chat steer error", err));
        },
        [endpoint]
    );

    /**
     * Read-only mount on an already-live session (headless follow): replay
     * buffered events after the last seen seq, then stream live. Cancelling
     * (stopFollow / unmount) only aborts the fetch - the backend never
     * aborts the session for a follow client.
     */
    const follow = useCallback(
        (body: ChatRequestBody) => {
            followRef.current?.abort();
            const ac = new AbortController();
            followRef.current = ac;
            setStatus("streaming");
            void runChatStream(
                endpoint,
                { ...body, follow: true, sinceSeq: body.sinceSeq ?? lastSeqRef.current },
                {
                    onEvent: (evt) => {
                        if (evt.seq != null && evt.seq > lastSeqRef.current) {
                            lastSeqRef.current = evt.seq;
                            setLastSeq(evt.seq);
                        }
                        if (evt.type === "session_not_live") {
                            setStatus("idle");
                        }
                        onEvent?.(evt);
                    },
                    onDone: () => setStatus("idle"),
                },
                ac.signal
            )
                .catch((err: Error) => {
                    if (err.name === "AbortError") {
                        setStatus("idle");
                    } else {
                        setStatus("error");
                        onEvent?.({ type: "turn_failed", error: err.message });
                    }
                })
                .finally(() => {
                    if (followRef.current === ac) followRef.current = null;
                });
        },
        [endpoint, onEvent]
    );

    /** Cancel the follow stream (fetch only - never aborts the session). */
    const stopFollow = useCallback(() => {
        followRef.current?.abort();
        followRef.current = null;
        setStatus("idle");
    }, []);

    // Unmount: drop the follow connection too; neither path aborts the turn.
    useEffect(() => {
        return () => {
            followRef.current?.abort();
        };
    }, []);

    return { status, lastSeq, send, steer, follow, stopFollow, abort } as const;
}

export function useChatStreams() {
    const [statuses, setStatuses] = useState<Record<string, ChatStreamStatus>>({});
    const controllersRef = useRef(new Map<string, AbortController>());
    const followControllersRef = useRef(new Map<string, AbortController>());
    const followSeqRef = useRef(new Map<string, number>());
    const aliasesRef = useRef(new Map<string, string>());

    const resolveKey = useCallback((key: string) => aliasesRef.current.get(key) ?? key, []);

    const setStatus = useCallback((key: string, status: ChatStreamStatus) => {
        setStatuses((current) => {
            if (status !== "idle") return { ...current, [key]: status };
            if (current[key] == null) return current;
            const next = { ...current };
            delete next[key];
            return next;
        });
    }, []);

    const abort = useCallback(
        (key: string) => {
            const resolvedKey = resolveKey(key);
            controllersRef.current.get(resolvedKey)?.abort();
            controllersRef.current.delete(resolvedKey);
            setStatus(resolvedKey, "idle");
        },
        [resolveKey, setStatus]
    );

    const move = useCallback(
        (fromKey: string, toKey: string) => {
            if (fromKey === "" || toKey === "" || fromKey === toKey) return;
            const resolvedFrom = resolveKey(fromKey);
            aliasesRef.current.set(fromKey, toKey);
            const controller = controllersRef.current.get(resolvedFrom);
            if (controller != null) {
                controllersRef.current.set(toKey, controller);
                controllersRef.current.delete(resolvedFrom);
            }
            setStatuses((current) => {
                const status = current[resolvedFrom];
                if (status == null) return current;
                const next = { ...current, [toKey]: status };
                delete next[resolvedFrom];
                return next;
            });
        },
        [resolveKey]
    );

    const send = useCallback(
        (key: string, endpoint: string, body: ChatRequestBody, onEvent?: (evt: ChatEvent, key: string) => void) => {
            const resolvedKey = resolveKey(key);
            abort(resolvedKey);
            // A follow mount and a fresh prompt would double-render the same
            // events: the prompt path takes over, drop the follow fetch first.
            followControllersRef.current.get(resolvedKey)?.abort();
            followControllersRef.current.delete(resolvedKey);
            const controller = new AbortController();
            let terminalEvent: "turn_end" | "turn_failed" | null = null;
            // 收到首个非终态 SSE 事件后进入 streaming（working）态；此前保持 sending。
            let enteredStreaming = false;
            controllersRef.current.set(resolvedKey, controller);
            setStatus(resolvedKey, "sending");
            void runChatStream(
                endpoint,
                body,
                {
                    onEvent: (evt) => {
                        if (evt.type === "turn_end" || evt.type === "turn_failed") {
                            terminalEvent = evt.type;
                        } else if (!enteredStreaming) {
                            enteredStreaming = true;
                            setStatus(resolvedKey, "streaming");
                        }
                        onEvent?.(evt, resolveKey(key));
                    },
                    onDone: () => {
                        const finalKey = resolveKey(key);
                        if (controllersRef.current.get(finalKey) === controller) {
                            if (terminalEvent == null) {
                                // Treat an orderly stream close as a handoff to history
                                // reconciliation, not as a synthetic chat failure.
                                terminalEvent = "turn_end";
                                onEvent?.({ type: "turn_end" }, finalKey);
                            }
                            setStatus(finalKey, terminalEvent === "turn_failed" ? "error" : "idle");
                        }
                    },
                },
                controller.signal
            )
                .catch((err: Error) => {
                    if (err.name === "AbortError") return;
                    const finalKey = resolveKey(key);
                    if (controllersRef.current.get(finalKey) !== controller) return;
                    setStatus(finalKey, "error");
                    onEvent?.({ type: "turn_failed", error: err.message }, finalKey);
                    console.error("chat stream error", err);
                })
                .finally(() => {
                    const finalKey = resolveKey(key);
                    if (controllersRef.current.get(finalKey) === controller) {
                        controllersRef.current.delete(finalKey);
                    }
                    aliasesRef.current.delete(key);
                });
        },
        [abort, resolveKey, setStatus]
    );

    const steer = useCallback((endpoint: string, body: ChatRequestBody) => {
        void runChatStream(endpoint, { ...body, streamingBehavior: "steer" }, {}, new AbortController().signal).catch(
            (err: Error) => console.error("chat steer error", err)
        );
    }, []);

    /**
     * Read-only follow mount per session key (headless attach, Pack 5):
     * replay + live stream, seq-based resume, fetch-only teardown. Sending a
     * prompt through send() drops the follow connection first so the two
     * streams never double-render the same events.
     */
    const follow = useCallback(
        (key: string, endpoint: string, body: ChatRequestBody, onEvent?: (evt: ChatEvent, key: string) => void) => {
            const resolvedKey = resolveKey(key);
            followControllersRef.current.get(resolvedKey)?.abort();
            const controller = new AbortController();
            followControllersRef.current.set(resolvedKey, controller);
            const sinceSeq = body.sinceSeq ?? followSeqRef.current.get(resolvedKey) ?? 0;
            setStatus(resolvedKey, "streaming");
            void runChatStream(
                endpoint,
                { ...body, follow: true, sinceSeq },
                {
                    onEvent: (evt) => {
                        if (evt.seq != null) {
                            const prev = followSeqRef.current.get(resolvedKey) ?? 0;
                            if (evt.seq > prev) followSeqRef.current.set(resolvedKey, evt.seq);
                        }
                        if (evt.type === "session_not_live") {
                            followControllersRef.current.delete(resolvedKey);
                            setStatus(resolvedKey, "idle");
                        }
                        onEvent?.(evt, resolvedKey);
                    },
                    onDone: () => {
                        if (followControllersRef.current.get(resolvedKey) === controller) {
                            followControllersRef.current.delete(resolvedKey);
                            setStatus(resolvedKey, "idle");
                        }
                    },
                },
                controller.signal
            ).catch((err: Error) => {
                if (err.name === "AbortError") return;
                if (followControllersRef.current.get(resolvedKey) !== controller) return;
                followControllersRef.current.delete(resolvedKey);
                setStatus(resolvedKey, "idle");
                onEvent?.({ type: "turn_failed", error: err.message }, resolvedKey);
                console.error("chat follow error", err);
            });
        },
        [resolveKey, setStatus]
    );

    /** Cancel one follow stream (fetch only - never aborts the session). */
    const stopFollow = useCallback(
        (key: string) => {
            const resolvedKey = resolveKey(key);
            const controller = followControllersRef.current.get(resolvedKey);
            if (controller == null) return;
            followControllersRef.current.delete(resolvedKey);
            controller.abort();
            setStatus(resolvedKey, "idle");
        },
        [resolveKey, setStatus]
    );

    /** True while a follow mount is streaming for the key. */
    const isFollowing = useCallback(
        (key: string): boolean => followControllersRef.current.has(resolveKey(key)),
        [resolveKey]
    );

    useEffect(() => {
        return () => {
            for (const controller of controllersRef.current.values()) controller.abort();
            for (const controller of followControllersRef.current.values()) controller.abort();
        };
    }, []);

    return { statuses, send, steer, follow, stopFollow, isFollowing, abort, move } as const;
}
