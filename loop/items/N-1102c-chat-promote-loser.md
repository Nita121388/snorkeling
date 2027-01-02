---
id: N-1102c-chat-promote-loser
title: "chat Manager.PromoteSession realKey 已占用时泄漏 loser 会话——不入 map 也不 Close：子进程+readLoop+stderr goroutine 进程级泄漏（sweeper 不可见），别名还指向 winner 而调用方持有 orphan——scout B3（75%）"
type: bug
priority: P2
severity: S2
solution: by-design
status: open
origin: self
source: "2027-01-02 第 129 轮 relay：scout aisessions chat 深读候选 B3（75%），主链路双管道红证实测（loser state idle 泄漏）"
task: 01-02-1102c-chat-promote-loser
order: 100
touch: [pkg/aisessions/chat/manager.go, pkg/aisessions/chat/manager_promote_loser_test.go]
rollback: "删掉 loser Close 即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T05:53:45Z"
---

# chat Manager.PromoteSession realKey 已占用时泄漏 loser 会话——不入 map 也不 Close：子进程+readLoop+stderr goroutine 进程级泄漏（sweeper 不可见），别名还指向 winner 而调用方持有 orphan——scout B3（75%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 129 轮 relay：scout aisessions chat 深读候选 B3（75%），主链路双管道红证实测（loser state idle 泄漏）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -run TestPromoteSessionClosesLoserWhenRealKeyOccupied -v 2>&1 | grep -c -- "--- PASS: TestPromoteSessionClosesLoserWhenRealKeyOccupied"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/aisessions/chat/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
