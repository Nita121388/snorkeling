// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cn } from "@/util/util";
import { normalizeSessionTags } from "./session-tags";

function SessionTagChips({
    tags,
    selectedTags,
    removable = false,
    onRemove,
    onClick,
    countMap,
    className,
    nowrap = false,
}: {
    tags: string[] | null | undefined;
    selectedTags?: string[];
    removable?: boolean;
    onRemove?: (tag: string) => void;
    onClick?: (tag: string) => void;
    countMap?: Map<string, number>;
    className?: string;
    /** nowrap：单行不换行，交给外部滚动容器（筛选条标签带）。默认仍是换行（详情/编辑器）。 */
    nowrap?: boolean;
}) {
    const normalizedTags = normalizeSessionTags(tags);
    if (normalizedTags.length === 0) return null;
    const selected = new Set(normalizeSessionTags(selectedTags));
    return (
        <div
            className={cn(
                "flex min-w-0 items-center gap-1",
                nowrap ? "flex-nowrap" : "flex-wrap",
                className
            )}
        >
            {normalizedTags.map((tag) => {
                const active = selected.has(tag);
                const clickable = onClick != null;
                const count = countMap?.get(tag.toLowerCase()) ?? countMap?.get(tag);
                // 静态 chip（既不可点也不可删）渲染 <span>：<button disabled> 会 ① 在任何 button 祖先下
                // 产生无效 DOM（<button> 嵌 <button>，如 CommonText 属性折叠摘要），② 吞掉父级的
                // 整行 click。可交互 chip 仍走 button（键盘/读屏焦点语义不变）。
                const interactive = clickable || removable;
                const chipProps: Record<string, unknown> = {
                    key: tag,
                    "data-tag-chip": "",
                    className: cn(
                        "inline-flex max-w-full shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] leading-none",
                        active ? "border-transparent bg-accent/10 text-accent" : "border-border bg-surface-soft text-secondary",
                        clickable && "hover:bg-hover hover:text-primary",
                        interactive && "cursor-pointer"
                    ),
                    title: `#${tag}`,
                };
                if (interactive) {
                    return (
                        <button
                            type="button"
                            {...(chipProps as any)}
                            onClick={(event) => {
                                event.stopPropagation();
                                if (removable) {
                                    onRemove?.(tag);
                                } else {
                                    onClick?.(tag);
                                }
                            }}
                        >
                            <span className="truncate">{tag}</span>
                            {count != null ? <span className="text-[10px] opacity-70">{count}</span> : null}
                            {removable ? <i className="fa-sharp fa-solid fa-xmark text-[9px] opacity-60" /> : null}
                        </button>
                    );
                }
                return (
                    <span {...(chipProps as any)}>
                        <span className="truncate">{tag}</span>
                        {count != null ? <span className="text-[10px] opacity-70">{count}</span> : null}
                    </span>
                );
            })}
        </div>
    );
}

export { SessionTagChips };
