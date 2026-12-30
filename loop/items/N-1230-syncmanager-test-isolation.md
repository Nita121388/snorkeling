---
id: N-1230-syncmanager-test-isolation
title: "syncmanager 测试 setup 漏重置全局 lastRunError：TestRecordRunOutcomeTreatsAlreadyRunningAsBenign 在 -count>1 下跨迭代红（本包自身写入的 pull: boom 残留污染下一迭代良性断言）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-30 第 85 轮 relay：go test ./pkg/... -count=3 压力采数发现（84 包 ok、syncmanager 3 FAIL 中 2 个为该用例迭代 2/3）"
task: 12-30-syncmanager-test-isolation
order: 100
touch: [pkg/syncmanager/syncmanager_test.go]
rollback: "还原 setup(t) 的 lastRunError 重置一行，零产品改动"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T10:54:14Z"
---

# syncmanager 测试 setup 漏重置全局 lastRunError：TestRecordRunOutcomeTreatsAlreadyRunningAsBenign 在 -count>1 下跨迭代红（本包自身写入的 pull: boom 残留污染下一迭代良性断言）

## 背景

setup(t) 重置了 engine/lastError/lastRunAt/lastResult 但漏了 lastRunError（GetStatus().LastError=firstNonEmpty(lastRunError,lastError)）。该测试末段写入 lastRunError=pull: boom 后，-count>1 下一迭代的良性断言 status.LastError != 直接读到残留而红。同第 80 轮 sessionwatch flaky 形态：测试隔离缺口，产品零改动。

## 来源

- self：2026-12-30 第 85 轮 relay：go test ./pkg/... -count=3 压力采数发现（84 包 ok、syncmanager 3 FAIL 中 2 个为该用例迭代 2/3）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/syncmanager/ -count=3 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/syncmanager/ -run TestRecordRunOutcomeTreatsAlreadyRunningAsBenign -count=5 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/syncmanager/ && echo VETOK` → `VETOK`

## 记录

- 红证：`loop/red/N-1230-syncmanager-test-isolation.txt`——`go test ./pkg/syncmanager/ -run TestRecordRunOutcomeTreatsAlreadyRunningAsBenign -count=3` 在未修实现上确定性红：迭代 1 PASS、迭代 2/3 FAIL（syncmanager_test.go:455 `benign collision must not record an error, got "pull: boom"`）。
- 根因：`setup(t)` 重置 engine/lastError/lastRunAt/lastResult 但漏 `lastRunError`；本测试末段 `recordRunOutcome(..., errors.New("pull: boom"))` 写入的 lastRunError 跨迭代残留，下一迭代 `currentStatusLocked().LastError = firstNonEmpty(lastRunError, lastError)` 非空。
- 修法（`pkg/syncmanager/syncmanager_test.go`，+1 行）：`setup(t)` 加 `lastRunError = ""`。产品零改动。
- prove 3/3 绿：syncmanager -count=3 ok / 该用例 -count=5 ok / vet 0；全仓 `go test ./pkg/... -count=3` 双跑 0 FAIL。
- 边界：仅 `-count>1` 跨迭代隔离问题（单次 `go test ./...` 与 CI 不受影响），无产品行为变化；G7 ⏭ skipped（纯测试隔离）。

