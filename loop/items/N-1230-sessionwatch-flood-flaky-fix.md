---
id: N-1230-sessionwatch-flood-flaky-fix
title: "TestFloodCoalescesWithoutDrops 负载敏感 flaky 收口：push 的 runtime.Gosched 换成等队列腾位（watch 队列 cap 100，worker 未被调度时 280 次推送溢出丢 12 事件）"
type: bug
priority: P3
severity: S3
status: open
origin: self
source: "2026-12-30 第 80 轮 relay：性能守卫全仓 go test 采数时实测转红（dropped=12 want 0），隔离复跑 10/10 绿确认 flaky"
task: 12-30-sessionwatch-flood-flaky-fix
order: 100
touch: [pkg/sessionwatch/sessionwatch_test.go]
rollback: "git revert 单 commit（纯测试加固，产品零改动）"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T05:35:50Z"
---

# TestFloodCoalescesWithoutDrops 负载敏感 flaky 收口：push 的 runtime.Gosched 换成等队列腾位（watch 队列 cap 100，worker 未被调度时 280 次推送溢出丢 12 事件）

## 背景

_（待补）_

## 来源

- self：2026-12-30 第 80 轮 relay：性能守卫全仓 go test 采数时实测转红（dropped=12 want 0），隔离复跑 10/10 绿确认 flaky

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -run TestFloodCoalescesWithoutDrops -count=10 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && env GOMAXPROCS=1 go test ./pkg/sessionwatch/ -run TestFloodCoalescesWithoutDrops -count=5 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -count=1 2>&1 | tail -1 | grep -c ok` → `1`

## 记录

- 红证：`loop/red/N-1230-sessionwatch-flood-flaky-fix.txt`——2026-12-30 13:15 全仓 `go test ./...` 重载首跑实测 `--- FAIL: TestFloodCoalescesWithoutDrops: dropped = 12, want 0`；同测试隔离 `-count=10` 十连绿、整包与全仓复跑全绿 → 负载敏感 flaky 实锤（N37 同款「只在环境重载时现形」形态）。
- 根因：测试 push 的 `runtime.Gosched()` 只是让出当前 P，重载机器上不保证 worker goroutine 被调度；280 次推送 × 队列 cap 100 → enqueue 溢出丢最旧同会话事件（产品侧有界队列+gap 合成是设计背压，**产品零改动**）。
- 修法（仅测试）：push 后 `waitQueueHeadroom(10)`——等全部 active watch 的队列深度回落到 `WatchQueueCap-10` 以下再推下一条（锁序与生产一致：r.mu 快照 → w.mu 读深度）；worker 5s 未排水则明确 t.Fatal（区分真故障与 flaky）。flood 语义不变：debounce 是假时钟窗口，真实排水快慢不影响所有事件落在同一窗口内。
- prove 3/3 绿：`-count=10` ok 3.291s / `GOMAXPROCS=1 -count=5` ok 0.218s / 整包 ok 2.658s；主链路亲测全仓 `go test ./...` **88 包 0 FAIL**；vet 0。

_（待补）_
