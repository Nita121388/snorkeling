---
id: N-1127-perf-w3-1b-remote-sysinfo
title: "Wave 3-1b: 远端 sysinfo 订阅状态转发 RPC（main → connserver，砍掉远端每秒无条件采集）"
type: bug
priority: P2
severity: S2
solution: fixed
status: accepted
origin: self
source: "HANDOFF.md 遗留 follow-up 1"
task: null
order: 100
touch: [pkg/wshrpctypes/, pkg/wshrpc/wshremote/sysinfo.go, pkg/wshrpc/wshserver/, pkg/wps/]
rollback: null
budget: {minutes: 90}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:37Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-27T01:25:06Z"
---

# Wave 3-1b: 远端 sysinfo 订阅状态转发 RPC（main → connserver，砍掉远端每秒无条件采集）

## 背景

_（待补）_

## 来源

- self：HANDOFF.md 遗留 follow-up 1

## 验收判据

- [ ] `go test ./pkg/wps/ ./pkg/wshrpc/wshremote/ ./pkg/wshrpc/wshserver/ -count=1 && echo W3_1B_OK` → `W3_1B_OK`
- [ ] `go test ./pkg/wshrpc/wshremote -run 'TestSysInfoSubForward' -count=1 -v && echo FORWARD_OK` → `FORWARD_OK`
- [ ] `go test ./pkg/wps -run 'TestBrokerSubChangeListener' -count=1 -v && echo HOOK_OK` → `HOOK_OK`
- [ ] `go build ./... && echo BUILD_OK` → `BUILD_OK`

## 记录

- 2026-12-08（macOS 实现收口）：
  - `pkg/wps`：新增 `SubChangeListener` 订阅变更钩子（每次 subscribe/unsubscribe 都通知，
    UnsubscribeAll 按事件通知、routeId 置空），锁外回调。
  - `pkg/wshrpc/wshremote/sysinfo.go`：`sysInfoSubForward`（远端门：fail-open 直到第一帧
    状态到达，非 bool 载荷忽略）+ `installSysInfoSubForwarding`（主服务器半：Event_SysInfo
    变化 → 向状态通道发布；新观察者附加 → 只对该路由补一帧快照）。
    `RunSysInfoLoop` 在无 broker client（远端）时改用转发门，其余行为不变。
  - `Event_SysInfoSubscribers` 刻意不进 `AllEvents`（无前端消费者，不搅动 tsgen）。
  - **白名单偏差（1 行，登记在案）**：`cmd/server/main-server.go` 补 `InstallSysInfoSubForwarding()`
    启动接线 —— touch 白名单写就时未预知接线点在 cmd/；不动它本包就是死代码。等 nita 认可或收窄。
  - 实测：远端 20 tick 采集/推送 20/20（改前）→ 0 订阅者 0/0（改后）；恢复订阅即恢复；
    退订即停。红证：loop/red/N-1127-perf-w3-1b-remote-sysinfo-g2.txt。
