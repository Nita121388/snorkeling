// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Overview 独立「定时任务」区（N-1123-hero-sched-ui）。
//
// 为什么是独立区（不挂在 hero 卡上）：定时任务不是某个 hero 的私有物——同一个 hero
// 可以有多个任务，任务也可以不绑 hero。挂在 hero 卡上会把两类数据耦合死。
//
// 契约（prd）：
//   · 无任务 → 整区不渲染（0 视觉变化，不占一行空白）；
//   · 每卡：hero emoji（有 hero 才画）+ 任务名 + 下次运行时间 + 上次状态 + 启停开关；
//     点击卡 → 打开编辑弹窗；
//   · disabled 保留但置灰（数量守恒），排序与投影在 `overview-scheduled-tasks.ts` 纯函数里。
//
// RPC：拉取走 ScheduledTaskListCommand（与 scheduledtasks-model 同口径）；启停/保存走
// ScheduledTaskUpdateCommand / CreateCommand。读 hero 名册用 store/hero-roster 的缓存加载器
// （编辑弹窗共用一份）。

import { Modal } from "@/app/modals/modal";
import { loadHeroRoster } from "@/app/store/hero-roster";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { formatSessionDateCompact } from "@/app/view/aisessions/utils";
import { SchedTaskHistoryPanel } from "@/app/view/scheduledtasks/schedtask-history-panel";
import { describeSchedule, schedTaskStatusColorVar } from "@/app/view/scheduledtasks/schedtask-shared";
import type { HeroRosterEntry } from "@/app/workspace/hero-launch";
import { i18n } from "@/i18n/config";
import { cn, makeIconClass } from "@/util/util";
import * as React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    buildScheduledTaskCards,
    filterScheduledTaskCards,
    isScheduledTaskErrorStatus,
    summarizeScheduledTaskCards,
    type ScheduledTaskCard,
    type ScheduledTaskFilterMode,
    type ScheduledTaskSummary,
    type ScheduledTaskWithHero,
} from "./overview-scheduled-tasks";

/** 上次状态 → 颜色（收口到 scheduledtasks 共享模块，与 block 视图同口径）。 */
const statusColor = schedTaskStatusColorVar;

export function OverviewScheduledTasksSection(): React.JSX.Element | null {
    const { t } = useTranslation("session-overview");
    const [tasks, setTasks] = useState<ScheduledTaskWithHero[] | null>(null);
    const [heroes, setHeroes] = useState<HeroRosterEntry[]>([]);
    const [now, setNow] = useState(() => Date.now());

    const reload = useCallback(async () => {
        try {
            const list = await RpcApi.ScheduledTaskListCommand(TabRpcClient);
            setTasks((list ?? []) as ScheduledTaskWithHero[]);
            setNow(Date.now());
        } catch (err) {
            console.warn("[overviewScheduledTasks] list failed:", err);
            setTasks([]);
        }
    }, []);

    useEffect(() => {
        let cancelled = false;
        void reload();
        void loadHeroRoster().then((roster) => {
            if (!cancelled) setHeroes(roster?.heroes ?? []);
        });
        return () => {
            cancelled = true;
        };
    }, [reload]);

    const cards = useMemo(
        () => (tasks == null ? [] : buildScheduledTaskCards(tasks, { heroes, now })),
        [tasks, heroes, now]
    );

    const openEditor = useCallback(
        (taskId: string) => {
            const task = tasks?.find((item) => item.id === taskId);
            if (task == null) return;
            modalsModel.pushModal("ScheduledTaskEditorModal", {
                task: structuredClone(task),
                isNew: false,
                onSave: async (draft: ScheduledTaskWithHero) => {
                    try {
                        draft.updatedAt = new Date().toISOString();
                        await RpcApi.ScheduledTaskUpdateCommand(TabRpcClient, draft);
                        void reload();
                        return null;
                    } catch (err) {
                        return String(err);
                    }
                },
            });
        },
        [tasks, reload]
    );

    const toggleEnabled = useCallback(
        (taskId: string) => {
            const task = tasks?.find((item) => item.id === taskId);
            if (task == null) return;
            const updated = structuredClone(task);
            updated.enabled = !updated.enabled;
            void (async () => {
                try {
                    await RpcApi.ScheduledTaskUpdateCommand(TabRpcClient, updated);
                } catch (err) {
                    console.warn("[overviewScheduledTasks] toggle failed:", err);
                } finally {
                    void reload();
                }
            })();
        },
        [tasks, reload]
    );

    // 无任务（或还没拉到数据）→ 整区不渲染，0 视觉变化。
    if (cards.length === 0) {
        return null;
    }

    return (
        <div className="session-overview-scheduled-tasks" data-overview-scheduled-tasks="">
            <div className="session-overview-scheduled-tasks-title">
                <i className={makeIconClass("clock", false)} />
                <span>{t("session-overview:scheduledTasks.title")}</span>
            </div>
            <div className="session-overview-scheduled-tasks-strip">
                {cards.map((card) => (
                    <ScheduledTaskCardRow key={card.taskId} card={card} onOpen={openEditor} onToggle={toggleEnabled} />
                ))}
            </div>
        </div>
    );
}

