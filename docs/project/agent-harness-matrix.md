# Agent Harness 支持矩阵与统一状态机提案

> 来源：INBOX #30（任务调度 Hero，2026-12-12）："agent GUI harness 似乎只支持 pi，且 pi 侧不支持队列编辑、
> 投递语义理解不准、无状态显示；请给出 harness 支持矩阵（投递/队列编辑/状态显示/打断），状态建议统一跨 harness 状态机。"
>
> 本文只做**事实登记 + 方案提案**，不改生产代码。每格结论都带证据（file:line 或命令）。
> 采集时间：2026-12-12。

## 1. 术语

| 词 | 本文含义 |
|---|---|
| **harness** | 一个可被 Snorkeling 驱动的 agent 执行体：TUI 里的 agent CLI（pi/codex/claude/opencode/gemini/antigravity）或 GUI 聊天后端 |
| **投递** | 把一段文本作为"用户输入"送进 agent |
| **队列编辑** | 已排队但未发送的消息能被改写（内容/优先级/顺序） |
| **状态显示** | agent 当前是 running / blocked / waiting_user / idle / error |
| **打断** | 中止当前这一轮（不等它自然结束） |

## 2. harness 清单（唯一来源：`pkg/agentcatalog/discovery.go:34-44`）

`pi` · `codex` · `claude` · `opencode` · `gemini` · `antigravity`

## 3. 四维矩阵

图例：✅ 有 · 🟡 部分/有前提 · ❌ 无

### 3.1 投递

| harness | TUI 投递（`wsh agent send`） | GUI 聊天投递（`/api/aisessions-chat`） |
|---|---|---|
| pi | ✅ | ✅（唯一） |
| codex | ✅ | ❌ |
| claude | ✅ | ❌ |
| opencode | ✅ | ❌ |
| gemini | ✅ | ❌ |
| antigravity | ✅ | ❌ |

证据：
- TUI 投递与 harness 无关：`pkg/agentdispatch/agentdispatch.go` 走 PTY 写入 + 提交确认，状态机
  `pending → delivering → confirmed | failed`（`StateWaitingUser` 为启动交互闸门，`agentdispatch.go:26-40`）。
- GUI 聊天只声明了 pi：`pkg/service/aisessionsservice/chatsse.go:76` → `Source string // "pi" (others TBD)`。

### 3.2 队列编辑

| harness | 有队列层 | 可编辑已排队消息 |
|---|---|---|
| GUI 聊天（pi） | ✅ 前端 `message-queue-store.ts`（high/normal 双车道） | ❌ **无 `update`**（INBOX #29） |
| TUI（全部） | 🟡 `agentdispatch` 有投递记录与忙排队，但**不是可编辑队列**（无"取出改写"语义） | ❌ |

证据：
- `frontend/app/view/aisessions/message-queue-store.ts:48-120`：`enqueue / takeNext / completeActive / clearActive / cancel / promote`，无 update。
- `frontend/app/view/aisessions/message-queue-pill.tsx:23-25`：只有 `onCancel / onPromote / onReorder`。
- `agentdispatch`：有 `Create/Transition/Retry/RequestResume`，语义是"投递一次"，不是消息队列。

### 3.3 状态显示

| harness | 专用 hook | 状态可得性 |
|---|---|---|
| codex | ✅ `InstallCodexHooks` (`pkg/agentstatus/hookinstall.go:139`) | ✅ |
| claude | ✅ `InstallClaudeHooks` (`:245`) | ✅ |
| opencode | ✅ `InstallOpenCodeHooks` (`:337`) | ✅ |
| pi | ✅ `InstallPiHooks` (`:407`) | ✅ |
| antigravity | ✅ `InstallAntigravityHooks` (`:601`) | ✅ |
| gemini | ❌ 无专用 hook | 🟡 只能落到 `shell-integration` / `manual` / `provider` 来源（`agentstatus.go:43-49`） |

判定层现状：`frontend/app/agent-status/agent-status-derive.ts` 只有 stale 看门狗
（`AgentThinkStale=2min` / `AgentStale=5min`）；**S2（进程没了但状态残留 working）/ S3（本轮以 error 结束）无专门判定**（INBOX #32）。

### 3.4 打断

| harness | 打断方式 | 状态 |
|---|---|---|
| TUI（全部） | `wsh block key <block> ctrl+c`（`pkg/agentcontrol/block_keys.go:117`，20 次/10s 限速） | ✅ |
| GUI 聊天（pi） | 前端 `abort()` → 断开 SSE → 服务端 `session.Abort(r.Context())`（`chatsse.go:101,248`） | ✅ |

## 4. 统一状态机提案

现状是两套互不相通的状态：
- **TUI 侧**：`agentstatus`（runtime 状态）+ `agentdispatch`（投递状态）
- **GUI 聊天侧**：`use-chat-stream.ts` 的 `idle / sending / streaming / error`（`ChatStreamStatus`）

提案（单一口径，前端与 CLI 共用命名）：

```
idle        无活动轮次
sending     已投递，尚未收到 agent 首个信号
streaming   agent 正在产出（含工具执行）
queued      有消息排队但未投递（仅 GUI 聊天 / 未来的 TUI 队列）
blocked     agent 停下来等人（登录/目录信任/未知提示）→ 对应 dispatch 的 waiting_user
stale       超阈值无新信号（看门狗），可细分 think-stale / hard-stale
error       本轮以 error 结束（需 error 字段带原文）
```

映射关系（不改实现，仅命名对齐）：

| 现有 | 统一状态 |
|---|---|
| `agentdispatch` `pending` | `queued`（TUI 语义）或 `sending`（已开始写 PTY） |
| `agentdispatch` `delivering` | `sending` |
| `agentdispatch` `waiting_user` | `blocked` |
| `agentdispatch` `confirmed` + agentstatus running | `streaming` |
| `agentstatus` stale（2min/5min） | `stale`（细分见 #32） |
| `ChatStreamStatus.sending` | `sending` |
| `ChatStreamStatus.streaming` | `streaming` |
| `ChatStreamStatus.error` | `error` |

## 5. 对 INBOX #29（队列编辑）的结论

- **只有 GUI 聊天（= 目前只有 pi）有真正的"消息队列"**，所以 #29 的编辑能力只在那一条链路有意义；
- TUI 侧做"队列编辑"需要先有可编辑队列（现在只有 dispatch 记录），**不在 #29 范围**；
- #29 可以照常做，但要在 UI 上把"TUI 块没有队列"这一事实表达清楚（不渲染 pill），避免用户误以为消息被排队。

## 6. 缺口清单（建议各自建包，不在本文实施）

1. **gui-chat-source-generic**：`chatsse.go` 的 `source` 只认 pi；扩到其它 harness 需要后端 provider 抽象（当前 TBD）。
2. **gemini-status**:gemini 无专用 hook，状态靠兜底来源，准确性低于其它五个。
3. **stuck-session-detect**（INBOX #32）：S2/S3 无判定，`session list --json` 无时间戳。
4. **tui-queue-edit**：把 agentdispatch 从"投递记录"升级为可编辑队列（大改，需单独设计）。
5. 状态命名统一（本文第 4 节）：需要一次跨前后端的重命名 + i18n，建议与 #32 合并做。
