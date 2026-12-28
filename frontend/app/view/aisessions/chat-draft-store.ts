// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// AISessions 聊天草稿与历史回溯（Batch 2 纯逻辑底座）。
//
// 草稿 / 提示词历史走注入的 StorageLike（localStorage 的最小接口面），
// 不依赖 React / jotai，无浏览器环境下可用 mock 单测。

export const MAX_PROMPT_HISTORY = 50;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type HistoryRecallState = {
    /** 当前浏览的历史下标；-1 表示不在历史浏览态。 */
    index: number;
    /** 进入历史浏览前暂存的输入草稿。 */
    stashedDraft: string;
};

/**
 * 草稿存储键：已有会话按 sessionId；新会话（sessionId 为空）按来源区分 `new.<source>`。
 */
export function draftStorageKey(source: string, sessionId: string): string {
    if (sessionId != null && sessionId !== "") {
        return `aisessions.draft.${sessionId}`;
    }
    return `aisessions.draft.new.${source}`;
}

/**
 * 提示词历史存储键：已有会话按 sessionId；新会话共用 `global`。
 */
export function historyStorageKey(sessionId: string): string {
    if (sessionId != null && sessionId !== "") {
        return `aisessions.history.${sessionId}`;
    }
    return "aisessions.history.global";
}

/**
 * 读取草稿；任何异常（配额 / 隐私模式 / 值损坏）都返回空串。
 */
export function loadDraft(storage: StorageLike, source: string, sessionId: string): string {
    try {
        const raw = storage.getItem(draftStorageKey(source, sessionId));
        return typeof raw === "string" ? raw : "";
    } catch {
        return "";
    }
}

/**
 * 保存草稿；空白/空串时移除键。任何存储异常静默降级。
 */
export function saveDraft(storage: StorageLike, source: string, sessionId: string, text: string): void {
    try {
        if (text == null || text.trim() === "") {
            storage.removeItem(draftStorageKey(source, sessionId));
            return;
        }
        storage.setItem(draftStorageKey(source, sessionId), text);
    } catch {
        // localStorage 写入失败（配额 / 隐私模式）静默降级，不阻断输入。
    }
}

/**
 * 清除草稿。
 */
export function clearDraft(storage: StorageLike, source: string, sessionId: string): void {
    try {
        storage.removeItem(draftStorageKey(source, sessionId));
    } catch {
        // 忽略存储异常。
    }
}

/**
 * 读取提示词历史（JSON 字符串数组）；损坏数据返回空数组。
 */
export function loadPromptHistory(storage: StorageLike, sessionId: string): string[] {
    try {
        const raw = storage.getItem(historyStorageKey(sessionId));
        if (raw == null) {
            return [];
        }
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
            return [];
        }
        return parsed.filter((item): item is string => typeof item === "string" && item !== "");
    } catch {
        return [];
    }
}

/**
 * 追加一条提示词历史：trim 后空串忽略；重复项移动到最新端；最多保留
 * MAX_PROMPT_HISTORY 条（超出丢最旧）。返回保存后的新列表。
 */
export function pushPromptHistory(storage: StorageLike, sessionId: string, text: string): string[] {
    const trimmed = (text ?? "").trim();
    const history = loadPromptHistory(storage, sessionId);
    if (trimmed === "") {
        return history;
    }
    const next = history.filter((item) => item !== trimmed);
    next.push(trimmed);
    while (next.length > MAX_PROMPT_HISTORY) {
        next.shift();
    }
    try {
        storage.setItem(historyStorageKey(sessionId), JSON.stringify(next));
    } catch {
        // localStorage 写入失败静默降级，返回值仍反映内存态。
    }
    return next;
}

/**
 * 新会话晋升：清掉 `new.<source>` 草稿；仅当新会话本身没有草稿且
 * `new.<source>` 非空时把草稿迁移过去（绝不覆盖已有草稿）。
 */
export function migrateDraftOnPromote(storage: StorageLike, source: string, newSessionId: string): void {
    try {
        const sourceKey = draftStorageKey(source, "");
        const targetKey = draftStorageKey(source, newSessionId);
        const sourceDraft = storage.getItem(sourceKey);
        const existingTarget = storage.getItem(targetKey);
        storage.removeItem(sourceKey);
        const targetIsEmpty = existingTarget == null || existingTarget === "";
        if (sourceDraft != null && sourceDraft.trim() !== "" && targetIsEmpty) {
            storage.setItem(targetKey, sourceDraft);
        }
    } catch {
        // 迁移失败静默降级：草稿只是便利功能，不阻断会话创建。
    }
}

/**
 * 光标是否位于文本第一行（光标前没有换行符）。
 */
export function isCursorOnFirstLine(text: string, selectionStart: number): boolean {
    const safe = Math.max(0, Math.min(text.length, selectionStart));
    return !text.slice(0, safe).includes("\n");
}

/**
 * 历史回溯（上方向）：不在浏览态时进入并暂存 currentInput，展示最新一条；
 * 已在浏览态时向更早一条回溯；已到最旧一条时返回 null。
 */
export function recallHistoryPrev(
    history: string[],
    state: HistoryRecallState,
    currentInput: string
): { state: HistoryRecallState; text: string } | null {
    if (history.length === 0) {
        return null;
    }
    if (state.index < 0) {
        const index = history.length - 1;
        return {
            state: { index, stashedDraft: currentInput },
            text: history[index],
        };
    }
    if (state.index === 0) {
        return null;
    }
    const index = state.index - 1;
    return {
        state: { index, stashedDraft: state.stashedDraft },
        text: history[index],
    };
}

/**
 * 历史回溯（下方向）：向更新一条前进；越过最新一条时还原暂存草稿并重置
 * `index: -1`；不在浏览态时返回 null。
 */
export function recallHistoryNext(
    history: string[],
    state: HistoryRecallState
): { state: HistoryRecallState; text: string } | null {
    if (state.index < 0) {
        return null;
    }
    if (state.index >= history.length - 1) {
        return {
            state: { index: -1, stashedDraft: "" },
            text: state.stashedDraft,
        };
    }
    const index = state.index + 1;
    return {
        state: { index, stashedDraft: state.stashedDraft },
        text: history[index],
    };
}
