// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { openCommonTextSearch } from "@/app/commontext/commontext-events";
import { addSelectionToCommonText, findDuplicateCommonText, getCommonTextItems } from "@/app/commontext/commontext-model";
import {
    CopyContextKindAttr,
    CopyContextKindSession,
    CopyContextMetaAttr,
    parseSessionCopyMeta,
    resolveSessionContext,
} from "@/app/element/copy-context-contract";
import { ContextMenuModel } from "@/app/store/contextmenu";
// 纯工厂/回调不在 React 组件里，拿不到 useTranslation 的 t：用模块级 i18n 实例求值，
// 与 conntypeahead.tsx / commontext-compose-modal.tsx 同一口径（Pattern C）。
import { i18n } from "@/i18n/config";
import { fireAndForget } from "@/util/util";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { parseAgentPathRef } from "./agent-path-ref";
import { parseFileReference, type ParsedFileReference } from "./selection-reference-parser";
import { searchSelectionInFiles } from "./selection-search-in-files";

const SelectionCopyButtonSize = 24;
const SelectionCopyButtonMargin = 8;
const SelectionCopyFeedbackMs = 900;
const CommonTextFeedbackMs = 1600;
const CommonTextTagFeedbackMs = 12000;
const QuickActionsHoverDelayMs = 120;

export type SelectionCopyOverlayState = {
    x: number;
    y: number;
    text: string;
    contextText?: string;
};

export type SelectionQuickActionItem = ContextMenuItem;

export function buildCopyContextText(filePath: string, sourceLine: number, text: string): string {
    return `${filePath}:${sourceLine}\n\`\`\`markdown\n${text}\n\`\`\``;
}

function getElementFromNode(node: Node | null): HTMLElement | null {
    if (typeof HTMLElement !== "undefined" && node instanceof HTMLElement) {
        return node;
    }
    return node?.parentElement ?? null;
}

function getClosestCopyContextRoot(node: Node | null): HTMLElement | null {
    return getElementFromNode(node)?.closest<HTMLElement>("[data-copy-context-path]") ?? null;
}

function getClosestSourceLineElement(node: Node | null): HTMLElement | null {
    return getElementFromNode(node)?.closest<HTMLElement>("[data-source-line]") ?? null;
}

function getClosestCopyContextKindElement(node: Node | null): HTMLElement | null {
    return (
        getElementFromNode(node)?.closest<HTMLElement>(
            `[${CopyContextKindAttr}]`
        ) ?? null
    );
}

/**
 * Resolve the newer provenance contract (AI session messages, tool calls).
 *
 * Kept separate from the file/line branch so the file branch stays byte-for-byte
 * identical: markdown preview, code editor and tables must not regress.
 */
function getContractCopyContextText(
    selection: Selection | null,
    sourceNode: Node | null
): string | null {
    const kindElement = getClosestCopyContextKindElement(sourceNode);
    if (kindElement == null) {
        return null;
    }
    if (kindElement.getAttribute(CopyContextKindAttr) !== CopyContextKindSession) {
        // `agentterm` never resolves through the DOM: xterm renders to canvas and
        // injects its own menu items. Falling through keeps the file branch below
        // reachable for anything that nests a code preview inside a session pane.
        return null;
    }
    const meta = parseSessionCopyMeta(kindElement.getAttribute(CopyContextMetaAttr));
    if (meta == null) {
        return null;
    }
    const selectedText = selection != null && !selection.isCollapsed ? selection.toString() : "";
    const resolved = resolveSessionContext(meta, selectedText);
    if (resolved == null || resolved.trim().length === 0) {
        return null;
    }
    return resolved;
}

