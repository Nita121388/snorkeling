> **Confirmed: 2026-12-13 @nita**

# 无头 Agent 控制面 Pack 3：wshrpc + wsh agent run CLI + agentscope + Event_AgentRun/sessionwatch 唤醒 + resume 切 TUI 防冲突

> 设计文档（唯一技术来源）：`design/plans/agent-headless-runtime-2026-12-13.md`（D1–D5 已于 2026-12-13 确认）
> 本 PRD 只写「做什么 / 不做什么 / 验收判据」。

## Goal

把 Pack 2 交付的 `pkg/agentrun` 编排能力暴露为完整可编程控制面（RPC / `wsh agent run` CLI / 权限门 / `sessionwatch` 完成唤醒），并加入「从无头切 TUI 前自动释放无头子进程」的安全护栏，使 Pi 后台静默无头执行端到端闭环可用。

## 做什么（Pack 3 范围）

1. **事件总线与 `sessionwatch` 唤醒联动（D3）**
   - `pkg/wps/wpstypes.go` + `pkg/tsgen/tsgenevent.go` 新增 `Event_AgentRun = "agentrun"`（携带无头 Run 状态快照），并登记进 `AllEvents` 与 `WaveEventDataTypes`。
   - `wshserver` 初始化 `agentrun.DefaultManager().SetOnStateChange(...)`，在每次状态跳变时发布 `wps.Event_AgentRun`。
   - `pkg/sessionwatch/source.go` 订阅 `wps.Event_AgentRun`，将无头 Run 状态迁移（`sending`/`streaming` → `idle`/`error`/`aborted`/`closed` 等）映射为 `WatchEventState` 唤醒订阅者（主控 Agent / 巡检 Hero），支持按 `sessionId` 或 `runId` 过滤，零轮询。
2. **RPC 面与 `wshserver` 实现（`pkg/wshrpc/wshrpctypes.go` + `pkg/wshrpc/wshserver/agentrun.go`）**
   - 新增 7 个 RPC：`AgentRunStart` / `AgentRunList` / `AgentRunGet` / `AgentRunLogs` / `AgentRunSend` / `AgentRunAbort` / `AgentRunClose`。
   - `AgentRunStart` 复用 `resolveLaunchProfile` / `resolveLaunchModel` / `canonicalizeModelArg` 做目录校验与模型规范化；支持 `Wait: true`（调用 `agentrun.Wait` 等本轮完成）或默认非阻塞立即返回 `{runId, sessionId, state, logPath}`。
   - `SessionLiveRecord` 新增可选字段 `RunId string`（`json:"runid,omitempty"`）。
3. **安全护栏：无头切 TUI 防双写（`pkg/wshrpc/wshserver/agentresume.go`）**
   - `AgentResumeCommand` 在创建 TUI Block 前，检查 `agentrun.DefaultManager().FindBySession(source, sessionId)`；若存在未关闭的无头 Run，先调用 `Close` 优雅释放无头子进程并记入 `Warnings`（如 `closed-headless-run:<runId>`），避免无头进程与新 TUI 进程并发写同一个原生 JSONL 会话文件。
4. **CLI 面（`cmd/wsh/cmd/wshcmd-agent-run.go`）**
   - `wsh agent run start --profile <p> [--model <m>] [--cwd <dir>] [--session <id>] [--prompt <text> | --stdin] [--timeout 30m] [--wait] [--json]`
   - `wsh agent run list [--source <p>] [--state <s>] [--all] [--json]`
   - `wsh agent run get <runId> [--json]`
   - `wsh agent run logs <runId> [--since-seq <n>] [--limit <n>] [--json]`
   - `wsh agent run send <runId> (--text <text> | --stdin) [--steer | --follow-up] [--wait] [--json]`
   - `wsh agent run abort <runId> [--json]`
   - `wsh agent run close <runId> [--json]`
5. **权限与生成物**
   - `pkg/agentscope/scope.go`：`agentrunstart`/`agentrunsend`/`agentrunabort`/`agentrunclose` = `Launch`；`agentrunlist`/`agentrunget`/`agentrunlogs` = `Observe`。
   - `pkg/agentguide/agentguide.go` + `node scripts/run-task.mjs generate` 刷新 `wshclient.go` / `gotypes.d.ts` / `waveevent.d.ts` / `wshclientapi.ts` / `agentskill/reference/commands.md`。

## 不做什么（Pack 3 明确出界）

- **不新增** `claude` / `codex` 无头 Adapter（Pack 4）。
- **不改** 前端 React 视图组件（Pack 5，仅允许 `task generate` 刷新的类型/客户端生成文件）。
- **不删除或破坏** 现有 `wsh agent launch`（TUI）和 `wsh agent launch --headless` 行为。

## Acceptance Criteria

- [ ] `go test ./pkg/wshrpc/wshserver/ -run "AgentRun|AgentResume" -count=1 && echo AR_SERVER_OK` → `AR_SERVER_OK`
- [ ] `go test ./pkg/sessionwatch/ ./pkg/agentscope/ ./pkg/agentskill/ -count=1 && echo AR_WATCH_SCOPE_OK` → `AR_WATCH_SCOPE_OK`
- [ ] `go test ./cmd/wsh/cmd/ -run AgentRun -count=1 && go build ./cmd/wsh/ && echo AR_CLI_OK` → `AR_CLI_OK`
- [ ] `go vet ./pkg/wps/... ./pkg/sessionwatch/... ./pkg/wshrpc/... ./cmd/wsh/... && echo AR_VET_OK` → `AR_VET_OK`
- [ ] `node scripts/run-task.mjs generate && echo AR_GEN_OK` → `AR_GEN_OK`
