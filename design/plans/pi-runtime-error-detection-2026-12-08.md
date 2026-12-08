# Pi 运行期报错精准识别、防洗白与报错透出方案（2026-12-08）

> 状态：▲ 设计活跃（未实现，已按 nita 拍板收敛为「选 A + 选 1」，待按 `loop/` 建包实施）
> 镜像源：`pkg/agentstatus/hookinstall.go`, `pkg/agentstatus/agentstatus.go`, `pkg/wshrpc/wshserver/replysignal.go`, `pkg/wshrpc/wshserver/agentsend.go`, `frontend/app/agent-status/agent-status-derive.ts`, `frontend/app/agent-status/agent-status-chip-view.ts`, `frontend/app/session-overview/overview-card-send.ts`, `frontend/app/session-overview/overview-board.tsx`
> 对应原型：无（沿用现有 `AgentStatusChip` 与 Overview `blocked` 列，不新增按钮）

---

## 1. 背景与根因取证（实机案例）

2026-12-08 真机实测 `pi` 运行中途遇到上游错误：
```text
Error: 400: {"code":"9","message":"safety check failed","type":"upstream_error"}
If this looks like a pi bug, /bug sends a report to the developers.
```
光标回到空闲输入框，任务实际半路中断。对照现有代码与本机 `pi` 扩展类型定义（`@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`），定位到 **4 个明确缺陷**：

| # | 缺陷 | 代码证据 | 后果 |
|---|---|---|---|
| 1 | **报错 60 秒后被洗白成绿色 `Done`（已完成）** | `pkg/agentstatus/hookinstall.go:908,923,932-936` + `frontend/app/agent-status/agent-status-derive.ts:266-278` | `after_provider_response` 把错误写在 `source: "provider"`（TTL 仅 60s），随后 `agent_settled` 仍在 `source: "hook"` 报 `idle`（`prevState = working`）。60 秒后 `provider` 过期，canonical 退回 `hook: idle + prevState: working`，被前端渲染成**绿色已完成（Done）** |
| 2 | **只听 HTTP 状态码，漏抓 SSE 流内错误** | `pkg/agentstatus/hookinstall.go:928-937` | 很多上游错误在 HTTP `200` 建连后通过流事件返回；`after_provider_response` 看到 `status=200` 反而把 `provider` 槽清掉。而 Pi 原生在 `turn_end` / `agent_before_settle` 提供了权威的 `outcome: "completed" \| "aborted" \| "error"` 以及 `message.stopReason` / `message.errorMessage` |
| 3 | **Windows 并发 `spawn wsh.exe` 缺少 `--seq` 导致乱序覆盖** | `pkg/agentstatus/hookinstall.go:981-997` + `pkg/agentstatus/agentstatus.go:324-333` | 每次 `report` 异步 `detached spawn wsh.exe` 且未传 `--seq`。若 100ms 内秒报 400，慢一点完成的 `working` 进程会把先抵达的 `error` 覆盖回 `working` |
| 4 | **报错原文未透出 UI，`waitForReply` 干等超时** | `frontend/app/agent-status/agent-status-chip-view.ts:186-192`、`agent-status-derive.ts:311-324`、`pkg/wshrpc/wshserver/agentsend.go:711-784` | `agent-status-service.ts:97` 已解析 `status.message`，但 `buildAgentStatusChipView` 和 `agentStatusPresentation` 都忽略了 `message`，看板只显示干瘪的 `Error`；同时 `waitForReply` 不识别 `StateError`，遇到报错仍干等 60~300s 直到超时 |

---

## 2. 范围边界与硬约束（已拍板：选 A + 选 1）

### 本次纳入（Must Have）
1. **Pi 扩展精准抓终态报错 + 防乱序 + 持久标红不洗白**（`pkg/agentstatus/hookinstall.go`）
2. **后端 `agentstatus` 对 `Message` 做脱敏与单行截断**（`pkg/agentstatus/agentstatus.go`）
3. **`waitForReply` 对终态 `hook` 槽 `StateError` 立刻早返回**（`replysignal.go` + `agentsend.go` + `overview-card-send.ts`）
4. **前端透出脱敏报错原文**（`agent-status-derive.ts` + `agent-status-chip-view.ts` tooltip + Overview 报错卡片紧凑单行摘要）

