// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { PLATFORM, PlatformMacOS } from "@/util/platformutil";
import { formatRemoteUri } from "@/util/waveutil";
import { FloatingPortal, VirtualElement, flip, offset, shift, useFloating } from "@floating-ui/react";
import * as React from "react";
import { getHtmlOpenMode } from "@/app/view/preview/preview-text-modes-store";
import { terminalLinkHint } from "./term-file-url";
import {
    extractLocalImagePath,
    getImageMimeForPath,
    imageFileBasename,
    MaxImagePreviewBytes,
    sharedImagePreviewCache,
} from "./term-image-preview";
import type { TermWrap } from "./termwrap";

// ── low-level primitive ──────────────────────────────────────────────────────

interface TermTooltipProps {
    /** Screen-space mouse position (clientX/clientY). null means hidden. */
    mousePos: { x: number; y: number } | null;
    content: React.ReactNode;
}

/**
 * A floating tooltip anchored to the current mouse position.
 * Uses a floating-ui virtual element (via refs.setPositionReference) so no
 * real DOM reference is required.  Renders into a FloatingPortal.
 */
export const TermTooltip = React.memo(function TermTooltip({ mousePos, content }: TermTooltipProps) {
    const isOpen = mousePos != null;

    // Keep latest mousePos in a ref so the virtual element always reflects it.
    const mousePosRef = React.useRef(mousePos);
    mousePosRef.current = mousePos;

    const { refs, floatingStyles } = useFloating({
        open: isOpen,
        placement: "top-start",
        middleware: [offset({ mainAxis: 12, crossAxis: -20 }), flip(), shift({ padding: 0 })],
    });

    // Update the position reference whenever mousePos changes.
    React.useLayoutEffect(() => {
        if (!isOpen) {
            return;
        }
        const virtualEl: VirtualElement = {
            getBoundingClientRect() {
                const pos = mousePosRef.current ?? { x: 0, y: 0 };
                return new DOMRect(pos.x, pos.y, 0, 0);
            },
        };
        refs.setPositionReference(virtualEl);
    }, [isOpen, mousePos?.x, mousePos?.y]);

    if (!isOpen) {
        return null;
    }

    return (
        <FloatingPortal>
            <div
                ref={refs.setFloating}
                style={floatingStyles}
                className="rounded-md border border-[var(--border-color)] bg-[var(--overlay-bg-color)] px-2 py-1 text-xs text-[var(--main-text-color)] shadow-[0_8px_24px_var(--modal-shadow-color)] z-50 pointer-events-none select-none"
            >
                {content}
            </div>
        </FloatingPortal>
    );
});

// ── wired-up sub-component ───────────────────────────────────────────────────

function clearTimeoutRef(ref: React.RefObject<number | null>) {
    if (ref.current == null) {
        return;
    }
    window.clearTimeout(ref.current);
    ref.current = null;
}

const HoverDelayMs = 600;
const MaxHoverTimeMs = 2200;
const MaxImageHoverTimeMs = 8000;
const modKey = PLATFORM === PlatformMacOS ? "Cmd" : "Ctrl";

export type ImagePreviewLoader = (filePath: string) => Promise<string | null>;

const defaultImagePreviewLoader: ImagePreviewLoader = async (filePath) => {
    const mime = getImageMimeForPath(filePath);
    if (!mime) return null;
    const cached = sharedImagePreviewCache.get(filePath);
    if (cached) return cached;
    try {
        const res = await RpcApi.FileReadCommand(TabRpcClient, {
            info: { path: formatRemoteUri(filePath, "local"), mimetype: mime },
        });
        const data64 = res?.data64 ?? "";
        if (!data64) return null;
        // Rough decoded byte estimate from base64 length.
        const estimatedBytes = Math.floor((data64.length * 3) / 4);
        if (estimatedBytes > MaxImagePreviewBytes) return null;
        const dataUrl = `data:${mime};base64,${data64}`;
        sharedImagePreviewCache.set(filePath, dataUrl);
        return dataUrl;
    } catch {
        return null;
    }
};

