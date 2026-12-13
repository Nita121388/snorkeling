---
id: F-1213-agentrun-cli-rpc-watch
title: "无头 Agent 控制面 Pack 3：wshrpc + wsh agent run CLI + agentscope + Event_AgentRun/sessionwatch 唤醒 + resume 切 TUI 防冲突"
type: feature
priority: P1
status: open
origin: self
source: "nita 2026-12-13 确认 D1-D5 与 后台/GUI/TUI 三形态互切；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 3"
task: 12-13-f-1213-agentrun-cli-rpc-watch
order: 100
touch: [pkg/wps/wpstypes.go, pkg/tsgen/tsgenevent.go, pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshclient/wshclient.go, pkg/wshrpc/wshserver/agentrun.go, pkg/wshrpc/wshserver/agentrun_test.go, pkg/wshrpc/wshserver/agentresume.go, pkg/wshrpc/wshserver/sessionwatch.go, pkg/sessionwatch/source.go, pkg/sessionwatch/sessionwatch_test.go, pkg/agentscope/scope.go, pkg/agentguide/agentguide.go, pkg/agentskill/content/snorkeling-control/reference/commands.md, cmd/wsh/cmd/wshcmd-agent-run.go, cmd/wsh/cmd/wshcmd-agent-run_test.go, frontend/types/gotypes.d.ts, frontend/types/waveevent.d.ts, frontend/app/store/wshclientapi.ts, HANDOFF.md]
rollback: "纯新增 RPC/CLI/Event_AgentRun 与 sessionwatch 新增监听通道，旧 agent launch / send / resume 路径向后兼容；单 commit revert 即回滚。"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-13T08:31:49Z"
---

# 无头 Agent 控制面 Pack 3：wshrpc + wsh agent run CLI + agentscope + Event_AgentRun/sessionwatch 唤醒 + resume 切 TUI 防冲突

## 背景

Pack 2 已交付 pkg/agentrun 核心编排层。本包把无头后台执行暴露到完整外部控制面：7 个 RPC（AgentRunStart/List/Get/Logs/Send/Abort/Close）、wsh agent run 全套子命令、agentscope 权限登记（Start/Send/Abort/Close=Launch，List/Get/Logs=Observe）、wps.Event_AgentRun 事件广播并接入 pkg/sessionwatch 状态唤醒、以及 agentresume 切 TUI 前自动关闭同 sessionId 活无头进程的安全护栏。本包落地后 Pi 无头后台执行即可端到端闭环使用。

## 来源

- self：nita 2026-12-13 确认 D1-D5 与 后台/GUI/TUI 三形态互切；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 3

## 验收判据

- [ ] `go test ./pkg/wshrpc/wshserver/ -run "AgentRun|AgentResume" -count=1 && echo AR_SERVER_OK` → `AR_SERVER_OK`
- [ ] `go test ./pkg/sessionwatch/ ./pkg/agentscope/ ./pkg/agentskill/ -count=1 && echo AR_WATCH_SCOPE_OK` → `AR_WATCH_SCOPE_OK`
- [ ] `go test ./cmd/wsh/cmd/ -run AgentRun -count=1 && go build ./cmd/wsh/ && echo AR_CLI_OK` → `AR_CLI_OK`
- [ ] `go vet ./pkg/wps/... ./pkg/sessionwatch/... ./pkg/wshrpc/... ./cmd/wsh/... && echo AR_VET_OK` → `AR_VET_OK`
- [ ] `node scripts/run-task.mjs generate && echo AR_GEN_OK` → `AR_GEN_OK`

## 记录

_（待补）_
