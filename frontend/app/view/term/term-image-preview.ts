// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Pure helpers for terminal image hover previews (L70 Pack IP-1 / IP-2).
 *
 * Reuses `parseAgentPathRef` so OSC 8 `file://` URLs, Windows paths, POSIX
 * paths, and bare `waveterm_paste_*.png` links share the same path contract.
 */

import { parseAgentPathRef } from "@/app/element/agent-path-ref";

export const MaxImagePreviewBytes = 5 * 1024 * 1024;
export const MaxImagePreviewCacheEntries = 16;

const ImageExtToMime: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    bmp: "image/bmp",
    svg: "image/svg+xml",
    avif: "image/avif",
    ico: "image/x-icon",
};

export function getImageMimeForPath(filePath: string): string | null {
    const clean = filePath.split(/[?#]/, 1)[0];
    const dot = clean.lastIndexOf(".");
    if (dot < 0 || dot === clean.length - 1) {
        return null;
    }
    const ext = clean.slice(dot + 1).toLowerCase();
    return ImageExtToMime[ext] ?? null;
}

/**
 * Extract a local image file path from a terminal link URI (or bare path).
 * Returns null for non-image files, http(s) links, dangerous schemes, or
 * non-file refs.
 */
export function extractLocalImagePath(uri: string | null | undefined): string | null {
    if (typeof uri !== "string" || uri.trim() === "") {
        return null;
    }
    const ref = parseAgentPathRef(uri.trim());
    if (ref == null || ref.kind !== "file" || !ref.filePath) {
        return null;
    }
    if (!getImageMimeForPath(ref.filePath)) {
        return null;
    }
    return ref.filePath;
}

export function imageFileBasename(filePath: string): string {
    const norm = filePath.replace(/\\/g, "/");
    const idx = norm.lastIndexOf("/");
    return idx >= 0 ? norm.slice(idx + 1) : norm;
}

/** Tiny insertion-ordered LRU cache for thumbnail data URLs. */
export class ImagePreviewCache {
    private map = new Map<string, string>();
    constructor(private readonly maxEntries: number = MaxImagePreviewCacheEntries) {}

    get(key: string): string | undefined {
        const val = this.map.get(key);
        if (val === undefined) return undefined;
        // Refresh recency.
        this.map.delete(key);
        this.map.set(key, val);
        return val;
    }

    set(key: string, dataUrl: string): void {
        if (this.map.has(key)) {
            this.map.delete(key);
        }
        this.map.set(key, dataUrl);
        while (this.map.size > this.maxEntries) {
            const oldest = this.map.keys().next().value;
            if (oldest === undefined) break;
            this.map.delete(oldest);
        }
    }

    clear(): void {
        this.map.clear();
    }

    get size(): number {
        return this.map.size;
    }
}

export const sharedImagePreviewCache = new ImagePreviewCache();
