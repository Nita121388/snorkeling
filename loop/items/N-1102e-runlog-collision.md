---
id: N-1102e-runlog-collision
title: "scheduler writeRunLog 同秒文件名碰撞静默覆盖：秒级时间戳 + os.WriteFile 截断——同秒两次 run（run-now+定时/双击）第二份覆盖第一份输出——scout F8（72%）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 141 轮 relay：scout scheduledtask/hero 深读候选 F8（72%），主链路红证实测（同秒同路径覆盖）"
task: 01-02-1102e-runlog-collision
order: 100
touch: [pkg/scheduler/runner.go, pkg/scheduler/runner_log_collision_test.go]
rollback: "还原秒级文件名+WriteFile 即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 15, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T08:11:47Z"
---

# scheduler writeRunLog 同秒文件名碰撞静默覆盖：秒级时间戳 + os.WriteFile 截断——同秒两次 run（run-now+定时/双击）第二份覆盖第一份输出——scout F8（72%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 141 轮 relay：scout scheduledtask/hero 深读候选 F8（72%），主链路红证实测（同秒同路径覆盖）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -run TestWriteRunLogSameSecondNoCollision -v 2>&1 | grep -c -- "--- PASS: TestWriteRunLogSameSecondNoCollision"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/scheduler/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
