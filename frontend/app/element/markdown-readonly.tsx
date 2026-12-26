// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Lightweight read-only Markdown renderer (Pack MD-1): react-markdown + remark-gfm.
//
// Hard constraint: must NOT pull in the heavy editor stack (code editor, block
// editor, inline-edit renderer, the full markdown renderer). Used by Hero Charter,
// Hero Bot chat bubbles, CommonText hub approval details and the CommonText compose
// modal preview toggle.

import { cn } from "@/util/util";
import { memo, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export interface MarkdownReadonlyProps {
    text: string;
    className?: string;
    compact?: boolean;
    stripFrontmatter?: boolean;
    testId?: string;
}

// Leading YAML frontmatter: `---\n...\n---` followed by EOL/EOF. Only stripped when
// the opening fence is at position 0 AND a closing `---` fence exists.
const FrontmatterRe = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

function stripLeadingFrontmatter(text: string): string {
    if (!text.startsWith("---")) {
        return text;
    }
    const match = text.match(FrontmatterRe);
    return match ? text.slice(match[0].length) : text;
}

export const MarkdownReadonly = memo(function MarkdownReadonly({
    text,
    className,
    compact = false,
    stripFrontmatter = false,
    testId,
}: MarkdownReadonlyProps) {
    // Stable plugin array: react-markdown re-parses whenever remarkPlugins identity changes.
    const remarkPlugins = useMemo(() => [remarkGfm], []);
    const displayText = useMemo(
        () => (stripFrontmatter ? stripLeadingFrontmatter(text ?? "") : (text ?? "")),
        [text, stripFrontmatter]
    );

    return (
        <div
            data-testid={testId}
            className={cn(
                "markdown-readonly min-w-0 break-words",
                compact && "markdown-readonly-compact text-[12px] leading-relaxed",
                className
            )}
        >
            <ReactMarkdown
                remarkPlugins={remarkPlugins}
                components={{
                    a: ({ node: _node, ...props }) => (
                        <a {...props} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline" />
                    ),
                    table: ({ node: _node, ...props }) => (
                        <div className="w-full overflow-x-auto">
                            <table {...props} />
                        </div>
                    ),
                    pre: ({ node: _node, ...props }) => (
                        <pre
                            {...props}
                            className={cn("overflow-x-auto rounded bg-surface-soft p-2 font-mono", compact && "text-[11px]")}
                        />
                    ),
                }}
            >
                {displayText}
            </ReactMarkdown>
        </div>
    );
});

export default MarkdownReadonly;
