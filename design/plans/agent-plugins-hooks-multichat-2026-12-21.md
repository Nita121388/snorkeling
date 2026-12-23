# 多 Agent GUI 对话 × 独立插件与 Hook 中心 × 插件式 Agent 架构 × Hero 悬浮直聊（方案 A）— 详细设计与交接方案

> 状态：▲ 设计活跃（未实现）
> 镜像源：pkg/aisessions/chat/, pkg/service/aisessionsservice/chatsse.go, pkg/agenthook/, pkg/agentplugin/, pkg/agentstatus/, frontend/app/view/waveconfig/agentpluginshooks/, frontend/app/view/aisessions/, frontend/app/workspace/hero-launch-window.tsx, frontend/app/view/hero/hero-bot-chat.tsx
> 对应原型：design/prototypes/settings/agent-plugins-hooks-chat/（同步整合 design/prototypes/hero/hero-hover-ux/index.html 方案 A）
> 关联路线图：design/plans/snorkeling-next-roadmap-2026-12-21.md
> 适用范围：供任意开发 Agent（Antigravity / Codex / Claude / Pi）直接接手分包实现的完整工程规格书（2026-12-21）

---

## 0. 执行摘要与已拍板决策

### 0.1 已确认的产品决策（不可违背）
1. **多 Agent GUI 对话落地优先级**：**Antigravity（第 1）→ Codex（第 2）→ Claude Code / OpenCode / 其他（第 3）**。
2. **Hook 与插件管理入口**：**设置面板（`WaveConfigView`）内的独立大标签页「插件与 Hook 中心」**（`ConfigFileId = "agentPluginsHooks"`），统一承载 **Agent 插件管理 + 托管 Hook 足迹与回滚 + 实时探针日志 + 工作流钩子**。
3. **Hero Bot 悬浮直聊入口（`hero-hover-ux` 方案 A）**：解决当前“必须点进 Hero 详情、再在详情一块小区域里对话”的两跳割裂体验。悬浮右侧 WidgetsBar `Hero` 图标弹出选择窗（`picker-a`）时，选中/悬停任意 Hero **立刻在左侧展开伴随面板（`panel-a`：`对话` / `审批` / `通知` 三标签）**，**悬浮态直接真实对话、直接点审批、看通知**，支持输入自动钉住防误关与一键升格 TUI。
4. **扩展架构哲学**：
   - **内置即插件，外部平权**：内置 5 家（Antigravity / Codex / Pi / Claude / OpenCode）与第三方扩展统一走 `AgentPluginManifest v1`；
   - **能力驱动（Capability-Driven）**：后端声明 `Capabilities`，前端严格按能力矩阵渲染/降级，**绝不出现点下去报错的假按钮**；
   - **先审后挂（Trust-Before-Mount）**：第三方插件与外部 Hook 注入必须经过显式信任（附带 `manifest + entry` SHA-256 摘要校验，文件被篡改自动撤销信任）；
   - **零侵入与可逆性**：凡修改宿主外部配置文件（`~/.codex/config.toml`、`~/.claude/settings.json`、`~/.gemini/antigravity/...` 等），必须先备份、可看 Diff、可一键干净卸载还原；
   - **与既有双核无缝联动**：任何插件 Agent 都自动接入 **Hero Bot（无头/TUI 双模式）** 与 **CommonText 联邦审批牌桌**（高危 `AskUser` 授权与工作流钩子复用 `pkg/hub/trigger.go` 防乒乓冷却）。

---

## 1. 代码库真实现状与已定位根因（接手必读）

> 以下均为 2026-12-21 在 `origin/main` (`3ff4d4c5b`, v0.0.157) 逐文件核验过的代码事实，接手开发前无需重新考古。

### 1.1 多 Agent GUI 对话的 5 个真实断点

| # | 现状位置 | 已验证问题（根因） | 修复方向 |
|---|---|---|---|
| **B1** | `pkg/service/aisessionsservice/chatsse.go:181-190, 251-259` | **`PromoteSession` 漏掉首轮结束后的会话晋升**：目前只在 `Ensure()` 后、发送首条消息前调用一次 `GetState()` 并 `PromoteSession`。Pi 在进程刚启动时就有 `sessionId`，但 **Antigravity**（发完首条消息才收 `{"event":"init","conversation_id":"..."}`）和 **Codex**（首轮 `codex exec` 执行中才收 `thread.started`）在启动时 `st.SessionID == ""`；第 256 行 `TurnEnd` 后虽然重新拉了 `GetState()` 推给前端，却**从未调 `chatManager.PromoteSession(...)`**，导致第二轮发消息时 `chatManager` 按真实 `sessionId` 查不到已有进程，重新拉起新会话！ | 在 `TurnEnd` 后的 `GetState()` 成功分支补 `chatManager.PromoteSession(req.Source, sessionKey, st.SessionID, session)`，并加单元测试覆盖「首轮前无 ID、首轮中获得 ID、第二轮复用同一进程」。 |
| **B2** | `pkg/aisessions/provider_declarative_config.go:13-20` + `chatsse.go:251-259` | **Antigravity GUI 聊完后正文“消失”**：Antigravity 的会话浏览使用声明式 SQLite provider，只读 `conversation_summaries.db` 摘要表，消息正文为私有 protobuf，`LoadMessages` 刻意返回空切片。GUI 对话一轮结束收到 `turn_persisted` 后，前端切换到持久化消息流（`DetailDelta`）就会看到空白！ | 引入 Snorkeling 自有只读镜像 **`LocalTranscriptMirror`**（写入 `<WaveDataDir>/chat-transcripts/<source>/<sessionId>.jsonl`，绝不写 `agy` 自己的 DB）；`aisessions.Manager.LoadMessages` 在底层 provider 返回空消息时自动回退读本地镜像；同时在 `Capabilities` 标明 `persistedTranscriptMode: "local-mirror"`。 |
| **B3** | `frontend/app/view/aisessions/sources.tsx:140-165` + `chat-composer.tsx:249-330` | **前端扔掉了后端返回的 `Capabilities`**：`GET /api/aisessions-chat` 已经返回 `ProviderDescriptor{source, capabilities}`，但前端 `fetchChatSourceIds()` 只抽取了 `item.source`。`chat-composer.tsx` 挂载后默认对所有 source 调 `get_commands` / `get_available_models` / `set_model` / `set_thinking_level`，导致切到 Antigravity / Codex / Claude 时频繁触发 unsupported RPC 报错或显示不可用控件。 | 前端新增 `useChatProviderCapabilities()`（保留 `useChatSourceAvailability()` 兼容包装），`ChatComposer` 严格按 `Capabilities` 渲染控件；后端 `chatsse.go` 在收到不支持的 `Command` 时返回结构化 `unsupported: true` 而非硬报错。 |
| **B4** | `pkg/aisessions/chat/codexadapter.go` + `antigravityadapter.go` | **Codex & Antigravity 协议事件映射偏薄 + Windows 进程树清理缺口**：① `codexadapter.go` 中止时只 `cmd.Process.Kill()`，Windows 下 `codex` 衍生的子进程（node/powershell/cargo 等）可能残留；② `codex` NDJSON 的 `reasoning` / `command_execution` / `file_change` / `mcp_tool_call` 需要完整映射到 `ThinkingDelta` 与结构化 `ToolCall*`；③ `antigravityadapter.go` 目前只处理 `agent_response` 和泛化 `step_type`，需细化 `thought`/`thinking` 步到 `ThinkingDelta`、携带工具入参/出参预览、并在 `TurnEnd` 刷写本地镜像。 | 补齐 OS 级进程树终止工具 `pkg/aisessions/chat/prockill_{windows,unix}.go`；补齐 Antigravity 与 Codex 事件映射和单测 fixture。 |
| **B5** | `pkg/aisessions/chat/registry.go` | **缺失 OpenCode 适配器 + 缺失 `turn_idle` vs `agent_idle` 区分**：`CHAT_SOURCES` 已含 `opencode`，但 `registry.go` 只有 `pi/claude/codex/antigravity`；另外 `agentrun` 在多工具调用间隙的短暂 `turn_end` 易被误判为整任务结束（见 `docs/project/inbox-triage-audit-2026-12-21.md` §3）。 | 新增 `opencodeadapter.go`；在 `agentrun` 状态机中明确区分 `turn_idle` 与 `run_idle`（仅 `agent_end` / 进程退出算整轮完成）。 |

