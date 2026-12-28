// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 会话消息图片的极简回显套件：
// - MessageImageGrid: 圆角缩略图网格（live 用户气泡与落盘 MessageCard 共用），点击触发 onPreview；
// - ImageLightbox: 全屏半透明遮罩 + 居中自适应大图，Esc / 点遮罩 / 关闭按钮退出。
// ponytail: 不做缩放/拖拽/多图翻页——markdown 大图预览已有
// app/element/image-lightbox（zoom/pan/rotate）；这里只需要「点开看清楚」一档，
// 升级路径是复用那套全功能灯箱。

import { i18n } from "@/i18n/config";
import { cn } from "@/util/util";
import { useEffect } from "react";

export type MessageImage = {
    /** 完整 data: URL（`data:<mime>;base64,<payload>`） */
    dataUrl: string;
    mimeType?: string;
    name?: string;
};

/**
 * 全屏图片灯箱：`image == null` 时不渲染任何 DOM。
 * Esc / 点击遮罩 / 点击右上角关闭按钮均可退出；点击图片本体不关闭。
 */
export function ImageLightbox({ image, onClose }: { image: MessageImage | null; onClose: () => void }) {
    // Esc 关闭（仅在打开时挂监听；image == null 时零副作用）。
    useEffect(() => {
        if (image == null) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                onClose();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [image, onClose]);

    if (image == null) return null;
    return (
        <div
            data-testid="aisessions-image-lightbox"
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
            onClick={onClose}
        >
            <button
                type="button"
                aria-label={i18n.t("common:common.close")}
                className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-block/80 text-secondary transition-colors hover:bg-hover hover:text-primary"
                onClick={(event) => {
                    event.stopPropagation();
                    onClose();
                }}
            >
                <i className="fa-sharp fa-solid fa-xmark text-sm" />
            </button>
            <img
                src={image.dataUrl}
                alt={image.name ?? ""}
                className="max-h-[85vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            />
        </div>
    );
}

/**
 * 消息图片缩略图网格：单图自适应放大预览，多图统一 80px 方格。
 * `images` 为空数组时不渲染任何 DOM。
 */
export function MessageImageGrid({
    images,
    onPreview,
    className,
}: {
    images: MessageImage[];
    /** 点击缩略图回调（通常是打开 ImageLightbox）；未提供时缩略图仅静态展示 */
    onPreview?: (image: MessageImage) => void;
    className?: string;
}) {
    if (images.length === 0) return null;
    const single = images.length === 1;
    return (
        <div
            data-testid="aisessions-message-images"
            className={cn("flex flex-wrap items-start justify-end gap-1.5", className)}
        >
            {images.map((image, index) => (
                <button
                    type="button"
                    key={`${image.dataUrl.slice(-48)}-${index}`}
                    className={cn(
                        "overflow-hidden rounded-lg border border-border/60 transition-opacity",
                        onPreview != null && "hover:opacity-85",
                        single ? "max-w-[280px]" : "h-20 w-20 shrink-0"
                    )}
                    onClick={() => onPreview?.(image)}
                    aria-label={image.name ?? undefined}
                >
                    <img
                        src={image.dataUrl}
                        alt={image.name ?? ""}
                        className={cn(single ? "max-h-44 object-contain" : "h-20 w-20 object-cover")}
                        draggable={false}
                    />
                </button>
            ))}
        </div>
    );
}
