// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// MessageQueuePill — interactive queue display for the AI Sessions composer.
//
// Collapsed: a compact pill showing "N queued · M high". Click to expand into
// a scrollable list where each item can be cancelled (✕), toggled to/from the
// high lane (⚡), and reordered by dragging. Rendered only when there is at
// least one pending message — mirrors the v2 design language (floating rounded
// surface, low-contrast borders, theme tokens).

import { cn } from "@/util/util";
import { i18n } from "@/i18n/config";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { QueuedMessage } from "./message-queue-store";

type MessageQueuePillProps = {
    items: QueuedMessage[];
    queuedCount: number;
    highCount: number;
    active: QueuedMessage | null;
    onCancel: (id: string) => void;
    onPromote: (id: string) => void;
    onReorder: (id: string, targetIdx: number) => void;
    /** Replace a queued message's body (INBOX #29). Omitted = editing disabled. */
    onUpdate?: (id: string, body: QueuedMessage["body"]) => void;
};

/** A row is editable only while it is still waiting and carries plain text. */
function editableBody(item: QueuedMessage): string | null {
    if (item.status !== "queued") return null;
    if (item.body.command != null) return null; // command messages: no free-text body
    return item.body.message ?? "";
}

function messagePreview(item: QueuedMessage): string {
    const text = item.body.message?.trim();
    if (text) return text;
    if (item.body.command?.name) return `/${item.body.command.name}`;
    return i18n.t("aisessions:queue.newMessage");
}

