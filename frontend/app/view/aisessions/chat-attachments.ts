// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// AISessions 聊天输入附件分类（Batch 2 纯逻辑底座）。
//
// 零 React / jotai 依赖的纯函数集合，便于无浏览器单测。
// 负责：图片/普通文件分流、文本文件识别、`<attached_files>` 消息块拼装。

export const MAX_ATTACHED_IMAGES = 8;
export const MAX_ATTACHED_FILES = 10;
export const MAX_INLINE_FILE_BYTES = 64 * 1024;
export const MAX_TOTAL_INLINE_BYTES = 128 * 1024;

export type PendingFileRef = {
    id: string;
    name: string;
    path?: string;
    mimeType: string;
    size: number;
    inlineText?: string;
    truncated?: boolean;
};

export type ClassifiableFile = {
    name: string;
    type: string;
    size: number;
    path?: string;
};

export type ClassifyFilesResult = {
    imageFiles: ClassifiableFile[];
    fileRefs: PendingFileRef[];
    rejectedImages: ClassifiableFile[];
    rejectedCount: number;
    warnings: string[];
};

// 已知文本 MIME（text/* 前缀另行判断）。
const TextMimeTypes: ReadonlySet<string> = new Set([
    "application/json",
    "application/xml",
    "application/javascript",
]);

// 明确的二进制扩展名：命中即拒绝内联，优先级高于 MIME。
const BinaryExtensions: ReadonlySet<string> = new Set([
    "exe", "dll", "so", "dylib", "bin", "dat", "iso", "img", "dmg", "msi", "apk", "jar", "class", "war",
    "zip", "gz", "tgz", "bz2", "xz", "rar", "7z", "tar", "zst",
    "db", "sqlite", "sqlite3", "mdb",
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "tif", "tiff", "avif", "heic", "psd", "ai",
    "mp3", "wav", "ogg", "flac", "m4a",
    "mp4", "mov", "avi", "mkv", "webm", "wmv", "flv",
    "woff", "woff2", "ttf", "otf", "eot",
    "node", "wasm",
]);

// 常见代码 / 配置 / markdown 文本扩展名（MIME 缺失或为 octet-stream 时兜底）。
const TextExtensions: ReadonlySet<string> = new Set([
    "txt", "text", "md", "markdown", "mdx",
    "json", "jsonc", "xml", "svg", "csv", "tsv", "log",
    "html", "htm", "css", "scss", "sass", "less",
    "js", "mjs", "cjs", "jsx", "ts", "tsx", "mts", "cts", "vue", "svelte", "astro",
    "yml", "yaml", "toml", "ini", "cfg", "conf", "properties", "env",
    "sh", "bash", "zsh", "fish", "ps1", "psm1", "bat", "cmd",
    "py", "pyw", "rb", "go", "rs", "java", "kt", "kts", "scala",
    "c", "h", "cpp", "cc", "cxx", "hpp", "hh", "cs", "fs", "fsx",
    "php", "pl", "pm", "lua", "r", "jl", "swift", "m", "mm",
    "sql", "graphql", "gql", "proto", "tf", "tfvars", "hcl",
    "gitignore", "gitattributes", "editorconfig", "npmrc", "nvmrc", "lock",
]);

// 无扩展名的常见纯文本文件名。
const TextFileNames: ReadonlySet<string> = new Set([
    "makefile", "dockerfile", "license", "licence", "changelog", "notice",
]);

const ImageExtensions: ReadonlySet<string> = new Set([
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif", "heic", "tif", "tiff",
]);

function fileExtension(name: string): string {
    const lower = name.toLowerCase();
    const dot = lower.lastIndexOf(".");
    if (dot < 0 || dot === lower.length - 1) return "";
    return lower.slice(dot + 1);
}

function isImageFile(file: { name: string; type: string }): boolean {
    if (file.type != null && file.type.toLowerCase().startsWith("image/")) return true;
    return ImageExtensions.has(fileExtension(file.name));
}

