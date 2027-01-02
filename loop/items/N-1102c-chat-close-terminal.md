---
id: N-1102c-chat-close-terminal
title: "chat Session.Close 在 turn 进行中不发终态事件：handleProcessExit 对 StateClosed 早退——SSE handler 的 turnDone 永不关闭，ChatClose 关会话时 HTTP handler 永久阻塞前端 spinner——scout B8（70%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 131 轮 relay：scout aisessions chat 深读候选 B8（70%），主链路纯管道红证实测（2s 无终态事件）"
task: 01-02-1102c-chat-close-terminal
order: 100
touch: [pkg/aisessions/chat/session.go, pkg/aisessions/chat/session_close_terminal_test.go]
rollback: "删掉早退分支的 active 补偿即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T06:09:21Z"
---

# chat Session.Close 在 turn 进行中不发终态事件：handleProcessExit 对 StateClosed 早退——SSE handler 的 turnDone 永不关闭，ChatClose 关会话时 HTTP handler 永久阻塞前端 spinner——scout B8（70%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 131 轮 relay：scout aisessions chat 深读候选 B8（70%），主链路纯管道红证实测（2s 无终态事件）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -run TestCloseDuringActiveTurnPublishesTerminalEvent -v 2>&1 | grep -c -- "--- PASS: TestCloseDuringActiveTurnPublishesTerminalEvent"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/aisessions/chat/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
