// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * 冷切轻壳骨架布局推导（cold-tab-switch-perf）：
 *
 * 阶段 1 批量预热已把 layout 对象拉进本地 WOS 缓存，骨架据此还原目标 Tab 的
 * 主轴方向（横向/纵向分栏）与各栏大致比例（最多 3 栏），在切到真实 TileLayout 时
 * 做到布局无跳动；layout 缺失时安全回退为按 blockids 数量的均分横栏。
 */

export interface SkeletonPaneSpec {
    flexGrow: number;
}

export interface SkeletonLayoutSpec {
    direction: "row" | "column";
    panes: SkeletonPaneSpec[];
}

interface LayoutNodeLike {
    flexDirection?: string;
    flexdirection?: string;
    size?: number;
    children?: LayoutNodeLike[];
}

interface LayoutStateLike {
    magnifiednodeid?: string;
    rootnode?: LayoutNodeLike | null;
}

const MaxSkeletonPanes = 3;
const DefaultPaneSize = 10;

export function inferSkeletonLayout(
    layoutData: LayoutStateLike | null | undefined,
    blockCount: number | null | undefined
): SkeletonLayoutSpec {
    if (typeof layoutData?.magnifiednodeid === "string" && layoutData.magnifiednodeid !== "") {
        return { direction: "row", panes: [{ flexGrow: 1 }] };
    }
    const root = layoutData?.rootnode;
    if (root != null && Array.isArray(root.children) && root.children.length > 0) {
        const rawDir = root.flexDirection ?? root.flexdirection;
        const direction: "row" | "column" = rawDir === "column" ? "column" : "row";
        const panes = root.children.slice(0, MaxSkeletonPanes).map((child) => {
            const size = typeof child?.size === "number" && Number.isFinite(child.size) && child.size > 0
                ? child.size
                : DefaultPaneSize;
            return { flexGrow: size };
        });
        return { direction, panes };
    }
    const count = Math.min(MaxSkeletonPanes, Math.max(1, typeof blockCount === "number" ? blockCount : 1));
    return {
        direction: "row",
        panes: Array.from({ length: count }, () => ({ flexGrow: 1 })),
    };
}
