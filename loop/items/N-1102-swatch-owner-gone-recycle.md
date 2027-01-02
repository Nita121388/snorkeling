---
id: N-1102-swatch-owner-gone-recycle
title: "sessionwatch owner-dead 回收 nil-controller 分支反转：块已删除（st==nil）被判 running，3 次失败早回收永不触发，watch 每次退避重试死目标烧唤醒预算 30min——scout sessionwatch B4（75%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 117 轮 relay：scout sessionwatch 深读候选 B4（75%），主链路行为保持抽取 + 红证测试实测 FAIL（st==nil 判 running）"
task: 01-02-swatch-owner-gone-recycle
order: 100
touch: [pkg/wshrpc/wshserver/sessionwatch.go, pkg/wshrpc/wshserver/sessionwatch_recycle_test.go]
rollback: "还原 sourceRunningForRecycle 返回式即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T01:29:43Z"
---

# sessionwatch owner-dead 回收 nil-controller 分支反转：块已删除（st==nil）被判 running，3 次失败早回收永不触发，watch 每次退避重试死目标烧唤醒预算 30min——scout sessionwatch B4（75%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 117 轮 relay：scout sessionwatch 深读候选 B4（75%），主链路行为保持抽取 + 红证测试实测 FAIL（st==nil 判 running）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -run TestSourceRunningForRecycleBlockGoneIsDead -v 2>&1 | grep -c -- "--- PASS: TestSourceRunningForRecycleBlockGoneIsDead"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/wshrpc/wshserver/ ./pkg/sessionwatch/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
