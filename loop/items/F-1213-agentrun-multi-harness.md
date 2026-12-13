---
id: F-1213-agentrun-multi-harness
title: "无头 Agent 多 Harness 扩展 Pack 4：claude (stream-json) & codex (exec --json) 无头适配器 + scheduler 定时任务接入 agentrun"
type: feature
priority: P2
status: open
origin: self
source: "nita 2026-12-13 确认 D1-D5 路线；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 4"
task: 12-13-f-1213-agentrun-multi-harness
order: 100
touch: [pkg/aisessions/chat/provider.go, pkg/aisessions/chat/registry.go, pkg/aisessions/chat/registry_test.go, pkg/aisessions/chat/claudeadapter.go, pkg/aisessions/chat/claudeadapter_test.go, pkg/aisessions/chat/codexadapter.go, pkg/aisessions/chat/codexadapter_test.go, pkg/scheduler/runner.go, pkg/scheduler/runner_test.go, pkg/wshrpc/wshserver/scheduledtask.go, HANDOFF.md]
rollback: "新增 adapter 与 scheduler 可选 RunHeadlessAgent 注入钩子，未注入时回落原 RunHeadlessOnce；单 commit revert 即回滚。"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-13T08:31:52Z"
---

# 无头 Agent 多 Harness 扩展 Pack 4：claude (stream-json) & codex (exec --json) 无头适配器 + scheduler 定时任务接入 agentrun

## 背景

Pack 1-3 已跑通 pi 无头后台执行。本包扩展 pkg/aisessions/chat 注册表：新增 claudeAdapter（claude -p --output-format stream-json --input-format stream-json --verbose [--resume]）与 codexAdapter（codex exec --json / codex exec resume --json）及单轮兜底适配器，复用统一 ChatEvent 与 agentrun 编排；同时让 pkg/scheduler 支持通过 agentrun 执行后台定时任务（可观测、可打断、进 live session）。

## 来源

- self：nita 2026-12-13 确认 D1-D5 路线；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 4

## 验收判据

- [ ] `go test ./pkg/aisessions/chat/ -run "Claude|Codex|Registry|Provider" -count=1 && echo HARNESS_ADAPTERS_OK` → `HARNESS_ADAPTERS_OK`
- [ ] `go test ./pkg/scheduler/ -count=1 && echo SCHEDULER_OK` → `SCHEDULER_OK`
- [ ] `go vet ./pkg/aisessions/chat/... ./pkg/scheduler/... ./pkg/wshrpc/wshserver/... && echo VET_OK` → `VET_OK`

## 记录

_（待补）_
