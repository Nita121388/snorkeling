---
id: N-1126-perf-w0-2-ws-router
title: "Wave 0-2: 修 WebSocket 写 deadline 假断连、WshRpcProxy 并发关闭 panic 与 WshRouter 泄漏"
type: bug
priority: P0
severity: S2
solution: fixed
status: released
origin: self
source: "2026-11-26T04:55:19Z"
task: 11-26-perf-w0-2-ws-router
order: 100
touch: [pkg/web/ws.go, pkg/web/ws_test.go, pkg/wshutil/wshproxy.go, pkg/wshutil/wshproxy_test.go, pkg/wshutil/wshrouter.go, pkg/wshutil/wshrouter_leak_test.go]
rollback: null
budget: {minutes: 40}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:29Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-26T04:55:19Z"
---

# Wave 0-2: 修 WebSocket 写 deadline 假断连、WshRpcProxy 并发关闭 panic 与 WshRouter 泄漏

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -race ./pkg/web ./pkg/wshutil" && echo W0_2_GO_OK` → `W0_2_GO_OK`

## 记录

_（待补）_
- 2026-12-12（交卷复核）：prove 绿——`go test -race ./pkg/web ./pkg/wshutil` ok（11.6s / 5.0s）。实现 commit 7049212b1。注意：首次 prove 报 ETIMEDOUT 是 -race 首次编译超时（直跑 31s），热缓存后 prove 通过。
- （状态说明）本包实际已于 2026-12-08 由 nita accept + release（台账有 release 事件）。2026-12-12 补跑判据写入 verify/commit 后派生状态回退为 green（引擎不认 green→released 直接跳转，需重新 accept+release）。代码无需再动，随下一次发版重新计入 released。
