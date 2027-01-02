---
id: N-1102e-runnow-silent-success
title: "scheduler RunNow 对未知/禁用任务静默成功——AddTask 不记录 disabled（无 entry 天然 not found）→ run-now 返回 ok 但什么都不发生（无错误无记录无日志）——scout F4（78%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 142 轮 relay：scout scheduledtask/hero 深读候选 F4（78%），主链路红证实测（unknown 返回 nil）"
task: 01-02-1102e-runnow-silent-success
order: 100
touch: [pkg/scheduler/scheduler.go, pkg/scheduler/scheduler_runnow_test.go]
rollback: "删掉 disabledTasks 记录与错误返回即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T08:16:39Z"
---

# scheduler RunNow 对未知/禁用任务静默成功——AddTask 不记录 disabled（无 entry 天然 not found）→ run-now 返回 ok 但什么都不发生（无错误无记录无日志）——scout F4（78%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 142 轮 relay：scout scheduledtask/hero 深读候选 F4（78%），主链路红证实测（unknown 返回 nil）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -run TestRunNowUnknownOrDisabledReturnsError -v 2>&1 | grep -c -- "--- PASS: TestRunNowUnknownOrDisabledReturnsError"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/scheduler/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
