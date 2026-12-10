---
id: N-1210-sessionwatch-core
title: "session watch P0：进程级事件订阅注册表（租约 TTL / 幂等取消 / 三层死亡回收 / wsh agent send 唤醒 / state+block-closed+session-created 三类事件）"
type: feature
priority: P1
status: open
origin: internal
source: "状态 Hero（hero-feaa3f86/会话 829e6cad）提案 + 用户 2026-12-10 要求「订阅必须有取消机制」；设计文档 design/plans/agent-event-subscription-20261210.md（2026-12-10 定稿，含 12 问结论与分期）"
task: 12-10-sessionwatch-core
order: 90
touch: [pkg/sessionwatch/, pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshserver/sessionwatch.go, pkg/wshrpc/wshclient/wshclient.go, pkg/agentscope/scope.go, pkg/agentguide/agentguide.go, pkg/agentskill/content/snorkeling-control/reference/commands.md, frontend/types/gotypes.d.ts, frontend/app/store/wshclientapi.ts, cmd/wsh/cmd/wshcmd-session.go]
rollback: "纯新增包 + RPC/CLI 接线，无数据迁移无持久化（默认不持久化是设计决策）；单 commit revert 即回滚，wps.Broker/agentstatus 零改动（只订阅不改造）。"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-10T05:36:30Z"
---

# session watch P0：进程级事件订阅注册表（租约 TTL / 幂等取消 / 三层死亡回收 / wsh agent send 唤醒 / state+block-closed+session-created 三类事件）

## 背景

现状：session wait 单会话阻塞轮询无取消；scheduledtask 只有时间触发；wps Broker 只发前端。Hero 三天巡检（design/plans/wsh-agent-patrol-perf-20261210.md）实证需要事件驱动唤醒。用户 2026-12-10 点名取消订阅必须一等公民。唤醒通道复用 wsh agent send 异步 dispatch（400ms 安静窗/忙排队/waiting_user 门全是现成解），不新建推送通道。

## 来源

- internal：状态 Hero（hero-feaa3f86/会话 829e6cad）提案 + 用户 2026-12-10 要求「订阅必须有取消机制」；设计文档 design/plans/agent-event-subscription-20261210.md（2026-12-10 定稿，含 12 问结论与分期）

## 验收判据

- [ ] `go test ./pkg/sessionwatch/ -count=1 && echo SW_CORE_OK` → `SW_CORE_OK`
- [ ] `go test ./pkg/wshrpc/wshserver/ -run SessionWatch -count=1 && echo SW_SERVER_OK` → `SW_SERVER_OK`
- [ ] `go test ./pkg/agentscope/ ./pkg/agentskill/ -count=1 && echo SW_SCOPE_OK` → `SW_SCOPE_OK`
- [ ] `go vet ./pkg/sessionwatch/... ./pkg/wshrpc/... ./cmd/wsh/... && echo SW_VET_OK` → `SW_VET_OK`
- [ ] `go build ./cmd/wsh/ && echo SW_BUILD_OK` → `SW_BUILD_OK`
- [ ] `node scripts/run-task.mjs generate && grep -c SessionWatch pkg/wshrpc/wshclient/wshclient.go` → `8`

## 记录

_（待补）_
