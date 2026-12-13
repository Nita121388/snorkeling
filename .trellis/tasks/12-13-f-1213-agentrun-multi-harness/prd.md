> **Confirmed: 2026-12-13 @nita**

# 无头 Agent 多 Harness 扩展 Pack 4：claude (stream-json) & codex (exec --json) 无头适配器 + scheduler 定时任务接入 agentrun

> 设计文档（唯一技术来源）：`design/plans/agent-headless-runtime-2026-12-13.md`（D1–D5 已于 2026-12-13 确认）
> 本 PRD 只写「做什么 / 不做什么 / 验收判据」。

## Goal

把无头后台执行与 GUI 对话底层（`pkg/aisessions/chat`）从仅支持 `pi` 扩展至 `claude` 与 `codex`，并让 `pkg/scheduler` 的无头定时任务复用 `pkg/agentrun`，从而让定时任务也具备实时进度、结构化日志与中途打断能力。

## 做什么（Pack 4 范围）

1. **`claude` 无头适配器（`pkg/aisessions/chat/claudeadapter.go`）**
   - 常量 `SourceClaude = "claude"`，登记进 `providerFactories`。
   - 启动 `claude -p --output-format stream-json --input-format stream-json --verbose [--resume <sessionId>] [--model <m>]`。
   - 将 `claude` 的 `stream-json` 事件流（`system`/`init`、`assistant` 文本/思考/tool_use、`user` tool_result、`result` 汇总与 usage/cost）映射为统一 `ChatEvent`（`ThreadStart` / `TurnStart` / `AssistantDelta` / `ThinkingDelta` / `ToolCallStart` / `ToolCallEnd` / `Usage` / `TurnEnd` / `TurnFailed`），并支持提取真实 `session_id` 供 `PromoteSession` 与 `aisessions` 浏览层对齐。
   - 支持 `Abort`（优雅中止/杀进程）与 `Close`。
2. **`codex` 无头适配器（`pkg/aisessions/chat/codexadapter.go`）**
   - 常量 `SourceCodex = "codex"`，登记进 `providerFactories`。
   - 支持 `codex exec --json --skip-git-repo-check` 与续轮 `codex exec resume <sessionId> --json`（按轮拉起或长驻协议统一封装在 `chat.Session` 接口后）。
   - 将 Codex JSONL 事件（`thread.started` / `turn.started` / `item.started` / `item.completed` / `turn.completed` / `turn.failed` / `error`）映射为统一 `ChatEvent` 并提取 `thread_id` 作为 `SessionID`。
3. **`pkg/scheduler` 接入 `agentrun`**
   - 在 `DefaultTaskRunner` 新增可选钩子 `RunHeadlessAgent func(task *wconfig.ScheduledTaskType) *RunResult`（类似 `LaunchBlock` / `SendToBlock` 注入范式，保持 `pkg/scheduler` 不反向依赖 `wshserver`）。
   - `wshserver.InitScheduledTasks` 注入实现：当定时任务的 `AgentProfile` 命中 `chat.ProviderForSource` 已注册的 harness（`pi` / `claude` / `codex`）时，走 `agentrun.DefaultManager().Start` + `Wait` 执行（具备实时状态、可打断、`live session` 可见与 JSONL 日志）；其余未注册 harness（如 `gemini`/自定义命令）自动回落原 `RunHeadlessOnce`。
4. **离线单测**
   - `claudeadapter_test.go` & `codexadapter_test.go`：用假事件流验证事件映射、session ID 提取、错误处理、Abort。
   - `registry_test.go`：验证 `AvailableProviders()` 包含 `pi` / `claude` / `codex`。
   - `pkg/scheduler/runner_test.go`：验证注入 `RunHeadlessAgent` 优先走无头编排，未注入或未支持 harness 回落 `RunHeadlessOnce`。

## 不做什么（Pack 4 明确出界）

- **不改** 前端 React 组件（Pack 5）。
- **不破坏** `pi` 适配器与现有 `RunHeadlessOnce` 行为。
- 暂不强依赖真机外部 `claude` / `codex` CLI 账号登录（集成用例缺失二进制自动 skip，核心解析与生命周期 100% 离线单测覆盖）。

## Acceptance Criteria

- [ ] `go test ./pkg/aisessions/chat/ -run "Claude|Codex|Registry|Provider" -count=1 && echo HARNESS_ADAPTERS_OK` → `HARNESS_ADAPTERS_OK`
- [ ] `go test ./pkg/scheduler/ -count=1 && echo SCHEDULER_OK` → `SCHEDULER_OK`
- [ ] `go vet ./pkg/aisessions/chat/... ./pkg/scheduler/... ./pkg/wshrpc/wshserver/... && echo VET_OK` → `VET_OK`
