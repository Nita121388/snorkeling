---
id: N-1102d-createblock-orphan
title: "wshserver CreateBlockCommand 错误路径泄漏孤儿块：CreateBlock 提交后 invalid target action/replace 删块失败/layout queue 失败三分支不回滚——块在 DB 与 tab.BlockIds 但永无 layout action（blocks list 幽灵 + block open --wait 永等）——scout wcore 候选1（75%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 135 轮 relay：scout wcore/blockservice 深读候选 1（75%），主链路真库红证（先修一次假绿：BlockDef 缺 view；真红 1 孤儿块残留）"
task: 01-02-1102d-createblock-orphan
order: 100
touch: [pkg/wshrpc/wshserver/wshserver.go, pkg/wshrpc/wshserver/createblock_orphan_test.go]
rollback: "删掉 defer 回滚即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T07:16:54Z"
---

# wshserver CreateBlockCommand 错误路径泄漏孤儿块：CreateBlock 提交后 invalid target action/replace 删块失败/layout queue 失败三分支不回滚——块在 DB 与 tab.BlockIds 但永无 layout action（blocks list 幽灵 + block open --wait 永等）——scout wcore 候选1（75%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 135 轮 relay：scout wcore/blockservice 深读候选 1（75%），主链路真库红证（先修一次假绿：BlockDef 缺 view；真红 1 孤儿块残留）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -run TestCreateBlockCommandInvalidTargetLeavesNoOrphan -v 2>&1 | grep -c -- "--- PASS: TestCreateBlockCommandInvalidTargetLeavesNoOrphan"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/wshrpc/wshserver/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
