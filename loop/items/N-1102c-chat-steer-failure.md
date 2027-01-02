---
id: N-1102c-chat-steer-failure
title: "chat Session.PromptWithOptions steer/followUp 失败误清 active 翻 Idle——原 turn 仍在 agent 上跑：idle sweeper 10m 后回收活会话 + 下条 prompt 走错方法——scout B1（85%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 127 轮 relay：scout aisessions chat 深读候选 B1（85%），主链路纯管道红证实测（rejected steer 翻 idle）"
task: 01-02-1102c-chat-steer-failure
order: 100
touch: [pkg/aisessions/chat/session.go, pkg/aisessions/chat/session_steer_failure_test.go]
rollback: "删掉 wasActive 判别即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T05:11:41Z"
---

# chat Session.PromptWithOptions steer/followUp 失败误清 active 翻 Idle——原 turn 仍在 agent 上跑：idle sweeper 10m 后回收活会话 + 下条 prompt 走错方法——scout B1（85%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 127 轮 relay：scout aisessions chat 深读候选 B1（85%），主链路纯管道红证实测（rejected steer 翻 idle）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -run TestPromptSteerFailureKeepsActiveTurn -v 2>&1 | grep -c -- "--- PASS: TestPromptSteerFailureKeepsActiveTurn"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/aisessions/chat/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
