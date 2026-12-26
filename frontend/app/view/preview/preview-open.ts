// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { isBlank, isLocalConnName } from "@/util/util";
import {
    describeUnsupportedFile,
    isMarkdownLike,
    isStreamingType,
    isTextFile,
    MaxCSVSize,
    MaxFileSize,
} from "./file-open-policy";
import {
    getDefaultHtmlOpenModeStorage,
    isHtmlPreviewPath,
    resolveHtmlOpenMode,
    writeHtmlOpenModeMap,
    type HtmlOpenMode,
} from "./preview-text-modes";
import { htmlOpenModePrefsAtom } from "./preview-text-modes-store";
import type { PreviewModel } from "./preview-model";

export function canPreviewFileInfo(fileInfo: FileInfo): boolean {
    if (fileInfo == null) {
        return false;
    }
    if (fileInfo.notfound) {
        return true;
    }
    const mimeType = fileInfo.mimetype ?? "";
    if (isStreamingType(mimeType)) {
        return true;
    }
    const hasKnownSize = typeof fileInfo.size === "number" && Number.isFinite(fileInfo.size);
    const size = hasKnownSize ? fileInfo.size : 0;
    if (hasKnownSize && size > MaxFileSize) {
        return false;
    }
    // extensionless files (empty mimetype) are text unless known binary extension
    if (mimeType === "" && hasKnownSize && size <= MaxFileSize) {
        return describeUnsupportedFile(fileInfo.path, mimeType) === "unsupported";
    }
    if (mimeType === "text/csv" && hasKnownSize && size > MaxCSVSize) {
        return false;
    }
    return (
        mimeType === "directory" ||
        mimeType === "text/csv" ||
        isMarkdownLike(mimeType) ||
        isTextFile(mimeType) ||
        (hasKnownSize && size === 0)
    );
}

export function shouldOpenWithDefaultApp(fileInfo: FileInfo, conn: string): boolean {
    if (fileInfo == null || fileInfo.isdir || isBlank(fileInfo.path) || !isLocalConnName(conn)) {
        return false;
    }
    return !canPreviewFileInfo(fileInfo);
}

/**
 * `.html` remembered as "System Default App" makes a normal open go to the OS browser.
 * The other two modes fall through to the normal in-app open, where `getSpecializedView`
 * picks the source (`codeedit`) or sandboxed render (`htmlpreview`) view.
 */
export function shouldOpenHtmlWithDefaultApp(fileInfo: FileInfo, conn: string): boolean {
    if (fileInfo == null || fileInfo.isdir || isBlank(fileInfo.path) || !isLocalConnName(conn)) {
        return false;
    }
    if (!isHtmlPreviewPath(fileInfo.path)) {
        return false;
    }
    return resolveHtmlOpenMode(getDefaultHtmlOpenModeStorage(), fileInfo.path) === "system";
}

type OpenPreviewEntryOptions = {
    forceNewBlock?: boolean;
    directoryPath?: string | null;
};

export async function openPreviewEntry(
    model: PreviewModel,
    fileInfo: FileInfo,
    conn: string,
    options?: OpenPreviewEntryOptions
): Promise<void> {
    if (shouldOpenWithDefaultApp(fileInfo, conn) || shouldOpenHtmlWithDefaultApp(fileInfo, conn)) {
        getApi().openNativePath(fileInfo.path);
        return;
    }
    const targetIsDir = !!fileInfo.isdir || fileInfo.mimetype === "directory";
    await model.openPathWithTarget(fileInfo.path, {
        ...options,
        directoryPath: targetIsDir ? fileInfo.path : options?.directoryPath,
        pathIsDir: targetIsDir,
    });
}

/**
 * Apply one of the three explicit `.html` open modes from a context menu / toolbar.
 * Remembers it for the extension first, then performs the mode:
 *   - `system`  -> OS default app, no block involved
 *   - `source` / `preview` -> normal in-app open; the specialized view picks the renderer
 */
export async function openHtmlEntryWithMode(
    model: PreviewModel,
    fileInfo: FileInfo,
    conn: string,
    mode: HtmlOpenMode,
    options?: OpenPreviewEntryOptions
): Promise<void> {
    const next = writeHtmlOpenModeMap(getDefaultHtmlOpenModeStorage(), fileInfo.path, mode);
    if (next != null) {
        globalStore.set(htmlOpenModePrefsAtom, next);
    }
    if (mode === "system") {
        if (isLocalConnName(conn)) {
            getApi().openNativePath(fileInfo.path);
        }
        return;
    }
    await openPreviewEntry(model, fileInfo, conn, options);
}