### 明确不做（显式非目标，严禁越界）
- ❌ **不动 `blockcontroller` / `shellcontroller` 的进程崩溃退出逻辑**（已拍板选 A，留作后续独立包）。
- ❌ **不做任何自动切模型、自动发送 `"继续"` 或自动 PTY 注入**（防止内容风控死循环与并发抢输入）。
- ❌ **不在 Overview 卡片上新增「重发继续」等新按钮**（已拍板选 1，保持卡片操作区布局零变化）。
- ❌ **不修改系统/用户环境变量，不破坏 `AgentStatusChip` 的 I1/I2 不变量**。

---

## 3. 模块详细设计

### 3.1 Pi 扩展状态机升级（`pkg/agentstatus/hookinstall.go`）

递增 `hookInstallVersion`（`24 → 25`），让 Snorkeling 在启动/校验时自动刷新用户本机的 `snorkeling-agent-status.ts`。

#### 3.1.1 权威事件依据（已对照本机 Pi `types.d.ts` 核实）
- `agent_start`：`AgentStartEvent`（回合开始）
- `turn_end`：`TurnEndEvent`（含 `outcome: "completed" | "aborted" | "error"`、`message: AgentMessage`；assistant 失败消息上含 `stopReason === "error"` 及 `errorMessage?: string`）
- `message_end`：`MessageEndEvent`（含 `message: AgentMessage`，可提取 `stopReason` / `errorMessage`）
- `agent_before_settle`：`AgentBeforeSettleEvent`（含最终 `outcome: "completed" | "aborted" | "error"`）
- `agent_settled`：`AgentSettledEvent`（所有自动重试/compaction 彻底结束后触发，含 `aborted: boolean`）
- `after_provider_response`：`AfterProviderResponseEvent`（含 `status: number`）
- `ui_prompt_start` / `ui_prompt_end`：`UIPromptStartEvent` / `UIPromptEndEvent`（含 `kind`, `title?`）
- `session_shutdown`：退出清理

#### 3.1.2 槽位分工（杜绝 `provider` 与 `hook` 冲突！）
- **`source: "provider"`（短 TTL = 60s）**：**仅用于运行中的瞬时重试错误提示**（`after_provider_response` 收到 `429` / `>=400` 时上报；收到 `200..399` 或回合结束时 `release`）。
  - **绝不能去掉 `provider` 槽的短 TTL**！因为 `StateError`（rank 4）> `StateWorking`（rank 3），若把永久错误留在 `provider` 槽，下次 `agent_start` 报 `hook: working` 会被旧 `provider: error` 压死！
- **`source: "hook"`（无 TTL，持久化直到下次状态变更）**：拥有本轮最终状态权威：
  - `agent_start`：清空内存里的 `runError` 与 `lastOutcome`，向 `hook` 槽报 `working`（`phase: "thinking"`, `ttlMs: THINK_TTL_MS`），同时按需 `release` 残留的 `provider` 槽（若有）。
  - `message_end` / `turn_end`：纯内存记录（**不额外 `spawn wsh.exe`**，零进程开销）：
    - 若 `event?.message?.stopReason === "error"` 或 `event?.message?.errorMessage` 非空，记录 `runError = extractErrorSummary(event.message.errorMessage)`、`runReason = classifyErrorReason(event.message.errorMessage, lastHttpStatus)`；
    - 若 `event?.outcome === "error"`，记录 `lastOutcome = "error"`；若 `event?.outcome === "completed"`，清空 `runError`（说明前一次错误已被 Pi 内部自动重试恢复！）。
  - `agent_before_settle`：以 `event?.outcome` 更新最终 `lastOutcome`（`"completed" | "aborted" | "error"`）。
  - `agent_settled`：
    - 若 `event?.aborted === true` 或 `lastOutcome === "aborted"`：用户主动按 `Esc` 取消，**不算报错**，向 `hook` 槽报 `idle`，并清理 `provider` 槽（若有）。
    - 若 `lastOutcome === "error"` 或（`lastOutcome !== "completed"` 且 `runError` 非空）：向 **`hook` 槽直接报持久 `error`**（不传 `ttlMs`，传 `--reason <runReason>` 与 `--message <runError>`），**绝不报 `idle`**，并清理 `provider` 槽（若有）。
    - 其它情况（正常完成）：向 `hook` 槽报 `idle`，并清理 `provider` 槽（若有）。
  - `ui_prompt_start` / `ui_prompt_end`（顺手补齐）：
    - `ui_prompt_start`：向 `hook` 槽报 `blocked`（`phase: "approval"`, `--reason "ui-prompt"`, `--message <event.title>`）；
    - `ui_prompt_end`：恢复为 `working`（若此前 `current` 活跃）或 `idle`。