### 1.2 Hook 管理与扩展性的 3 个真实瓶颈

| # | 现状位置 | 瓶颈描述 | 目标状态 |
|---|---|---|---|
| **H1** | `pkg/agentstatus/hookinstall.go`（**2053 行**） | 5 家 Agent（codex/claude/opencode/pi/antigravity）的路径发现、脚本生成、JSON/TOML 补丁全塞在一个文件，**没有 Uninstall/Restore API**、**没有 Diff 预览 API**、**没有受管文件清单**。 | 拆分为 `pkg/agenthook/`（通用备份/补丁/卸载/Diff/探针引擎）+ 每家独立 `HookDescriptor`；`pkg/agentstatus/hookinstall.go` 保留为薄兼容外观（Facade）确保既有调用方与测试零回归。 |
| **H2** | `pkg/agentstatus/agentstatus.go` + `frontend/app/modals/agenthooksettingsmodal.tsx` | 状态上报只保存块状态和甘特历史，**不记录原始 Hook 调用诊断**（哪条事件进来、耗时多久、退出码、stderr）；前端被困在 680px 模态窗内，和 CC-Switch 供应商隔离混排。 | 新增 `HookTelemetryRing`（最近 200 条原始调用环形缓冲）+ `HookPing` 真机探针；前端在 `WaveConfigView`（设置）新增独立大页 `agentPluginsHooks`，旧弹窗保留「前往设置中心」跳转入口。 |
| **H3** | 6 处分散硬编码 | `agent-launch.ts`、`hookinstall.go`、`provider_*.go`、`chat/registry.go`、`utils.ts`（resume 命令）、`sources.tsx`（前端枚举）各自维护一份 Agent 列表。 | 收敛到单一真理源 `pkg/agentplugin`（`AgentPluginManifest v1`），前端通过单一 RPC `AgentPluginListCommand` 消费全量元数据与能力。 |

---

## 2. 架构设计 A：能力驱动的多 Agent GUI 对话

### 2.1 扩展后的 `Capabilities` 契约（Go + TypeScript 强对齐）

修改 `pkg/aisessions/chat/events.go`（向后兼容增量字段，所有旧 JSON 字段名不变）：

```go
type ModelPreset struct {
	Provider string `json:"provider,omitempty"`
	ID       string `json:"id"`
	Name     string `json:"name,omitempty"`
}

type Capabilities struct {
	// 既有字段（保持 JSON tag 不变）
	SupportsStreaming   bool   `json:"supportsStreaming"`
	SupportsAbort       bool   `json:"supportsAbort"`
	SupportsSetModel    bool   `json:"supportsSetModel"`    // 运行中热切换模型（目前仅 pi）
	SupportsSetThinking bool   `json:"supportsSetThinking"` // 运行中切换思考深度
	SupportsAskUser     bool   `json:"supportsAskUser"`     // 支持工具授权/人机交互卡片
	ProtocolStability   string `json:"protocolStability"`   // "stable" | "beta" | "experimental"

	// 新增能力位（Pack P1 引入）
	SupportsStartupModel    bool          `json:"supportsStartupModel"`    // 新会话首轮前可通过 --model 预选
	SupportsSlashCommands   bool          `json:"supportsSlashCommands"`   // 支持 get_commands 动态拉取斜杠命令
	SupportsImages          bool          `json:"supportsImages"`          // 支持 base64 图片附件
	SupportsSteer           bool          `json:"supportsSteer"`           // 生成中支持 steer / followUp 插话
	SupportsResume          bool          `json:"supportsResume"`          // 支持续接已有 sessionId
	PersistedTranscriptMode string        `json:"persistedTranscriptMode"` // "native" | "local-mirror" | "memory-only"
	StaticModels            []ModelPreset `json:"staticModels,omitempty"`  // 非动态查询型 Agent 的预设模型清单
	CLIBinary               string        `json:"cliBinary,omitempty"`     // 主可执行名（如 "agy" / "codex"）
	CLIAvailable            bool          `json:"cliAvailable"`            // 本机 PATH 探测结果（带 30s 缓存）
	UnavailableHint         string        `json:"unavailableHint,omitempty"`
}
```

### 2.2 各 Agent 能力矩阵（目标状态）

| 能力位 | **Antigravity (P1)** | **Codex (P2)** | **Pi (基线)** | **Claude Code (P2)** | **OpenCode (P2)** | **外部 ACP 插件 (P5)** |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| `supportsStreaming` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `supportsAbort` | ✅ | ✅（进程树） | ✅ | ✅ | ✅ | ✅ |
| `supportsResume` | ✅（`--conversation`） | ✅（`exec resume`） | ✅ | ✅（`--resume`） | ✅（`--session`） | 按声明 |
| `supportsSetModel`（热切） | ❌ | ❌ | ✅ | ❌ | ❌ | 按声明 |
| `supportsStartupModel`（预选） | ✅（`--model`） | ✅（`--model`） | ✅ | ✅（`--model`） | ✅（`--model`） | 按声明 |
| `supportsSetThinking` | ❌ | ✅（`--config model_reasoning_effort`） | ✅ | ❌ | ❌ | 按声明 |
| `supportsSlashCommands` | ❌（仅 GUI 内置） | ❌（仅 GUI 内置） | ✅（动态） | ❌（仅 GUI 内置） | ❌ | 按声明 |
| `supportsImages` | ❌（P1 先禁用） | ✅（`--image` 临时文件） | ✅ | ✅（base64 content block） | ❌ | 按声明 |
| `supportsAskUser` | ◐（P1 预留 / P6 接牌桌） | ❌（`--ask-for-approval` 映射） | ✅ | ✅（P2/P6 接牌桌） | ❌ | ✅（ACP 原生） |
| `persistedTranscriptMode` | **`local-mirror`** | `native` | `native` | `native` | `native` | `local-mirror` 或 `native` |
| `protocolStability` | `beta` → `stable` | `beta` → `stable` | `stable` | `beta` | `beta` | `experimental` |