function ScheduledTaskCardRow({
    card,
    onOpen,
    onToggle,
}: {
    card: ScheduledTaskCard;
    onOpen: (taskId: string) => void;
    onToggle: (taskId: string) => void;
}): React.JSX.Element {
    const hero =
        card.heroId === "" ? null : card.heroEmoji === "" ? card.heroName : `${card.heroEmoji} ${card.heroName}`;
    return (
        <div
            className={cn("session-overview-scheduled-task-card", !card.enabled && "is-disabled")}
            data-schedtask-id={card.taskId}
            role="button"
            tabIndex={0}
            title={i18n.t("session-overview:scheduledTasks.cardTitle", { name: card.name })}
            onClick={() => onOpen(card.taskId)}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen(card.taskId);
                }
            }}
        >
            {hero != null && (
                <span className="session-overview-scheduled-task-hero" title={card.heroName}>
                    {hero}
                </span>
            )}
            <span className="session-overview-scheduled-task-name">{card.name}</span>
            <span className="session-overview-scheduled-task-nextrun">
                {card.nextRunLabel !== "" ? card.nextRunLabel : "—"}
            </span>
            <span
                className="session-overview-scheduled-task-status"
                data-schedtask-status={card.lastStatus || "pending"}
                style={{ color: statusColor(card.lastStatus) }}
            >
                {card.lastStatus !== "" ? card.lastStatus : i18n.t("session-overview:scheduledTasks.statusPending")}
            </span>
            <button
                type="button"
                className={cn("session-overview-scheduled-task-toggle", card.enabled && "is-on")}
                data-schedtask-toggle=""
                role="switch"
                aria-checked={card.enabled}
                aria-label={i18n.t("session-overview:scheduledTasks.toggleLabel", { name: card.name })}
                onClick={(e) => {
                    e.stopPropagation();
                    onToggle(card.taskId);
                }}
            />
        </div>
    );
}

// ---------------------------------------------------------------------------
// Scheme D: Overview 独立「定时任务」第 4 顶层视图（L74 拍板落地）
// ---------------------------------------------------------------------------

function makeDefaultScheduledTaskDraft(): ScheduledTaskType {
    return {
        id: "",
        name: "",
        enabled: true,
        prompt: "",
        workdir: "",
        connection: "local",
        schedule: { type: "daily", timeOfDay: "09:00", timezone: "Asia/Shanghai" },
        notifyOnComplete: true,
        notifyOnError: true,
        notificationMode: "os",
        createdBy: "user",
    };
}

function makeNewTaskId(): string {
    try {
        return crypto.randomUUID();
    } catch {
        return "task-" + Date.now();
    }
}

