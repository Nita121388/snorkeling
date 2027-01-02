---
id: N-1102-swatch-dag-escalation-delivery
title: "sessionwatch DAG 升级分支投递失败仍标终止态：failed_escalated 落盘但人审记录从未创建（enqueue err 被吞 / nil seam 静默成功），重放跳过终止态致高风险升级不可恢复丢失——违反自身 stays armed 契约——scout B1（85%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 120 轮 relay：scout sessionwatch 深读候选 B1（85%），主链路红证 2 子用例双红实测（failed_escalated 落盘 + nil seam 静默）"
task: 01-02-swatch-dag-escalation-delivery
order: 100
touch: [pkg/sessionwatch/dag.go, pkg/sessionwatch/dag_escalation_delivery_test.go]
rollback: "还原升级分支到改前即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 25, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T02:01:44Z"
---

# sessionwatch DAG 升级分支投递失败仍标终止态：failed_escalated 落盘但人审记录从未创建（enqueue err 被吞 / nil seam 静默成功），重放跳过终止态致高风险升级不可恢复丢失——违反自身 stays armed 契约——scout B1（85%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 120 轮 relay：scout sessionwatch 深读候选 B1（85%），主链路红证 2 子用例双红实测（failed_escalated 落盘 + nil seam 静默）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -run TestSessionDAGEscalationDeliveryErrorStaysArmed -v 2>&1 | grep -c -- "--- PASS"` → `3`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -count=3 -run "TestSessionDAG" 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/sessionwatch/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
