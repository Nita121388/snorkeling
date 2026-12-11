// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * 轮内运行时长段条（F-1210 P0）：一轮消息的 think/tool/reply/idle 堆叠条。
 *
 * 挂载在 user 消息行内（MessageCard children，段条在前、子代理卡在后），
 * 不新增虚拟行类型；段宽按本轮内时长比例归一化，min-width 2px 保证极短段可见。
 * 段条本身不显示文字（窄面板会挤爆），时长只在 title 与详情头三元组出现。
 */

import { i18n } from "@/i18n/config";
import { cn } from "@/util/util";
import { useMemo } from "react";

import "./turn-duration-row.scss";

import { formatDuration } from "./fold-duration";
import { type TurnSegment, type TurnSegmentKind } from "./turn-segments";

const MinSegmentFraction = 0.015; // 极短段的保底可见宽度（1.5%）

function segmentLabelKey(kind: TurnSegmentKind): string {
    switch (kind) {
        case "think":
            return "aisessions:turnDuration.think";
        case "tool":
            return "aisessions:turnDuration.tool";
        case "reply":
            return "aisessions:turnDuration.reply";
        case "idle":
            return "aisessions:turnDuration.idle";
        case "merged":
            return "aisessions:turnDuration.merged";
    }
}

// 类名必须与 turn-duration-row.scss 的选择器逐字一致（.turn-duration-row__segment--*）。
function segmentClassName(kind: TurnSegmentKind): string {
    return `turn-duration-row__segment--${kind}`;
}

export interface TurnDurationRowProps {
    segments: TurnSegment[];
    className?: string;
}

export function TurnDurationRow({ segments, className }: TurnDurationRowProps) {
    const t = i18n.t.bind(i18n);
    const normalized = useMemo(() => {
        const usable = segments.filter((segment) => segment.toMs > segment.fromMs);
        if (usable.length === 0) return [];
        const totalMs = usable.reduce((acc, segment) => acc + (segment.toMs - segment.fromMs), 0);
        if (!(totalMs > 0)) return [];
        return usable.map((segment) => ({
            segment,
            // 本轮内归一化 + 保底可见宽度；溢出由容器 flex 收缩兜底（min-width 2px）。
            fraction: Math.min(1, Math.max(MinSegmentFraction, (segment.toMs - segment.fromMs) / totalMs)),
        }));
    }, [segments]);

    if (normalized.length === 0) return null;

    // title：按类聚合时长，一行浮层读完一轮（i18n 模板）。
    const aggregate = new Map<TurnSegmentKind, number>();
    for (const { segment } of normalized) {
        aggregate.set(segment.kind, (aggregate.get(segment.kind) ?? 0) + (segment.toMs - segment.fromMs));
    }
    const label = (kind: TurnSegmentKind) => {
        const prefix = kind === "think" ? t("aisessions:turnDuration.estimated") : "";
        return `${prefix}${t(segmentLabelKey(kind))} ${formatDuration(aggregate.get(kind) ?? 0)}`;
    };
    // F-1211：hover 信息下沉到每一段——否则用户只能看到整条一个聚合 title，
    // 而 7px 高的条本身读不出「哪段是思考、哪段是工具」。
    const segmentTitle = (segment: TurnSegment) => {
        const prefix = segment.kind === "think" ? t("aisessions:turnDuration.estimated") : "";
        return `${prefix}${t(segmentLabelKey(segment.kind))} ${formatDuration(segment.toMs - segment.fromMs)}`;
    };
    const titleParts = ([...aggregate.keys()] as TurnSegmentKind[]).map(label);
    const title = titleParts.join(" · ");

    return (
        <div
            className={cn("turn-duration-row", className)}
            role="img"
            aria-label={title}
            title={title}
            data-testid="turn-duration-row"
        >
            {normalized.map(({ segment, fraction }) => (
                <div
                    key={`${segment.seqStart}-${segment.seqEnd}-${segment.kind}`}
                    className={cn("turn-duration-row__segment", segmentClassName(segment.kind))}
                    style={{ width: `${fraction * 100}%` }}
                    title={segmentTitle(segment)}
                    aria-hidden="true"
                />
            ))}
        </div>
    );
}
