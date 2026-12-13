---
id: F-1213-agentrun-core
title: "无头 Agent 编排 Pack 2：pkg/agentrun 核心（RunManager / 统一状态机 / 并发与超时护栏 / JSONL 日志）+ live session 接线"
type: feature
priority: P1
status: open
origin: self
source: "nita 2026-12-13 确认 D1-D5 全按推荐并回复 ok go；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 2"
task: 12-13-f-1213-agentrun-core
order: 100
touch: [pkg/agentrun/**, pkg/agentcontrol/live.go, pkg/agentcontrol/live_test.go, HANDOFF.md]
rollback: "纯新增包 pkg/agentrun + agentcontrol/live.go 轻量分支（未受管 GUI chat 保持原 orphan-chat 行为零变化），无 wshrpc/前端/DB 迁移，单 commit revert 即回滚。"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
createdAt: "2026-12-13T08:24:05Z"
---

# 无头 Agent 编排 Pack 2：pkg/agentrun 核心（RunManager / 统一状态机 / 并发与超时护栏 / JSONL 日志）+ live session 接线

## 背景

Pack 1 已加固 pkg/aisessions/chat 底座。本包交付独立于 HTTP/TUI 的后台无头任务编排层 pkg/agentrun：统一状态机（queued/sending/streaming/idle/aborted/error/closed）、并发上限 6 / 单轮超时 30m 护栏、JSONL 事件落盘与日志读取、多轮 Send(steer/followUp) / Abort(含强杀兜底) / Close / Wait，并接入 aisessions.RegisterLiveSession 与 agentcontrol.BuildLiveSessions（将受管无头会话升级为 View=headless 且带状态映射，消除 orphan-chat 告警）。

## 来源

- self：nita 2026-12-13 确认 D1-D5 全按推荐并回复 ok go；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 2

## 验收判据

- [ ] `go test ./pkg/agentrun/ -count=1 && echo AGENTRUN_OK` → `AGENTRUN_OK`
- [ ] `go test ./pkg/agentcontrol/ -run "TestIssue|TestIsIdle|TestLiveChat|TestHeadlessRun" -count=1 && echo AGENTCONTROL_LIVE_OK` → `AGENTCONTROL_LIVE_OK`
- [ ] `go vet ./pkg/agentrun/... ./pkg/agentcontrol/... && echo VET_OK` → `VET_OK`

## 记录

_（待补）_
