---
id: N-1102-swatch-queue-overflow-bound
title: "sessionwatch Watch.enqueue 溢出分支净增 1：drop 1 + gap 1 + ev 1，队列每次溢出涨 1，WatchQueueCap=100 有界承诺失效（慢 notify 下无界内存增长+gap 刷屏）——scout sessionwatch B2（85%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 118 轮 relay：scout sessionwatch 深读候选 B2（85%），主链路确定性红证实测 len=150 > cap=100（溢出净增+1）"
task: 01-02-swatch-queue-overflow-bound
order: 100
touch: [pkg/sessionwatch/deliver.go, pkg/sessionwatch/deliver_overflow_bound_test.go]
rollback: "还原溢出分支的循环即可回到改前（红证测试可保留或随包删除）"
budget: {minutes: 25, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T01:44:33Z"
---

# sessionwatch Watch.enqueue 溢出分支净增 1：drop 1 + gap 1 + ev 1，队列每次溢出涨 1，WatchQueueCap=100 有界承诺失效（慢 notify 下无界内存增长+gap 刷屏）——scout sessionwatch B2（85%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 118 轮 relay：scout sessionwatch 深读候选 B2（85%），主链路确定性红证实测 len=150 > cap=100（溢出净增+1）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -run TestEnqueueOverflowKeepsQueueBounded -v 2>&1 | grep -c -- "--- PASS: TestEnqueueOverflowKeepsQueueBounded"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -count=3 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/sessionwatch/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