export function getCopyContextTextFromDom(selection: Selection | null, target?: EventTarget | null): string | null {
    const range = selection != null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const sourceNode = range?.startContainer ?? (typeof Node !== "undefined" && target instanceof Node ? target : null);

    // New contract first; the file/line contract below is untouched.
    const contractText = getContractCopyContextText(selection, sourceNode);
    if (contractText != null) {
        return contractText;
    }

    const root = getClosestCopyContextRoot(sourceNode);
    if (root == null) {
        return null;
    }

    const sourceLineElement = getClosestSourceLineElement(sourceNode);
    const sourceLine = Number(sourceLineElement?.dataset.sourceLine);
    if (!Number.isInteger(sourceLine) || sourceLine < 1) {
        return null;
    }

    const text =
        selection != null && !selection.isCollapsed ? selection.toString() : (sourceLineElement?.textContent ?? "");
    if (text.trim().length === 0) {
        return null;
    }

    const filePath = root.dataset.copyContextPath;
    if (filePath == null || filePath.length === 0) {
        return null;
    }
    return buildCopyContextText(filePath, sourceLine, text);
}

export function makeCopyContextMenuItem(contextText: string, onCopied?: () => void): ContextMenuItem {
    return {
        label: i18n.t("element:selectionOverlay.copyContext"),
        click: () => {
            fireAndForget(async () => {
                await navigator.clipboard.writeText(contextText);
                onCopied?.();
            });
        },
    };
}

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

export function clampSelectionCopyOverlayPosition(
    containerWidth: number,
    containerHeight: number,
    desiredX: number,
    desiredY: number
): Pick<SelectionCopyOverlayState, "x" | "y"> {
    const maxX = Math.max(
        SelectionCopyButtonMargin,
        containerWidth - SelectionCopyButtonSize - SelectionCopyButtonMargin
    );
    const maxY = Math.max(
        SelectionCopyButtonMargin,
        containerHeight - SelectionCopyButtonSize - SelectionCopyButtonMargin
    );
    return {
        x: clamp(desiredX, SelectionCopyButtonMargin, maxX),
        y: clamp(desiredY, SelectionCopyButtonMargin, maxY),
    };
}

type SelectionCopyOverlayProps = {
    overlay: SelectionCopyOverlayState | null;
    position?: "absolute" | "fixed";
    onHide?: () => void;
    onCopied?: () => void;
    copyMenuItems?: SelectionQuickActionItem[];
    extraMenuItems?: SelectionQuickActionItem[];
};

export function makeSelectionQuickActionMenu(
    text: string,
    options?: {
        onCopied?: () => void;
        onHide?: () => void;
        copyMenuItems?: SelectionQuickActionItem[];
        extraMenuItems?: SelectionQuickActionItem[];
        onCommonTextFeedback?: (msg: string, kind: string, showTag?: boolean, savedItemId?: string) => void;
    }
): ContextMenuItem[] {
    const handleCopyClick = async (): Promise<void> => {
        await navigator.clipboard.writeText(text);
        options?.onCopied?.();
        options?.onHide?.();
    };

    const handleSearchInFiles = async (): Promise<void> => {
        let feedbackShown = false;
        await searchSelectionInFilesText(text, (msg, kind) => {
            // Only assume a bubble is visible when an overlay host can actually render it;
            // otherwise keeping the overlay mounted just delays hiding for nothing.
            if (options?.onCommonTextFeedback != null) {
                feedbackShown = true;
                options.onCommonTextFeedback(msg, kind);
            }
        });
        // Feedback bubble lives on the overlay, so it must stay mounted until the bubble
        // has been shown; otherwise hide right away like before.
        if (feedbackShown) {
            window.setTimeout(() => options?.onHide?.(), CommonTextFeedbackMs);
        } else {
            options?.onHide?.();
        }
    };

    const handleAddCommonText = (
        onCommonTextFeedback: (msg: string, kind: string, showTag?: boolean, savedItemId?: string) => void
    ): void => {
        fireAndForget(async () => {
            // 先查重复：命中时不再新增，直接把已存在条目的 id 透传给气泡，供用户补标签（合并到已有条目）。
            const duplicate = findDuplicateCommonText(getCommonTextItems(), text);
            if (duplicate != null) {
                onCommonTextFeedback(i18n.t("element:selectionOverlay.feedbackExists"), "warn", true, duplicate.id);
                return;
            }
            try {
                const item = await addSelectionToCommonText(text);
                onCommonTextFeedback(i18n.t("element:selectionOverlay.feedbackSaved"), "success", true, item.id);
            } catch (e) {
                onCommonTextFeedback(i18n.t("element:selectionOverlay.feedbackFailed"), "error", false, undefined);
            }
        });
    };

    const handleFindCommonText = (): void => {
        openCommonTextSearch({ query: text.slice(0, 120), mode: "copy" });
        options?.onHide?.();
    };

    const commonTextItems = getCommonTextItems();

    const menu: ContextMenuItem[] = [
        {
            label: i18n.t("element:selectionOverlay.copy"),
            click: () => {
                fireAndForget(handleCopyClick);
            },
        },
        ...(options?.copyMenuItems ?? []),
        {
            label: i18n.t("element:selectionOverlay.searchInFiles"),
            click: () => {
                fireAndForget(handleSearchInFiles);
            },
        },
        { type: "separator" },
        {
            label: i18n.t("element:selectionOverlay.addSelection"),
            click: () => {
                handleAddCommonText((msg, kind, showTag, savedItemId) =>
                    options?.onCommonTextFeedback?.(msg, kind, showTag, savedItemId)
                );
            },
        },
        {
            label: i18n.t("element:selectionOverlay.findRelated"),
            enabled: commonTextItems.length > 0,
            click: handleFindCommonText,
        },
    ];
    if (options?.extraMenuItems != null && options.extraMenuItems.length > 0) {
        menu.push({ type: "separator" }, ...options.extraMenuItems);
    }
    return menu;
}

