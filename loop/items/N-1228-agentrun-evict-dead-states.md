---
id: N-1228-agentrun-evict-dead-states
title: "agentrun 生命周期两缺口（INBOX #19）：① oldestIdleRunIDLocked 只淘汰 StateIdle，aborted/error 死态占满 resident 上限(16)后所有后续 Start 永久失败 ② chat.Manager idle 回收子进程(10m)不产生任何事件，agentrun run 悬挂残留 session 引用不收敛 StateClosed——补 evictable 死态 + 关闭收敛 sweep"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-28T16:04:57Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [pkg/agentrun/manager.go, pkg/agentrun/types.go, pkg/agentrun/manager_evict_test.go]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T16:04:57Z"
---

# agentrun 生命周期两缺口（INBOX #19）：① oldestIdleRunIDLocked 只淘汰 StateIdle，aborted/error 死态占满 resident 上限(16)后所有后续 Start 永久失败 ② chat.Manager idle 回收子进程(10m)不产生任何事件，agentrun run 悬挂残留 session 引用不收敛 StateClosed——补 evictable 死态 + 关闭收敛 sweep

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `go test -count=1 ./pkg/agentrun/` → `all ok（含新契约 TestAgentRunEvictsDeadStatesAtResidentCap + 收敛测试）`
- [ ] `go build ./pkg/...` → `exit 0`
- [ ] `go vet ./pkg/agentrun/` → `无输出`
- [ ] `go test -count=1 ./pkg/aisessions/chat/` → `ok`
- [ ] `git diff --name-only` → `仅白名单 3 文件`
## 记录

_（待补）_
