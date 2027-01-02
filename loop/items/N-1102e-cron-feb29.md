---
id: N-1102e-cron-feb29
title: "NextCronTime 366 天搜索窗口拒绝合法 Feb-29 cron（0 0 29 2 *）——ParseScheduleSpec 带日期依赖、AddTask 静默不插；分钟级 2.1M 循环改日级扫描（8 年覆盖世纪边界）——scout F3（80%）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 143 轮 relay：scout scheduledtask/hero 深读候选 F3（80%），主链路红证实测（Feb-29 解析失败）"
task: 01-02-1102e-cron-feb29
order: 100
touch: [pkg/scheduler/cronexpr.go, pkg/scheduler/cronexpr_feb29_test.go]
rollback: "还原分钟级搜索循环即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T08:23:58Z"
---

# NextCronTime 366 天搜索窗口拒绝合法 Feb-29 cron（0 0 29 2 *）——ParseScheduleSpec 带日期依赖、AddTask 静默不插；分钟级 2.1M 循环改日级扫描（8 年覆盖世纪边界）——scout F3（80%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 143 轮 relay：scout scheduledtask/hero 深读候选 F3（80%），主链路红证实测（Feb-29 解析失败）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -run TestNextCronTimeHandlesFeb29 -v 2>&1 | grep -c -- "--- PASS: TestNextCronTimeHandlesFeb29"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/scheduler/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
