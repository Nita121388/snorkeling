// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 时间戳归一化与格式化（11-26 从 aisessions/utils 抽出）。
//
// 抽出原因：消息轨预览气泡（view/session-outline-rail，终端块与 GUI 共用）也要
// 展示消息时间，直接 import aisessions/utils 会把 hero-launch / agent-logo /
// session-tree 等一整棵 session 视图依赖拖进终端块的模块图（实测 jsdom 单测
// 内存直接翻倍）。消费方统一从这里拿。

import { i18n } from "@/i18n/config";

/** 秒/毫秒时间戳 → 毫秒；空值与 NaN 归 0。 */
export function normalizeTimestamp(timestamp: number): number {
    if (!timestamp) return 0;
    const normalized = timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp;
    return Number.isFinite(normalized) ? normalized : 0;
}

function pad2(value: number): string {
    return value < 10 ? `0${value}` : String(value);
}

/** 本地时区 `YYYY-MM-DD HH:mm:ss`；空值 / 非法值返回 i18n 文案。 */
export function formatDateTimeToSecond(timestamp: number): string {
    if (!timestamp) return i18n.t("aisessions:relative.never");
    const normalized = normalizeTimestamp(timestamp);
    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) return i18n.t("aisessions:relative.invalidTime");
    const year = date.getFullYear();
    const month = pad2(date.getMonth() + 1);
    const day = pad2(date.getDate());
    const hour = pad2(date.getHours());
    const minute = pad2(date.getMinutes());
    const second = pad2(date.getSeconds());
    return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}
