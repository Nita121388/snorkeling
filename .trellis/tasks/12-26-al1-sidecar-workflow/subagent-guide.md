# Snorkeling Subagent 操作指南 — Pack AL-1 (`N69-1226-al1-sidecar-workflow`)

> 执行角色：Snorkeling Pi Worker（`deepseek/deepseek-v4.1-flash`）
> **唯一允许工作目录**：`E:\code\snorkeling-al1`（独立 `git worktree`，分支 `feat/pack-al1`）
> **严禁触碰**：`E:\code\snorkeling` 主目录（其他 Agent 正在里面干活）、`loop/**`、`.trellis/**`；**严禁执行 `git commit` / `git push` / `git checkout` / `git stash`**。

## 1. 开工前必读规范（Trellis 契约）
- 测试隔离红线：所有涉及磁盘/数据目录的单测必须用 `t.TempDir()` + `t.Setenv("WAVETERM_DATA_HOME", t.TempDir())`（或可注入目录参数），**严禁碰开发机真实用户目录**。
- 包依赖单向：`pkg/agenthook`、`pkg/agentplugin`、`pkg/hub` 绝不反向 import `pkg/wshrpc/wshserver`；跨层回调统一由 `pkg/wshrpc/wshserver` 注入。
- 写盘权限统一 `0600`（目录 `0700`），文件名做 path-traversal 消毒（仅保留 `[a-zA-Z0-9._-]`）。

## 2. 精确任务拆解（严格 TDD：先写失败测试，再实现，再全绿）

### 子任务 1：ACP Sidecar 16KiB 输出封顶与磁盘溢出（`pkg/agentplugin/`）
1. 先阅读 `pkg/agentplugin/acp_sidecar.go` 中处理 `session/update`（`tool_start`/`tool_update`/`tool_end`）的代码。
2. 新建 `pkg/agentplugin/artifact_spill.go`：
   - 定义 `const MaxInlineToolOutputBytes = 16 * 1024`（16KiB）；
   - 实现 `SpillToolOutput(baseDir, toolCallID, text string) (inlineText string, artifactPath string, spilled bool)`：
     - `len(text) <= MaxInlineToolOutputBytes` 时原样返回 `(text, "", false)`；
     - 超限时：确保 `<baseDir>/plugin-artifacts` 存在（若 `baseDir == ""` 使用 `wavebase.GetWaveDataDir()`），消毒 `toolCallID`（空则用哈希/时间戳），写 `<dir>/<safeID>.txt`（`0600`）；
     - 构造 `inlineText`：**严格保证 `len(inlineText) <= MaxInlineToolOutputBytes`**（UTF-8 rune 安全截断头部 + 尾部摘要提示 `"\n... [truncated: full output (<N> bytes) saved to <path>]"`）；若落盘失败仍必须截断到 `<= MaxInlineToolOutputBytes` 并注明溢出失败。
3. 在 `acp_sidecar.go` 将 `tool_start`/`tool_update`/`tool_end` 的 `detail`（及对应大文本字段）统一经过 `SpillToolOutput`；支持测试注入 `artifactBaseDir`（默认空走 `wavebase.GetWaveDataDir()`）。
4. 新增 `pkg/agentplugin/artifact_spill_test.go`（含 `TestACPSidecarOutputSpill`）：
   - <=16KiB 不落盘、原文完整；
   - 64KiB（含多字节中文 UTF-8！）→ `len(inlineText) <= 16384`、`utf8.ValidString(inlineText) == true`、磁盘文件存在且逐字节等于 64KiB 原文；
   - 路径穿越 `toolCallID = "../../evil"` 消毒不逃出 `plugin-artifacts/`；
   - 通过真实 `ACPAdapter` + fake sidecar 集成测试验证 `ToolCallUpdate`/`ToolCallEnd` 事件 `Detail <= 16384`。

