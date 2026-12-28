// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// AISessions 聊天输入 `@` 文件提及（Batch 2 纯逻辑底座）。
//
// 游标判定思路参考 `frontend/app/aipanel/hero-mention.ts`：
// 仅行首或空白字符后的 `@` 触发，避免 `foo@bar.com` 邮箱误弹菜单。

export type ActiveMention = {
    start: number;
    end: number;
    query: string;
};

/**
 * 找到以 cursor 结尾的活动 `@query` token。
 * 仅在行首或空白字符后的 `@` 触发（邮箱 `foo@bar.com` 永不触发）；
 * 刚打 `@` 时返回空 query；光标前是空白（token 已断开）时返回 null。
 */
export function parseMentionQuery(text: string, cursor: number): ActiveMention | null {
    const safeCursor = Math.max(0, Math.min(text.length, cursor));
    const before = text.slice(0, safeCursor);
    const match = before.match(/(^|\s)@([^\s@]*)$/);
    if (!match) {
        return null;
    }
    const leadLen = match[1].length;
    const start = before.length - match[0].length + leadLen;
    return {
        start,
        end: safeCursor,
        query: match[2],
    };
}

/**
 * 把 `@query` 替换为 `@<normalizedRelPath>`（反斜杠转正斜杠）。
 * 末尾补一个空格，除非替换点后已是空白符；返回准确的 nextCursor。
 */
export function applyMentionReplacement(
    text: string,
    mention: ActiveMention,
    relPath: string
): { nextText: string; nextCursor: number } {
    const normalized = relPath.replace(/\\/g, "/");
    const nextChar = text.slice(mention.end, mention.end + 1);
    const needsSpace = nextChar === "" || !/\s/.test(nextChar);
    const inserted = `@${normalized}${needsSpace ? " " : ""}`;
    const nextText = text.slice(0, mention.start) + inserted + text.slice(mention.end);
    return {
        nextText,
        nextCursor: mention.start + inserted.length,
    };
}

/**
 * 对候选文件按 query 排序：文件名完全匹配 > 前缀匹配 > 包含匹配 > 路径包含。
 * 全部不命中的项被过滤掉；命中项之间保持稳定顺序。
 */
export function rankMentionMatches<T extends { path: string; relpath?: string }>(matches: T[], query: string): T[] {
    const q = query.trim().toLowerCase();
    if (q === "") {
        return matches.slice();
    }
    const scored: Array<{ item: T; score: number }> = [];
    for (const item of matches) {
        const rel = (item.relpath ?? item.path).replace(/\\/g, "/").toLowerCase();
        const name = rel.slice(rel.lastIndexOf("/") + 1);
        let score: number | null = null;
        if (name === q) {
            score = 0;
        } else if (name.startsWith(q)) {
            score = 1;
        } else if (name.includes(q)) {
            score = 2;
        } else if (rel.includes(q)) {
            score = 3;
        }
        if (score != null) {
            scored.push({ item, score });
        }
    }
    scored.sort((a, b) => a.score - b.score);
    return scored.map((entry) => entry.item);
}
