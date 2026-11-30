> **Confirmed: 2026-11-30 @nita**

# Antigravity CLI (agy) 升格一等公民（启动/模型/hooks.json 状态/--conversation 恢复/Logo）

## Goal

将 Antigravity CLI (`agy`) 从“仅 AI Sessions 只读外部列表”升格为与 Codex / Claude Code / Pi / OpenCode 对齐的一等公民 Agent：可在 New Agent / Overview / 定时任务中探测、选模型并启动，具备基于 `~/.gemini/config/hooks.json` 的实时状态与模型上报，并支持 `agy --conversation <id>` 恢复会话。

## Confirmed Facts

- 本机 CLI 可执行文件为 `agy.exe`（`D:\Apps\agy\bin\agy.exe`）；配置目录 `~/.gemini/antigravity-cli/`，其中 `settings.json` 包含 `model` 字段。
- 官方 CLI 文档确认：`agy --model <model>` 选模型、`agy --conversation <id>` 恢复指定会话。
- 官方 Hooks 文档确认：全局 Hook 配置在 `~/.gemini/config/hooks.json`（Antigravity App / IDE / CLI 共享），支持 `SessionStart` / `PreInvocation` / `PostInvocation` / `PreToolUse` / `PostToolUse` / `Stop`，stdin JSON 含 `conversationId`、`modelName`、`transcriptPath`、`workspacePaths`。

## Requirements

- R1 注册与探测：
  - `pkg/agentcatalog/catalog.go` 与 `frontend/app/workspace/agent-launch.ts` 内置 `antigravity` profile（`Label: "Antigravity"`, `Cmd: "agy"`, `ModelFlag: "--model"`）；
  - `pkg/service/clientservice/clientservice.go` 的 `candidateDirSpecs` 补充 `~/.gemini/antigravity-cli/bin` 兜底目录（跨平台一致）；
  - 品牌 Logo/配色接入 `agent-logo.tsx`、`overview-board-model.ts`、`sources.tsx`、`agent-status-derive.ts`。
- R2 模型发现：`pkg/agentcatalog/discovery.go` 新增 `discoverAntigravity()`，只读解析 `~/.gemini/antigravity-cli/settings.json` 的 `model`（默认模型）与 `customModelsConfig`（自定义模型），无子进程探测。
- R3 实时状态 Hook：
  - `pkg/agentstatus/hookinstall.go` 新增 `HookTargetAntigravity = "antigravity"`，读写 `~/.gemini/config/hooks.json` 中独立命名键 `snorkeling-agentstatus`（合并写入，绝不破坏用户其它 hook 项）；
  - Hook 脚本首行强制校验 `WAVETERM_BLOCKID` + `WAVETERM_JWT`（在外部 Antigravity IDE/App 触发时零副作用静默退出）；
  - 事件映射：`PreInvocation` → `working/thinking`、`PreToolUse` → `working/tool`（带工具名）、`PostToolUse` → `working/thinking`、`Stop` → `idle`，并透传 `--session-id <conversationId>`；
  - `AgentHookSettingsModal` 与 `session-overview-agent-status.ts` 纳入 `antigravity`。
- R4 会话恢复与终端命令识别：
  - `pkg/blockcontroller/shellcontroller.go` 识别 `agy` / `antigravity`，`agent:sessionid` 非空时注入 `--conversation <id>` 并剥离旧 `--conversation` / `-c` / `--continue`；
  - `frontend/app/workspace/agent-split.ts` 同步支持 `antigravity` / `agy` 拆分时剥离 `--conversation` / `-c` / `--continue`；
  - `pkg/agentcontrol/restore.go` 与 `frontend/app/view/aisessions/utils.ts` 双表同步放行 `antigravity`（恢复命令 `agy --conversation <id>`）；
  - 既有 R8 守卫测试改用通用未知声明式来源（如 `custom-sqlite`），确保未知来源仍不回退 `codex`；
  - `frontend/app/view/term/agent-session.ts`、`agent-identity.ts`、`osc-handlers.ts` 识别 `agy` 命令与 `--conversation <id>`。

## Acceptance Criteria

- [ ] `go test -p 1 ./pkg/agentcatalog/... ./pkg/agentstatus/... ./pkg/agentcontrol/... ./pkg/blockcontroller/... ./pkg/service/clientservice/... ./pkg/aisessions/... ./pkg/wshrpc/wshserver/...` 全绿。
- [ ] `npx vitest run frontend/app/workspace/ frontend/app/view/aisessions/ frontend/app/view/term/ frontend/app/agent-status/ frontend/app/session-overview/ frontend/app/modals/agenthooksettingsmodal.test.ts` 全绿。
- [ ] `node scripts/i18n/check-parity.mjs` 0 error。

## Out of Scope

- 解析 `transcript.jsonl` / `conversations/<uuid>.db` protobuf 填充 AI Sessions 详情正文（后续独立包）。