export function MessageQueuePill({
    items,
    queuedCount,
    highCount,
    active,
    onCancel,
    onPromote,
    onReorder,
    onUpdate,
}: MessageQueuePillProps) {
    const { t } = useTranslation("aisessions");
    const [open, setOpen] = useState(false);
    const listRef = useRef<HTMLDivElement | null>(null);
    const dragIdRef = useRef<string | null>(null);
    const dragOverIdxRef = useRef<number>(-1);
    // Inline editor state: one row at a time. Kept here (not per row) so the
    // draft survives list re-renders caused by unrelated queue mutations.
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draft, setDraft] = useState("");

    const startEdit = useCallback(
        (item: QueuedMessage) => {
            const body = editableBody(item);
            if (body == null || onUpdate == null) return;
            setEditingId(item.id);
            setDraft(body);
        },
        [onUpdate]
    );

    const commitEdit = useCallback(() => {
        if (editingId == null) return;
        const item = items.find((m) => m.id === editingId);
        const next = draft.replace(/^\s+|\s+$/g, "");
        // Empty or unchanged drafts are treated as a cancel: never enqueue a
        // silently emptied message, and never emit for a no-op.
        if (item != null && next !== "" && next !== (item.body.message ?? "").trim() && onUpdate != null) {
            onUpdate(editingId, { ...item.body, message: draft });
        }
        setEditingId(null);
    }, [draft, editingId, items, onUpdate]);

    // If everything drains while open, collapse back.
    useEffect(() => {
        if (open && queuedCount === 0 && active == null) {
            setOpen(false);
        }
    }, [open, queuedCount, active]);

    const handleDragStart = useCallback((e: React.DragEvent, id: string) => {
        dragIdRef.current = id;
        e.dataTransfer.effectAllowed = "move";
        try {
            e.dataTransfer.setData("text/plain", id);
        } catch {
            // some browsers require setData in dragstart; safe to ignore
        }
        requestAnimationFrame(() => {
            // Keep the source visible while dragging (no custom ghost).
        });
    }, []);

    const handleDragOver = useCallback((e: React.DragEvent, idx: number) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        dragOverIdxRef.current = idx;
    }, []);

    const handleDrop = useCallback(
        (e: React.DragEvent, targetIdx: number) => {
            e.preventDefault();
            const fromId = dragIdRef.current;
            dragIdRef.current = null;
            if (fromId == null) return;
            onReorder(fromId, targetIdx);
        },
        [onReorder]
    );

    const handleDragEnd = useCallback(() => {
        dragIdRef.current = null;
    }, []);

    if (queuedCount === 0 && active == null) return null;

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className={cn(
                    "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[11px] text-secondary transition-colors hover:bg-hover",
                    open && "bg-hover"
                )}
                aria-expanded={open}
            >
                <i
                    className={cn(
                        "fa-sharp fa-solid fa-list-ul text-[10px] text-accent",
                        active != null && "animate-pulse"
                    )}
                />
                <span className="flex-1">
                    <span className="font-medium text-primary">{queuedCount}</span> {t("aisessions:queue.queued")}
                    {active != null ? <span className="ml-1 text-accent">{t("aisessions:queue.sending")}</span> : null}
                    {highCount > 0 ? (
                        <span className="ml-1 text-warning">
                            {i18n.t("aisessions:queue.high", { count: highCount })}
                        </span>
                    ) : null}
                </span>
                <i
                    className={cn(
                        "fa-sharp fa-solid fa-chevron-down text-[9px] text-muted transition-transform",
                        open && "rotate-180"
                    )}
                />
            </button>
            {open ? (
                <div
                    ref={listRef}
                    className="absolute bottom-full left-0 z-40 mb-1 max-h-56 w-full overflow-y-auto rounded-xl border border-border bg-modalbg py-1 shadow-2xl"
                >
                    {active != null ? (
                        <QueueRow item={active} sending onPromote={onPromote} onCancel={onCancel} />
                    ) : null}
                    {items.map((item, idx) => (
                        <QueueRow
                            key={item.id}
                            item={item}
                            onDragStart={handleDragStart}
                            onDragOver={(e) => handleDragOver(e, idx)}
                            onDrop={(e) => handleDrop(e, idx)}
                            onDragEnd={handleDragEnd}
                            onPromote={onPromote}
                            onCancel={onCancel}
                            editing={editingId === item.id}
                            draft={draft}
                            canEdit={onUpdate != null && editableBody(item) != null}
                            readOnlyReason={
                                item.status === "queued" && item.body.command != null
                                    ? t("aisessions:queue.commandReadonly")
                                    : undefined
                            }
                            onStartEdit={() => startEdit(item)}
                            onDraftChange={setDraft}
                            onCommit={commitEdit}
                            onCancelEdit={() => setEditingId(null)}
                        />
                    ))}
                    {items.length === 0 && active == null ? (
                        <div className="px-3 py-2 text-center text-[11px] text-muted">{t("aisessions:queue.empty")}</div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

type QueueRowProps = {
    item: QueuedMessage;
    sending?: boolean;
    onDragStart?: (e: React.DragEvent, id: string) => void;
    onDragOver?: (e: React.DragEvent) => void;
    onDrop?: (e: React.DragEvent) => void;
    onDragEnd?: () => void;
    onPromote: (id: string) => void;
    onCancel: (id: string) => void;
    editing?: boolean;
    draft?: string;
    canEdit?: boolean;
    /** Shown as the row title when editing is refused (e.g. command message). */
    readOnlyReason?: string;
    onStartEdit?: () => void;
    onDraftChange?: (value: string) => void;
    onCommit?: () => void;
    onCancelEdit?: () => void;
};

function QueueRow({
    item,
    sending,
    onDragStart,
    onDragOver,
    onDrop,
    onDragEnd,
    onPromote,
    onCancel,
    editing = false,
    draft = "",
    canEdit = false,
    readOnlyReason,
    onStartEdit,
    onDraftChange,
    onCommit,
    onCancelEdit,
}: QueueRowProps) {
    const { t } = useTranslation("aisessions");
    const cancelled = item.status === "cancelled";
    return (
        <div
            draggable={!sending && !cancelled}
            onDragStart={onDragStart ? (e) => onDragStart(e, item.id) : undefined}
            onDragOver={onDragOver}
            onDrop={onDrop}
            onDragEnd={onDragEnd}
            className={cn(
                "group flex items-center gap-2 px-3 py-1.5 text-xs",
                sending ? "bg-accent/5" : "hover:bg-hover",
                cancelled && "opacity-40"
            )}
        >
            {!sending ? (
                <i className="fa-sharp fa-solid fa-grip-vertical cursor-grab text-[9px] text-muted group-hover:text-secondary" />
            ) : (
                <i className="fa-sharp fa-solid fa-spinner fa-spin text-[9px] text-accent" />
            )}
            <span
                className={cn(
                    "inline-flex h-4 items-center rounded px-1 text-[9px] font-semibold",
                    item.priority === "high" ? "bg-warning/15 text-warning" : "bg-info/15 text-info"
                )}
            >
                {item.priority === "high" ? "⚡" : "N"}
            </span>
            {editing ? (
                <textarea
                    autoFocus
                    rows={2}
                    value={draft}
                    aria-label={t("aisessions:queue.edit")}
                    title={t("aisessions:queue.editHint")}
                    className="min-w-0 flex-1 resize-none rounded border border-accent/40 bg-block px-1.5 py-1 text-xs text-primary outline-none"
                    onChange={(e) => onDraftChange?.(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                        // IME guard: Enter during composition confirms the IME, not the edit.
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            onCommit?.();
                        } else if (e.key === "Escape") {
                            e.preventDefault();
                            onCancelEdit?.();
                        }
                    }}
                    onBlur={() => onCommit?.()}
                />
            ) : (
                <span
                    className={cn("min-w-0 flex-1 truncate", cancelled ? "line-through text-muted" : "text-primary")}
                    title={readOnlyReason ?? t("aisessions:queue.editHint")}
                    onDoubleClick={(e) => {
                        if (!canEdit) return;
                        e.stopPropagation();
                        onStartEdit?.();
                    }}
                >
                    {messagePreview(item)}
                </span>
            )}
            {!sending && !editing ? (
                <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    {canEdit ? (
                        <button
                            type="button"
                            className="flex h-5 w-5 items-center justify-center rounded text-muted hover:bg-hover hover:text-accent"
                            title={t("aisessions:queue.edit")}
                            onClick={(e) => {
                                e.stopPropagation();
                                onStartEdit?.();
                            }}
                        >
                            <i className="fa-sharp fa-solid fa-pen text-[9px]" />
                        </button>
                    ) : null}
                    <button
                        type="button"
                        className="flex h-5 w-5 items-center justify-center rounded text-muted hover:bg-hover hover:text-warning"
                        title={item.priority === "high" ? t("aisessions:queue.moveToNormal") : t("aisessions:queue.sendNext")}
                        onClick={(e) => {
                            e.stopPropagation();
                            onPromote(item.id);
                        }}
                    >
                        <i className="fa-sharp fa-solid fa-bolt text-[9px]" />
                    </button>
                    <button
                        type="button"
                        className="flex h-5 w-5 items-center justify-center rounded text-muted hover:bg-hover hover:text-error"
                        title={t("aisessions:queue.cancel")}
                        onClick={(e) => {
                            e.stopPropagation();
                            onCancel(item.id);
                        }}
                    >
                        <i className="fa-sharp fa-solid fa-xmark text-[10px]" />
                    </button>
                </span>
            ) : null}
            {editing ? (
                <span className="shrink-0 text-[9px] text-muted">{t("aisessions:queue.editHint")}</span>
            ) : null}
        </div>
    );
}