#### 3.1.3 5 条核心状态流转自检
1. **正常完成**：`agent_start(hook:working)` → `agent_before_settle(completed)` → `agent_settled` → `hook:idle`（前端呈现绿 `Done`）。
2. **429 瞬时限流但 Pi 自动重试成功**：`after_provider_response(429)` → `provider:rate-limited(60s)` → 重试 200 → `after_provider_response(200)` 释放 `provider` → `agent_before_settle(completed)` → `agent_settled` → `hook:idle`（正确呈现绿 `Done`）。
3. **400 safety check failed / SSE 流内报错中止**：`turn_end(error, errorMessage)` + `agent_before_settle(error)` → `agent_settled` → **`hook:error`（持久，无 60s 过期，`message="400: safety check failed"`）** → Overview 永久留在 `blocked` 列直到用户处理，绝不变绿 `Done`。
4. **用户按 `Esc` 中断**：`agent_settled(aborted:true)` → `hook:idle`（不误报红）。
5. **报错后用户重新发消息**：`agent_start` → `hook:working` 直接覆盖 `hook:error`（自动自愈，无残留红标）。

#### 3.1.4 单调 `--seq` 与错误摘要清洗
- 在 `snorkeling-agent-status.ts` 顶层增加单调序号：
  ```js
  let reportSeq = Date.now() * 1000;
  function nextSeq() {
    reportSeq += 1;
    return reportSeq;
  }
  ```
- 每次 `report(...)` 传入 `["--seq", String(nextSeq())]`（后端 `agentstatus.go:328` 按 `bs.seqs[source]` 丢弃乱序旧包，彻底消灭 Windows 异步 `wsh.exe` 并发乱序覆盖）。
- `report(...)` 支持 `opts?.message`，通过 `args.push("--message", cleanMessage)` 传参（`spawn` 数组传参，不经过 shell 解析）。
- 仅当本轮实际发过 `provider` 槽报告（设布尔标记 `providerSlotDirty`）时，才在 `agent_start`/`agent_settled` 发一次 `provider` 的 `release`，避免正常回合白白多起一次 `wsh.exe`。
- `extractErrorSummary(raw)`：
  - 将换行/制表符折叠为单个空格并 trim；
  - 若形如 `Error: 400: {"code":"9","message":"safety check failed","type":"upstream_error"}` 这类带 JSON 的上游错，优先提炼为紧凑人类可读格式（如 `400: safety check failed`），提炼失败则保留原文；
  - 截断至 ≤160 字符（超出拼 `…`）。

---

### 3.2 后端 `agentstatus` 脱敏与长度保护（`pkg/agentstatus/agentstatus.go`）

