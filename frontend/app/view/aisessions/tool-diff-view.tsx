// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 工具调用 Diff 视图（任务包 B4-B；接线在 B4-C 完成）。
//
// parseToolDiff：纯解析函数 —— edit/write 类工具的 JSON 参数或输出中的 unified diff
//   → 行级 DiffLine[]；识别不了时返回 null（调用方回退原 <pre> 展示）。
// ToolDiffView：文件名 + +N/-M 红绿统计 + 行级着色渲染 + 超长折叠/展开。
// 配色只允许语义 token（bg-panel / bg-success/10 / bg-error/10 / text-success /
// text-error / border-border / text-primary / text-secondary），禁止 zinc/gray/white。

import { memo, useState } from "react";
import { i18n } from "@/i18n/config";
import { cn } from "@/util/util";

export type DiffLine = { kind: "context" | "add" | "del" | "hunk"; text: string };

export type ParsedToolDiff = { filePath?: string; lines: DiffLine[]; added: number; removed: number };

// 编辑/写入类工具名（子串匹配，大小写不敏感）。multi_edit 命中 _edit、str_replace 命中
// str_replace、file_change 命中 file_change，无需单独列举。todo_write 显式排除。
const EDIT_TOOL_RE = /(^|[_\-/.:])(edit|write|str[_-]?replace|file[_-]?change|apply[_-]?patch|modify)/i;
const NON_EDIT_TOOL_RE = /todo/i;

export function isEditTool(toolName: string): boolean {
    return !NON_EDIT_TOOL_RE.test(toolName) && EDIT_TOOL_RE.test(toolName);
}

interface ParsedArgs {
    old?: string;
    new?: string;
    content?: string;
    filePath?: string;
}

function parseArgs(argsText?: string): ParsedArgs | null {
    if (!argsText) return null;
    let raw: unknown;
    try {
        raw = JSON.parse(argsText);
    } catch {
        return null;
    }
    if (raw == null || typeof raw !== "object") return null;
    const obj = raw as Record<string, unknown>;
    const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
    return {
        old: str(obj.old_string) ?? str(obj.oldString) ?? str(obj.oldText),
        new: str(obj.new_string) ?? str(obj.newString) ?? str(obj.newText),
        content: str(obj.content),
        filePath: str(obj.file_path) ?? str(obj.path) ?? str(obj.filePath) ?? str(obj.file),
    };
}

// 统一 split 口径：按行拆开；末尾恰好一个空串（源文本以换行结尾）时去掉，避免虚增一行。
function splitLines(s: string): string[] {
    if (s === "") return [];
    const lines = s.split(/\r?\n/);
    if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    return lines;
}

// 简化行级 diff：公共前缀/后缀作 context，中间分别整块 del / add（不引重型 diff 库）。
function diffOldNew(oldText: string, newText: string): DiffLine[] {
    const a = splitLines(oldText);
    const b = splitLines(newText);
    let pre = 0;
    while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
    let suf = 0;
    while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
    const lines: DiffLine[] = [];
    for (let i = 0; i < pre; i++) lines.push({ kind: "context", text: a[i] });
    for (let i = pre; i < a.length - suf; i++) lines.push({ kind: "del", text: a[i] });
    for (let i = pre; i < b.length - suf; i++) lines.push({ kind: "add", text: b[i] });
    for (let i = a.length - suf; i < a.length; i++) lines.push({ kind: "context", text: a[i] });
    return lines;
}

// 「明显是 unified diff」：含 @@ 头且至少一行以 + 或 - 开头（排除纯 ---/+++）。
function looksLikeUnifiedDiff(text: string): boolean {
    if (!/^@@/m.test(text)) return false;
    return /^(\+[^+]|-[^-])/m.test(text);
}