interface TermLinkTooltipProps {
    /**
     * The live TermWrap instance. Pass the instance directly (not a ref) so
     * React re-runs the effect when it changes (e.g. on terminal recreate).
     */
    termWrap: TermWrap | null;
    /** Optional image loader seam for offline DOM tests. */
    loadImagePreview?: ImagePreviewLoader;
}

/**
 * Self-contained sub-component that subscribes to the termWrap link-hover
 * callback and renders a tooltip (or image thumbnail preview for local image
 * paths/links, L70 Pack IP-1/IP-2) after a short delay.
 */
export const TermLinkTooltip = React.memo(function TermLinkTooltip({
    termWrap,
    loadImagePreview = defaultImagePreviewLoader,
}: TermLinkTooltipProps) {
    const [mousePos, setMousePos] = React.useState<{ x: number; y: number } | null>(null);
    const [hoveredUri, setHoveredUri] = React.useState<string | null>(null);
    const [imagePreview, setImagePreview] = React.useState<{ path: string; dataUrl: string } | null>(null);
    const timeoutRef = React.useRef<number | null>(null);
    const maxTimeoutRef = React.useRef<number | null>(null);
    const requestTokenRef = React.useRef(0);

    React.useEffect(() => {
        if (termWrap == null) {
            return;
        }

        termWrap.onLinkHover = (uri: string | null, mouseX: number, mouseY: number) => {
            clearTimeoutRef(timeoutRef);
            const token = ++requestTokenRef.current;

            if (uri == null) {
                clearTimeoutRef(maxTimeoutRef);
                setMousePos(null);
                setHoveredUri(null);
                setImagePreview(null);
                return;
            }

            const imagePath = extractLocalImagePath(uri);
            const maxVisibleMs = imagePath ? MaxImageHoverTimeMs : MaxHoverTimeMs;

            // Show after a short delay so fast mouse movements don't flicker.
            timeoutRef.current = window.setTimeout(() => {
                timeoutRef.current = null;
                setMousePos({ x: mouseX, y: mouseY });
                setHoveredUri(uri);
                setImagePreview(null);

                if (imagePath) {
                    void loadImagePreview(imagePath).then((dataUrl) => {
                        if (requestTokenRef.current !== token || !dataUrl) {
                            return;
                        }
                        setImagePreview({ path: imagePath, dataUrl });
                    });
                }

                // Auto-dismiss after maxVisibleMs so the tooltip doesn't linger forever.
                clearTimeoutRef(maxTimeoutRef);
                maxTimeoutRef.current = window.setTimeout(() => {
                    maxTimeoutRef.current = null;
                    setMousePos(null);
                    setHoveredUri(null);
                    setImagePreview(null);
                }, maxVisibleMs);
            }, HoverDelayMs);
        };

        return () => {
            requestTokenRef.current++;
            termWrap.onLinkHover = null;
            clearTimeoutRef(timeoutRef);
            clearTimeoutRef(maxTimeoutRef);
            setMousePos(null);
            setHoveredUri(null);
            setImagePreview(null);
        };
    }, [termWrap, loadImagePreview]);

    const hintText =
        hoveredUri == null ? "" : terminalLinkHint(hoveredUri, modKey, { htmlMode: getHtmlOpenMode(hoveredUri) });
    const content =
        imagePreview != null ? (
            <div data-testid="term-image-hover-preview" className="flex flex-col gap-1 p-0.5">
                <img
                    src={imagePreview.dataUrl}
                    alt={imageFileBasename(imagePreview.path)}
                    className="max-h-[200px] max-w-[280px] rounded object-contain"
                />
                <div className="max-w-[280px] truncate font-mono text-[10px] text-secondary">
                    {imageFileBasename(imagePreview.path)}
                </div>
                <div className="text-[10px] text-muted">{hintText}</div>
            </div>
        ) : (
            <span>{hintText}</span>
        );

    return <TermTooltip mousePos={mousePos} content={content} />;
});
