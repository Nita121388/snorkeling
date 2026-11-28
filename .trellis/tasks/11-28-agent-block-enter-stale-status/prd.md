# 修 New Agent 弹窗块发消息即退出（controllerstatus 首屏竞态 + Enter 误重启）

## Goal

New Agent 弹窗建的 pi 块，首次发消息时前端 `shellProcStatus` 卡在 `init`（首条 controllerstatus 事件丢失），Enter 误触 `forceRestartController()` → SIGTERM 掉活着的 pi 并自动重跑；表现为「一发信息就退出 + `Extension "<boundary>" error: turn_end could not resolve...`」。本包消除这条误杀路径。

## Requirements

- R1 **Enter 重启只在确定态发生**：仅当 `shellProcStatus === "done"` 且该块 agent status 不在 `working` 时，Enter 才触发 `forceRestartController()`。`init` / `running` / `null` 一律不重启。
- R2 **Enter 不再双投递**：触发重启的分支必须 `event.preventDefault()` + `stopPropagation()`，杜绝「Enter 同时提交消息 + 杀进程」的复合行为。
- R3 **纯函数判定 + 红证**：重启判定抽成可单测纯函数，覆盖 `init` / `running` / `done` / `undefined` × agent working / 非 working，锁死回归。
- R4 **零后端改动**：本包只在前端做防御。controllerstatus 首拉快照需新增 RPC（跨 wshrpctypes/gotypes/wshclientapi），超出本包收益/风险比，记为 follow-up（见 Notes），本包不引入。

## Acceptance Criteria

- [ ] A1 `npx vitest run frontend/app/view/term/term-enter-restart.test.ts` → 全部 PASS（≥8 例，含 `init` 不重启的红证）
- [ ] A2 `npx vitest run frontend/app/view/term/` → 0 failed（term 目录回归不退化）
- [ ] A3 `npx tsc --noEmit 2>&1 | tail -5` → 无新增错误（基线 57）
- [ ] A4 代码审阅：`term-model.ts` Enter 重启分支只调用纯函数判定，且 `preventDefault()` 在同一分支内；无 `init` 触发重启的路径
- [ ] A5 真机（nita 执行）：New Agent 弹窗新建 pi 块 → 发首条消息 → pi 不退出、无 `[command exited]`、消息正常得到回复

## Notes

- 证据链（2026-11-28 开发版 waveapp.log）：14:01:55.885 后端发 `running`，14:02:02.059 消息落盘，14:02:02.134 pi 上报 working，14:02:02.194 pi exit 0，14:02:02.209 block 重跑 —— 135ms 同步 SIGTERM，唯一来源是 `forceRestartController()`。
- `<boundary>` 错误是 turn 被打断的副作用（pi 上游 #10048/#10149），不是独立缺陷，不单独修。
- follow-up（另立任务）：为 controllerstatus 加 RPC 首拉快照，彻底消除首屏 `init`（类比 AgentStatusStore 的 `GetAgentStatus` 首拉）。本包通过「未知态不重启」先止血，即使状态仍停在 init 也不会误杀进程。
- loop hook 在本机指向 `E:/primary/...`（Windows 路径）不存在，存量环境问题，不阻塞本包。
