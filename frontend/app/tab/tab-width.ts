// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/** 水平 Tab 宽度档位（配置键 tab:width）。 */
export type TabWidthMode = "narrow" | "standard" | "wide";

export const DefaultTabWidthMode: TabWidthMode = "standard";

/** 旧配置 / 非法值一律回退到标准档，行为与引入档位前完全一致。 */
export function normalizeTabWidthMode(value: unknown): TabWidthMode {
    return value === "narrow" || value === "standard" || value === "wide" ? value : DefaultTabWidthMode;
}

/** Tab 名展示上限（JS 截断，CSS 省略号兼底）。tab.tsx / tabbar 宽度计算共用同一份。 */
export const MaxTabNameLength = 14;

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
 * 内容实测宽度的下限：再窄 close 按钮和头像会互相压（hover 才出 close，要留位置）。
 */
export const TabMinContentWidth = 64;

/** Tab 药丸内固定占位：左右 padding 12 + 名字/徽章之间 gap 5 + close 18 + hover 呼吸余量 8。 */
export const TabChromeWidth = 43;

/** 单个头像占位（16px 边框盒 + 2px 间距）。 */
const TabAvatarWidth = 18;
/** 折叠头像的 +N 药丸占位（18px 盒 + 2px 间距）。 */
const TabOverflowWidth = 20;
/** 传统徽标（flag / 未读点）占位（12px 图标 + 3px 间距）。 */
const TabBadgeWidth = 18;

export interface TabFittedWidthInput {
    /** 名字文本实测宽度（canvas measureText，调用方传已截断到 MaxTabNameLength 的文本）。 */
    nameTextWidth: number;
    /** 头像预算内可见的头像个数（纯 rail 模式传 0）。 */
    visibleAvatars: number;
    /** 是否折叠成 +N 药丸。 */
    hasOverflowChip: boolean;
    /** 传统徽标（flag / 未读点）个数。 */
    badgeCount: number;
    mode: TabWidthMode;
    hasAvatarContent: boolean;
}

/**
 * 内容实测宽度（shrink-to-fit）：名字实测宽 + 头像栈 + 徽标 + 固定 chrome，
 * clamp 到 [TabMinContentWidth, 内容档上限]。宽名 Tab 才变宽，短名 Tab 不再白占 100px。
 */
export function resolveTabFittedWidth(input: TabFittedWidthInput): number {
    const max = resolveTabMaxWidthForContent(input.mode, input.hasAvatarContent);
    const avatars = Math.max(0, Math.floor(input.visibleAvatars));
    const badges =
        avatars * TabAvatarWidth +
        (input.hasOverflowChip ? TabOverflowWidth : 0) +
        (input.badgeCount > 0 ? TabBadgeWidth : 0);
    const fitted = Math.ceil(Math.max(0, input.nameTextWidth)) + TabChromeWidth + badges;
    return Math.max(TabMinContentWidth, Math.min(fitted, max));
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
