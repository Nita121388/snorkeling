---
id: F-1213-chat-headless-foundation
title: "无头 Agent 底座 Pack 1：chat sweeper 防误杀 / stderr 捕获 / 事件环与原子 Attach / SSE follow 与 detachOnDisconnect"
type: feature
priority: P1
status: open
origin: self
source: "nita 2026-12-13 确认 D1-D5 全按推荐；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 1"
task: 12-13-f-1213-chat-headless-foundation
order: 100
touch: [pkg/aisessions/chat/events.go, pkg/aisessions/chat/manager.go, pkg/aisessions/chat/session.go, pkg/aisessions/chat/headless_foundation_test.go, pkg/service/aisessionsservice/chatsse.go, pkg/service/aisessionsservice/chatsse_follow_test.go, design/plans/agent-headless-runtime-2026-12-13.md, HANDOFF.md]
rollback: "纯向后兼容字段（ChatEvent.Seq / AISessionsChatRequest.Follow/SinceSeq/DetachOnDisconnect 均 omitempty，默认行为与 HEAD 一致），无持久化无迁移，单 commit revert 即可回滚。"
budget: {minutes: 120, retries: 2}
releaseCandidate: false
createdAt: "2026-12-13T07:10:20Z"
---

# 无头 Agent 底座 Pack 1：chat sweeper 防误杀 / stderr 捕获 / 事件环与原子 Attach / SSE follow 与 detachOnDisconnect

## 背景

pkg/aisessions/chat 已实现 pi --mode rpc 无头直连，但存在 3 处底座阻断：sweepOnce 不检查 StateRunning 会误杀静默长工具；Session 无事件环形缓冲与 stderr 尾部捕获；chatsse.go 断开连接即 Abort 无法后台静默运行。本包先加固底座并暴露 SSE follow/detach 语义，保持旧 GUI 聊天默认行为零回归。

## 来源

- self：nita 2026-12-13 确认 D1-D5 全按推荐；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 1

## 验收判据

- [ ] `go test ./pkg/aisessions/chat/ -run TestHeadlessFoundation -count=1 && echo CHAT_HEADLESS_OK` → `CHAT_HEADLESS_OK`
- [ ] `go test ./pkg/aisessions/chat/ -count=1 && echo CHAT_ALL_OK` → `CHAT_ALL_OK`
- [ ] `go test ./pkg/service/aisessionsservice/ -run TestChatStreamHandler_ -count=1 && echo CHATSSE_OK` → `CHATSSE_OK`
- [ ] `go vet ./pkg/aisessions/chat/... ./pkg/service/aisessionsservice/... && echo VET_OK` → `VET_OK`

## 记录

_（待补）_
