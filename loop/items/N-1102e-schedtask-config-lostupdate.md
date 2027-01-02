---
id: N-1102e-schedtask-config-lostupdate
title: "scheduledtask 设置读改写丢更新：5 个变更点 load→改→SetBaseConfigValue 无锁覆盖写入（红证 8 并发只存 1/8）——创建成功重启消失/删除复活/run meta 丢失；SetBaseConfigValue 错误被吞——scout F1（85%）"
type: bug
priority: P1
severity: S1
status: open
origin: self
source: "2027-01-02 第 144 轮 relay：scout scheduledtask/hero 深读候选 F1（85%），主链路并发红证 -count=3 确定性（1/8）"
task: 01-02-1102e-schedtask-config-lostupdate
order: 100
touch: [pkg/wshrpc/wshserver/scheduledtask.go, pkg/wshrpc/wshserver/scheduledtask_concurrent_test.go]
rollback: "删掉 schedTaskMu 即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T08:31:57Z"
---

# scheduledtask 设置读改写丢更新：5 个变更点 load→改→SetBaseConfigValue 无锁覆盖写入（红证 8 并发只存 1/8）——创建成功重启消失/删除复活/run meta 丢失；SetBaseConfigValue 错误被吞——scout F1（85%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 144 轮 relay：scout scheduledtask/hero 深读候选 F1（85%），主链路并发红证 -count=3 确定性（1/8）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -run TestScheduledTaskCreateConcurrentNoLostUpdate -count=3 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/wshrpc/wshserver/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
