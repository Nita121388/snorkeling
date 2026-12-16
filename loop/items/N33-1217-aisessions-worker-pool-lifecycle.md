---
id: N33-1217-aisessions-worker-pool-lifecycle
title: "pkg/aisessions autoTitleQueue worker 池生命周期收口：TestQueueStartsBoundedPool 不再泄漏 goroutine 写 TempDir / 污染 sqliteFullInitCount"
type: bug
priority: P1
severity: S2
solution: fixed
status: released
origin: self
source: "第 33 轮 relay：第 32 轮头号线索（CI run 49878708894 实锤 + 本机并行负载可复现，两个 flaky 同根因）"
task: .trellis/tasks/12-17-aisessions-worker-pool-lifecycle
order: 100
touch: [pkg/aisessions/titleautogen.go, pkg/aisessions/generation_test.go]
rollback: "还原 titleautogen.go 的 stop/stopOnce/wg/stopped 四字段、shutdown、worker select 与 push stopped 分支（约 40 行），generation_test.go 去掉 defer q.shutdown()，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita-relay, at: "2026-12-16T19:27:59Z", note: "prove 5/5 绿；红证同 harness 6/6 FAIL→6/6 ok；真机 ⏭ skipped（零 UI 面），CI 复核留推送后"}
createdAt: "2026-12-16T19:24:36Z"
---

# pkg/aisessions autoTitleQueue worker 池生命周期收口：TestQueueStartsBoundedPool 不再泄漏 goroutine 写 TempDir / 污染 sqliteFullInitCount

## 背景

`autoTitleQueue` 是进程生命周期的常驻池但**没有生命周期终点**：`TestQueueStartsBoundedPool` 启动的 3 个 worker goroutine 永不退出，手动重试 `time.AfterFunc`（+2s/+5s）永远可再入队。测试侧后果（CI 实锤 run 49878708894）：

1. `t.TempDir()` 收尾 RemoveAll 时 worker 仍在写该目录的 SQLite（WAL 模式建 `-wal`/`-shm`）→ `TempDir RemoveAll cleanup: unlinkat ...: directory not empty`；
2. 泄漏 worker 的迟到重试在**后续测试的断言窗口**被唤醒，`q.newManager()` → `OpenSQLiteIndex` 对全包全局 `sqliteFullInitCount` 再 +1 → `TestSQLiteIndexInitFastPathAndPragmas` `expected 5 opens ... got 2`（run 49863958637）。

本机 6 并行进程负载（`-run 'TestQueueStartsBoundedPool|TestSQLiteIndexInitFastPathAndPragmas' -count=60 -cpu 1`）改前 **6/6 FAIL 且两个 flaky 同批复现**——同根因实证。修法：给池补 `stop`/`shutdown`（等 in-flight job 排干）、`push` 在 `stopped` 后拒绝入队（迟到的重试 AfterFunc 只动内存不再唤醒 I/O）；测试收尾 `defer q.shutdown()`。生产路径无人调 shutdown，语义零改动。

## 来源

- self：第 33 轮 relay 兑现第 32 轮头号线索（CI 实锤 + 本机可复现：`-count=50` 负载下必红）。

## 验收判据

- [ ] `bash -c 'cd /Users/nita/Primary/projects/snorkeling; rm -f /tmp/n33stress-*.log; for i in 1 2 3 4 5 6; do go test ./pkg/aisessions/ -run "TestQueueStartsBoundedPool|TestSQLiteIndexInitFastPathAndPragmas" -count=60 -cpu 1 > /tmp/n33stress-$i.log 2>&1 & done; wait; grep -l "^FAIL" /tmp/n33stress-*.log 2>/dev/null | wc -l | tr -d " "'` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/ -run 'TestQueueStartsBoundedPool' -count=150 -cpu 1 2>&1 | grep -c '^ok' | tr -d ' '` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/ -count=1 2>&1 | grep -c '^ok' | tr -d ' '` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/aisessions/ 2>&1 | wc -l | tr -d ' '` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N33-1217-aisessions-worker-pool-lifecycle.txt`（本机 4+6 并行进程负载，改前 `TestQueueStartsBoundedPool: TempDir RemoveAll ... directory not empty` 与 `TestSQLiteIndexInitFastPathAndPragmas: expected ... got 2` 多次同批出现）。
- 修法：`pkg/aisessions/titleautogen.go`（`autoTitleQueue` 增 `stop`/`stopOnce`/`wg`/`stopped` 四字段；`startWorkers` 惰性建 stop 通道并 `wg.Add`；`worker` 每轮先查 stop、阻塞等待改 select wake/stop；新增 `shutdown()`；`push` stopped 分支）+ `pkg/aisessions/generation_test.go`（`defer q.shutdown()`）。直构队列（无 worker）不受影响：`shutdown` 对 `stop == nil` 直接返回。
- GitNexus `impact autoTitleQueue` **LOW**（5 上游 / 1 直接 / 1 模块，0 流程：autoTitleWorker → EnqueueManualGeneration / enqueueAutoTitles → ScanListResult / AuditRetry）；索引落后 7 commits 已如实记录。
- prove 5/5 绿（2026-12-17T03:35Z 前后，见 gates/ledger）。
- 真机 ⏭ skipped：纯 Go 测试隔离修复，零 UI 面。
