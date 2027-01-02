---
id: N-1102e-headless-inflight
title: "scheduler inFlight 守卫只护 send 模式——headless/block 同任务并发 run 无守卫重叠 spawn agent 子进程（interval<run 时长）；守卫上提 RunTaskWithTrigger 全模式（F6 最小切片，计时器漂移语义留拍板）——scout F6（72%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 145 轮 relay：scout scheduledtask/hero 深读候选 F6 最小切片（72%），主链路红证实测（并发进入 executor）"
task: 01-02-1102e-headless-inflight
order: 100
touch: [pkg/scheduler/runner.go, pkg/scheduler/runner_headless_inflight_test.go]
rollback: "守卫退回 runSend 内即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 25, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T08:47:17Z"
---

# scheduler inFlight 守卫只护 send 模式——headless/block 同任务并发 run 无守卫重叠 spawn agent 子进程（interval<run 时长）；守卫上提 RunTaskWithTrigger 全模式（F6 最小切片，计时器漂移语义留拍板）——scout F6（72%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 145 轮 relay：scout scheduledtask/hero 深读候选 F6 最小切片（72%），主链路红证实测（并发进入 executor）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -run TestRunTaskHeadlessInFlightSkipped -v 2>&1 | grep -c -- "--- PASS: TestRunTaskHeadlessInFlightSkipped"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -run TestRunTaskSendInFlightSkipped -v 2>&1 | grep -c -- "--- PASS: TestRunTaskSendInFlightSkipped"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/scheduler/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
