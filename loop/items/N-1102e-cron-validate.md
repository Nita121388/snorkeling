---
id: N-1102e-cron-validate
title: "cron 表达式非法字段静默变通配/默认：expandField 越界过滤+空回退全范围、parseOrMin 垃圾返最小值——cron:60 9 * * * 被接受展开为每分钟 firehose——scout F2（85%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 140 轮 relay：scout scheduledtask/hero 深读候选 F2（85%），主链路红证实测（7 组非法全被接受）"
task: 01-02-1102e-cron-validate
order: 100
touch: [pkg/scheduler/cronexpr.go, pkg/scheduler/cronexpr_invalid_test.go]
rollback: "还原 expandField/parseOrMin 签名即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T08:03:56Z"
---

# cron 表达式非法字段静默变通配/默认：expandField 越界过滤+空回退全范围、parseOrMin 垃圾返最小值——cron:60 9 * * * 被接受展开为每分钟 firehose——scout F2（85%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 140 轮 relay：scout scheduledtask/hero 深读候选 F2（85%），主链路红证实测（7 组非法全被接受）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -run TestParseScheduleSpecRejectsInvalidCronFields -v 2>&1 | grep -c -- "--- PASS: TestParseScheduleSpecRejectsInvalidCronFields"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/scheduler/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/scheduler/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
