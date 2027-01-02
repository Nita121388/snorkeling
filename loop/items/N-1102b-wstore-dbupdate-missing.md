---
id: N-1102b-wstore-dbupdate-missing
title: "wstore DBUpdate 命中 0 行静默成功：tx.GetInt 吞 ErrNoRows 返 0——调用方对象 version 被改 0 + 广播幽灵 Update 事件（objectservice check-then-act 并发删除窗口放大）——scout wstore 候选2（80%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 123 轮 relay：scout wstore 深读候选 2（80%），主链路真库红证实测（nil 静默成功 + version 改 0）"
task: 01-02-1102b-wstore-dbupdate-missing
order: 100
touch: [pkg/wstore/wstore_dbops.go, pkg/wstore/wstore_dbupdate_missing_test.go]
rollback: "还原 DBUpdate 闭包为 tx.GetInt 即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 25, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T03:15:27Z"
---

# wstore DBUpdate 命中 0 行静默成功：tx.GetInt 吞 ErrNoRows 返 0——调用方对象 version 被改 0 + 广播幽灵 Update 事件（objectservice check-then-act 并发删除窗口放大）——scout wstore 候选2（80%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 123 轮 relay：scout wstore 深读候选 2（80%），主链路真库红证实测（nil 静默成功 + version 改 0）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wstore/ -run TestDBUpdateMissingOIDReturnsError -v 2>&1 | grep -c -- "--- PASS: TestDBUpdateMissingOIDReturnsError"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wstore/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go build ./pkg/... && echo BUILDOK` → `BUILDOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/objectservice/ ./pkg/wcore/ -count=1 2>&1 | grep -c "^ok"` → `2`

## 记录

_（待补）_
