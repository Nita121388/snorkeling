// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/** 水平 Tab 宽度档位（配置键 tab:width）。 */
export type TabWidthMode = "narrow" | "standard" | "wide";

export const DefaultTabWidthMode: TabWidthMode = "standard";

/** 旧配置 / 非法值一律回退到标准档，行为与引入档位前完全一致。 */
export function normalizeTabWidthMode(value: unknown): TabWidthMode {
    return value === "narrow" || value === "standard" || value === "wide" ? value : DefaultTabWidthMode;
}

/** 每档位对应的 Tab 宽度上限（px）。窄档位上下限都是 100，即固定窄。 */
export function resolveTabMaxWidth(mode: TabWidthMode): number {
    switch (mode) {
        case "narrow":
            return 100;
        case "wide":
            return 180;
        default:
            return 130;
    }
}

/** 档位下的头像预算：Tab 越宽能显示越多头像，其余收进 +N。 */
export function avatarBudgetForWidth(mode: TabWidthMode): number {
    switch (mode) {
        case "narrow":
            return 1;
        case "wide":
            return 4;
        default:
            return 2;
    }
}