- 在 `sanitizeReport`（`agentstatus.go:247`）中对 `report.Message` 做统一加固：
  1. 折叠 `\r`/`\n`/`\t` 为单空格并 trim；
  2. 执行轻量凭据脱敏（覆盖 `Bearer <token>`、`sk-...`、`ghp_/gho_/github_pat_...`、`AIza...`、`api[_-]?key=...` 等常见密钥模式，替换为 `[REDACTED]`）——**写在 `pkg/agentstatus` 内部，严禁 import `pkg/agentcontrol` 或 `pkg/agentgate`**，保持 `pkg/agentstatus` 零业务重依赖；
  3. 按 rune 截断至最多 `200` 字符（超出末尾加 `…`）。
- 保持 `emitStatusDecisionEvent`（`agentstatus.go:580-630`）隐私契约不变：pslog 仍只记录字段名 `"message"`，绝不打印消息原文。

---

### 3.3 `waitForReply` 终态错误早返回（`pkg/wshrpc/wshserver/` + `overview-card-send.ts`）

#### 3.3.1 后端（`replysignal.go` + `agentsend.go`）
- 在 `replyBaseline`（`replysignal.go:60`）增补廉价字段：`source string`、`reason string`、`message string`（在 `replySampler.cheap` 从 `agentstatus.Get(blockId)` 顺手读取，零额外 IO）。
- 在 `waitForReply`（`agentsend.go:726-783`）循环中增加终态错误早返回分支：
  - **精确触发条件**：`now.agentSeq > base.agentSeq && now.source == agentstatus.SourceHook && now.state == agentstatus.StateError`
    - 刻意只认 `SourceHook`：Pi 内部自动重试期间的 `SourceProvider` `error`/`rate-limited` 不应提前打断等待！
  - **返回行为**（不改 `AgentSendResult` RPC 结构体、零生成物抖动，与现有 `reply-agent-blocked` / `reply-timeout` 契约完全一致）：
    - `rtn.Replied = false`
    - 追加 warning：`"reply-agent-error"`；若 `now.message != ""` 或 `now.reason != ""`，追加 `"reply-agent-error-detail " + detail`（最多 160 字符，已经后端脱敏）
    - 打结构化日志后立刻 `return`（不再干等 60~300s）。

#### 3.3.2 前端结果映射（`frontend/app/session-overview/overview-card-send.ts`）
- `outcomeFromSend` 中在判定 `timeout` 之前检查 `warnings` 是否包含 `"reply-agent-error"`：
  - 若命中：映射为 `phase: "failed"`（或保持明确错误态），`errorCode: "E_AGENT_TURN_ERROR"`，`errorMessage` 从 `"reply-agent-error-detail ..."` 提取具体错误摘要（如 `400: safety check failed`），避免把明确报错误标成 `timeout`。

---

### 3.4 前端状态呈现透出报错原文

#### 3.4.1 状态派生与 Chip Tooltip（`agent-status-derive.ts` + `agent-status-chip-view.ts`）
严格遵守 `agent-status-chip-view.ts` 两条既有不变量（**I1**：四变体 `list/board/card/header` 的 `label`/`title`/`runtime` 完全一致；**I2**：兼容类名零变化）：
- `label` 保持紧凑（`"Error"` / `"Rate limited"`），不把长报错塞进胶囊撑爆布局。
- `detailText(status)`：对 `error` / `rate-limited` / `blocked`，优先取 `status.message`（trim 非空），无 `message` 再退回 `status.reason`。
- `agentStatusPresentation`（`agent-status-derive.ts:311`）：`titleSuffix` 优先用 `detailText(status)`（例如 `Error: 400: safety check failed`）。
- `buildAgentStatusChipView`（`agent-status-chip-view.ts:186-192`）：
  - 当 `derived.state === "error" || derived.state === "rate-limited"` 且 `detailText(status)` 非空时，将详情拼入 `title`（例如 `Error (400: safety check failed) — click to mark as read`）；
  - 对非错误状态（`working`/`done`/`idle`/`stale`）保持既有 `title` 文本**完全不变**，确保既有 `agent-status-chip-view.test.ts` 零破坏。

