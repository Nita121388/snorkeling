# PRD — Pack AL-1：ACP Sidecar 16KiB 输出溢出落盘 + P4 Workflow 真事件源接线 + Trigger 5s 唤醒超时

- Loop ID：`N69-1226-al1-sidecar-workflow`
- Trellis 任务目录：`.trellis/tasks/12-26-al1-sidecar-workflow`
- 隔离 Worktree：`E:\code\snorkeling-al1`（分支 `feat/pack-al1`，基线 `20fe22d5d`）
- 关联总设计：`design/plans/alma-lody-reference-architecture-plan-2026-12-25.md` §3 Pack AL-1

## Goal

补齐 Pack P4/P5 落地后遗留的 3 个生产级可靠性缺口：
1. **ACP Sidecar 16KiB 工具输出封顶 + 磁盘溢出**（参考 Lody `plugin-sdk`）：`pkg/agentplugin/acp_sidecar.go` 对 `tool_update` / `tool_end` / `tool_start` 的大文本细节做 `MaxInlineToolOutputBytes = 16384` 上限；超限时将原文原子落盘到 `<WaveDataDir>/plugin-artifacts/<safeToolCallID>.txt`（权限 `0600`），事件 `Detail` 仅保留截断摘要 + 落盘文件路径引用，防止大输出撑爆 `ChatEvent` / SSE / SQLite。
2. **P4 Workflow 规则引擎真实事件源接线与执行器**：在 `pkg/agenthook/workflow_runner.go` 新增 `WorkflowRunner`（加载 `settings.json["agent:workflowhooks"]` → `PreviewMatch` 匹配启用规则 → 按 `Action` 执行 `system-notify` / `hub-enqueue` / `hero-dispatch`，其中 `hero-dispatch` **强制经 `WorkflowRuntime.DispatchHero` 走 `hub.TriggerDispatcher` 反循环护栏**）；在 `pkg/wshrpc/wshserver/` 初始化接线 `agentrun` 终态回调（`StateIdle`/`StateError` → `onSessionDone`/`onSessionError`）与 `agentstatus` 状态变化（`rate-limited` → `onRateLimited`），保持非阻塞与 nil-safe。
3. **TriggerDispatcher 唤醒生效超时（5s 默认，可注入）**：在 `pkg/hub/trigger.go` 增加可配置 `WakeTimeout`（默认 `DefaultTriggerWakeTimeout = 5 * time.Second`，通过 `WithWakeTimeout` 或 setter 注入）；`Dispatch()` 调用 `wakeFn` 时派生 `context.WithTimeout`，若 `wakeFn` 超时或阻塞超过窗口，立刻取消并释放 `(seenIdem, lastByHero)` 预约，避免冷却窗死锁。

## 2. 明确不做（Non-Goals）
- 不改既有 `wshrpc` 接口签名，不触发 `generatets`/`gotypes.d.ts` 变更；
- 不实现 `shell-hook` 高危执行器（保持只校验不自动执行或明确跳过+记日志）；
- 不碰 `pkg/hub/adapter_askuser.go` / `pkg/hub/types.go`（避开其他 Agent 正在做的 P6）；
- 不动任何前端文件、不动 `loop/`、不执行 `git commit`。

## 3. `touch` 白名单
- `pkg/agentplugin/**`（新建 `artifact_spill.go` + 测试，修改 `acp_sidecar.go`）
- `pkg/agenthook/**`（新建 `workflow_runner.go` + `workflow_runner_test.go`）
- `pkg/hub/trigger.go` + `pkg/hub/trigger_test.go`
- `pkg/wshrpc/wshserver/**`（仅最小接线文件，如新建 `workflow_hooks_wiring.go` + 测试）

## 4. 验收判据（必须出实测数字）
1. `go test ./pkg/agentplugin/... ./pkg/agenthook/... ./pkg/hub/...` → 全绿，包含：
   - `TestACPSidecarOutputSpill`（64KiB 输出 → `Detail <= 16384B` 且 `plugin-artifacts/<id>.txt` 逐字节等于 64KiB 原文；<=16KiB 不落盘）；
   - `TestWorkflowRunner`（`onSessionDone`/`onSessionError` 触发匹配规则，执行 `hub-enqueue`/`hero-dispatch` 次数 `== 1`，冷却窗内重复事件被幂等拦截）；
   - `TestTriggerWakeTimeout`（`wakeFn` 阻塞超 `WakeTimeout` 自动返回 `context.DeadlineExceeded` 且释放预约，随后重试成功）。
2. `go test ./pkg/wshrpc/wshserver/ -run "TestHook|TestWorkflow|TestHero"` → 全绿。
3. `go vet ./pkg/agentplugin/... ./pkg/agenthook/... ./pkg/hub/... ./pkg/wshrpc/wshserver/...` → 0 行。
4. `go build -tags wshremote ./cmd/wsh` → exit 0。
