# pkg/aisessions 测试隔离收口：autoTitleQueue worker 池生命周期

## 问题（CI 实锤 + 本机可复现）

`pkg/aisessions` 两个 flaky 同根因，`TestQueueStartsBoundedPool`（`generation_test.go:150`）是污染源：

1. **CI run 49878708894**：`TempDir RemoveAll cleanup: unlinkat ...: directory not empty` —— 用例 `t.TempDir()` 收尾 RemoveAll 时，`autoTitleWorker()` 启动的 3 个 worker goroutine 仍在往该临时目录写 SQLite（WAL 模式 `journal_mode=WAL` 会建 `-wal`/`-shm` 文件）。用例只在 `pending == 0`（pop 时刻）就返回，`runOne` 的建库 DDL 还在飞。
2. **CI run 49863958637 / 49878708894**：`TestSQLiteIndexInitFastPathAndPragmas` `expected 5 opens ... got 2` —— 同一批泄漏 worker 永不退出，手动重试 `time.AfterFunc`（+2s/+5s）在**后续测试的断言窗口内**被唤醒，`q.newManager()` → `OpenSQLiteIndex` 对全仓全局 `sqliteFullInitCount` 再 +1。两个 flaky 在本机并行负载下可**同时**复现（红证 `loop/red/N33-1217-aisessions-worker-pool-lifecycle.txt`）。

根因：`autoTitleQueue` 是进程生命周期的常驻池，但**没有生命周期终点**——测试里启动的 worker 永不退出、重试 AfterFunc 永远可再入队。

## 修法（产品侧补生命周期，测试侧收尾排干）

`pkg/aisessions/titleautogen.go`：

- `autoTitleQueue` 增加 `stop chan struct{}`、`stopOnce sync.Once`、`wg sync.WaitGroup`、`stopped bool`（mu 保护）。
- `startWorkers` 惰性建 stop 通道，`wg.Add(1)` 后再 `go q.worker()`。
- `worker` 循环：每轮先查 `stop`（select/default），阻塞等待改为 `select { wake / stop }`，收到 stop 即 return（`defer q.wg.Done()`）。
- `shutdown()`：`stopOnce` 关 stop + 置 `stopped`，`wg.Wait()` 等 in-flight job 与收尾 pacing sleep 排干；`stop == nil`（未启动池的直构队列）直接返回。
- `push` 在 `stopped` 后拒绝入队：测试收尾后迟到的重试 AfterFunc 只动内存，不再唤醒任何 I/O。
- 非停止路径行为零改动（poke/pop/runOne/重试/状态发布不动）。

`pkg/aisessions/generation_test.go`：`TestQueueStartsBoundedPool` 取得 `q` 后 `defer q.shutdown()`（先于 TempDir cleanup 与注册表还原执行）。

## 判据（命令 → 期望输出）

1. `go test ./pkg/aisessions/ -run 'TestQueueStartsBoundedPool|TestSQLiteIndexInitFastPathAndPragmas' -count=60 -cpu 1`（6 并行进程负载）→ 改前 6/6 FAIL（directory not empty / got 2），改后 6/6 `ok`。
2. `go test ./pkg/aisessions/ -run 'TestQueueStartsBoundedPool' -count=150 -cpu 1`（并行负载）→ 改前 FAIL，改后 `ok`。
3. `go test ./pkg/aisessions/ -count=1` → `ok`（整包回归）。
4. `go vet ./pkg/aisessions/` → 无输出。
5. `node scripts/check-tsc-baseline.mjs` → 62 = 基线 62（未触前端，独立复核）。

## 影响面

GitNexus `impact autoTitleQueue` **LOW**（5 上游 / 1 直接 / 1 模块，0 流程）：autoTitleWorker → EnqueueManualGeneration / enqueueAutoTitles → ScanListResult / AuditRetry。改动为纯增量生命周期钩子，生产路径（进程常驻、无人调 shutdown）语义不变。
