// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Single-source file-open classification policy (L50).
//
// Previously `preview-open.ts` and `preview-model.tsx` each kept their own copy of
// `isTextFile` / `isStreamingType` / `isMarkdownLike` / `MaxFileSize` / `MaxCSVSize`,
// and both misclassified `application/wasm` (binary) and any `mimeType.includes("xml")`
// as text. All routing decisions and visible open-mode hints now read from this pure
// module (zero React / Jotai / Electron dependencies).

import { getPathExtensionKey, isHtmlPreviewPath, type HtmlOpenMode } from "./preview-text-modes";

export const MaxFileSize = 1024 * 1024 * 10; // 10MB
export const MaxCSVSize = 1024 * 1024 * 1; // 1MB

export const PreviewForceTextMetaKey = "preview:forcetext";

export const TextApplicationMimetypes: readonly string[] = [
    "application/sql",
    "application/x-subrip",
    "application/x-php",
    "application/x-pem-file",
    "application/x-httpd-php",
    "application/liquid",
    "application/graphql",
    "application/javascript",
    "application/typescript",
    "application/x-javascript",
    "application/x-typescript",
    "application/dart",
    "application/vnd.dart",
    "application/x-ruby",
    "application/x-latex",
    "application/x-sh",
    "application/x-python",
    "application/x-awk",
];

function normalizeMime(mimeType: string | null | undefined): string {
    if (mimeType == null) {
        return "";
    }
    return mimeType.split(";")[0].trim().toLowerCase();
}

export function isTextFile(mimeType: string | null | undefined): boolean {
    const mime = normalizeMime(mimeType);
    if (mime === "") {
        return false;
    }
    if (mime.includes("openxmlformats") || mime === "application/wasm") {
        return false;
    }
    return (
        mime.startsWith("text/") ||
        TextApplicationMimetypes.includes(mime) ||
        (mime.startsWith("application/") &&
            (mime.includes("json") || mime.includes("yaml") || mime.includes("toml"))) ||
        mime === "application/xml" ||
        mime === "application/xhtml+xml" ||
        mime === "text/xml" ||
        (mime.startsWith("text/") && mime.endsWith("+xml"))
    );
}

export function isStreamingType(mimeType: string | null | undefined): boolean {
    const mime = normalizeMime(mimeType);
    if (mime === "") {
        return false;
    }
    return (
        mime.startsWith("application/pdf") ||
        mime.startsWith("video/") ||
        mime.startsWith("audio/") ||
        mime.startsWith("image/")
    );
}

export function isMarkdownLike(mimeType: string | null | undefined): boolean {
    const mime = normalizeMime(mimeType);
    return mime.startsWith("text/markdown") || mime.startsWith("text/mdx");
}

export type UnsupportedFileKind = "word" | "excel" | "ppt" | "archive" | "wasm" | "binary" | "unsupported";

export function describeUnsupportedFile(
    pathOrName: string | null | undefined,
    mimeType: string | null | undefined
): UnsupportedFileKind {
    const ext = getPathExtensionKey(pathOrName);
    const mime = normalizeMime(mimeType);

    if (ext === "doc" || ext === "docx" || ext === "odt" || mime.includes("wordprocessingml") || mime === "application/msword") {
        return "word";
    }
    if (
        ext === "xls" ||
        ext === "xlsx" ||
        ext === "ods" ||
        mime.includes("spreadsheetml") ||
        mime === "application/vnd.ms-excel"
    ) {
        return "excel";
    }
    if (
        ext === "ppt" ||
        ext === "pptx" ||
        ext === "odp" ||
        mime.includes("presentationml") ||
        mime === "application/vnd.ms-powerpoint"
    ) {
        return "ppt";
    }
    if (
        ext === "zip" ||
        ext === "tar" ||
        ext === "gz" ||
        ext === "tgz" ||
        ext === "7z" ||
        ext === "rar" ||
        mime === "application/zip" ||
        mime === "application/gzip" ||
        mime === "application/x-tar" ||
        mime === "application/x-7z-compressed" ||
        mime === "application/x-rar-compressed"
    ) {
        return "archive";
    }
    if (ext === "wasm" || mime === "application/wasm") {
        return "wasm";
    }
    if (
        mime === "application/octet-stream" ||
        ext === "bin" ||
        ext === "exe" ||
        ext === "dll" ||
        ext === "so" ||
        ext === "dylib" ||
        ext === "sqlite" ||
        ext === "sqlite3" ||
        ext === "db" ||
        ext === "parquet" ||
        ext === "pkl" ||
        ext === "pyc"
    ) {
        return "binary";
    }
    return "unsupported";
}

export type OpenModeBadge = "dir" | "preview" | "text" | "external" | "binary";

/**
 * Lightweight classification for visible open-mode hints (directory rows, tooltips).
 */
export function classifyOpenModeBadge(
    pathOrName: string | null | undefined,
    mimeType: string | null | undefined,
    opts?: { isDir?: boolean; isLocal?: boolean; htmlMode?: HtmlOpenMode }
): OpenModeBadge {
    const mime = normalizeMime(mimeType);
    if (opts?.isDir || mime === "directory") {
        return "dir";
    }
    if (isHtmlPreviewPath(pathOrName) || mime === "text/html" || mime === "application/xhtml+xml") {
        if (opts?.htmlMode === "source") {
            return "text";
        }
        if (opts?.htmlMode === "system" && opts?.isLocal !== false) {
            return "external";
        }
        return "preview";
    }
    if (isStreamingType(mime) || isMarkdownLike(mime) || mime === "text/csv") {
        return "preview";
    }
    if (mime === "" || isTextFile(mime)) {
        // Double-check known binary extensions even if caller had empty MIME (dir list fast path).
        const kind = describeUnsupportedFile(pathOrName, mime);
        if (kind !== "unsupported") {
            return opts?.isLocal === false ? "binary" : "external";
        }
        return "text";
    }
    return opts?.isLocal === false ? "binary" : "external";
}
