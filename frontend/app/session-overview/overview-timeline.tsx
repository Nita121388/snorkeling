// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Overview 时间线视图（Gantt · G1 会话寿命条）。
//
// 每行 = 一个 agent 会话；条 = createdAt → (live ? now : updatedAt)；
// 段 = 真实状态区间（N-1211 环形历史），working 段再按 phase 细分（P8：
// 思考紫 / 命令青 / 待批准黄，工具与空 phase 保持现行蓝）；历史段斜纹表示「状态未知」。
// 位置/刻度全部来自 `overview-timeline-model.ts`（纯函数），这里只管渲染。

import { peekAgentStatusHistory } from "@/app/agent-status/agent-status-history-cache";
import { i18n } from "@/i18n/config";
import { cn } from "@/util/util";
import {
    buildTimelineBar,
    buildTimelineTicks,
    splitTimelineRows,
    timelineRangeToMs,
    type OverviewTimelineRange,
    type OverviewTimelineRow,
} from "./overview-timeline-model";
import "./session-overview.scss";

export type OverviewTimelineProps = {
    rows: readonly OverviewTimelineRow[];
    range: OverviewTimelineRange;
    now: number;
    onOpenSession: (row: OverviewTimelineRow) => void;
};

/**
 * 状态(+phase) → 段配色类名（P8 N52-1218）。
 *
 * working 按 phase 细分：thinking 紫 / shell-command 青 / approval 黄；
 * tool 与空 / none / unknown phase 回退现行蓝 is-working（旧数据视觉不变）。
 * 非 working 状态完全不看 phase。未知状态不给颜色（只画斜纹历史段）。
 */
function segmentClass(state: string | null, phase?: string | null): string {
    if (state === "working") {
        switch (phase) {
            case "thinking":
                return "is-working-thinking";
            case "shell-command":
                return "is-working-shell-command";
            case "approval":
                return "is-working-approval";
            default:
                // tool / none / unknown / 空 phase：现行蓝（phase 未落库的旧数据视觉不变）。
                return "is-working";
        }
    }
    switch (state) {
        case "blocked":
        case "done":
        case "idle":
        case "stale":
            return `is-${state}`;
        default:
            return "";
    }
}

function pad2(value: number): string {
    return value < 10 ? `0${value}` : `${value}`;
}

