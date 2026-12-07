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

/**
 * 无头像内容 Tab 的紧凑上限：降一档（narrow→100、standard→100、wide→130）。
 * 档位多出来的空间本来就是给头像预算的（1/2/4），没有头像就没有理由占着。
 */
export function resolveTabCompactWidth(mode: TabWidthMode): number {
    return resolveTabMaxWidth(mode === "wide" ? "standard" : "narrow");
}

/**
 * 内容感知上限：有头像内容（avatars / hybrid 且 Agent 数 > 0）用档位宽，
 * 没有（含纯 rail 模式——轨道是底部覆盖层，不占宽度）降一档。
 */
export function resolveTabMaxWidthForContent(mode: TabWidthMode, hasAvatarContent: boolean): number {
    return hasAvatarContent ? resolveTabMaxWidth(mode) : resolveTabCompactWidth(mode);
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
