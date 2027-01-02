// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { i18n } from "@/i18n/config";

/**
 * header 右上角「▶ Start」按钮（shellProcStatus === "init"）的唯一决策入口。
 *
 * 背景（2026-11-30 nita 报障「redraw 图标莫名其妙变成 restart」）：
 * init 有两个来源，UI 上无法区分 ——
 *   ① 后端确实没有 controller（真的没起来）；
 *   ② 前端状态未知：首次 GetControllerStatus reject、或首条 controllerstatus
 *      事件丢失、或 version 单调守卫在重连后不肯采纳新状态。
 * 旧实现 init 的 click 直接 forceRestartController()，于是"状态未知"被当成
 * "可以重启"，点一下就把正在跑的 agent SIGTERM 掉。
 *
 * 同根因前科：31c664236 把 Enter 键收口为 shouldRestartControllerOnEnter
 * （只有确定态 done 才重启），header 图标这条路径当时漏了。
 *
 * 规则：**不确定就不杀进程**。
 *   复核失败                  → noop  （只重绘，不动进程）
 *   后端确认没有存活 controller → start （启动，等于重启，无害）
 *   后端报告任何别的状态        → adopt （采纳后端状态，不动进程）
 */

export type InitStartProbe = {
    /** 复核 RPC 是否成功（false = reject / 超时：状态未知） */
    ok: boolean;
    /** 后端返回的 shellprocstatus；null / 空 = 后端没有 controller */
    status?: string | null;
};

export type InitStartDecision = "start" | "adopt" | "noop";

/** 后端确认"没有存活 controller"的状态集合（空值同样表示没有 controller）。 */
function isAbsentStatus(status: string | null | undefined): boolean {
    if (status == null) {
        return true;
    }
    const normalized = status.trim().toLowerCase();
    return normalized === "" || normalized === "init";
}

export function decideInitStart(probe: InitStartProbe): InitStartDecision {
    if (!probe.ok) {
        return "noop";
    }
    return isAbsentStatus(probe.status) ? "start" : "adopt";
}

// ---- N65（2026-12-19）：header 右上角状态按钮的形态判定（显示层，补丁 3）----

export type HeaderStatusButtonSpec = {
    icon: "play" | "refresh";
    title: string;
    action: "start-if-absent" | "redraw";
};

/**
 * header 右上角状态按钮形态的唯一判定入口（与 decideInitStart 同源原则：
 * 「前端状态未知」≠「确认未启动」）。
 *   未知态（fullStatus == null）      → refresh 同形 + 查询中 title；点击沿用
 *     startControllerIfAbsent 的安全 probe→adopt 决策，绝不冒充确定语气的 Start。
 *   确认 init                          → ▶ Click to Start Command/Shell。
 *   running / done                     → Redraw TUI（repaint + SIGWINCH，不动
 *     controller，与改前一致）。
 *   其他确定态                         → 不渲染按钮（与改前一致）。
 *
 * title 均在函数调用期 i18n.t 求值（随 locale），不在模块顶层。
 */
export function decideHeaderStatusButton(
    fullStatus: { shellprocstatus?: string | null } | null | undefined,
    isCmd: boolean
): HeaderStatusButtonSpec | null {
    if (fullStatus == null) {
        // 中性语义：只声明「查询中」，不冒充「未启动」（Click to Start）。
        return { icon: "refresh", title: i18n.t("term:statusTip.checkingControllerStatus"), action: "start-if-absent" };
    }
    const status = fullStatus.shellprocstatus;
    if (status == null || status == "init") {
        return {
            icon: "play",
            title: i18n.t(isCmd ? "term:statusTip.clickToStartCommand" : "term:statusTip.clickToStartShell"),
            action: "start-if-absent",
        };
    }
    if (status == "running" || status == "done") {
        return { icon: "refresh", title: i18n.t("term:statusTip.redrawTui"), action: "redraw" };
    }
    return null;
}