### 2.3 Antigravity（第 1 优先）专项实现规格

1. **CLI 启动与探活**（严守合规红线：仅调用官方已登录 `agy` CLI 公开参数）：
   - `agy --print= --input-format stream-json --output-format stream-json [--conversation <sessionID>] [--model <model>]`
   - 探测 `exec.LookPath("agy")` 缓存 30s；不可用时 `Capabilities.CLIAvailable = false` 并给出清晰指引。
2. **协议事件完整映射（`pkg/aisessions/chat/antigravityadapter.go`）**：
   - `event == "init"`：捕获 `conversation_id` → 写入 `bridge.setSessionID(cid)` 并立刻 emit `thread_started` + 触发 `Session` 内部 `sessionID` 更新，确保 `chatsse.go` 无需等下一轮即可 `PromoteSession`。
   - `event == "step_update"`：
     - `step_type == "agent_response"` → `AssistantDelta`（支持增量 `text_delta`）；
     - `step_type == "thought"` / `"thinking"` / `"planner_thought"` → `ThinkingDelta`；
     - 其他工具类步骤（`run_command` / `read_file` / `edit_file` / `search` 等）：
       - `state == "ACTIVE"` → `ToolCallStart`（抽取精简参数摘要放入 `Detail`）；
       - `state == "RUNNING"`（有增量输出时）→ `ToolCallUpdate`；
       - `state == "DONE"` / `"ERROR"` → `ToolCallEnd`（`ToolStatus: "completed" | "failed"`）。
   - `event == "result"`：解析 `usage.{input_tokens, output_tokens, cache_read_tokens}`，成功 emit `agent_end`；`status == "ERROR"` emit `turn_failed`。
3. **本地对话镜像（`pkg/aisessions/chat/transcript_mirror.go` + `pkg/aisessions/mirror_reader.go`）**：
   - 存储路径：`<WaveDataDir>/chat-transcripts/<source>/<safeSessionID>.jsonl`（原子追加，0600 权限，单行 JSON：`{seq, ts, turnId, role, text, thinking, tools[], usage}`）。
   - **写入时机**：仅对 `Capabilities.PersistedTranscriptMode == "local-mirror"` 的会话生效；在 `chatsse.go` 收到 `Prompt` 时落 `user` 记录，在 `TurnEnd` 时落聚合后的 `assistant` 记录，再发射 `TurnPersisted{Persisted: true}`。
   - **读取回退**：`aisessions.Manager.LoadMessages` 当原生 provider 返回 `len(messages) == 0` 且存在镜像文件时，自动解析该 JSONL 返回标准 `[]SessionMessage`，并在响应元信息中附带 `transcriptSource: "local-mirror"`，前端显示极克制的徽标「本地对话镜像」（不伪装成读取了 `agy` 内部数据库）。
   - **并发与清理**：按 `sessionID` 加进程内互斥锁；支持 `DeleteSession` 时同步清理对应镜像文件。

### 2.4 Codex（第 2 优先）专项实现规格

1. **首轮与续接生命周期（`pkg/aisessions/chat/codexadapter.go`）**：
   - 首轮：`codex exec --json --skip-git-repo-check [--model <m>] [-c model_reasoning_effort=<lvl>] <prompt>`
   - 续接：`codex exec resume <threadId> --json --skip-git-repo-check [--model <m>] <prompt>`
   - 当 stdout 收到 `{"type":"thread.started","thread_id":"..."}` 时，立刻更新 `codexBridge.threadID` 并同步到 `Session`，结合 B1 修复在 `TurnEnd` 后自动 `PromoteSession`，保证第二轮 GUI 对话 100% 续接同一线程。
2. **完整 NDJSON 映射表**：
   - `item.started` / `item.updated` / `item.completed`：
     - `item.type == "reasoning"` → `ThinkingDelta`
     - `item.type == "agent_message"` → `AssistantDelta`（做增量 diff，避免重复输出全文）
     - `item.type == "command_execution"` → `ToolCallStart/Update/End`（`ToolName: "bash"`, `Detail: command + aggregated_output tail`）
     - `item.type == "file_change"` → `ToolCallStart/End`（`ToolName: "file_change"`, `Detail: changes[].path`）
     - `item.type == "mcp_tool_call"` → `ToolCallStart/End`（`ToolName: server/tool`）
   - `turn.completed` → 提取 `usage.{input_tokens, cached_input_tokens, output_tokens}` 发射 `Usage` + `TurnEnd`。
   - `turn.failed` / `error` → 发射 `TurnFailed`（含 stderr 最后 4 KiB 摘要）。