#### 3.4.2 Overview 卡片紧凑报错摘要（`frontend/app/session-overview/overview-board.tsx`）
- 仅当卡片状态为 `status.state === "error" || status.state === "rate-limited"` 且 `status.message` 非空时，在卡片状态区/正文下方渲染一行紧凑的只读报错摘要（单行省略 `text-overflow: ellipsis` + `title={status.message}`，复用现有错误色调变量）。
- **零新增按钮**，非错误状态卡片 DOM 零变化。

---

## 4. 拆包建议（对齐 `loop/` 门链）

建议拆成 **2 个独立小包**依次交付，职责边界清晰、白名单收敛：

| 包序 | 建议包 ID | 类型 | 白名单范围 | 核心判据（G2） |
|---|---|---|---|---|
| **Pack A** | `N-1208-pi-error-hook-and-reply` | bug (P1) | `pkg/agentstatus/hookinstall.go`, `pkg/agentstatus/hookinstall_test.go`, `pkg/agentstatus/agentstatus.go`, `pkg/agentstatus/agentstatus_test.go`, `pkg/wshrpc/wshserver/replysignal.go`, `pkg/wshrpc/wshserver/agentsend.go`, `pkg/wshrpc/wshserver/agentsend_roundtrip_test.go`（或对应单测） | ① Node 真执行生成的 `snorkeling-agent-status.ts`（mock `wsh` 记录 argv）：验证 `turn_end(error)+agent_settled` 报 `hook:error` 且带单调 `--seq` 与精简 `--message`、绝不报 `idle`；验证 `aborted:true` 报 `idle`；验证 `429` 重试后 `completed` 清掉 `provider` 报 `idle`；验证下次 `agent_start` 覆盖 `error` 为 `working`；<br>② Go `agentstatus` 单测：`Message` 脱敏与 200-rune 截断锁、乱序小 `seq` 被丢弃；<br>③ Go `waitForReply` 单测：`SourceHook + StateError` 立即返回 `reply-agent-error` + detail；`SourceProvider + StateError` 不早退；<br>④ `go vet` 全绿 |
| **Pack B** | `N-1208-agent-error-message-ui` | bug (P2) | `frontend/app/agent-status/agent-status-derive.ts`, `frontend/app/agent-status/agent-status-chip-view.ts`, `frontend/app/agent-status/*.test.ts`, `frontend/app/session-overview/overview-card-send.ts`, `frontend/app/session-overview/overview-card-send.test.ts`, `frontend/app/session-overview/overview-board.tsx`, `frontend/app/session-overview/overview-board*.test.tsx` | ① `agent-status-chip-view` 单测：`error`/`rate-limited` 带 `message` 时四变体 `title` 一致包含报错摘要且 `I1/I2` 不变量全绿，其它状态文案零变化；<br>② `overview-card-send` 单测：`warnings` 含 `reply-agent-error` + detail 映射为 `failed` + 报错摘要（非 `timeout`）；<br>③ `overview-board` DOM 单测：`error` 卡渲染单行报错摘要、无新增按钮，非 `error` 卡 DOM 不变；<br>④ `node scripts/check-tsc-baseline.mjs` 错误数不增基线 |

---

## 5. G7 人工真机验收步骤（交付后由 nita 验收）

1. 启动 Snorkeling 后确认 `~/.pi/agent/extensions/snorkeling-agent-status.ts` 已自动升级到 `VERSION=25`（含 `agent_before_settle` 与 `--seq`）。
2. 在 `pi` 中触发一次模型报错（例如 `400 safety check failed` 或无效模型/断流报错）：
   - 等待超过 **65 秒**，确认 Overview 卡片仍稳定停留在第一列「待我处理」且保持红色 `Error`，**不再变回绿色 `Done`**；
   - 卡片与状态徽章 tooltip 可直接看到具体报错原因（如 `400: safety check failed`）；
3. 在该终端手动发一条新消息恢复对话，确认卡片立刻切回 `Working`，红标自动消失；
4. 在 `pi` 运行中按 `Esc` 主动打断，确认状态正常回到空闲/完成，不误报红。