function statusLabelKey(status: string) {
    switch (status) {
        case "success":
            return "session-overview:scheduledTasks.statusSuccess" as const;
        case "error":
            return "session-overview:scheduledTasks.statusError" as const;
        case "timeout":
            return "session-overview:scheduledTasks.statusTimeout" as const;
        case "running":
            return "session-overview:scheduledTasks.statusRunning" as const;
        default:
            return "session-overview:scheduledTasks.statusPending" as const;
    }
}

/** 轻量汇总 hook：供顶栏 `Schedules` Tab 按钮展示总数徽章与异常红点（无需切到该 Tab）。 */
export function useScheduledTasksSummary(): {
    summary: ScheduledTaskSummary | null;
    setSummary: React.Dispatch<React.SetStateAction<ScheduledTaskSummary | null>>;
} {
    const [summary, setSummary] = useState<ScheduledTaskSummary | null>(null);
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const list = await RpcApi.ScheduledTaskListCommand(TabRpcClient);
                if (cancelled) return;
                const cards = buildScheduledTaskCards((list ?? []) as ScheduledTaskWithHero[], { now: Date.now() });
                setSummary(summarizeScheduledTaskCards(cards));
            } catch {
                // 静默失败：不影响其它 Overview 视图渲染
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);
    return { summary, setSummary };
}