/** `HH:MM`（完成点 tooltip 用）。0 返回空串，调用方据此跳过。 */
function formatClock(atMs: number): string {
    if (!atMs || atMs <= 0) return "";
    const date = new Date(atMs);
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatLastActivity(lastActivityAt: number, nowMs: number): string {
    if (!lastActivityAt || lastActivityAt <= 0) return "";
    const minutes = Math.floor(Math.max(0, nowMs - lastActivityAt) / 60_000);
    if (minutes < 1) return i18n.t("session-overview:timeline.lastActivityNow");
    if (minutes < 60) return i18n.t("session-overview:timeline.lastActivityMinutes", { minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return i18n.t("session-overview:timeline.lastActivityHours", { hours });
    return i18n.t("session-overview:timeline.lastActivityDays", { days: Math.floor(hours / 24) });
}

export function OverviewTimeline({ rows, range, now, onOpenSession }: OverviewTimelineProps) {
    const windowMs = timelineRangeToMs(range);
    const ticks = buildTimelineTicks(range, now);
    // 行数上限：超出的都是"更早"的会话，用一行汇总而不是继续堆 DOM。
    const { visible, hiddenCount } = splitTimelineRows(rows);
    if (rows.length === 0) {
        return (
            <div className="session-overview-empty">
                {i18n.t("session-overview:timeline.empty", {
                    range: range >= 24 ? `${Math.round(range / 24)}d` : `${range}h`,
                })}
            </div>
        );
    }
    return (
        <div
            className="session-overview-timeline"
            role="group"
            aria-label={i18n.t("session-overview:timeline.groupLabel")}
        >
            <div className="session-overview-timeline-axis">
                <span className="session-overview-timeline-axis-label">
                    {i18n.t("session-overview:timeline.axisAgent")}
                </span>
                <div className="session-overview-timeline-ticks">
                    {ticks.map((tick, index) => (
                        <span
                            key={`${tick.label}-${index}`}
                            className="session-overview-timeline-tick"
                            style={{ left: `${tick.leftPct}%` }}
                        >
                            {tick.label}
                        </span>
                    ))}
                </div>
            </div>
            <div className="session-overview-timeline-rows">
                {visible.map((row) => {
                    const bar = buildTimelineBar(row, {
                        nowMs: now,
                        windowMs,
                        // N-1211：有状态历史就用真实分段（没有则模型层退回 G2.1 两段）。
                        history: peekAgentStatusHistory(row.blockId) ?? undefined,
                    });
                    const age = formatLastActivity(row.lastActivityAt, now);
                    const meta = [
                        row.providerLabel,
                        row.projectName,
                        i18n.t("session-overview:timeline.msgs", { count: row.messageCount }),
                    ]
                        .filter((part) => part !== "" && part !== "0 msgs")
                        .join(" · ");
                    const title = [
                        row.title,
                        meta,
                        bar == null
                            ? i18n.t("session-overview:timeline.outsideWindow")
                            : i18n.t("session-overview:timeline.windowShare", {
                                  percent: Math.round(bar.widthPct),
                              }),
                        bar != null && bar.segments.length > 1
                            ? i18n.t("session-overview:timeline.segments", { count: bar.segments.length })
                            : "",
                        bar?.completedPct != null
                            ? i18n.t("session-overview:timeline.completedAt", { time: formatClock(row.completedAt) })
                            : "",
                        row.startUnknown ? i18n.t("session-overview:timeline.startUnknown") : "",
                        row.live ? i18n.t("session-overview:timeline.live") : "",
                    ]
                        .filter((part) => part !== "")
                        .join("\n");
                    return (
                        <div
                            key={row.blockId}
                            className="session-overview-timeline-row"
                            data-block-id={row.blockId}
                            data-agent-like="true"
                            role="button"
                            tabIndex={0}
                            title={title}
                            onClick={() => onOpenSession(row)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    onOpenSession(row);
                                }
                            }}
                            aria-label={i18n.t("session-overview:timeline.openSession", { title: row.title })}
                        >
                            <div className="session-overview-timeline-row-id">
                                <span className="session-overview-timeline-avatar" aria-hidden="true">
                                    {row.avatar.kind === "emoji" ? (
                                        <span className="agent-emoji-icon">{row.avatar.emoji}</span>
                                    ) : row.avatar.kind === "logo" ? (
                                        <span style={row.avatar.color ? { color: row.avatar.color } : undefined}>
                                            {row.avatar.icon}
                                        </span>
                                    ) : (
                                        <i className={row.avatar.iconClass} />
                                    )}
                                </span>
                                <span className="session-overview-timeline-row-text">
                                    <span className="session-overview-timeline-row-title">{row.title}</span>
                                    <span className="session-overview-timeline-row-meta">
                                        {meta}
                                        {age ? ` · ${age}` : ""}
                                    </span>
                                </span>
                            </div>
                            <div className="session-overview-timeline-track">
                                {bar == null ? null : (
                                    <div
                                        className="session-overview-timeline-bar"
                                        data-state={row.state ?? "unknown"}
                                        data-start-unknown={row.startUnknown ? "true" : "false"}
                                        data-segments={bar.segments.length}
                                        data-completed={bar.completedPct == null ? "none" : "true"}
                                        // 极短会话（无时间戳/刚开始）也要看得见：CSS 侧兜一个 8px 最小宽度，
                                        // left 用 min() 夹住，避免最小宽度的条越过 now 线。
                                        style={{
                                            left: `min(${bar.leftPct}%, calc(100% - 8px))`,
                                            width: `max(${bar.widthPct}%, 8px)`,
                                        }}
                                    >
                                        {bar.segments.map((segment, index) => (
                                            <span
                                                key={`${segment.state}-${index}`}
                                                className={cn(
                                                    "session-overview-timeline-bar-seg",
                                                    segmentClass(segment.state, segment.phase)
                                                )}
                                                style={{ width: `${segment.widthPct}%` }}
                                                aria-hidden="true"
                                            />
                                        ))}
                                        {/* 完成点竖刻度：completedAt 在窗口内的精确位置。 */}
                                        {bar.completedPct == null ? null : (
                                            <span
                                                className="session-overview-timeline-bar-completed"
                                                style={{ left: `${bar.completedPct}%` }}
                                                title={i18n.t("session-overview:timeline.completedMarker")}
                                                aria-hidden="true"
                                            />
                                        )}
                                    </div>
                                )}
                                <span className="session-overview-timeline-now" aria-hidden="true" />
                            </div>
                        </div>
                    );
                })}
            </div>
            {hiddenCount > 0 ? (
                <div className="session-overview-timeline-more" data-hidden-count={hiddenCount}>
                    {i18n.t("session-overview:timeline.moreHidden", { count: hiddenCount })}
                </div>
            ) : null}
            <div className="session-overview-timeline-legend">
                <span>
                    <i className="session-overview-timeline-legend-swatch is-working" />
                    {i18n.t("session-overview:timeline.legendWorking")}
                </span>
                {/* P8：working 细分相位（与上面「运行」并列，图例色样与条上段色一套 token）。 */}
                <span>
                    <i className="session-overview-timeline-legend-swatch is-working-thinking" />
                    {i18n.t("session-overview:timeline.legendThinking")}
                </span>
                <span>
                    <i className="session-overview-timeline-legend-swatch is-working-tool" />
                    {i18n.t("session-overview:timeline.legendTool")}
                </span>
                <span>
                    <i className="session-overview-timeline-legend-swatch is-working-shell-command" />
                    {i18n.t("session-overview:timeline.legendShellCommand")}
                </span>
                <span>
                    <i className="session-overview-timeline-legend-swatch is-working-approval" />
                    {i18n.t("session-overview:timeline.legendApproval")}
                </span>
                <span>
                    <i className="session-overview-timeline-legend-swatch is-idle" />
                    {i18n.t("session-overview:timeline.legendIdle")}
                </span>
                <span>
                    <i className="session-overview-timeline-legend-swatch is-completed" />
                    {i18n.t("session-overview:timeline.legendCompleted")}
                </span>
                <span>
                    <i className="session-overview-timeline-legend-swatch is-history" />
                    {i18n.t("session-overview:timeline.legendHistory")}
                </span>
                <span
                    className="session-overview-timeline-legend-hint"
                    title={i18n.t("session-overview:timeline.legendHintTitle")}
                >
                    {i18n.t("session-overview:timeline.legendHint")}
                </span>
            </div>
        </div>
    );
}