function parseUnifiedDiff(text: string): { lines: DiffLine[]; added: number; removed: number; filePath?: string } {
    const lines: DiffLine[] = [];
    let added = 0;
    let removed = 0;
    let filePath: string | undefined;
    for (const raw of text.split(/\r?\n/)) {
        // git 扩展头（diff --git / index / mode / rename 等）与 --- a/ +++ b/ 不进行集
        if (raw.startsWith("+++ ")) {
            const p = raw.slice(4).trim().replace(/^b\//, "");
            if (p && p !== "/dev/null") filePath = p;
            continue;
        }
        if (
            raw.startsWith("--- ") ||
            raw.startsWith("diff --git") ||
            raw.startsWith("index ") ||
            raw.startsWith("new file mode") ||
            raw.startsWith("deleted file mode") ||
            raw.startsWith("old mode") ||
            raw.startsWith("new mode") ||
            raw.startsWith("similarity index") ||
            raw.startsWith("dissimilarity index") ||
            raw.startsWith("rename ") ||
            raw.startsWith("copy ") ||
            raw.startsWith("Binary files") ||
            raw.startsWith("\\")
        ) {
            continue;
        }
        if (raw.startsWith("@@")) {
            lines.push({ kind: "hunk", text: raw });
        } else if (raw.startsWith("+")) {
            added++;
            lines.push({ kind: "add", text: raw.slice(1) });
        } else if (raw.startsWith("-")) {
            removed++;
            lines.push({ kind: "del", text: raw.slice(1) });
        } else {
            // 上下文行以单个空格开头；夹在中间的杂散行按 context 兜底
            lines.push({ kind: "context", text: raw.startsWith(" ") ? raw.slice(1) : raw });
        }
    }
    return { lines, added, removed, filePath };
}

/**
 * 从工具调用的参数/输出解析 diff。
 *
 * 优先级：outputText 含 unified diff → 解析之（文件名取 args 的 file_path 或 +++ b/）；
 * 否则 edit 类工具的 old/new → 简化行级 diff；write 类工具的 content → 全新增行。
 * 都不命中返回 null。
 */
export function parseToolDiff(toolName: string, argsText?: string, outputText?: string): ParsedToolDiff | null {
    const args = parseArgs(argsText);
    if (outputText && looksLikeUnifiedDiff(outputText)) {
        const unified = parseUnifiedDiff(outputText);
        if (unified.lines.length === 0) return null;
        return {
            filePath: args?.filePath ?? unified.filePath,
            lines: unified.lines,
            added: unified.added,
            removed: unified.removed,
        };
    }
    if (!isEditTool(toolName) || !args) return null;
    if (args.old != null || args.new != null) {
        const lines = diffOldNew(args.old ?? "", args.new ?? "");
        const added = lines.filter((l) => l.kind === "add").length;
        const removed = lines.filter((l) => l.kind === "del").length;
        return { filePath: args.filePath, lines, added, removed };
    }
    if (args.content != null) {
        const lines: DiffLine[] = splitLines(args.content).map((text) => ({ kind: "add", text }));
        return { filePath: args.filePath, lines, added: lines.length, removed: 0 };
    }
    return null;
}

function basename(path: string): string {
    const parts = path.replace(/\\/g, "/").split("/");
    return parts[parts.length - 1] || path;
}

const LINE_CLASS: Record<DiffLine["kind"], string> = {
    context: "text-primary",
    add: "bg-success/10",
    del: "bg-error/10",
    hunk: "text-secondary",
};

const LINE_MARKER: Record<DiffLine["kind"], { mark: string; cls: string }> = {
    context: { mark: " ", cls: "text-secondary" },
    add: { mark: "+", cls: "text-success" },
    del: { mark: "-", cls: "text-error" },
    hunk: { mark: "@", cls: "text-secondary" },
};

export interface ToolDiffViewProps {
    diff: ParsedToolDiff;
    /** 折叠态最多渲染的行数；超出时提供「展开全部 / 收起」 */
    maxInitialLines?: number;
}

export const ToolDiffView = memo(function ToolDiffView({ diff, maxInitialLines = 40 }: ToolDiffViewProps) {
    const [expanded, setExpanded] = useState(false);
    const total = diff.lines.length;
    const truncated = !expanded && total > maxInitialLines;
    const visible = truncated ? diff.lines.slice(0, maxInitialLines) : diff.lines;
    const fileName = diff.filePath ? basename(diff.filePath) : null;

    return (
        <div className="overflow-hidden rounded-lg border border-border bg-panel" data-file-path={diff.filePath}>
            <div className="flex items-center gap-2 border-b border-border px-2 py-1">
                {fileName != null && (
                    <i className="fa-sharp fa-solid fa-file-pen shrink-0 text-[10px] text-secondary" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1 truncate font-mono text-primary" title={diff.filePath}>
                    {fileName}
                </span>
                <span className="shrink-0 font-mono">
                    {diff.added > 0 && <span className="text-success">+{diff.added}</span>}
                    {diff.removed > 0 && <span className="ml-1 text-error">-{diff.removed}</span>}
                </span>
            </div>
            <div className="overflow-x-auto py-0.5 font-mono leading-5">
                {visible.map((line, i) => (
                    <div key={i} className={cn("flex whitespace-pre-wrap break-all", LINE_CLASS[line.kind])}>
                        <span className={cn("w-4 shrink-0 select-none text-center", LINE_MARKER[line.kind].cls)}>
                            {LINE_MARKER[line.kind].mark}
                        </span>
                        <span className="min-w-0 flex-1 pr-2">{line.text}</span>
                    </div>
                ))}
            </div>
            {total > maxInitialLines && (
                <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    className="w-full border-t border-border px-2 py-1 text-center text-secondary"
                >
                    {expanded
                        ? i18n.t("element:markdown.collapse")
                        : i18n.t("element:markdown.expandAll", { count: total })}
                </button>
            )}
        </div>
    );
});
