// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 本轮改动文件汇总条（任务包 B4-B；接线在 B4-C 完成）。
//
// extractChangedFiles：纯提取函数 —— 从工具调用列表里聚焦改动类（edit/write/
//   str_replace 等，排除纯 read）工具，提取文件路径、按反斜杠规范化去重并累加
//   +N/-M（added/removed 复用 parseToolDiff 计算）。
// ChangedFilesStrip：紧凑横向 flex-wrap 芯片条；点击芯片回调 onOpenFile(path)。
// 配色只用语义 token，禁止 zinc/gray/white。

import { memo } from "react";
import { cn } from "@/util/util";
import { isEditTool, parseToolDiff } from "./tool-diff-view";

export type ChangedFileEntry = {
    path: string;
    name: string;
    added: number;
    removed: number;
    op: "read" | "edit" | "write" | "other";
};

function basename(path: string): string {
    const parts = path.replace(/\\/g, "/").split("/");
    return parts[parts.length - 1] || path;
}

function opOf(toolName: string): ChangedFileEntry["op"] {
    const lower = toolName.toLowerCase();
    if (lower.includes("write") && !lower.includes("edit")) return "write";
    return "edit";
}

function extractPathFromArgs(argsText?: string): string | undefined {
    if (!argsText) return undefined;
    let raw: unknown;
    try {
        raw = JSON.parse(argsText);
    } catch {
        return undefined;
    }
    if (raw == null || typeof raw !== "object") return undefined;
    const obj = raw as Record<string, unknown>;
    for (const key of ["file_path", "path", "filePath", "file"]) {
        const v = obj[key];
        if (typeof v === "string" && v.length > 0) return v;
    }
    return undefined;
}

/**
 * 从工具调用列表提取本轮改动的文件清单。
 *
 * 只看改动类工具名（isEditTool：edit/write/str_replace/…，排除纯 read 与 todo_write），
 * 路径取 args JSON 里的 file_path/path/filePath/file；added/removed 复用 parseToolDiff。
 * 同一文件（反斜杠规范化后）多次改动 → 计数累加，op 保留首个。
 */
export function extractChangedFiles(
    items: Array<{ name: string; args?: string; output?: string }>
): ChangedFileEntry[] {
    const byKey = new Map<string, ChangedFileEntry>();
    for (const item of items) {
        if (!item?.name || !isEditTool(item.name)) continue;
        const path = extractPathFromArgs(item.args);
        if (!path) continue;
        const parsed = parseToolDiff(item.name, item.args, item.output);
        const key = path.replace(/\\/g, "/");
        const existing = byKey.get(key);
        if (existing) {
            existing.added += parsed?.added ?? 0;
            existing.removed += parsed?.removed ?? 0;
        } else {
            byKey.set(key, {
                path,
                name: basename(path),
                added: parsed?.added ?? 0,
                removed: parsed?.removed ?? 0,
                op: opOf(item.name),
            });
        }
    }
    return Array.from(byKey.values());
}

const OP_ICON: Record<ChangedFileEntry["op"], string> = {
    edit: "fa-file-pen",
    write: "fa-file-plus",
    read: "fa-file",
    other: "fa-file-lines",
};

export interface ChangedFilesStripProps {
    files: ChangedFileEntry[];
    onOpenFile?: (path: string) => void;
}

export const ChangedFilesStrip = memo(function ChangedFilesStrip({ files, onOpenFile }: ChangedFilesStripProps) {
    if (files.length === 0) return null;
    return (
        <div className="flex flex-wrap items-center gap-1" data-testid="changed-files-strip">
            {files.map((file) => (
                <button
                    key={file.path}
                    type="button"
                    title={file.path}
                    onClick={() => onOpenFile?.(file.path)}
                    className={cn(
                        "flex max-w-[220px] items-center gap-1 rounded border border-border bg-panel px-1.5 py-0.5 font-mono text-[11px]",
                        onOpenFile != null && "cursor-pointer"
                    )}
                >
                    <i
                        className={cn("fa-sharp fa-solid shrink-0 text-[10px] text-secondary", OP_ICON[file.op])}
                        aria-hidden="true"
                    />
                    <span className="truncate text-primary">{file.name}</span>
                    {(file.added > 0 || file.removed > 0) && (
                        <span className="shrink-0">
                            {file.added > 0 && <span className="text-success">+{file.added}</span>}
                            {file.removed > 0 && <span className="ml-0.5 text-error">-{file.removed}</span>}
                        </span>
                    )}
                </button>
            ))}
        </div>
    );
});
