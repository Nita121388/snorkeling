// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1215：notfound 文件的文本/非文本分流（纯函数，无 React/DOM 依赖）。
// 图片/视频/音频/PDF/压缩/字体/可执行等二进制后缀在文件缺失时不能落入
// Monaco 编辑器的"新建文本文件"路径（那属于 .md/.txt 等文本后缀的既有
// 行为），必须走 notfound 专用视图；否则用户只能看到一块空白深色编辑器。

// 不可文本编辑的二进制/媒体后缀集合（设计文档 §2.1）：
// 图片 / 视频 / 音频 / 文档 / 压缩 / 字体 / 可执行。
const NonTextNotFoundExtensions = new Set<string>([
    // 图片
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "avif",
    "bmp",
    "ico",
    "tif",
    "tiff",
    "heic",
    "heif",
    "psd",
    // 视频
    "mp4",
    "webm",
    "mov",
    "mkv",
    "avi",
    "m4v",
    // 音频
    "mp3",
    "wav",
    "ogg",
    "flac",
    "m4a",
    "aac",
    // 文档 / 压缩 / 字体 / 可执行 / 数据文件
    "pdf",
    "doc",
    "docx",
    "xls",
    "xlsx",
    "ppt",
    "pptx",
    "odt",
    "ods",
    "odp",
    "sqlite",
    "sqlite3",
    "db",
    "parquet",
    "pkl",
    "pyc",
    "wasm",
    "zip",
    "tar",
    "gz",
    "7z",
    "rar",
    "exe",
    "dll",
    "so",
    "dylib",
    "o",
    "a",
    "dmg",
    "woff",
    "woff2",
    "ttf",
    "otf",
]);

/**
 * 判断 notfound 路径是否为"不可文本编辑"的二进制/媒体文件。
 *
 * - 兼容 Windows `\` 与 POSIX `/` 路径分隔符、中文路径、大小写扩展名。
 * - 仅解析 basename 中最后一个 `.` 之后的扩展名；无后缀（`README`）与
 *   `.gitignore` 这类仅以 `.` 开头的隐藏文件名返回 `false`。
 * - `.md` / `.txt` / `.ts` / `.json` / `.svg` 等文本后缀返回 `false`，
 *   完整保留"缺失文本文件 → codeedit 新建"的既有行为。
 */
export function isNonTextNotFoundPath(filePath: string): boolean {
    if (filePath == null || filePath === "") {
        return false;
    }
    // basename：同时兼容两种分隔符（取最后一段，中文路径天然支持）。
    const lastSep = Math.max(filePath.lastIndexOf("\\"), filePath.lastIndexOf("/"));
    const baseName = lastSep >= 0 ? filePath.slice(lastSep + 1) : filePath;
    if (baseName === "") {
        return false;
    }
    const dotIdx = baseName.lastIndexOf(".");
    // dotIdx === -1：无后缀；dotIdx === 0：`.gitignore` 类仅点开头的隐藏文件名。
    if (dotIdx <= 0) {
        return false;
    }
    const ext = baseName.slice(dotIdx + 1).toLowerCase();
    return NonTextNotFoundExtensions.has(ext);
}
