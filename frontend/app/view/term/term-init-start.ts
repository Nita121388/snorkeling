// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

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