export function OverviewSchedulesView({
    onSummaryChange,
}: {
    onSummaryChange?: (summary: ScheduledTaskSummary) => void;
}): React.JSX.Element {
    const { t } = useTranslation("session-overview");
    const [tasks, setTasks] = useState<ScheduledTaskWithHero[] | null>(null);
    const [heroes, setHeroes] = useState<HeroRosterEntry[]>([]);
    const [now, setNow] = useState(() => Date.now());
    const [filter, setFilter] = useState<ScheduledTaskFilterMode>("all");
    const [query, setQuery] = useState("");
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [historyTask, setHistoryTask] = useState<ScheduledTaskWithHero | null>(null);

    const reload = useCallback(async () => {
        try {
            const list = await RpcApi.ScheduledTaskListCommand(TabRpcClient);
            setTasks((list ?? []) as ScheduledTaskWithHero[]);
            setNow(Date.now());
        } catch (err) {
            console.warn("[overviewSchedules] list failed:", err);
            setTasks([]);
        }
    }, []);

    useEffect(() => {
        let cancelled = false;
        void reload();
        void loadHeroRoster().then((roster) => {
            if (!cancelled) setHeroes(roster?.heroes ?? []);
        });
        return () => {
            cancelled = true;
        };
    }, [reload]);

    const taskById = useMemo(() => {
        const map = new Map<string, ScheduledTaskWithHero>();
        for (const item of tasks ?? []) {
            map.set(item.id, item);
        }
        return map;
    }, [tasks]);

    const allCards = useMemo(
        () => (tasks == null ? [] : buildScheduledTaskCards(tasks, { heroes, now })),
        [tasks, heroes, now]
    );
    const summary = useMemo(() => summarizeScheduledTaskCards(allCards), [allCards]);
    const filteredCards = useMemo(
        () => filterScheduledTaskCards(allCards, { filter, query }),
        [allCards, filter, query]
    );

    useEffect(() => {
        if (tasks != null && onSummaryChange) {
            onSummaryChange(summary);
        }
    }, [tasks, summary, onSummaryChange]);

    const openCreate = useCallback(() => {
        modalsModel.pushModal("ScheduledTaskEditorModal", {
            task: makeDefaultScheduledTaskDraft(),
            isNew: true,
            onSave: async (draft: ScheduledTaskWithHero) => {
                try {
                    const created = structuredClone(draft);
                    created.id = makeNewTaskId();
                    created.createdAt = new Date().toISOString();
                    created.updatedAt = created.createdAt;
                    await RpcApi.ScheduledTaskCreateCommand(TabRpcClient, created);
                    setTasks((prev) => [...(prev ?? []), created]);
                    setNow(Date.now());
                    return null;
                } catch (err) {
                    return String(err);
                }
            },
        });
    }, []);

    const openEdit = useCallback(
        (taskId: string) => {
            const task = taskById.get(taskId);
            if (task == null) return;
            modalsModel.pushModal("ScheduledTaskEditorModal", {
                task: structuredClone(task),
                isNew: false,
                onSave: async (draft: ScheduledTaskWithHero) => {
                    try {
                        const updated = structuredClone(draft);
                        updated.updatedAt = new Date().toISOString();
                        await RpcApi.ScheduledTaskUpdateCommand(TabRpcClient, updated);
                        setTasks((prev) =>
                            (prev ?? []).map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
                        );
                        setNow(Date.now());
                        return null;
                    } catch (err) {
                        return String(err);
                    }
                },
            });
        },
        [taskById]
    );

    const toggleEnabled = useCallback(
        (taskId: string) => {
            const task = taskById.get(taskId);
            if (task == null) return;
            const updated = structuredClone(task);
            updated.enabled = !updated.enabled;
            setTasks((prev) => (prev ?? []).map((item) => (item.id === updated.id ? updated : item)));
            void (async () => {
                try {
                    await RpcApi.ScheduledTaskUpdateCommand(TabRpcClient, updated);
                } catch (err) {
                    console.warn("[overviewSchedules] toggle failed:", err);
                    void reload();
                }
            })();
        },
        [taskById, reload]
    );

    const deleteTask = useCallback(
        (taskId: string) => {
            setConfirmDeleteId(null);
            void (async () => {
                try {
                    await RpcApi.ScheduledTaskDeleteCommand(TabRpcClient, taskId);
                    setTasks((prev) => (prev ?? []).filter((item) => item.id !== taskId));
                } catch (err) {
                    console.warn("[overviewSchedules] delete failed:", err);
                    void reload();
                }
            })();
        },
        [reload]
    );

    if (tasks == null) {
        return <div className="session-overview-empty">{t("session-overview:scheduledTasks.loading")}</div>;
    }

    if (tasks.length === 0) {
        return (
            <div className="session-overview-schedules-empty" data-overview-schedules-empty="">
                <i className={makeIconClass("clock", false)} />
                <div className="session-overview-schedules-empty-title">
                    {t("session-overview:scheduledTasks.emptyTitle")}
                </div>
                <div className="session-overview-schedules-empty-hint">
                    {t("session-overview:scheduledTasks.emptyHint")}
                </div>
                <button
                    type="button"
                    className="session-overview-new-tab-button"
                    data-overview-schedules-create="empty"
                    onClick={openCreate}
                >
                    <i className={makeIconClass("plus", false)} />
                    <span>{t("session-overview:scheduledTasks.newTask")}</span>
                </button>
            </div>
        );
    }

    return (
        <div className="session-overview-schedules" data-overview-schedules="">
            <div className="session-overview-schedules-kpis">
                <div className="session-overview-schedules-kpi" data-sched-kpi="total">
                    <span className="session-overview-schedules-kpi-label">
                        {t("session-overview:scheduledTasks.kpiTotal")}
                    </span>
                    <span className="session-overview-schedules-kpi-value">{summary.total}</span>
                </div>
                <div className="session-overview-schedules-kpi is-ok" data-sched-kpi="enabled">
                    <span className="session-overview-schedules-kpi-label">
                        {t("session-overview:scheduledTasks.kpiEnabled")}
                    </span>
                    <span className="session-overview-schedules-kpi-value">{summary.enabled}</span>
                </div>
                <div
                    className={cn("session-overview-schedules-kpi", summary.errors > 0 && "is-error")}
                    data-sched-kpi="errors"
                >
                    <span className="session-overview-schedules-kpi-label">
                        {t("session-overview:scheduledTasks.kpiErrors")}
                    </span>
                    <span className="session-overview-schedules-kpi-value">{summary.errors}</span>
                </div>
                <div className="session-overview-schedules-kpi" data-sched-kpi="next">
                    <span className="session-overview-schedules-kpi-label">
                        {t("session-overview:scheduledTasks.kpiNextRun")}
                    </span>
                    <span className="session-overview-schedules-kpi-value is-time">
                        {summary.nextRunLabel !== "" ? summary.nextRunLabel : "—"}
                    </span>
                </div>
            </div>

            <div className="session-overview-schedules-card">
                <div className="session-overview-schedules-toolbar">
                    <input
                        type="search"
                        className="session-overview-schedules-search"
                        data-overview-schedules-search=""
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t("session-overview:scheduledTasks.searchPlaceholder")}
                        aria-label={t("session-overview:scheduledTasks.searchPlaceholder")}
                    />
                    <div className="session-overview-schedules-filters" role="group">
                        {(["all", "enabled", "error"] as const).map((mode) => (
                            <button
                                key={mode}
                                type="button"
                                className={cn("session-overview-schedules-filter-btn", filter === mode && "is-active")}
                                data-sched-filter={mode}
                                aria-pressed={filter === mode}
                                onClick={() => setFilter(mode)}
                            >
                                {mode === "all"
                                    ? t("session-overview:scheduledTasks.filterAll")
                                    : mode === "enabled"
                                      ? t("session-overview:scheduledTasks.filterEnabled")
                                      : t("session-overview:scheduledTasks.filterError")}
                            </button>
                        ))}
                    </div>
                    <div className="session-overview-schedules-actions">
                        <button
                            type="button"
                            className="session-overview-filter-button"
                            onClick={() => void reload()}
                            title={t("session-overview:scheduledTasks.refresh")}
                        >
                            <i className={makeIconClass("arrows-rotate", false)} />
                            <span>{t("session-overview:scheduledTasks.refresh")}</span>
                        </button>
                        <button
                            type="button"
                            className="session-overview-new-tab-button"
                            data-overview-schedules-create="toolbar"
                            onClick={openCreate}
                        >
                            <i className={makeIconClass("plus", false)} />
                            <span>{t("session-overview:scheduledTasks.newTask")}</span>
                        </button>
                    </div>
                </div>

                {filteredCards.length === 0 ? (
                    <div className="session-overview-empty">{t("session-overview:scheduledTasks.filterEmpty")}</div>
                ) : (
                    <div className="session-overview-schedules-table-wrap">
                        <table className="session-overview-schedules-table">
                            <thead>
                                <tr>
                                    <th>{t("session-overview:scheduledTasks.colName")}</th>
                                    <th>{t("session-overview:scheduledTasks.colHero")}</th>
                                    <th>{t("session-overview:scheduledTasks.colSchedule")}</th>
                                    <th>{t("session-overview:scheduledTasks.colNextRun")}</th>
                                    <th>{t("session-overview:scheduledTasks.colStatus")}</th>
                                    <th>{t("session-overview:scheduledTasks.colLastRun")}</th>
                                    <th>{t("session-overview:scheduledTasks.colEnabled")}</th>
                                    <th>{t("session-overview:scheduledTasks.colActions")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredCards.map((card) => {
                                    const raw = taskById.get(card.taskId);
                                    const scheduleText = raw?.schedule ? describeSchedule(raw.schedule) : "—";
                                    const lastRunText =
                                        card.lastRunAt > 0 ? formatSessionDateCompact(card.lastRunAt, now, true) : "—";
                                    const isErr = isScheduledTaskErrorStatus(card.lastStatus);
                                    const heroLabel =
                                        card.heroId === ""
                                            ? t("session-overview:scheduledTasks.heroUnbound")
                                            : card.heroEmoji === ""
                                              ? card.heroName
                                              : `${card.heroEmoji} ${card.heroName}`;
                                    return (
                                        <tr
                                            key={card.taskId}
                                            data-schedtask-row={card.taskId}
                                            className={cn(
                                                !card.enabled && "is-disabled",
                                                card.enabled && isErr && "is-error"
                                            )}
                                            onClick={() => openEdit(card.taskId)}
                                        >
                                            <td className="is-name" title={card.name}>
                                                {card.name}
                                            </td>
                                            <td className="is-hero">{heroLabel}</td>
                                            <td className="is-mono">{scheduleText}</td>
                                            <td className="is-mono">
                                                {card.nextRunLabel !== "" ? card.nextRunLabel : "—"}
                                            </td>
                                            <td>
                                                <span
                                                    className={cn(
                                                        "session-overview-schedules-status-pill",
                                                        `s-${card.lastStatus || "pending"}`
                                                    )}
                                                    style={{ color: statusColor(card.lastStatus) }}
                                                >
                                                    {t(statusLabelKey(card.lastStatus))}
                                                </span>
                                            </td>
                                            <td className="is-mono is-muted">{lastRunText}</td>
                                            <td
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                }}
                                            >
                                                <button
                                                    type="button"
                                                    className={cn(
                                                        "session-overview-scheduled-task-toggle is-md",
                                                        card.enabled && "is-on"
                                                    )}
                                                    data-schedtask-toggle=""
                                                    role="switch"
                                                    aria-checked={card.enabled}
                                                    aria-label={i18n.t("session-overview:scheduledTasks.toggleLabel", {
                                                        name: card.name,
                                                    })}
                                                    onClick={() => toggleEnabled(card.taskId)}
                                                />
                                            </td>
                                            <td
                                                className="is-actions"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                }}
                                            >
                                                {confirmDeleteId === card.taskId ? (
                                                    <div className="session-overview-schedules-confirm">
                                                        <button
                                                            type="button"
                                                            className="session-overview-schedules-row-btn is-danger"
                                                            data-schedtask-delete-confirm=""
                                                            onClick={() => deleteTask(card.taskId)}
                                                        >
                                                            {t("session-overview:scheduledTasks.confirmDelete")}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="session-overview-schedules-row-btn"
                                                            onClick={() => setConfirmDeleteId(null)}
                                                        >
                                                            {t("session-overview:scheduledTasks.cancel")}
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="flex items-center gap-1 justify-end">
                                                        <button
                                                            type="button"
                                                            className="session-overview-schedules-row-btn"
                                                            data-schedtask-history=""
                                                            aria-label={i18n.t(
                                                                "session-overview:scheduledTasks.historyAria",
                                                                { name: card.name }
                                                            )}
                                                            onClick={() => {
                                                                if (raw != null) setHistoryTask(raw);
                                                            }}
                                                        >
                                                            {t("session-overview:scheduledTasks.history")}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="session-overview-schedules-row-btn"
                                                            data-schedtask-delete=""
                                                            aria-label={i18n.t(
                                                                "session-overview:scheduledTasks.deleteAria",
                                                                {
                                                                    name: card.name,
                                                                }
                                                            )}
                                                            onClick={() => setConfirmDeleteId(card.taskId)}
                                                        >
                                                            {t("session-overview:scheduledTasks.delete")}
                                                        </button>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {historyTask != null && (
                <Modal
                    className="schedtask-history-modal pt-6 pb-3"
                    style={{
                        width: "min(85vw, 820px)",
                        height: "min(76vh, 580px)",
                        minWidth: "460px",
                        minHeight: "320px",
                        maxWidth: "96vw",
                        maxHeight: "92vh",
                    }}
                    title={
                        <span className="text-base">
                            {i18n.t("scheduledtasks:history.title", { name: historyTask.name })}
                        </span>
                    }
                    onClose={() => setHistoryTask(null)}
                >
                    <SchedTaskHistoryPanel task={historyTask} />
                </Modal>
            )}
        </div>
    );
}
