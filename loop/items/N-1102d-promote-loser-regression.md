---
id: N-1102d-promote-loser-regression
title: "[回归 revert 第129轮] PromoteSession Close loser 过激：agentrun Start 也走 PromoteSession，run 自持的 transient 会话被误关——TestChainBudgetStartRejectsDepth16 / TestAgentRunEvictsDeadStatesAtResidentCap 双红；loser 归 caller 所有（agentrun run.Close sess.Close() 直关），非泄漏"
type: bug
priority: P1
severity: S1
status: open
origin: self
source: "2027-01-02 第 132b 轮 relay：主链路全量守卫采数抓到第 129 轮回归（agentrun 两测试确定性双红），B3 重判 by-design（caller 持有并负责关闭 loser）"
task: 01-02-1102d-promote-loser-regression
order: 100
touch: [pkg/aisessions/chat/manager.go, pkg/aisessions/chat/manager_promote_loser_test.go]
rollback: "重新加回 loser Close 即回到 HEAD（但 agentrun 双红恢复）"
budget: {minutes: 15, retries: 1}
releaseCandidate: false
createdAt: "2027-01-02T06:30:07Z"
---

# [回归 revert 第129轮] PromoteSession Close loser 过激：agentrun Start 也走 PromoteSession，run 自持的 transient 会话被误关——TestChainBudgetStartRejectsDepth16 / TestAgentRunEvictsDeadStatesAtResidentCap 双红；loser 归 caller 所有（agentrun run.Close sess.Close() 直关），非泄漏

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 132b 轮 relay：主链路全量守卫采数抓到第 129 轮回归（agentrun 两测试确定性双红），B3 重判 by-design（caller 持有并负责关闭 loser）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentrun/ -run "TestChainBudgetStartRejectsDepth16|TestAgentRunEvictsDeadStatesAtResidentCap" -count=3 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentrun/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/agentrun/ ./pkg/aisessions/chat/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