3. **跨平台进程树中止（`pkg/aisessions/chat/prockill_windows.go` & `prockill_unix.go`）**：
   - Unix：`SysProcAttr{Setpgid: true}` + `syscall.Kill(-pid, syscall.SIGTERM)`（2s 后 `SIGKILL`）。
   - Windows：优先通过 `AssignProcessToJobObject`（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`），降级兜底 `exec.Command("taskkill", "/PID", pid, "/T", "/F")`；确保点击 Stop 按钮后不留孤儿 `node`/`powershell` 子进程。

### 2.5 OpenCode & Claude Code（第 3 优先）规格

- **OpenCode（`pkg/aisessions/chat/opencodeadapter.go`）**：
  - 启动形态：`opencode run --format json [--session <id>] [--model <provider/model>] <prompt>`（与 Codex 同构的 per-turn 桥接架构，复用抽取出来的 `turnCmdBridge` 公共基类，减少重复代码）。
  - 解析 OpenCode JSON event流（`sessionID` / `text` / `tool_use` / `step_finish`）翻译为 `ChatEvent`。
- **Claude Code（`pkg/aisessions/chat/claudeadapter.go` 增强）**：
  - 结合 B1 修复 `PromoteSession`；补齐 `image` content block 透传；保留 `AskUser` 扩展位供 Pack P6 接入 CommonText 审批牌桌。

### 2.6 前端 `ChatComposer` 能力驱动适配规则

在 `frontend/app/view/aisessions/` 中新增 `chat-capabilities.ts`（纯函数 + Hook）：
1. `fetchChatProviders()` 解析 `GET /api/aisessions-chat` 完整返回 `Map<string, ChatCapabilities>`（缓存 + 手动刷新）。
2. **`ChatComposer` 行为规则表**：
   - `capabilities.cliAvailable === false` → 输入框禁用并显示行内提示条（含 `unavailableHint` 与「前往设置 · 插件与 Hook 中心」按钮）。
   - `capabilities.supportsSlashCommands === false` → **绝不发 `get_commands` RPC**，仅展示 `BUILTIN_SLASH_COMMANDS` 中当前能力允许的项（例如隐藏 `/compact`、仅当支持模型时显示 `/model`）。
   - `capabilities.supportsSetModel === false && capabilities.supportsStartupModel === true` →
     - **新会话未发首条消息前**：模型芯片可点，显示 `capabilities.staticModels`（用户选中的 `model` 通过 `POST /api/aisessions-chat` 的 `model` 字段传给 CLI `--model`）；
     - **已开始会话**：模型芯片变为只读展示（tooltip：「当前 Agent 仅支持新会话前指定模型」）。
   - `capabilities.supportsSetThinking === false` → 隐藏思考深度按钮，不发 `get_thinking_levels`。
   - `capabilities.supportsImages === false` → 隐藏附件回形针按钮，粘贴图片时 toast 提示「当前 Agent 暂不支持 GUI 图片输入」。
   - `capabilities.persistedTranscriptMode === "local-mirror"` → 会话头栏显示极轻标识 `本地镜像`，提示用户该会话正文由 Snorkeling 本地存档保留。

---

## 3. 架构设计 B：设置面板独立大标签页「插件与 Hook 中心」

### 3.1 设置面板注册点（精确到文件与符号）

1. **`frontend/app/view/waveconfig/waveconfig-model.ts`**：
   - `ConfigFileIds` 增加 `"agentPluginsHooks"`（位置放在 `"agentAccess"` 与 `"hero"` 之间）。
   - `ConfigFileDescribedIds` 增加 `"agentPluginsHooks"`。
   - `makeConfigFiles()` 增加：
     ```ts
     {
         nameKey: "waveconfig:files.agentPluginsHooks.name",
         path: "agentpluginshooks",
         descKey: "waveconfig:files.agentPluginsHooks.description",
         hasJsonView: false,
         visualComponent: AgentPluginsHooksContent,
     }
     ```
2. **i18n 键（`frontend/i18n/locales/{en,zh}/waveconfig.json`）**：
   - `files.agentPluginsHooks.name`：`插件与 Hook 中心` / `Plugins & Hooks`
   - `files.agentPluginsHooks.description`：`Agent 插件注册表、托管 Hook 足迹与实时诊断` / `Agent plugin registry, managed hook footprint & live diagnostics`
3. **旧模态窗兼容（`frontend/app/modals/agenthooksettingsmodal.tsx`）**：
   - 顶部增加醒目跳转条「打开完整插件与 Hook 中心（支持 Diff / 卸载 / 实时日志）」→ 打开 Settings 并直达 `agentpluginshooks`；不粗暴删除旧入口，避免破坏任何既有快捷方式或测试。

### 3.2 页面信息架构（4 个子视图 + 顶部统一健康条）

- **顶部统一健康条（Health Strip，数据与 `wsh agent doctor` 同源）**：
  - 显示：`已启用插件 N/M`、`Hook 健康度 X/Y（N 个待升级）`、`近 1h 触发次数 & 错误数`、右侧操作按钮 `一键体检（Doctor）` / `全部升级 Hook`。
- **子视图 1：Agent 插件（Plugins）**
  - 按「内置插件（Built-in）」与「外部插件（External · `~/.snorkeling/plugins/agents/`）」分组卡片/表格。
  - 每行展示：图标与名称、来源标签（`Built-in` / `External`）、**5 切片能力点阵**（`身份` / `启动` / `Hook` / `会话` / `GUI对话`）、CLI 探测状态（版本或缺失提示）、信任状态（外部插件默认 `待信任 · 先审后挂`，显示 SHA-256 摘要，点击「审查并信任」后解锁）、启用/禁用开关。
  - 点击任意行打开右侧 **插件详情抽屉（Detail Drawer）**：完整展示 5 个 Facet 配置、GUI 能力矩阵、只读 `manifest.json` 源码、以及快捷按钮「打开 GUI 对话测试」「跳转到该 Agent 的 Hook 足迹」。
- **子视图 2：托管 Hook 足迹（Managed Hooks）**
  - 彻底解决“软件改了我本机哪些文件不知道”的焦虑：
    - 表格列：Agent、受管脚本路径（可一键复制/打开所在目录）、宿主配置文件路径（如 `~/.codex/config.toml`、`~/.claude/settings.json`、`~/.gemini/antigravity/hooks.json`）、当前版本 vs 目标版本（`v24 → v25`）、备份快照状态、操作按钮区。
    - **交互式 Diff 预览**：点击「预览变更」调用 `HookDiffCommand`，展示目标宿主配置即将写入/移除的统一 diff（只读，不修改磁盘）。
    - **一键安全操作**：`安装 / 升级`（自动先备份到 `<WaveDataDir>/hook-backups/<provider>/<timestamp>/`）与 `干净卸载`（精准移除 Snorkeling 标记段或还原备份文件，不动用户自己的其他 hook 配置）。
- **子视图 3：实时探针与日志（Live Inspector）**
  - **测试探针栏**：针对每个已安装 Hook 的 Agent 提供 **「发送测试探针（Ping）」** 按钮 → 后端调用 `HookPingCommand`，真实执行已安装的 Hook 脚本（注入 `SNORKELING_HOOK_PROBE=1`），校验能否走通 `agent-rpc-sock` / token 鉴权并记录端到端往返耗时（ms）与 stderr。
  - **实时事件流水表**：订阅 `WPS` 事件（或轮询 `HookEventsCommand`），展示最近 200 条 Hook 触发记录（时间戳、Agent、类型 `Probe / PreToolUse / Stop / Notification / TurnEnd`、BlockID/SessionID、耗时 ms、退出码、状态徽标）；支持按 Agent / 仅看错误筛选；点击行展开完整 JSON 载荷与 stderr 原始输出，附「复制诊断包」按钮。
- **子视图 4：工作流钩子（Workflow Hooks）**
  - 与上面的「系统集成 Hook（只负责状态上报）」清晰分层：
  - 允许用户通过声明式卡片配置软件级事件自动化规则（存储在 `settings.json["agent:workflowhooks"]`）：
    - 触发事件：`onSessionDone` / `onSessionError` / `onRateLimited` / `onAskUser`
    - 过滤条件：`provider`（全部或指定）、`projectGlob`（可选）、`minDurationSec`（避免短命令刷屏）
    - 执行动作：`system-notify`（系统通知）｜`hub-enqueue`（推入 CommonText 审批牌桌）｜`hero-dispatch`（唤醒指定 Hero，**强制复用 `pkg/hub/trigger.go` 防乒乓冷却与幂等去重**）｜`shell-hook`（需显式开启高风险确认）
  - 提供「模拟触发」按钮，直接走 dry-run 链路验证规则命中情况。

### 3.3 新增后端包与 RPC / CLI 契约

#### 3.3.1 后端包划分
- **`pkg/agenthook/`**（从 `pkg/agentstatus/hookinstall.go` 抽离并增强）：
  - `types.go`：`HookDescriptor`、`ManagedFileFootprint`、`HookDiffResult`、`HookUninstallResult`、`HookTelemetryEvent`、`HookPingResult`
  - `backup.go`：原子备份 `<WaveDataDir>/hook-backups/<provider>/<ts>-<filename>` 与安全还原
  - `patcher_json.go` & `patcher_toml.go`：带 marker 的无损注入与无损摘除 + 内存 dry-run Diff 计算（不触盘即可输出 unified diff）
  - `telemetry.go`：线程安全环形缓冲（默认容量 200），`agentstatus.Report` 入口零分配写入一条诊断记录
  - `ping.go`：真实子进程探针执行器（超时 5s，捕获 stdout/stderr/exitCode/rttMs，绝不污染真实 Block 状态）
  - `descriptors/{antigravity,codex,claude,pi,opencode}.go`：5 家各自的声明与安装/卸载描述（从 2053 行巨石彻底拆解为每家 ~180 行）
- **`pkg/agenthook/workflow.go`**：
  - 工作流钩子规则加载、匹配与执行（接入 `pkg/hub.TriggerDispatcher` 与 `pkg/hub.Manager`）。

#### 3.3.2 WSH RPC 与 CLI 对称清单

| RPC 命令名（`pkg/wshrpc/wshrpctypes.go`） | 权限 Scope | 对应 `wsh` CLI | 说明 |
|---|---|---|---|
| `AgentPluginListCommand` | `Observe` | `wsh plugin list [--json]` | 返回内置 + 外部插件列表、5 切片状态、CLI 探测与信任摘要 |
| `AgentPluginTrustCommand` | `Admin`（需确认） | `wsh plugin trust <id> --digest <sha256> --yes` | 批准或撤销第三方插件信任（带摘要锁定） |
| `AgentPluginToggleCommand` | `Data` | `wsh plugin enable/disable <id>` | 启用/禁用指定插件 |
| `HookFootprintCommand` | `Observe` | `wsh hook status [--provider X] [--json]` | 返回每家受管文件列表、版本、备份状态与健康度 |
| `HookDiffCommand` | `Observe` | `wsh hook diff <provider> [--action install\|uninstall]` | 纯内存计算宿主配置文件 Before/After Unified Diff |
| `HookInstallCommand`（扩展既有） | `Admin` | `wsh hook install <provider> --yes` | 先备份再安装/升级 |
| `HookUninstallCommand` | `Admin` | `wsh hook uninstall <provider> [--restore-backup] --yes` | 精准摘除 Snorkeling Hook 片段或恢复备份 |
| `HookEventsCommand` | `Observe` | `wsh hook logs [--provider X] [--errors-only] [--limit 50]` | 查询最近 200 条 Hook 触发流水与 stderr |
| `HookPingCommand` | `Observe` | `wsh hook ping <provider>` | 触发真实探针脚本验证端到端连通性与耗时 |
| `WorkflowHookListCommand` / `SaveCommand` | `Observe` / `Data` | `wsh hook workflow list/test` | 读写与 dry-run 测试工作流钩子规则 |

---

## 4. 架构设计 C：插件式 Agent 架构（`AgentPluginManifest v1`）

### 4.1 目录约定与发现优先级

- **内置插件（Compiled-in）**：打包在 Go 二进制中（`pkg/agentplugin/builtin/`），涵盖 `antigravity`、`codex`、`pi`、`claude`、`opencode`、`gemini`。
- **用户/第三方插件目录**：`<WaveConfigDir>/plugins/agents/<plugin-id>/manifest.json`（默认 `~/.config/snorkeling/plugins/agents/` 或遵循 `SNORKELING_DATA_HOME`）。
- **合并优先级**：`builtin < settings.json["agent:profiles"][id] 局部覆盖 < 外部同 id 插件（仅在已信任时生效）`。
- **安全门禁（Trust Pinning）**：
  - 信任记录保存在 `<WaveDataDir>/plugin-trust.json`：`{ pluginId, manifestSha256, entrySha256, approvedAt, approvedBy: "user-ui" | "cli" }`。
  - 任何外部插件一旦磁盘上的 `manifest.json` 或可执行入口字节发生变化，SHA-256 不匹配 → **立即自动降级为 `trust_stale`，拒绝拉起任何外部子进程或执行 Hook 写入**，并在插件与 Hook 中心提示重新审查差异。

### 4.2 `manifest.json` 完整 Schema（v1）

```json
{
  "$schema": "https://snorkeling.dev/schemas/agent-plugin-v1.json",
  "schemaVersion": 1,
  "id": "cursor-cli",
  "version": "0.1.0",
  "origin": "external",

  "identity": {
    "label": "Cursor CLI",
    "emoji": "⚡",
    "iconSvg": "assets/icon.svg",
    "accentColor": "#38bdf8",
    "cliBinary": "cursor-agent",
    "versionArgs": ["--version"],
    "installHint": "Install Cursor CLI and run `cursor-agent login`"
  },

  "launch": {
    "defaultArgs": [],
    "modelFlag": "--model",
    "resumeTemplate": ["resume", "{{sessionId}}"],
    "cwdMode": "process-dir",
    "envPassthrough": ["CURSOR_*"]
  },

  "hooks": {
    "mode": "declarative",
    "requiredVersion": 1,
    "scriptTemplate": "hooks/status-hook.mjs",
    "hostConfig": {
      "path": "~/.cursor/hooks.json",
      "format": "json-merge",
      "jsonPointer": "/hooks/Stop",
      "markerKey": "snorkeling-agent-status"
    },
    "probeEnv": { "SNORKELING_HOOK_PROBE": "1" }
  },

  "sessions": {
    "mode": "jsonl",
    "rootDir": "~/.cursor/sessions",
    "glob": "**/*.jsonl",
    "maxScanFiles": 2000,
    "fields": {
      "id": "session_id",
      "title": "title",
      "updatedAt": "updated_at",
      "projectPath": "cwd",
      "messageRole": "role",
      "messageText": "content"
    }
  },

  "chat": {
    "tier": "sidecar-acp",
    "entry": ["node", "bridge/acp-bridge.mjs"],
    "protocol": "acp-v1",
    "capabilities": {
      "supportsStreaming": true,
      "supportsAbort": true,
      "supportsStartupModel": true,
      "supportsAskUser": true,
      "persistedTranscriptMode": "local-mirror",
      "protocolStability": "experimental"
    },
    "staticModels": [
      { "id": "claude-sonnet-4", "name": "Claude Sonnet 4" },
      { "id": "gpt-5", "name": "GPT-5" }
    ]
  }
}
```

### 4.3 五大切片的渐进扩展规则

1. **所有切片除 `identity` 外均可选**：一个极简插件可以只提供 `identity + launch`（立刻出现在新建 Agent 列表与 TUI 启动器）；补上 `sessions` 就能在 AI Sessions 面板里浏览历史；补上 `hooks` 就进 Hook 管理中心；补上 `chat` 就获得 GUI 对话 + Hero Bot 无头驱动能力！
2. **`sessions` 三种后端模式**（直接扩展现有 `pkg/aisessions/provider_declarative_*.go`）：
   - `sqlite`（已有，Antigravity 在用）
   - `jsonl`（Pack P5 新增：声明根目录、glob 和字段 JSON path，自动复用 `session_tail.go` 的尾部快读与 SQLite 增量索引）
   - `external-cmd`（Pack P5 新增：调用插件自带脚本 `list --limit N` / `read --id X`，严格 5s 超时 + 10 MiB stdout 上限）
3. **`chat` 两档驱动模式**：
   - **Tier 1 `declarative-cli`（零代码）**：指定 `dialect`（复用内置 `pi-rpc` / `claude-stream-json` / `agy-stream-json` / `codex-exec-jsonl` / `opencode-json`）与 `argvTemplate`，无需写任何桥接代码。
   - **Tier 2 `sidecar-acp`（标准外部进程协议）**：Snorkeling 拉起 `chat.entry` 子进程，通过 stdin/stdout 换行 JSON-RPC（对齐 **ACP — Agent Client Protocol** 子集，兼容 `ChatEvent`）：
     - Snorkeling → 插件：`initialize`、`session/new`、`session/prompt`、`session/cancel`、`permission/respond`
     - 插件 → Snorkeling：`session/update`（`text_delta` / `thinking_delta` / `tool_start` / `tool_update` / `tool_end`）、`session/request_permission`（直译为 `ChatEvent{Type: AskUser}`）、`turn/done`、`turn/error`
   - 任何外部插件只要 80~150 行 Node.js 或 Python 实现上述 5 个方法，放进 `~/.config/snorkeling/plugins/agents/<id>/` 并在设置页点击「信任」，**无需重新编译 Snorkeling** 即可获得完整的 GUI 对话、Hero Bot 常驻对话与 CommonText 审批接入。

---

## 4.5 架构设计 D：Hero 悬浮直聊与伴随面板（`hero-hover-ux` 方案 A）

> 痛点根治：当前（v0.0.157）悬浮右侧 WidgetsBar 的 `Hero` 图标只能选 Hero 上台或跳转详情；要跟 Hero Bot 聊一句，必须点进 Hero 视图 → 选角色 → 在详情页局部区域打字，打断主工作区心流。方案 A 让 Hero 真正具备 Orca / Grok Bot 般的**随手唤起、随手直聊、随手审批**体验。

### 4.5.1 布局与双联浮层结构（精确对齐 `hero-hover-ux/index.html` 方案 A）

- **右浮层 `picker-a`（复刻并增强现有 `HeroLaunchFloatingWindow`）**：
  - 宽 `400px`、最大高 `min(80vh, 640px)`，停靠在右侧 WidgetsBar 左侧 `offset(8)` 处；
  - 顶部保留 Agent 类型 chips（读取插件注册表，支持 Antigravity / Codex / Pi / Claude / OpenCode）+ 模型输入框；
  - 中部 Hero 列表每行新增实时徽标：`⚡N`（来自 `HubListCommand` 的该 Hero 待批准数）+ 绿点（未读通知/新回复）；
  - 底部保留 `注入主工作目录` + `确认（上台开 TUI 块）` 按钮（原有 TUI 上台主流程零退化）。
- **左伴随浮层 `panel-a`（新增 `frontend/app/workspace/hero-hover-companion.tsx`）**：
  - 紧贴 `picker-a` 左侧 `8px` 间距展开（宽 `416px`，高 `min(74vh, 600px)`；若视口左侧空间 `< 430px`，自动折叠为 `picker-a` 内抽屉覆盖模式，绝不裁切出屏）；
  - **顶栏**：Emoji + Hero 名称 + 当前驱动 Agent/模型标签 + 角色简介 + 状态胶囊（`值勤中` / `等你批准`）+ 快捷按钮：`📌 钉住`、`🖥 升格 TUI`（走已有 `AgentResumeCommand`）、`↗ 打开详情`、`✕ 关闭`；
  - **3 个 Tab**：
    1. **`对话`（默认 Tab，真实可输入！）**：直接复用并精简封装已落地的 `HeroBotChatPanel`（新增 `variant="compact"` 模式），直连 `HeroBotThreadCommand` / `HeroBotSendCommand` / `HeroBotAbortCommand` + `Event_AgentRun` 实时流式推送；
       - 在 `picker-a` 顶部切换 Agent chip / 模型时，自动作为 `profileOverride` / `modelOverride` 传入 `HeroBotSendCommand`（让用户可在悬浮窗里临时指定用 Antigravity 或 Codex 与该 Hero 对话）；
       - 若该 Hero 有待审批条目，对话区底部显示 `⚡ 有 N 条待批准 → 去审批` 快捷跳转条。
    2. **`审批`**：展示该 Hero 关联的待批准项（合并 `HubListCommand({ sourceId: "hero-memory", project/heroId })` 与高危 `AskUser` 转发项），每张卡显示风险等级（低/中/高）、标题、详情与「批准 / 拒绝 / 稍后」三按钮；
       - 批准/拒绝调用 `HubActCommand({ confirm: true })`（高风险保持二次确认），完成后自动往该 Hero 对话流插一条系统回执行并刷新徽标。
    3. **`通知`**：展示该 Hero 最近的 Journal / 调度完成通知 / 未读提醒，支持单条点已读与「全部标为已读」。

### 4.5.2 四个必须写死的交互防坑契约

1. **共享悬停安全走廊（Hover Safe Bridge）**：
   - `picker-a` 与 `panel-a` 之间存在 `8px` 视觉间隙；必须共用同一个 `useSharedOutsideHoverClose` 计时器（1000ms），并在间隙铺一条 `pointer-events: auto` 透明桥接热区，确保鼠标从 Hero 列表滑进左侧输入框时**绝不会闪关**。
2. **输入态自动钉住（Auto-Pin on Focus / Typing / Streaming）**：
   - 当 `panel-a` 满足以下任一条件时，自动置 `pinned = true`，**完全暂停 `onPointerLeave` 自动关闭**：
     - 输入框处于 `focus` 状态或草稿内容非空；
     - 当前 Hero Bot 正在流式生成（`streaming === true`）；
     - 用户手动点了顶栏 `📌 钉住` 按钮或打开了高风险二次确认框。
   - 用户按 `Esc`（先清草稿/取消确认，再关浮层）或点击 `✕` 时释放钉住并关闭。
3. **跨浮层切换平滑防抖**：
   - 鼠标快速扫过 Hero 列表时，左侧 `panel-a` 切换目标 Hero 需加 `140ms` hover intent 防抖（点击则立即切换并锁定目标）；若当前 `panel-a` 处于 `pinned` 状态（用户正在和 Hero A 聊天），鼠标划过 Hero B **只高亮行，不切走左侧正在聊的面板**，只有**显式点击** Hero B 才切换。
4. **复用既有后端零重复造轮子**：
   - 对话层 100% 复用 `0.0.157` 已交付的 `HeroBotThreadCommand` / `HeroBotSendCommand` / `HeroBotAbortCommand` / `HeroBotResetCommand`（仅在 `HeroBotSendRequest` 增量补可选 `ProfileOverride` / `ModelOverride`）；
   - 审批层 100% 复用 `0.0.157` 已交付的 `HubListCommand` / `HubActCommand`（仅支持按 `heroId` 过滤）；
   - 通知未读态走轻量本地持久键 `hero.hover.readNotices.<heroId>`，避免为了未读红点新开后端表。

---

## 5. 分包实施计划（任意 Agent 可直接按包取件开发）

> 每个 Pack 严格限定 `touch` 白名单与可机器判定验收命令；建议在独立 worktree 中按 P1 → P6 顺序逐包提交合并。

### Pack P1（v0.0.158-A）：能力协商 + `PromoteSession` 根因修复 + **Antigravity GUI 对话闭环** — ✅ 已落地（2026-12-23）
- **目标**：让 Antigravity 在 GUI 对话中达到日常可用（新建、预选模型、流式文本+思考+工具步、二轮稳定续接、重开会话正文不丢失）。
- **`touch` 白名单**：
  - `pkg/aisessions/chat/events.go`
  - `pkg/aisessions/chat/antigravityadapter.go` + `antigravityadapter_test.go`
  - `pkg/aisessions/chat/transcript_mirror.go` + `transcript_mirror_test.go`
  - `pkg/aisessions/chat/registry.go` + `piadapter.go` + `claudeadapter.go` + `codexadapter.go`
  - `pkg/aisessions/mirror_reader.go` + `manager.go`
  - `pkg/service/aisessionsservice/chatsse.go` + `chatsse_test.go`
  - `frontend/app/view/aisessions/chat-capabilities.ts` + `chat-capabilities.test.ts`
  - `frontend/app/view/aisessions/sources.tsx` + `chat-composer.tsx` + `session-detail.tsx`
- **关键验收判据（必须出数字）** — ✅ 实测结果（2026-12-23，worktree `snorkeling-hero-hub`）：
  1. `go test ./pkg/aisessions/... ./pkg/service/aisessionsservice/...` → 全绿（aisessions 56.8s / chat 57.7s / service 16.4s，vet 0），且含新增测试：
     - `TestChatSSEPromotesSessionAfterFirstTurn`（首轮前无 ID → 首轮中产出 `conversation_id` → 第二轮复用同一进程：spawn 次数 `== 1`、两轮 prompt 走同一子进程、镜像 4 条记录、`turn_persisted.persisted == true`）✅ PASS；
     - `TestAntigravityLocalTranscriptMirrorRoundTrip`（写 2 轮镜像 → `Manager.Load` 回读 4 条消息，`transcriptSource == "local-mirror"`，ItemKey 稳定，thinking/tools 保留）✅ PASS。
  2. `npx vitest run frontend/app/view/aisessions/` → **62 文件 / 912 测试全绿**（新增 `chat-capabilities.test.ts` 14 例 + `chat-composer.capabilities.dom.test.tsx` 3 例：antigravity `get_commands` 调用次数 `== 0`、静态模型预选可用且随 POST `model` 字段发送、附件/思考控件隐藏）✅ PASS。
  3. `npm run i18n:check` → `allowlist 外 0 条`、`键 parity diff: 0` ✅ PASS（en/zh 各 +7 键，最小 diff）。
  4. 附加门禁：`npx tsc --noEmit` 62=62（既有基线，触及文件 0 新增错误）；`go build ./...` exit 0；`NODE_OPTIONS=--max-old-space-size=4096 npx electron-vite build` exit 0。

### Pack P2（v0.0.158-B）：**Codex GUI 对话加固** + OpenCode & Claude 对齐 + `turn_idle` 修复
- **目标**：Codex 在 Windows/macOS/Linux 上稳定流式对话 + 进程树干净中止；补齐 OpenCode 适配器；消除多工具间隙 `turn_idle` 误判。
- **`touch` 白名单**：
  - `pkg/aisessions/chat/codexadapter.go` + `codexadapter_test.go`
  - `pkg/aisessions/chat/prockill_windows.go` + `prockill_unix.go` + `prockill_test.go`
  - `pkg/aisessions/chat/opencodeadapter.go` + `opencodeadapter_test.go`
  - `pkg/aisessions/chat/claudeadapter.go` + `claudeadapter_test.go`
  - `pkg/aisessions/chat/registry.go`
  - `pkg/agentrun/manager.go` + `manager_test.go`
- **关键验收判据**：
  1. `go test ./pkg/aisessions/chat/... ./pkg/agentrun/...` → 全绿，包含 Codex 全量 NDJSON 事件 fixture 测试（`reasoning` / `command_execution` / `file_change` / `mcp_tool_call`）、Windows/Unix 进程树中止单测、OpenCode adapter 单测、`TestAgentRunIgnoresTransientTurnIdle`。
  2. 跨平台编译：`GOOS=linux GOARCH=amd64 go build ./pkg/aisessions/chat/...` 与 `GOOS=darwin GOARCH=arm64 go build ./pkg/aisessions/chat/...` 均退出 `0`。

### Pack P2.5（v0.0.158-C）：Hero 悬浮直聊伴随面板（`hero-hover-ux` 方案 A） — ✅ 已落地 (`origin/main`)
- **目标**：彻底消除“必须点进 Hero 详情再找一块小区域对话”的摩擦，悬浮右侧 WidgetsBar `Hero` 图标即可在 `picker-a` 左侧伴随面板 `panel-a` 内直接聊天、批提案、看通知并一键升格 TUI。
- **`touch` 白名单**：
  - `frontend/app/workspace/hero-launch-window.tsx`（重构共享 hover bridge、增加列表项 `⚡N` 待批与未读绿点、挂接左侧 `HeroHoverCompanionPanel`）
  - `frontend/app/workspace/hero-hover-companion.tsx` + `hero-hover-companion.dom.test.tsx`（新建 `panel-a`：对话 / 审批 / 通知三 Tab + Auto-Pin 防误关 + 视口窄屏自适应）
  - `frontend/app/view/hero/hero-bot-chat.tsx`（新增 `variant?: "full" | "compact"` 及可选 `profileOverride` / `modelOverride` props，复用 100% 流式收发逻辑）
  - `pkg/wshrpc/wshrpctypes.go` + `pkg/wshrpc/wshserver/herobot.go`（`HeroBotSendRequest` 增量支持 `ProfileOverride` / `ModelOverride`）
  - `frontend/i18n/locales/{en,zh}/workspace.json` + `hero.json`
- **关键验收判据**：
  1. `go test ./pkg/wshrpc/wshserver/... -run TestHeroBot` → 覆盖 `ProfileOverride`/`ModelOverride` 透传测试全绿；
  2. `npx vitest run frontend/app/workspace/hero-hover-companion.dom.test.tsx frontend/app/view/hero/` → 覆盖：① 选中 Hero 展开左侧 `panel-a` 并发消息调 `HeroBotSendCommand`；② 输入框聚焦/草稿非空时 `pointerLeave` 触发 `auto-pin` 不关闭；③ `审批` Tab 批准提案调 `HubActCommand({ confirm: true })` 并清零行上 `⚡N` 徽标；④ 点击 `🖥 升格 TUI` 走 `AgentResumeCommand`；
  3. `npm run i18n:check` → `0` 违规 / `0` parity diff；真机 CDP 验证 `scripts/verify/` 截图确认 `picker-a` + `panel-a` 在 1280px 与 1920px 宽口均无出屏裁切。

### Pack P3（v0.0.159-A）：`pkg/agenthook` 引擎拆解 + Diff / 备份卸载 / 实时探针 RPC & CLI
- **目标**：将 2053 行 `hookinstall.go` 拆解为可维护的 `pkg/agenthook` 引擎，补齐 Footprint、Diff、Backup/Uninstall、200 条实时事件环形缓冲与 `HookPing` 探针。
- **`touch` 白名单**：
  - `pkg/agenthook/**`（新建）
  - `pkg/agentstatus/hookinstall.go`（改为薄代理保留全部公开符号）+ `agentstatus.go`（上报入口写 telemetry）
  - `pkg/wshrpc/wshrpctypes.go` + `pkg/wshrpc/wshserver/hookcenter.go`（新建）
  - `cmd/wsh/cmd/wshcmd-hook.go`（新建）+ `pkg/agentscope/` + `pkg/agentguide/`
  - `frontend/app/store/wshclientapi.ts` + `frontend/types/gotypes.d.ts`（`task generate` 生成）
- **关键验收判据**：
  1. 原有 `go test ./pkg/agentstatus/...` 100% 零回归通过；
  2. 新增 `go test ./pkg/agenthook/...` 覆盖 5 家 `Install → Diff(empty) → Uninstall(restore) → byte-equal original config` 往返测试、`TelemetryRing` 并发 200 条覆盖测试、`HookPing` 模拟成功/失败/超时测试；
  3. `wsh hook status --json`、`wsh hook diff codex`、`wsh hook ping antigravity` 命令单测全绿。

### Pack P4（v0.0.159-B）：设置独立大标签页「插件与 Hook 中心」+ 工作流钩子 UI
- **目标**：按 `design/prototypes/settings/agent-plugins-hooks-chat/` 在设置中落地完整 UI 与工作流钩子规则引擎。
- **`touch` 白名单**：
  - `frontend/app/view/waveconfig/waveconfig-model.ts`
  - `frontend/app/view/waveconfig/agentpluginshooks/**`（新建：`index.tsx`、`plugins-tab.tsx`、`hooks-footprint-tab.tsx`、`inspector-tab.tsx`、`workflow-hooks-tab.tsx`、`*.dom.test.tsx`）
  - `frontend/app/modals/agenthooksettingsmodal.tsx`（增加顶部直达跳转条）
  - `frontend/i18n/locales/{en,zh}/waveconfig.json`
  - `pkg/agenthook/workflow.go` + `workflow_test.go` + `pkg/wconfig/settingsconfig.go`
- **关键验收判据**：
  1. `npx vitest run frontend/app/view/waveconfig/` → 新增 DOM 测试覆盖 4 子标签切换、Diff 预览渲染、卸载二次确认、Ping 探针追加日志、工作流规则保存；
  2. `npm run i18n:check` → `0` 违规 / `0` parity diff；
  3. `npx electron-vite build` → EXIT `0`。

### Pack P5（v0.0.160）：插件式 Agent 架构 `pkg/agentplugin`（Manifest v1 + SHA-256 信任门禁 + ACP Sidecar）
- **目标**：消除 6 处 Agent 硬编码，支持第三方零重编译扩展新 Agent。
- **`touch` 白名单**：
  - `pkg/agentplugin/**`（新建：`manifest.go`、`loader.go`、`trust.go`、`builtin/`、`acp_sidecar.go`）
  - `pkg/aisessions/provider_declarative_jsonl.go` + `provider_declarative_cmd.go`
  - `pkg/aisessions/chat/registry.go`（接入动态插件 Provider）
  - `frontend/app/workspace/agent-launch.ts` + `frontend/app/view/aisessions/utils.ts`（改为读取 `AgentPluginListCommand` 提供的 `resumeTemplate` 与元数据）
- **关键验收判据**：
  1. `go test ./pkg/agentplugin/...` 覆盖：非法 manifest 隔离降级、篡改外部文件触发 `trust_stale` 自动阻断、模拟第三方 Node/Go ACP Sidecar 完成完整 `initialize → prompt → stream → AskUser → turn/done` 闭环；
  2. 用 1 个示例外部插件（`examples/agent-plugins/echo-acp/`）在集成测试中实现**零修改 Go/TS 源码**即出现在插件列表并完成一轮 GUI 对话。

### Pack P6（v0.0.161）：与既有蓝图高阶融合收口
- **目标**：把多 Agent 插件底座与 Hero Bot / CommonText 联邦中枢全面打通（沿用 `design/plans/snorkeling-next-roadmap-2026-12-21.md`）：
  1. 任意插件 Agent 的 `AskUser` 权限请求双向同步至 **CommonText 审批牌桌**（手机/桌面牌桌一键批，回写 `permission/respond`）；
  2. 内置 06:50 **跨仓脉冲晨报 Hero** 模板 + `hub:views`（Agent 自建数据视图，先审后挂）+ Bot 重置记忆自动蒸馏；
  3. 工程体验收口：统一文件打开策略（INBOX L50）、Block 原地并组（INBOX L52）、AI Sessions FTS5 Trigram 预筛选与设置页一键 VACUUM。

---

## 6. 风险与避坑清单（Windows / 跨平台特供）

1. **Windows 路径与反斜杠**：`manifest.json` 里的 `~/` 与相对路径必须统一经 `wavebase.ExpandHomeDirSafe` + `filepath.FromSlash` 规范化；宿主配置 diff 必须保留原文件 CRLF/LF 换行符（参考 `pkg/hub/adapter_markdown.go` 已验证模式）。
2. **绝不损坏用户已有外部配置**：对 `~/.claude/settings.json` 或 `~/.codex/config.toml` 做注入/卸载时，**严禁整文件覆盖重写**；JSON 使用结构化键级增删（保留用户其他 hook），TOML 仅操作带 `# SNORKELING_AGENT_STATUS_BEGIN/END` 围栏块，并在每次写入前强制留存带时间戳备份。
3. **测试隔离红线**：所有 `pkg/agenthook`、`pkg/agentplugin`、`pkg/aisessions` 单测必须通过 `t.TempDir()` + `t.Setenv("HOME"/"USERPROFILE"/"CODEX_HOME"/"CLAUDE_CONFIG_DIR"/"ANTIGRAVITY_HOOKS_DIR", ...)` 完全隔离，**严禁碰触开发机真实用户目录**。
4. **反循环护栏**：工作流钩子触发 Hero 时必须携带 `(SourceEventID, RuleID)` 幂等键并经过 `pkg/hub.TriggerDispatcher` 冷却窗（默认 15s），防止「Hero 完成 → 触发 `onSessionDone` → 又唤醒自己」的死循环。
