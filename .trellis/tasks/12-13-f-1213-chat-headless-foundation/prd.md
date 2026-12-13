> **Confirmed: 2026-12-13 @nita**

# 无头 Agent 底座 Pack 1：chat sweeper 防误杀 / stderr 捕获 / 事件环与原子 Attach / SSE follow 与 detachOnDisconnect

> 设计文档（唯一技术来源）：`design/plans/agent-headless-runtime-2026-12-13.md`（D1–D5 已于 2026-12-13 确认）
> 本 PRD 只写「做什么 / 不做什么 / 验收判据」。

## Goal

加固 `pkg/aisessions/chat` 与 `pkg/service/aisessionsservice/chatsse.go`，打通「后台静默（headless）无头会话与 HTTP SSE 生命周期解耦」的底座能力，为 Pack 2 (`pkg/agentrun`)、Pack 3 (`wsh agent run` CLI/RPC) 和 Pack 5 (AI Sessions 按需挂载查看) 铺平道路，且对现有 GUI 聊天行为保持 100% 向后兼容。

## 做什么（Pack 1 范围）

1. **`pkg/aisessions/chat/manager.go`（空闲清道夫防误杀）**
   - `Manager.sweepOnce()` 必须跳过处于 `StateRunning` 或 `StateStarting` 的会话，只回收 `StateClosed` 或处于 `StateIdle` 且超过空闲阈值 `m.idle` 的会话。
   - 新增可注入时钟（`nowFn func() time.Time`，默认 `time.Now`）与 `NewManagerWithIdle(idle time.Duration)`（或等价值），使单测可确定性验证空闲回收与运行态保护，不依赖 `time.Sleep`。
2. **`pkg/aisessions/chat/events.go` & `pkg/aisessions/chat/session.go`（事件序列号 + 有界环形缓冲 + 原子 `Attach` + `stderr` 尾部捕获）**
   - `ChatEvent` 新增可选字段 `Seq uint64`（`json:"seq,omitempty"`），由 `Session.publish()` 在持锁状态下按每会话单调递增（从 1 开始）分配。
   - `Session` 内置有界事件环形缓冲（默认容量 `DefaultEventBufferCap = 512`，支持内部/测试覆盖容量），每次 `publish` 自动写入。
   - 新增 `Session.Attach(sinceSeq uint64, cb func(ChatEvent)) (replayed []ChatEvent, dropped bool, unsub func())`：在同一次 `s.mu` 持锁临界区内原子完成「切片回放 `Seq > sinceSeq` 的缓冲事件 + 判定是否因环溢出丢过事件（`dropped`）+ 注册实时回调 `cb`」，保证回放与实时流之间**零丢事件、零重复事件**。
   - 新增 `Session.StderrTail() string` 与有界 stderr 捕获（默认 `DefaultStderrCap = 16 * 1024` 字节）：在 `NewSession` 中若 `cmd != nil && cmd.Stderr == nil`，自动挂 `cmd.StderrPipe()` 并在后台 goroutine 持续读入有界尾部缓冲；若进程在活跃轮次中意外退出（`handleProcessExit`），将非空且经 `TrimSpace` 的 stderr 尾部附带进 `TurnFailed.Error`。
   - 提供只读辅助方法 `EventBufferCap()` / `LastSeq() uint64`（供上层 `agentrun` 与单测检查）。
3. **`pkg/service/aisessionsservice/chatsse.go`（SSE `follow` 只读挂载 + `detachOnDisconnect`）**
   - `AISessionsChatRequest` 新增三个向后兼容可选字段（均 `omitempty`）：
     - `Follow bool`（`json:"follow,omitempty"`）
     - `SinceSeq uint64`（`json:"sinceSeq,omitempty"`）
     - `DetachOnDisconnect bool`（`json:"detachOnDisconnect,omitempty"`）
   - **`Follow == true` 模式**：
     - 仅通过 `chatManager.Get(req.Source, req.SessionID)` 查找已存活会话，**绝不启动新子进程**。
     - 若会话不存在或已 `StateClosed`，写入一帧 `{"type":"session_not_live","source":...,"sessionId":...}` 后干净结束。
     - 若会话存活：先尽力发射 `session_state`，再调用 `session.Attach(req.SinceSeq, ...)` 将 `replayed` 按序写入 SSE（若 `dropped == true` 先补一帧 `system_notice` 提示日志有截断），随后转发实时事件直到客户端断开或会话退出。**客户端断开时绝不调用 `session.Abort`**。
   - **`Follow == false` 且 `Message != ""` 模式**：
     - 当 `DetachOnDisconnect == true` 时，`case <-r.Context().Done():` 直接返回，**不调用 `session.Abort`**。
     - 当 `DetachOnDisconnect == false`（默认）时，严格保持原有断开即 `session.Abort` 行为，零回归。
4. **单元测试（不依赖外部 `pi` 二进制即可全绿）**
   - `pkg/aisessions/chat/headless_foundation_test.go`：覆盖 `TestHeadlessFoundation_SweepSkipsRunning`（运行态超时不杀、空闲态超时必杀）、`TestHeadlessFoundation_EventRingAndAtomicAttach`（Seq 单调、环溢出 `dropped=true`、`sinceSeq` 续传、并发 publish+Attach 零丢零重）、`TestHeadlessFoundation_StderrTailCapturedOnCrash`（子进程写 stderr 并异常退出 → `StderrTail()` 截断有界且 `TurnFailed.Error` 含 stderr 内容）。
   - `pkg/service/aisessionsservice/chatsse_follow_test.go`：覆盖 `TestChatStreamHandler_FollowNotLiveDoesNotSpawn`、`TestChatStreamHandler_FollowReplaysAndDoesNotAbortOnDisconnect`、`TestChatStreamHandler_DetachOnDisconnectDoesNotAbort`、`TestChatStreamHandler_DefaultDisconnectStillAborts`。

## 不做什么（Pack 1 明确出界）

- **不新建** `pkg/agentrun`（Pack 2）。
- **不改** `wshrpc` / `wshserver` / `cmd/wsh` / `agentscope` / `sessionwatch`（Pack 3）。
- **不新增** `claude` / `codex` adapter（Pack 4）。
- **不改** 前端 React/TS 代码（Pack 5）。
- **不改** `pkg/agentdispatch`、`pkg/scheduler`、`pkg/jobcontroller`。

## Acceptance Criteria

- [ ] `go test ./pkg/aisessions/chat/ -run TestHeadlessFoundation -count=1 && echo CHAT_HEADLESS_OK` → `CHAT_HEADLESS_OK`
- [ ] `go test ./pkg/aisessions/chat/ -count=1 && echo CHAT_ALL_OK` → `CHAT_ALL_OK`
- [ ] `go test ./pkg/service/aisessionsservice/ -run TestChatStreamHandler_ -count=1 && echo CHATSSE_OK` → `CHATSSE_OK`
- [ ] `go vet ./pkg/aisessions/chat/... ./pkg/service/aisessionsservice/... && echo VET_OK` → `VET_OK`
