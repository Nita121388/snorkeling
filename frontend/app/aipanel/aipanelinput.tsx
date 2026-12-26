// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { formatFileSizeError, isAcceptableFile, validateFileSize } from "@/app/aipanel/ai-utils";
import {
    applyMentionReplacement,
    filterMentionHeroes,
    getActiveMentionQuery,
    type ActiveMention,
} from "@/app/aipanel/hero-mention";
import { waveAIHasFocusWithin } from "@/app/aipanel/waveai-focus-utils";
import { type WaveAIModel } from "@/app/aipanel/waveai-model";
import { loadHeroRoster } from "@/app/store/hero-roster";
import type { HeroRosterEntry } from "@/app/workspace/hero-launch";
import { Tooltip } from "@/element/tooltip";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

interface AIPanelInputProps {
    onSubmit: (e: React.FormEvent) => void;
    status: string;
    model: WaveAIModel;
}

export interface AIPanelInputRef {
    focus: () => void;
    resize: () => void;
    scrollToBottom: () => void;
}

export const AIPanelInput = memo(({ onSubmit, status, model }: AIPanelInputProps) => {
    const { t } = useTranslation("aipanel");
    const [input, setInput] = useAtom(model.inputAtom);
    const isFocused = useAtomValue(model.isWaveAIFocusedAtom);
    const isChatEmpty = useAtomValue(model.isChatEmptyAtom);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const isComposingRef = useRef(false);
    const compositionEndTimerRef = useRef<number | null>(null);
    const isPanelOpen = useAtomValue(model.getPanelVisibleAtom());
    const [mentionHeroes, setMentionHeroes] = useState<HeroRosterEntry[]>([]);
    const [mentionLoaded, setMentionLoaded] = useState(false);
    const [activeMention, setActiveMention] = useState<ActiveMention | null>(null);
    const [mentionIndex, setMentionIndex] = useState(0);

    const mentionCandidates = useMemo(
        () => (activeMention ? filterMentionHeroes(mentionHeroes, activeMention.query) : []),
        [activeMention, mentionHeroes]
    );

    const syncMention = useCallback(
        (value: string, cursor: number) => {
            const found = getActiveMentionQuery(value, cursor);
            setActiveMention(found);
            setMentionIndex(0);
            if (found && !mentionLoaded) {
                setMentionLoaded(true);
                void loadHeroRoster().then((roster) => {
                    setMentionHeroes(roster.heroes ?? []);
                });
            }
        },
        [mentionLoaded]
    );

    const selectMention = useCallback(
        (hero: HeroRosterEntry) => {
            if (!activeMention) return;
            const { nextText, nextCursor } = applyMentionReplacement(input, activeMention, hero.id);
            setInput(nextText);
            setActiveMention(null);
            window.requestAnimationFrame(() => {
                const ta = textareaRef.current;
                if (ta) {
                    ta.focus();
                    ta.setSelectionRange(nextCursor, nextCursor);
                }
            });
        },
        [activeMention, input, setInput]
    );

    let placeholder: string;
    if (!isChatEmpty) {
        placeholder = t("aipanel:input.placeholderContinue");
    } else if (model.inBuilder) {
        placeholder = t("aipanel:input.placeholderBuilder");
    } else {
        placeholder = t("aipanel:input.placeholderAsk");
    }

    const resizeTextarea = useCallback(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;

        textarea.style.height = "auto";
        const scrollHeight = textarea.scrollHeight;
        const maxHeight = 7 * 24;
        textarea.style.height = `${Math.min(scrollHeight, maxHeight)}px`;
    }, []);

    useEffect(() => {
        const inputRefObject: React.RefObject<AIPanelInputRef> = {
            current: {
                focus: () => {
                    textareaRef.current?.focus();
                },
                resize: resizeTextarea,
                scrollToBottom: () => {
                    const textarea = textareaRef.current;
                    if (textarea) {
                        textarea.scrollTop = textarea.scrollHeight;
                    }
                },
            },
        };
        model.registerInputRef(inputRefObject);
    }, [model, resizeTextarea]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        const isComposing =
            isComposingRef.current || e.nativeEvent?.isComposing || e.keyCode == 229 || e.key === "Process";
        if (activeMention && mentionCandidates.length > 0 && !isComposing) {
            if (e.key === "ArrowDown") {
                e.preventDefault();
                setMentionIndex((idx) => (idx + 1) % mentionCandidates.length);
                return;
            }
            if (e.key === "ArrowUp") {
                e.preventDefault();
                setMentionIndex((idx) => (idx - 1 + mentionCandidates.length) % mentionCandidates.length);
                return;
            }
            if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                e.preventDefault();
                selectMention(mentionCandidates[mentionIndex] ?? mentionCandidates[0]);
                return;
            }
            if (e.key === "Escape") {
                e.preventDefault();
                setActiveMention(null);
                return;
            }
        }
        if (e.key === "Enter" && !e.shiftKey && !isComposing) {
            e.preventDefault();
            onSubmit(e as any);
        }
    };

    useEffect(() => {
        return () => {
            if (compositionEndTimerRef.current != null) {
                window.clearTimeout(compositionEndTimerRef.current);
            }
        };
    }, []);

    const handleCompositionStart = useCallback(() => {
        if (compositionEndTimerRef.current != null) {
            window.clearTimeout(compositionEndTimerRef.current);
            compositionEndTimerRef.current = null;
        }
        isComposingRef.current = true;
    }, []);

    const handleCompositionEnd = useCallback(() => {
        if (compositionEndTimerRef.current != null) {
            window.clearTimeout(compositionEndTimerRef.current);
        }
        compositionEndTimerRef.current = window.setTimeout(() => {
            isComposingRef.current = false;
            compositionEndTimerRef.current = null;
        }, 0);
    }, []);

    const handleFocus = useCallback(() => {
        model.requestWaveAIFocus();
    }, [model]);

    const handleBlur = useCallback(
        (e: React.FocusEvent) => {
            if (e.relatedTarget === null) {
                return;
            }

            if (waveAIHasFocusWithin(e.relatedTarget)) {
                return;
            }

            model.requestNodeFocus();
        },
        [model]
    );

    useEffect(() => {
        resizeTextarea();
    }, [input, resizeTextarea]);

    useEffect(() => {
        if (isPanelOpen) {
            resizeTextarea();
        }
    }, [isPanelOpen, resizeTextarea]);

    const handleUploadClick = () => {
        fileInputRef.current?.click();
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        const acceptableFiles = files.filter(isAcceptableFile);

        for (const file of acceptableFiles) {
            const sizeError = validateFileSize(file);
            if (sizeError) {
                model.setError(formatFileSizeError(sizeError));
                if (e.target) {
                    e.target.value = "";
                }
                return;
            }
            await model.addFile(file);
        }

        if (acceptableFiles.length < files.length) {
            console.warn(`${files.length - acceptableFiles.length} files were rejected due to unsupported file types`);
        }

        if (e.target) {
            e.target.value = "";
        }
    };

    return (
        <div className={cn("border-t", isFocused ? "border-accent/50" : "border-border")}>
            <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,.pdf,.txt,.md,.js,.jsx,.ts,.tsx,.go,.py,.java,.c,.cpp,.h,.hpp,.html,.css,.scss,.sass,.json,.xml,.yaml,.yml,.sh,.bat,.sql"
                onChange={handleFileChange}
                className="hidden"
            />
            <form onSubmit={onSubmit}>
                <div className="relative">
                    {activeMention && mentionCandidates.length > 0 && (
                        <div
                            role="listbox"
                            data-testid="aipanel-hero-mention-menu"
                            className="absolute bottom-full left-1 right-1 z-50 mb-1 max-h-48 overflow-y-auto rounded-lg border border-border bg-modalbg p-1 shadow-xl"
                        >
                            {mentionCandidates.map((hero, idx) => (
                                <button
                                    key={hero.id}
                                    type="button"
                                    role="option"
                                    aria-selected={idx === mentionIndex}
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        selectMention(hero);
                                    }}
                                    className={cn(
                                        "flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors",
                                        idx === mentionIndex
                                            ? "bg-accent/15 text-foreground"
                                            : "text-secondary hover:bg-hoverbg"
                                    )}
                                >
                                    <span className="shrink-0">{hero.emoji || "🦸"}</span>
                                    <span className="truncate font-medium">{hero.name || hero.id}</span>
                                    <span className="shrink-0 font-mono text-[10px] text-muted">@{hero.id}</span>
                                    {hero.role && (
                                        <span className="ml-auto max-w-[40%] truncate text-[10px] text-muted">
                                            {hero.role}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    )}
                    <textarea
                        ref={textareaRef}
                        value={input}
                        onChange={(e) => {
                            const val = e.target.value;
                            setInput(val);
                            syncMention(val, e.target.selectionStart ?? val.length);
                        }}
                        onKeyDown={handleKeyDown}
                        onCompositionStart={handleCompositionStart}
                        onCompositionEnd={handleCompositionEnd}
                        onFocus={handleFocus}
                        onBlur={handleBlur}
                        placeholder={placeholder}
                        className={cn(
                            "w-full text-primary placeholder:text-muted px-2 py-2 pr-5 resize-none overflow-auto bg-surface focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        )}
                        style={{ fontSize: "13px" }}
                        rows={2}
                    />
                    <Tooltip content={t("aipanel:input.attachFiles")} placement="top" divClassName="absolute bottom-6.5 right-1">
                        <button
                            type="button"
                            onClick={handleUploadClick}
                            className={cn(
                                "w-5 h-5 transition-colors flex items-center justify-center text-secondary hover:text-accent cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                            )}
                            aria-label={t("aipanel:input.attachFiles")}
                        >
                            <i className="fa fa-paperclip text-sm"></i>
                        </button>
                    </Tooltip>
                    {status === "streaming" ? (
                        <Tooltip content={t("aipanel:input.stopResponseTitle")} placement="top" divClassName="absolute bottom-1.5 right-1">
                            <button
                                type="button"
                                onClick={() => model.stopResponse()}
                                className={cn(
                                    "w-5 h-5 transition-colors flex items-center justify-center",
                                    "text-secondary hover:text-secondary cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/50"
                                )}
                                aria-label={t("aipanel:input.stopResponse")}
                            >
                                <i className="fa fa-square text-sm"></i>
                            </button>
                        </Tooltip>
                    ) : (
                        <Tooltip
                            content={t("aipanel:input.sendMessageTitle")}
                            placement="top"
                            divClassName="absolute bottom-1.5 right-1"
                        >
                            <button
                                type="submit"
                                disabled={status !== "ready" || !input.trim()}
                                className={cn(
                                    "w-5 h-5 transition-colors flex items-center justify-center",
                                    status !== "ready" || !input.trim()
                                        ? "text-muted cursor-default"
                                        : "text-accent/80 hover:text-accent cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                                )}
                                aria-label={t("aipanel:input.sendMessage")}
                            >
                                <i className="fa fa-paper-plane text-sm"></i>
                            </button>
                        </Tooltip>
                    )}
                </div>
            </form>
        </div>
    );
});

AIPanelInput.displayName = "AIPanelInput";