function newAttachmentId(): string {
    const cryptoObj = typeof globalThis !== "undefined" ? (globalThis.crypto as Crypto | undefined) : undefined;
    if (cryptoObj != null && typeof cryptoObj.randomUUID === "function") {
        return cryptoObj.randomUUID();
    }
    return `file-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function byteLength(value: string): number {
    if (typeof TextEncoder !== "undefined") {
        return new TextEncoder().encode(value).length;
    }
    return value.length;
}

/**
 * 判断一个文件是否“像文本”（适合小文件内联进消息）。
 * 二进制扩展名（.exe/.zip/.db/.pdf/图片等）直接拒绝；MIME 为 text/* 或
 * application/json|xml|javascript 放行；MIME 缺失或 octet-stream 时按扩展名兜底。
 */
export function isLikelyTextFile(file: { name: string; type?: string }): boolean {
    const name = file.name ?? "";
    const ext = fileExtension(name);
    if (BinaryExtensions.has(ext)) {
        return false;
    }
    if (TextFileNames.has(name.toLowerCase())) {
        return true;
    }
    const mime = (file.type ?? "").toLowerCase();
    if (mime === "" || mime === "application/octet-stream") {
        return TextExtensions.has(ext);
    }
    if (mime.startsWith("text/")) {
        return true;
    }
    return TextMimeTypes.has(mime);
}

/**
 * 把一批待附加文件分流为图片 / 普通文件引用，超限或能力不支持时拒收并给出 warning。
 * 不支持图片（supportsImages=false）只拒图片，非图片文件仍可进入 fileRefs。
 * existingImageCount / existingFileCount 表示调用方已持有的附件数量，用于上限计算。
 */
export function classifyFiles(
    files: ClassifiableFile[],
    options: { supportsImages: boolean; existingImageCount?: number; existingFileCount?: number }
): ClassifyFilesResult {
    const imageFiles: ClassifiableFile[] = [];
    const fileRefs: PendingFileRef[] = [];
    const rejectedImages: ClassifiableFile[] = [];
    const rejectedFiles: ClassifiableFile[] = [];
    const warnings: string[] = [];

    const imageBudget = Math.max(0, MAX_ATTACHED_IMAGES - (options.existingImageCount ?? 0));
    const fileBudget = Math.max(0, MAX_ATTACHED_FILES - (options.existingFileCount ?? 0));

    for (const file of files) {
        if (isImageFile(file)) {
            if (!options.supportsImages) {
                rejectedImages.push(file);
                warnings.push(`"${file.name}": image attachments are not supported here`);
                continue;
            }
            if (imageFiles.length >= imageBudget) {
                rejectedImages.push(file);
                warnings.push(`"${file.name}": too many images (max ${MAX_ATTACHED_IMAGES})`);
                continue;
            }
            imageFiles.push(file);
            continue;
        }
        if (fileRefs.length >= fileBudget) {
            rejectedFiles.push(file);
            warnings.push(`"${file.name}": too many attached files (max ${MAX_ATTACHED_FILES})`);
            continue;
        }
        fileRefs.push({
            id: newAttachmentId(),
            name: file.name,
            ...(file.path != null && file.path !== "" ? { path: file.path } : {}),
            mimeType: file.type,
            size: file.size,
        });
    }

    return {
        imageFiles,
        fileRefs,
        rejectedImages,
        rejectedCount: rejectedImages.length + rejectedFiles.length,
        warnings,
    };
}

const AttachedFilesCloseTagPattern = /<\/\s*attached_files\s*>/gi;

/**
 * 转义用户内容里的 `</attached_files>`（大小写不敏感），防止伪造附件块标签注入。
 */
export function escapeAttachedFilesTag(text: string): string {
    return text.replace(AttachedFilesCloseTagPattern, "<\\/attached_files>");
}

/**
 * 人类可读文件大小：B / KB / MB（1024 进制，KB/MB 保留一位小数）。
 */
export function formatFileSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) {
        return "0 B";
    }
    if (bytes < 1024) {
        return `${Math.round(bytes)} B`;
    }
    const kb = bytes / 1024;
    if (kb < 1024) {
        return `${kb.toFixed(1)} KB`;
    }
    return `${(kb / 1024).toFixed(1)} MB`;
}

const CodeLanguageByExtension: Readonly<Record<string, string>> = {
    ts: "ts",
    tsx: "tsx",
    mts: "ts",
    cts: "ts",
    js: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    jsx: "jsx",
    json: "json",
    jsonc: "json",
    md: "markdown",
    markdown: "markdown",
    mdx: "markdown",
    py: "python",
    rb: "ruby",
    go: "go",
    rs: "rust",
    java: "java",
    kt: "kotlin",
    swift: "swift",
    c: "c",
    h: "c",
    cpp: "cpp",
    hpp: "cpp",
    cs: "csharp",
    css: "css",
    scss: "scss",
    html: "html",
    htm: "html",
    xml: "xml",
    svg: "xml",
    yml: "yaml",
    yaml: "yaml",
    toml: "toml",
    sql: "sql",
    sh: "bash",
    bash: "bash",
    zsh: "bash",
    ps1: "powershell",
    graphql: "graphql",
    proto: "proto",
};

function codeLanguageFor(name: string): string {
    return CodeLanguageByExtension[fileExtension(name)] ?? "";
}

function fenceFor(content: string): string {
    return content.includes("```") ? "````" : "```";
}

/**
 * 拼装带附件的消息：无附件时原样返回；有附件时在文本末尾追加
 * `<attached_files>...</attached_files>` 块。
 * 有 path 的附件输出 path + 大小；无 path 但有 inlineText 的附件用 fenced code
 * block 内联（单文件不超过 MAX_INLINE_FILE_BYTES，累计不超过
 * MAX_TOTAL_INLINE_BYTES，超预算则只列文件名）。用户文本与内联内容都会做
 * `</attached_files>` 转义。
 */
export function formatMessageWithAttachments(text: string, fileRefs: PendingFileRef[]): string {
    if (fileRefs == null || fileRefs.length === 0) {
        return text;
    }

    const lines: string[] = [];
    let inlineBytes = 0;

    for (const ref of fileRefs) {
        if (ref.path != null && ref.path !== "") {
            lines.push(`- ${ref.name} (${ref.path}, ${formatFileSize(ref.size)})`);
            continue;
        }
        const inline = ref.inlineText ?? "";
        const inlineLen = byteLength(inline);
        const withinBudget =
            inline !== "" && inlineLen <= MAX_INLINE_FILE_BYTES && inlineBytes + inlineLen <= MAX_TOTAL_INLINE_BYTES;
        if (withinBudget) {
            inlineBytes += inlineLen;
            const label = ref.truncated ? "inlined, truncated" : "inlined";
            lines.push(`- ${ref.name} (${label}, ${formatFileSize(ref.size)})`);
            const lang = codeLanguageFor(ref.name);
            const fence = fenceFor(inline);
            lines.push(lang !== "" ? `${fence}${lang}` : fence);
            lines.push(escapeAttachedFilesTag(inline));
            lines.push(fence);
        } else {
            lines.push(`- ${ref.name} (${formatFileSize(ref.size)})`);
        }
    }

    const prefix = text === "" ? "" : `${escapeAttachedFilesTag(text)}\n\n`;
    return `${prefix}<attached_files>\n${lines.join("\n")}\n</attached_files>`;
}
