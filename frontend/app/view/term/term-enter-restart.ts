// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Enter 键重启 block controller 的唯一判定入口。
 *
 * 背景（2026-11-28）：New Agent 弹窗建的块在 controller 启动后才挂载 view，
 * 首条 controllerstatus 事件可能丢失，前端 shellProcStatus 永远停在 "init"。
 * 旧逻辑把 "init" 和 "done" 一视同仁，按 Enter 就 forceRestartController，
 * 结果把正在运行的 agent（pi）SIGTERM 掉并自动重跑——表现为「一发消息就退出」。
 *
 * 规则：只有确定态 "done" 才允许重启；"init" / "running" / null 都是未知或
 * 活跃态，一律不重启。agent 仍在 working 时即使 shell 报 done 也不重启，
 * 避免状态滞后导致的同类误杀。
 */
export function shouldRestartControllerOnEnter(
    shellProcStatus: string | null | undefined,
    agentWorking: boolean,
): boolean {
    return shellProcStatus === "done" && !agentWorking;
}
