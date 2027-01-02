---
id: N-1101-agentrun-replay-state
title: "agentrun 恢复会话 Start 重放历史事件驱动状态机：重放 TurnEnd 先于新 prompt 把 Sending 翻 Idle——伪「会话完成」通知 + prompt 拒绝时 Error 状态被吞（零值快照）——scout C2（75%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-01 第 113 轮 relay：scout agentcontrol/agentrun 深读候选 C2（75%），主链路红证测试 2 用例双 FAIL（idle 翻转 + 零值快照）"
task: 01-02-agentrun-replay-state
order: 100
touch: [pkg/agentrun/manager.go, pkg/agentrun/manager_replay_state_test.go]
rollback: "还原重放循环到 m.handleEvent 即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T00:47:22Z"
---

# agentrun 恢复会话 Start 重放历史事件驱动状态机：重放 TurnEnd 先于新 prompt 把 Sending 翻 Idle——伪「会话完成」通知 + prompt 拒绝时 Error 状态被吞（零值快照）——scout C2（75%）

## 背景

_（待补）_

## 来源

- self：2027-01-01 第 113 轮 relay：scout agentcontrol/agentrun 深读候选 C2（75%），主链路红证测试 2 用例双 FAIL（idle 翻转 + 零值快照）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentrun/ -run TestAgentRun_ResumedStart -v 2>&1 | grep -c -- "--- PASS"` → `2`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentrun/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentrun/ -count=3 -run TestAgentRun 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/agentrun/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