export function makeSelectionSearchInFilesMenuItem(text: string): ContextMenuItem {
    return {
        label: i18n.t("element:selectionOverlay.searchInFiles"),
        click: () => {
            fireAndForget(() => searchSelectionInFilesText(text));
        },
    };
}

function collapseWrappedSelectionForAgentPath(text: string): string {
    if (!text.includes("\n") && !text.includes("\r")) {
        return text;
    }
    return text
        .replace(/\r\n/g, "\n")
        .split("\n")
        .map((line) =>
            line
                .replace(/\s*[│┃║┆┇┊┋]\s*$/, "")
                .replace(/^(?:\s*[│┃║┆┇┊┋▎▌>])+\s*/, "")
                .trim()
        )
        .filter(Boolean)
        .join("");
}

function resolveSelectionFileReference(text: string): ParsedFileReference | null {
    // 显式 file:// / file/// / vscode://file/ / 盘符双斜杠（含跨行折行）优先走脏路径修复层。
    const collapsed = collapseWrappedSelectionForAgentPath(text);
    const trimmed = collapsed.trim();
    if (/^[`'"([{<「『《“‘]*(?:file:?\/{1,3}|file\/{2,3}|vscode:\/\/file\/|[A-Za-z]:\/\/)/i.test(trimmed)) {
        const repairedRef = parseAgentPathRef(trimmed);
        if (repairedRef?.kind === "file" && repairedRef.filePath != null) {
            return {
                rawText: repairedRef.refText,
                filePath: repairedRef.filePath,
                lineNumber: repairedRef.lineNumber,
                columnNumber: repairedRef.columnNumber,
            };
        }
    }

    const direct = parseFileReference(text);
    if (direct != null) {
        return direct;
    }

    const fallbackRef = parseAgentPathRef(trimmed);
    if (fallbackRef?.kind === "file" && fallbackRef.filePath != null) {
        return {
            rawText: fallbackRef.refText,
            filePath: fallbackRef.filePath,
            lineNumber: fallbackRef.lineNumber,
            columnNumber: fallbackRef.columnNumber,
        };
    }
    return null;
}

async function searchSelectionInFilesText(
    text: string,
    onFeedback?: (msg: string, kind: string) => void
): Promise<void> {
    const reference = resolveSelectionFileReference(text);
    if (reference == null) {
        window.alert(i18n.t("element:selectionOverlay.alertNoFileReference"));
        return;
    }
    await searchSelectionInFiles(reference, { onFeedback });
}

export function SelectionCopyOverlay({
    overlay,
    position = "absolute",
    onHide,
    onCopied,
    copyMenuItems,
    extraMenuItems,
}: SelectionCopyOverlayProps) {
    const { t } = useTranslation("element");
    const [copied, setCopied] = useState(false);
    const [commonTextFeedback, setCommonTextFeedback] = useState<{
        msg: string;
        kind: string;
        showTag?: boolean;
        savedItemId?: string;
    } | null>(null);
    const copiedTimerRef = useRef<number | null>(null);
    const commonTextTimerRef = useRef<number | null>(null);
    const quickActionsHoverTimerRef = useRef<number | null>(null);
    const quickActionsMenuOpenRef = useRef(false);
    const bubbleRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setCopied(false);
        setCommonTextFeedback(null);
        quickActionsMenuOpenRef.current = false;
        return () => {
            if (copiedTimerRef.current != null) {
                window.clearTimeout(copiedTimerRef.current);
                copiedTimerRef.current = null;
            }
            if (commonTextTimerRef.current != null) {
                window.clearTimeout(commonTextTimerRef.current);
                commonTextTimerRef.current = null;
            }
            if (quickActionsHoverTimerRef.current != null) {
                window.clearTimeout(quickActionsHoverTimerRef.current);
                quickActionsHoverTimerRef.current = null;
            }
        };
    }, [overlay?.x, overlay?.y, overlay?.text]);

    // 标签气泡可交互期间，点气泡外任意处视为取消标签动作并收起（保存的内容不丢）。
    useEffect(() => {
        if (!commonTextFeedback?.showTag) {
            return;
        }
        const handleOutsideMousedown = (e: MouseEvent) => {
            if (bubbleRef.current?.contains(e.target as Node)) {
                return;
            }
            window.clearTimeout(commonTextTimerRef.current);
            commonTextTimerRef.current = null;
            setCommonTextFeedback(null);
            onHide?.();
        };
        window.addEventListener("mousedown", handleOutsideMousedown, true);
        return () => window.removeEventListener("mousedown", handleOutsideMousedown, true);
    }, [commonTextFeedback?.showTag]);

    if (overlay == null || overlay.text.length === 0) {
        return null;
    }

    const handleCopiedFeedback = () => {
        onCopied?.();
        setCopied(true);
        if (copiedTimerRef.current != null) {
            window.clearTimeout(copiedTimerRef.current);
        }
        copiedTimerRef.current = window.setTimeout(() => {
            setCopied(false);
            onHide?.();
            copiedTimerRef.current = null;
        }, SelectionCopyFeedbackMs);
    };

    const handleCommonTextFeedback = (msg: string, kind: string, showTag = false, savedItemId?: string) => {
        setCommonTextFeedback({ msg, kind, showTag, savedItemId });
        if (commonTextTimerRef.current != null) {
            window.clearTimeout(commonTextTimerRef.current);
        }
        // showTag 气泡是"保存后可继续打标签"的交互入口，停留更久；纯提示气泡沿用短时自动淡出。
        const timeout = showTag ? CommonTextTagFeedbackMs : CommonTextFeedbackMs;
        commonTextTimerRef.current = window.setTimeout(() => {
            setCommonTextFeedback(null);
            commonTextTimerRef.current = null;
            if (showTag) {
                onHide?.();
            }
        }, timeout);
    };

    const showQuickActionsMenu = (event: React.MouseEvent<HTMLButtonElement>): void => {
        if (quickActionsMenuOpenRef.current) {
            return;
        }
        quickActionsMenuOpenRef.current = true;
        const menu = makeSelectionQuickActionMenu(overlay.text, {
            onCopied: handleCopiedFeedback,
            onCommonTextFeedback: handleCommonTextFeedback,
            copyMenuItems,
            extraMenuItems,
        });
        ContextMenuModel.getInstance().showContextMenu(menu, event, {
            onClose: () => {
                quickActionsMenuOpenRef.current = false;
            },
        });
    };

    const clearQuickActionsHoverTimer = (): void => {
        if (quickActionsHoverTimerRef.current == null) {
            return;
        }
        window.clearTimeout(quickActionsHoverTimerRef.current);
        quickActionsHoverTimerRef.current = null;
    };

    const handleQuickActionsMouseEnter = (event: React.MouseEvent<HTMLButtonElement>): void => {
        if (quickActionsMenuOpenRef.current || quickActionsHoverTimerRef.current != null) {
            return;
        }
        quickActionsHoverTimerRef.current = window.setTimeout(() => {
            quickActionsHoverTimerRef.current = null;
            showQuickActionsMenu(event);
        }, QuickActionsHoverDelayMs);
    };

    const handleQuickActionsMouseDown = (event: React.MouseEvent<HTMLButtonElement>): void => {
        clearQuickActionsHoverTimer();
        event.preventDefault();
    };

    const handleQuickActionsClick = (event: React.MouseEvent<HTMLButtonElement>): void => {
        clearQuickActionsHoverTimer();
        showQuickActionsMenu(event);
    };

    const quickActionButtonClassName = [
        position,
        "z-[1500]",
        "flex h-6 w-6 items-center justify-center rounded",
        "border border-[rgba(255,170,45,0.8)]",
        "bg-[rgba(255,170,45,0.16)]",
        "text-[11px] text-[rgb(255,184,66)]",
        "shadow-md shadow-black/30 transition-colors",
        "hover:border-[rgba(255,197,92,0.95)]",
        "hover:bg-[rgba(255,170,45,0.26)]",
        "hover:text-[rgb(255,213,116)]",
    ].join(" ");

    const feedbackBubbleClassName =
        commonTextFeedback != null
            ? [
                  position,
                  "z-[1501]",
                  "whitespace-nowrap rounded-md px-3 py-1 text-xs leading-none shadow-md",
                  // showTag 气泡可点击（含 Tag 按钮）；纯提示气泡保持穿透。
                  commonTextFeedback.showTag ? "pointer-events-auto" : "pointer-events-none select-none",
                  commonTextFeedback.kind === "success"
                      ? "bg-accent/15 text-accent border border-accent/30"
                      : commonTextFeedback.kind === "warn"
                        ? "bg-amber-600/15 text-amber-600/90 border border-amber-600/30"
                        : "bg-error/15 text-error border border-error/30",
              ].join(" ")
            : null;

    return (
        <>
            <button
                type="button"
                data-selection-quick-action="true"
                className={quickActionButtonClassName}
                style={{ left: `${overlay.x}px`, top: `${overlay.y}px` }}
                title={copied ? t("element:markdown.copied") : t("element:selectionOverlay.quickActions")}
                tabIndex={-1}
                onMouseEnter={handleQuickActionsMouseEnter}
                onMouseLeave={clearQuickActionsHoverTimer}
                onMouseDown={handleQuickActionsMouseDown}
                onClick={handleQuickActionsClick}
            >
                <i className={copied ? "fa fa-solid fa-check" : "fa fa-regular fa-lightbulb"} />
            </button>
            {commonTextFeedback != null && (
                <div
                    ref={bubbleRef}
                    className={feedbackBubbleClassName}
                    style={{
                        left: `${overlay.x}px`,
                        top: `${overlay.y + 28}px`,
                    }}
                >
                    {commonTextFeedback.kind === "success" && <i className="fa-solid fa-check mr-1" />}
                    {commonTextFeedback.kind === "warn" && <i className="fa-solid fa-rotate mr-1" />}
                    {commonTextFeedback.kind === "error" && <i className="fa-solid fa-xmark mr-1" />}
                    {commonTextFeedback.msg}
                    {commonTextFeedback.showTag && commonTextFeedback.savedItemId != null && (
                        <button
                            type="button"
                            className="ml-2 rounded border border-current/30 bg-current/10 px-1.5 py-0.5 text-[11px] font-semibold transition-colors hover:brightness-110"
                            // mousedown preventDefault 保住文档选区，避免选区塌陷触发 selectionchange 把 overlay 拆掉。
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                                const itemId = commonTextFeedback.savedItemId;
                                window.clearTimeout(commonTextTimerRef.current);
                                commonTextTimerRef.current = null;
                                setCommonTextFeedback(null);
                                if (itemId != null) {
                                    openCommonTextSearch({ editItemId: itemId });
                                }
                                onHide?.();
                            }}
                        >
                            {t("element:selectionOverlay.tag")}
                        </button>
                    )}
                </div>
            )}
        </>
    );
}