### 子任务 2：TriggerDispatcher 唤醒生效超时（`pkg/hub/trigger.go`）
1. 阅读 `pkg/hub/trigger.go` 与 `pkg/hub/trigger_test.go`。
2. 新增 `const DefaultTriggerWakeTimeout = 5 * time.Second`。
3. `TriggerDispatcher` 增加字段 `wakeTimeout time.Duration`（零值默认 `DefaultTriggerWakeTimeout`）和链式/配置方法 `SetWakeTimeout(d time.Duration)`（保持 `NewTriggerDispatcher` 签名 100% 向后兼容！）。
4. 在 `Dispatch()` 调用 `wakeFn` 前：`wakeCtx, cancel := context.WithTimeout(ctx, d.effectiveWakeTimeout()); defer cancel()`；在独立 goroutine 或监听 `wakeCtx.Done()` 确保即使 `wakeFn` 忽略 ctx 也能在 `wakeTimeout` 后返回 `wakeCtx.Err()` 并立刻释放 `seenIdem` 与 `lastByHero` 预约！
5. 在 `pkg/hub/trigger_test.go` 新增 `TestTriggerWakeTimeout`（`wakeTimeout = 40ms`，`wakeFn` 阻塞 `300ms` → 断言 `<150ms` 返回超时错误、预约释放、紧接着用正常 `wakeFn` 重试成功 `Triggered == true`）。

### 子任务 3：P4 Workflow 规则引擎真实事件源接线（`pkg/agenthook/workflow_runner.go` + `pkg/wshrpc/wshserver/`）
1. 阅读 `pkg/agenthook/workflow.go`（`PreviewMatch`, `WorkflowRuntime`, `DispatchHero`, `LoadWorkflowRules`）。
2. 新建 `pkg/agenthook/workflow_runner.go`：
   - 定义 `WorkflowExecutors`（可注入回调）：`Notify func(ctx, title, body string) error`、`EnqueueHub func(ctx, eventID string, rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) error`、`HeroRuntime *WorkflowRuntime`、`RulesLoader func() []wconfig.WorkflowHookRuleType`；
   - 实现 `WorkflowRunner.HandleEvent(ctx context.Context, eventID string, sample WorkflowSampleEvent) []WorkflowExecutionResult`：遍历启用规则 → 用现有 `PreviewMatch` 评估 → 仅对 `Matched == true` 的规则分派：
     - `system-notify` → 调 `Notify`
     - `hub-enqueue` → 调 `EnqueueHub`
     - `hero-dispatch` → **强制调 `HeroRuntime.DispatchHero`**（走幂等+冷却护栏！）
     - `shell-hook` → 记 `Skipped: "shell-hook-disabled"`（不执行裸 shell）
3. 在 `pkg/wshrpc/wshserver/` 新建 `workflow_hooks_wiring.go`（只新增小文件，不碰 `herobot.go` 以外的重文件），提供 `NewServerWorkflowRunner()` / `EmitWorkflowEventAsync(eventID, sample)` 帮助函数，并在 `agentrun` 状态变更钩子（如 `SetOnStateChange` 或包装已有 listener）安全触发 `onSessionDone`（`StateIdle`且 `PrevState == StateStreaming || StateSending`）与 `onSessionError`（`StateError`）。注意不要覆盖已有的 `OnStateChange` 监听器，而是安全链式调用！
4. 新建 `pkg/agenthook/workflow_runner_test.go`（含 `TestWorkflowRunner`：覆盖 `onSessionDone`/`onSessionError` 触发 `hub-enqueue` 与 `hero-dispatch`，验证触发次数 == 1 且冷却窗内同事件被幂等拦截）。

## 3. Windows 工具链验证命令（在 `E:\code\snorkeling-al1` 执行）
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -v ./pkg/agentplugin/... -run TestACPSidecarOutputSpill"
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentplugin/... ./pkg/agenthook/... ./pkg/hub/..."
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver/ -run 'TestHook|TestWorkflow|TestHero'"
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/agentplugin/... ./pkg/agenthook/... ./pkg/hub/... ./pkg/wshrpc/wshserver/..."
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go build -tags wshremote ./cmd/wsh"
git status --short
```

## 4. 交卷格式（最终回复必须包含）
1. 改动文件列表（对照 `git status --short`，确认 100% 在白名单内）；
2. 红证摘要（改前失败输出要点）；
3. 绿证精确数字（每条 `go test` / `go vet` / `go build` 命令与耗时/通过数）；
4. 任何边界说明或待主控复核点。
