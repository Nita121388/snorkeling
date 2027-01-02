---
id: N-1102b-wstore-withtx-panic
title: "wstore WithTx/WithTxRtn panic 时误 Commit ctx 更新帧：txwrap 已 Rollback DB 但外层 defer 只看命名返回值（panic 时恒 nil）——幽灵 update/delete 事件广播给前端——scout wstore 候选3（70%）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 124 轮 relay：scout wstore 深读候选 3（70%），主链路真库红证实测（幽灵 update 泄入父帧）"
task: 01-02-1102b-wstore-withtx-panic
order: 100
touch: [pkg/wstore/wstore_dbsetup.go, pkg/wstore/wstore_withtx_panic_test.go]
rollback: "删掉 defer 的 recover 分支即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T03:33:12Z"
---

# wstore WithTx/WithTxRtn panic 时误 Commit ctx 更新帧：txwrap 已 Rollback DB 但外层 defer 只看命名返回值（panic 时恒 nil）——幽灵 update/delete 事件广播给前端——scout wstore 候选3（70%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 124 轮 relay：scout wstore 深读候选 3（70%），主链路真库红证实测（幽灵 update 泄入父帧）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wstore/ -run TestWithTxPanicRollsBackCtxUpdates -v 2>&1 | grep -c -- "--- PASS: TestWithTxPanicRollsBackCtxUpdates"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wstore/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go build ./pkg/... && echo BUILDOK` → `BUILDOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/objectservice/ ./pkg/wcore/ -count=1 2>&1 | grep -c "^ok"` → `2`

## 记录

_（待补）_
