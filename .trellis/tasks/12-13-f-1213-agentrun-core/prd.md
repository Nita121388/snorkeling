> **Confirmed: 2026-12-13 @nita**

# 无头 Agent 编排 Pack 2：pkg/agentrun 核心（RunManager / 统一状态机 / 并发与超时护栏 / JSONL 日志）+ live session 接线

> 设计文档（唯一技术来源）：`design/plans/agent-headless-runtime-2026-12-13.md`（D1–D5 已于 2026-12-13 确认）
> 本 PRD 只写「做什么 / 不做什么 / 验收判据」。

## Goal

在 Pack 1（`pkg/aisessions/chat` 无头底座）之上交付独立于 HTTP 连接和 TUI Block 的后台任务编排层 `pkg/agentrun`，并接入 `aisessions.RegisterLiveSession` 与 `agentcontrol.BuildLiveSessions`，使后台静默运行的 Agent 具备统一状态机、资源护栏、JSONL 日志落盘、多轮续投/打断/关闭及实况可观测性。

## 做什么（Pack 2 范围）

1. **新建 `pkg/agentrun` 包**
   - 统一状态机（对齐 `docs/project/agent-harness-matrix.md §4`）：`queued` / `sending` / `streaming` / `idle` / `aborted` / `error` / `closed` 与纯函数 `CanTransition(from, to)`；阶段 `none` / `thinking` / `tool` / `reply`。
   - 资源护栏（D5）：默认最大并发非关闭会话 `DefaultMaxConcurrentRuns = 6`（超限返回 `E_CONCURRENCY_LIMIT`）；默认单轮超时 `DefaultTurnTimeout = 30m`（超时自动 Abort 并标 `E_TIMEOUT`）；`DefaultAbortGrace = 5s`（优雅 Abort 未收口时强杀兜底转 `closed`）；单轮 `LastAssistantText` 有界（64 KiB）；最大保留记录 `DefaultMaxRecords = 500`。
   - 完整操作面：`Start`（非阻塞返回快照，先 `Attach(0, ...)` 再 `PromptWithOptions` 防漏首帧）、`Send`（支持 `idle`/`aborted`/`error` 开新轮，运行中支持 `steer`/`followUp`，无 behavior 返回 `E_BUSY`）、`Get` / `List` / `FindBySession`、`Logs`（活会话优先内存环、溢出或关闭后回退 JSONL 文件）、`Abort`、`Close`、`Wait`、`SetOnStateChange`（解锁后回调，供 Pack 3 接 `wps`/`sessionwatch`）。
   - JSONL 日志落盘：`~/.snorkeling/agent-runs/<runId>.jsonl`（可注入 `LogDir`），按行写 `chat.ChatEvent` 并提供 `ReadLogEvents(path, sinceSeq, limit)`。
   - 自动调用 `aisessions.RegisterLiveSession`（可注入 `RegisterLiveFn` 防测试串扰）。
2. **接线 `pkg/agentcontrol/live.go`**
   - `BuildLiveSessions` 读取 `agentrun.DefaultManager().List(ActiveOnly: true)` 并按 `(source, sessionId)` 匹配：受管无头会话以 `View: "headless"` 呈现，附带 `issueFromHeadlessRun(run)` 规范化状态（`working`/`idle`/`error` + `phase`/`toolName`/脱敏 `error`），不再带 `orphan-chat` 告警。
   - 非 `agentrun` 管理的普通无块 GUI chat 严格保持原 `View: "chat"` + `Warnings: ["orphan-chat"]` 行为零回归。
   - `dedupeRecords` 修复无 `BlockId` / 无 `SessionKey` 的多个 headless run 不会撞键被误合并。
3. **离线单元测试（不依赖外部 `pi` 二进制）**
   - `pkg/agentrun/agentrun_test.go`：覆盖状态机、`Start→streaming→Wait→idle`、并发上限、多轮 `Send`/`steer`/`followUp`/`E_BUSY`、`Abort` 优雅与超时强杀、单轮超时 `E_TIMEOUT`、进程崩溃 `TurnFailed` + 关后 `Logs` 回读。
   - `pkg/agentcontrol/live_test.go`：新增 `TestHeadlessRun...` 覆盖 `issueFromHeadlessRun`、脱敏、多 headless 去重与排序。

## 不做什么（Pack 2 明确出界）

- **不改** `pkg/wshrpc/**`、`pkg/wshrpc/wshserver/**`、`cmd/wsh/**`、`pkg/agentscope/**`、`pkg/sessionwatch/**`（Pack 3）。
- **不新增** `claude` / `codex` adapter（Pack 4）。
- **不改** 前端 React/TS 代码（Pack 5）。

## Acceptance Criteria

- [ ] `go test ./pkg/agentrun/ -count=1 && echo AGENTRUN_OK` → `AGENTRUN_OK`
- [ ] `go test ./pkg/agentcontrol/ -run "TestIssue|TestIsIdle|TestLiveChat|TestHeadlessRun" -count=1 && echo AGENTCONTROL_LIVE_OK` → `AGENTCONTROL_LIVE_OK`
- [ ] `go vet ./pkg/agentrun/... ./pkg/agentcontrol/... && echo VET_OK` → `VET_OK`
