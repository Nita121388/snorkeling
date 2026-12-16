---
id: N37-1217-agentrun-crash-stderr-drain-race
title: "agentrun 崩溃测试 CI-only flaky 根因收口：TurnFailed 错误组装与 stderr 排干竞态，handleProcessExit 组装错误前有界等待排干完成"
type: bug
priority: P1
severity: S2
status: accepted
solution: fixed
origin: self
source: "第 37 轮 relay：第 36 轮留下的头号线索（CI run 49901419741 实锤 + 本机 6 并行负载 240/240 不复现的 CI-only flaky，非 INBOX 待拍板条目）"
task: .trellis/tasks/12-17-agentrun-crash-stderr-drain-race
order: 100
touch: [pkg/aisessions/chat/session.go, pkg/aisessions/chat/headless_foundation_test.go]
rollback: "还原 session.go 的 stderrDone 字段/常量/接线与 handleProcessExit 等待块，删除新契约测试与红证，零持久化状态"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-16T21:27:43Z"
---

# agentrun 崩溃测试 CI-only flaky 根因收口：TurnFailed 错误组装与 stderr 排干竞态，handleProcessExit 组装错误前有界等待排干完成

## 背景

_（待补）_

## 来源

- self：第 37 轮 relay：第 36 轮留下的头号线索（CI run 49901419741 实锤 + 本机 6 并行负载 240/240 不复现的 CI-only flaky，非 INBOX 待拍板条目）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -run TestHeadlessFoundation_TurnFailedWaitsForStderrDrain -count=1 2>&1 | tail -1 | grep -c '^ok' | tr -d ' '` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -count=1 2>&1 | tail -1 | grep -c '^ok' | tr -d ' '` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentrun/ -count=1 2>&1 | tail -1 | grep -c '^ok' | tr -d ' '` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./... -count=1 2>&1 | grep -c '^FAIL' | tr -d ' '` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N37-1217-agentrun-crash-stderr-drain-race.txt`（① CI run 49901419741 实锤 `agentrun_test.go:759 ... got "agent process exited"`；② 本机 6 并行 × 40 次 `-cpu 1` 240/240 全绿 → CI-only；③ 新契约改前确定性红：`TurnFailed.Error must wait for the stderr drain and carry the marker, got: "agent process exited"`，连续 3/3 红，报错串与 CI 完全同源）。
- 根因：`rpcprocess.go:240 readLoop` 在 stdout EOF 时同步调 `onExit` → `session.go handleProcessExit` 立刻组装 TurnFailed 错误并读 `StderrTail()`；`drainStderr`（session.go:318）是独立 goroutine，与错误组装无同步点——CI 慢机上排干未调度即读 → 错误串缺 marker 与 stderr tail。既有 `TestHeadlessFoundation_StderrTailCapturedOnCrash` 的 helper 用 1s sleep 在测试侧绕开同款竞态（注释自认），本轮从产品侧收口。
- 修法（`pkg/aisessions/chat/session.go`，+28 行）：① 新增 `stderrDone chan struct{}` 字段，`NewSession` 建通道并交给 `drainStderr`；② `drainStderr` 退出时 close（EOF/读错误后尾巴缓冲即完整）；③ `handleProcessExit` 在读 tail 前有界等待（`stderrDrainGrace = 2s`，事件驱动 select，非轮询/sleep）——正常路径（写端已死）即时返回，只在「子进程关了 stdout 却仍持有 stderr 写端」的病态路径等 grace 到期降级；④ `NewSessionWithIO`（无 stderr 捕获）stderrDone 为 nil，零行为变化。
- 新契约 `TestHeadlessFoundation_TurnFailedWaitsForStderrDrain`：helper 子进程 `os.Stdout.Close()` 先让父侧观察到「进程退出」，再延迟 1s 写 stderr marker 后退出——未修实现必拿不到 marker（确定性红），修后事件驱动等待必含 marker（与调度无关）。
- prove 5/5 绿：新契约 `-count=1` **ok**（另 `-count=3` ok 8.4s）/ 整包 `pkg/aisessions/chat` **ok 21.8s**（含既有 48KiB crash 契约回归）/ `pkg/agentrun` **ok 0.86s**（原始暴露面）/ 全仓 `go test ./...` **0 FAIL** / tsc **62 = 基线 62**；`go vet ./pkg/aisessions/chat/` **0 输出**。改后同款 6 并行 × 25 负载复跑 **6/6 ok、0 FAIL**。
- GitNexus：`impact handleProcessExit` / `drainStderr` 均报 **CRITICAL**（2935/2942 上游，`partial: true` 且候选 uid/filePath 为空——索引对这些方法名解析粗，Go 侧真实调用者只有 `NewSession` 里的 onExit 闭包），如实记录不豁免，以全仓 `go test ./...` 0 FAIL 背书；`detect-changes --scope all` 3 文件 11 符号 0 流程 **low**。
- 真机 ⏭ skipped（零 UI 面）；G7 留 nita = 推送后看 CI「Go unit tests」保持全绿（agentrun 不再复现）。

_（待补）_
