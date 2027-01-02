---
id: N-1102d-layout-lostupdate
title: "wcore QueueLayoutAction 读改写跨两事务非原子：RPC 并发丢 action（红证 8 writer×4 丢 24/32）——块已建但 layout 永无 insert（幽灵块/block open --wait 永等 layout-not-applied）——scout wcore 候选2（75%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 136 轮 relay：scout wcore/blockservice 深读候选 2（75%），主链路并发红证 -count=3 确定性（丢 24/32）"
task: 01-02-1102d-layout-lostupdate
order: 100
touch: [pkg/wcore/layout.go, pkg/wcore/layout_lostupdate_test.go]
rollback: "还原 QueueLayoutAction 为两事务读改写即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T07:24:27Z"
---

# wcore QueueLayoutAction 读改写跨两事务非原子：RPC 并发丢 action（红证 8 writer×4 丢 24/32）——块已建但 layout 永无 insert（幽灵块/block open --wait 永等 layout-not-applied）——scout wcore 候选2（75%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 136 轮 relay：scout wcore/blockservice 深读候选 2（75%），主链路并发红证 -count=3 确定性（丢 24/32）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wcore/ -run TestQueueLayoutActionConcurrentNoLostUpdate -count=3 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wcore/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/wcore/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
