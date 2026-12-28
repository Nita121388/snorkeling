# N-1228 agent-wait-block：`wsh agent wait --block` 无消息阻塞等待原语 — 方案设计

> 夜间接力第 14 轮（INBOX #15② 残留项）。只读调研产出，未改任何产品代码。
> 仓库：/Users/nita/Primary/projects/snorkeling（branch main, HEAD 27773a639）。

## 0. 问题

外部 agent 主从编排（master agent 通过 wsh 操控 slave agent 块）时，master 发完消息后只能用
`wsh block read` 轮询 slave 块有没有新输出。实测痛点：

1. **慢**：`wsh block read` 对 term 块走前端 tab route 的 scrollback 拉取（见 §1.2），
   一次 13-28s（28 个活动块时更差）。
2. **贵**：Pi 全屏 TUI 一次返回大量空行，token 浪费严重。
3. **无语义**：轮询只能"读内容再自判"，没有"块有新输出就唤醒我"的原语。

目标：一个**块级、无消息副作用、阻塞等待**的 CLI 原语
`wsh agent wait --block <id>`，语义 = "等这个块有新输出 / 等一轮收口"，
超时不是错误（对齐 `wsh session wait` 的 exit 3 口径）。

---

## 1. 现状梳理（代码事实，含行号）

### 1.1 先例口径：`wsh session wait`（会话级终态等待）

- CLI：`cmd/wsh/cmd/wshcmd-session.go:806-876`（`sessionWaitRun`）
- 服务端：`pkg/wshrpc/wshserver/session_commands.go:113`（`SessionWaitCommand`）
- 语义：轮询 `agentcontrol.GetSessionRecord`（live merge），直到状态匹配 `--until idle|done|blocked|working`。
- 关键契约（agent wait 必须对齐）：
  - **超时不是错误**：`matched=false` + warnings `["wait-timeout"]`，CLI 设 `WshExitCode = 3`
    （"timed out, nothing broken"，与 exit 1 错误区分，不用解析 stderr）。
  - timeout 默认 60s，cap 30m（`sessionWaitMaxTimeoutMs = 1800000`，N57-1218 / INBOX #29③）。
  - PollMs clamp [100, 2000]，默认 250ms。
  - **RPC socket deadline 必须大于等待窗口**：`rpcTimeout = wait + 15000ms slack`
    （`sessionWaitRpcSlackMs`），否则慢等待会被误判成传输错误（exit 1）而非 matched=false（exit 3）——
    与 `agent send --wait-reply` 同一个坑，注释里写得很清楚。
  - `E_NOT_FOUND`（会话不存在）立即返回，不进入等待循环。
  - cmd 与 server 两侧常量镜像（cmd 不 import server 包），改一处要同步另一处。
- 另一个 exit 3 先例：`wsh agent run wait`（`cmd/wsh/cmd/wshcmd-agent-run.go:455-477`），
  `res.TimedOut → WshExitCode = 3`，测试先例 `wshcmd-agent-run_test.go:282-303`。

### 1.2 `wsh block read` 现状（为什么轮询贵）

- CLI：`cmd/wsh/cmd/wshcmd-block.go:301`（`blockReadRun`），服务端
  `pkg/wshrpc/wshserver/ui_commands.go:24` → `pkg/agentcontrol/ui.go:189`（`ReadBlock`）。
- term 块路径（`ui.go:239 readTermBlock`）：
  1. `wstore.DBFindTabForBlockId` 找 tab；
  2. `termScrollbackFn`（`ui.go:45`）向**前端渲染进程**发 `TermGetScrollbackLines` RPC，
     拉宽窗口（`tail*4` 行）再本地切片——依赖 tab 已挂载、跨进程、全量行；
  3. 前端路由不可用时 fallback `fillTermBackendSnapshot`（`ui.go:285`）走 agentgate VT 快照。
- 这就是 13-28s/次 + 空行噪音的根源：**每次轮询都做一次全量内容读**。
- **新先例**（本轮 feec69d43，INBOX #15①）：`pkg/wshrpc/wshserver/agentsend.go:565 readTermTail`——
  `WFS.Stat` 拿逻辑 size，`WFS.ReadAt` 只读尾部窗口，绕开前端、绕开 2MB 环形全量物化。
  证明 **Stat 是便宜元数据读**：term 文件是 2MB Circular 环形缓冲（`DefaultTermMaxFileSize`，
  `blockcontroller.go:47`），`Stat().Size` 是**单调递增的逻辑 size**（环形回卷只影响物理布局，
  `ReadAt` 内部做 offset 翻译，`filestore/blockstore.go:370`）。
  → "有没有新输出"只需比较两次 Stat 的 Size，根本不需要读内容。

### 1.3 agentstatus 状态语义（`pkg/agentstatus`）

- 状态表（`agentstatus.go:18-25`）：`blocked / working / idle / release / error / rate-limited / unknown / stale`；
  agent 自报的 `done` 归一化为 `idle`（`NormalizeState`）。
- 状态写入即广播：`pkg/wshrpc/wshserver/wshserver.go:97` 附近，每次状态更新
  `wps.Broker.Publish(Event_AgentStatus, scope=block ORef, data=status)`。
- **关键限制**：状态流只覆盖**装了 status hook 的 agent**（pi/claude 等）。裸 term 块、
  未接 hook 的 agent 完全没有状态事件。state 也只有"回合粒度"，没有"新输出"粒度。

### 1.4 term 输出 append 路径（事件已存在）

`pkg/blockcontroller/blockcontroller.go:449 HandleAppendBlockFile(blockId, BlockFile_Term, data)`：

```go
err := filestore.WFS.AppendData(ctx, blockId, blockFile, data)   // ① 落盘（环形）
wps.Broker.Publish(wps.WaveEvent{                                // ② 发事件
    Event:  wps.Event_BlockFile,
    Scopes: []string{waveobj.MakeORef(OType_Block, blockId).String()},
    Data:   &wps.WSFileEventData{ZoneId, FileName: "term", FileOp: FileOp_Append, Data64: ...},
})
```

- **所有** term 输出（本地 PTY read loop `shellcontroller.go:786-795`、远程块经
  `ControllerAppendOutputCommand` `wshserver.go:542`）都统一走这一个函数 → **块级
  term append 事件天然存在、带 scope、带增量数据**，目前只有前端消费。
- 进程内订阅 seam 也现成：`pkg/wshrpc/wshserver/sessionwatch.go:54 bareRpcEventSource`
  （`EventListener.On` + `EventSubCommand`，sessionwatch 生产在用）。

### 1.5 sessionwatch 注册表（12-10 P0）——为什么不能直接拿它当 wait

`pkg/sessionwatch`：进程级事件订阅（state/block-closed/session-created），但它的**唤醒通道
是向目标块再发一条 `wsh agent send --async` 消息**（`sessionwatch.go:24-33`）。
对"外部 agent 等待"场景这是**消息副作用**（污染 slave 的会话、可能触发新一轮执行），
正好是本任务标题里"无消息"要避开的东西。它解决的是"Hero 被动巡逻"，不是"外部 agent 主动阻塞等待"。

### 1.6 agentdispatch 三段回执（`pkg/agentdispatch`）

- 状态机 `pending → delivering → confirmed / failed (+ waiting_user)`；三段回执
  `acceptedat（文字进 TUI 输入缓冲）→ submittedat（回车确认）→ confirmedat（status hook 报活跃）`。
- **confirmed ≠ 新输出，更 ≠ 回合结束**：它只证明"agent 开始干活了"。且 dispatch 记录是
  内存态（MaxRecords 500），只覆盖走 `wsh agent send` 的投递，不覆盖用户手动交互或 agent 自发输出。

### 1.7 `agent send --wait-reply` 的四信号采样器（`--for turn-end` 的直接素材）

`pkg/wshrpc/wshserver/agentsend.go:748 waitForReply` + `replysignal.go`（全部同包 `wshserver`）：

- **两档采样**（真机 2026-11-21 教训）：廉价档 = `agentstatus` slot + `os.Stat`（session 文件）；
  只有廉价档显示"已收口（idle/done）且文件长过基线"才付昂贵档（会话索引 turn count + turn 正文）。
- 完成谓词 `replyComplete`：state settled + fileSize 增长 + turnCount 增长；正文读不回
  记 `reply-empty` 不谎称超时；终端错误（hook error）走独立快车道不排队。
- 基线盲区自报：`collectWarnings`（`reply-no-agentstatus` / `reply-no-session-yet` /
  `reply-turn-count-unavailable`）+ `incompleteSignalWarnings`（超时时指出哪路信号没对齐）。

**这些 helper（`replySettled`、`collectReplySignal`、`newReplySampler`、`sleepCtx`）就在
`wshserver` 包里，新的 AgentWaitCommand 同包可直接复用，零搬运。**

---

## 2. 方案对比

### 方案 A：term 文件尾增量（推荐）

**A0（P0）：Stat 轮询。**
`AgentWaitCommand` 服务端进入等待循环：调用时刻采样基线
`baseSize = WFS.Stat(blockId, "term").Size`（先验块存在，`wstore.DBMustGet`）；
每 poll（250ms 起，clamp 同 session wait）再 Stat 一次，`size > baseSize` 即"有新输出"。

- 成本：一次 Stat = filestore 缓存条目 + zone 锁（`blockstore.go:177`），活动块条目本来就是热的，
  **不读内容、不走前端**——比 block read 轮询便宜 3-4 个数量级，且零 token 消耗。
- 结果里可附带 `appendedbytes = size - baseSize`，调用方可据此再决定要不要做一次
  `block read --tail`（此时才付内容读的成本）。
- **quiet 窗口**：TUI 一轮输出是持续 append 的流，编排者通常要"输出稳定"而不是"第一个字节"。
  所以 matched 条件 = `size > base && now-lastGrowTs >= quietMs`（`--quiet-ms`，默认 500，
  0 = 首字节即返回）——与 agentsend 的 quiet window 同一语义。

**A1（P1 增强）：事件驱动唤醒。**
用 `bareRpcEventSource` 同款 seam 订阅 `wps.Event_BlockFile`（scope = 目标块 ORef），
事件到达 → Stat 复核 → matched；Stat 轮询降为 2s 兜底（防事件丢失）。
收益：毫秒级唤醒、多 waiter 时零轮询成本。P0 可不做（Stat 轮询已足够便宜），
作为独立 commit 的优化项。

**为何 A 正确**：作用域是块本身（term 文件），不依赖 agent 有没有 status hook、不依赖
会话索引新鲜度、不向块注入任何消息。`HandleAppendBlockFile` 是所有本地/远程 term 输出的
唯一汇聚点（§1.4），覆盖面即所有 term/agent 块。

### 方案 B：agentstatus 状态机（等 working→idle 边沿）

- 语义 = "一轮收口"，但：
  1. **缺"新输出"粒度**——agent idle 时输出一条日志又 idle，B 只能告诉你它 idle；
  2. **无 hook 的 agent 无信号**（§1.3），裸 term 块直接不适用；
  3. **基线边沿问题**：wait 开始时 agent 已 idle 会立刻误 matched，需要
     sessionwatch `lastState` 同款的边沿检测才能表达"下一次转变"。
- 而且：**这个能力已经存在**——`wsh session wait <id> --until idle --block <id>`（§1.1）
  就是它。再造一个"等 idle"没有增量；真正的缺口是"等新输出"。
- 结论：B 不作为主通道，但 `--for turn-end` 模式应**复用**它的状态信号
  （与 waitForReply 的四信号合流，见下）。

### 方案 C：agentdispatch 派发回执

- 语义 = "我上次派发的消息被确认在跑"。confirmed ≠ 新输出 ≠ 回合结束（§1.6）；
  只覆盖 agentsend 链路的投递；回执是内存态。
- 对编排者的真实价值已在 `agent send --wait-reply`（四信号收尾）里实现——
  **agent wait 就是它的解耦版**：send 是"发送 + 等回执"，wait 是"只等"。
  把 wait 绑到 dispatch id 反而收窄了适用面（等不了用户手动敲的那轮）。
- 结论：C 不采纳为 wait 通道；文档层面把 `wait` 定位成 `send --wait-reply` 的收尾窗口拆出来
  独立使用（先 send 再 wait 的编排：send 本身已有 quiet window，返回后 wait 的 baseline
  采样点正好落在"输出已稳定"处，语义衔接干净）。

### 推荐

**A（A0 Stat 轮询先行）+ `--for turn-end` 复用 waitForReply 的四信号采样器；B/C 不新造。**

### 与 `wsh session wait` 的异同（明确分工）

| | `wsh session wait` | `wsh agent wait --block` |
|---|---|---|
| 作用域 | 会话（live record merge，可跨索引） | **块**（term 文件字节流） |
| 等什么 | agent **状态**（idle/blocked/working） | **输出增量** / 回合收口 |
| 依赖 | session 可解析（agentstatus/索引至少一路可用） | 仅块存在；无 hook、无索引也能等 output |
| 信号源 | GetSessionRecord 轮询 | WFS.Stat（+P1 事件）/ + 状态与 turn count |
| 副作用 | 无 | 无（不写块、不发消息） |
| 共享契约 | exit 3 口径、30m cap、PollMs clamp、RPC slack 15s、warnings 数组 | 同左（镜像常量，cmd 侧不 import server 包） |

一句话：session wait 等"agent 到了什么状态"，agent wait 等"这块终端长出了什么"。

---

## 3. CLI 契约草案

```
wsh agent wait --block <id|this> [--for output|turn-end] [--timeout 30s] [--quiet-ms 500] [--json]
```

- `--block`：块 id 或 `this`（`this` = `$WAVETERM_BLOCKID`，走 `sessionBlockArg` 同款客户端解析，
  N-1228-wsh-this-block-env-fallback 先例）。
- `--for output`（默认）：等 term 文件出现基线之后的新增字节，并在 quiet 窗口内无更多增长后返回。
- `--for turn-end`：等当前回合收口——复用 waitForReply 语义：`replySettled(state)` +
  term 文件增长 + （有会话时）turn count 增长；无 session/hook 时退化到 output+state 信号，
  warnings 自报盲区（`reply-no-agentstatus` / `reply-no-session-yet` 同款）。
- `--timeout`：Go duration，默认 30s，cap 30m（与 session wait 一致）。
- `--quiet-ms`：输出稳定窗，默认 500，clamp [100, 10000]；`0` = 首字节即 matched。
- `--json`。

**文本输出**（对齐 session wait 的 tab 分隔风格）：

```
matched	<true|false>
for	<output|turn-end>
state	<agentstatus state or ->
waitedms	<ms>
appendedbytes	<N>
warnings	...（每行一条）
```

**JSON**：

```json
{
  "version": 1, "blockid": "...", "view": "term|agent", "for": "output",
  "matched": true, "outcome": "matched|timed-out|cancelled",
  "reason": "term-growth:2048" | "turn-end:turn=5" | "wait-timeout",
  "waitedms": 1234, "appendedbytes": 2048,
  "fromstate": "working", "tostate": "idle",
  "warnings": []
}
```

**退出码**（对齐 wshcmd-session.go:806-876 / agent-run wait 先例）：

| exit | 含义 |
|---|---|
| 0 | matched（等到事件） |
| 3 | 超时，matched=false + `wait-timeout` warning（EC-TIME 口径：超时不是错误） |
| 1 | E_USAGE（参数）/ E_NOT_FOUND（块不存在，立即返回不进循环）/ E_UNSUPPORTED（非 term/agent view） |

RPC 客户端侧：`RpcOpts.Timeout = timeoutMs + 15000` slack（sessionWaitRpcSlackMs 同款，
防慢等待被误判传输错误）；cmd 侧常量与 server 侧镜像注释。

**服务端伪代码**（`pkg/wshrpc/wshserver/agentwait.go`，同包直接调
`replySettled` / `collectReplySignal` / `newReplySampler` / `sleepCtx`）：

```
block := wstore.DBMustGet(ctx, blockId)        // E_NOT_FOUND 立即返回
view := meta.view; if view ∉ {term, agent} → E_UNSUPPORTED
base := statSize(blockId)                       // Stat 失败 → 0（仍可等增长）
baseState / baseTurn := collectReplySignal(...)  // turn-end 用；盲区进 warnings
loop {
  size := statSize(blockId)
  switch for {
  case "output":
    if size > base && now-lastGrowTs >= quietMs → matched("term-growth")
  case "turn-end":
    if replySettled(state) && size > base && turnCount > baseTurn → matched("turn-end")
  }
  deadline → matched=false（outcome=timed-out）
  sleepCtx(ctx, pollMs) 失败 → outcome=cancelled（RPC deadline 先到）
}
```

---

## 4. 改动文件清单

| # | 文件 | 改动 |
|---|---|---|
| 1 | `pkg/wshrpc/wshrpctypes.go` | `AgentWaitRequest` / `AgentWaitResult` 类型 + WshServer 接口方法声明（`// command "agentwait", wshserver.AgentWaitCommand` 惯例） |
| 2 | `pkg/wshrpc/wshserver/agentwait.go`（新） | `AgentWaitCommand`：参数 clamp、基线采样、等待循环、warnings（复用同包 replysignal helpers） |
| 3 | `cmd/wsh/cmd/wshcmd-agent-wait.go`（新） | CLI 子命令 `agent wait`（挂 `agentCmd`，wshcmd-agent-launch.go:133 同款）；超时路径 `WshExitCode = 3` |
| 4 | 生成 | `go run ./cmd/generatego` 重生成 `pkg/wshrpc/wshclient/wshclient.go` + `pkg/agentskill/content/snorkeling-control/reference/commands.md`（cmd/generatego/main-generatego.go:20 常量钉住） |
| 5 | `pkg/agentscope/scope.go` | `commandScopes` 加 `"agentwait": Observe`（只读等待；`TestAgentSurfaceRegistrationComplete` 会钉死列表，漏了外部 token 一律 E_FORBIDDEN——**scope 分配表按 12-07-f-1207 惯例需 nita 签 G1**，建议 Observe） |
| 6 | （后续可选）`pkg/agentmcp/server.go` | `snorkeling_agent_wait` 工具镜像（session wait 已有 MCP 面，agentmcp/server_test.go:801 先例）；不阻塞本项 |
| 7 | 测试 | `pkg/wshrpc/wshserver/agentwait_test.go`（真实 WFS 建块写 term 文件，照 agentsend_tail_test.go fixture 法：新增>基线=matched / 无增长=超时 / 非法 view / E_NOT_FOUND / quiet 窗口）；`cmd/wsh/cmd/wshcmd-agent-wait_test.go`（exit 3 路径，照 wshcmd-agent-run_test.go:282-303） |

P1（独立 commit）：`agentwait.go` 内加 `bareRpcEventSource` 式 `Event_BlockFile` scope 订阅，
事件唤醒 + 2s Stat 兜底。

## 5. 验收判据（命令 → 期望数字）

```
go build ./...                                              → exit 0
go vet ./pkg/wshrpc/... ./cmd/wsh/...                       → exit 0
go test ./pkg/wshrpc/wshserver/ -run 'TestAgentWait'        → ok, 0 FAIL
go test ./cmd/wsh/cmd/ -run 'TestAgentWait'                 → ok
go run ./cmd/generatego && git diff --name-only            → 仅 wshclient.go + commands.md
go test ./pkg/agentscope/                                  → ok（scope 表完整性测试）
```

真机判据（外部 agent 编排即验收场景）：

```
wsh agent wait --block <idle-agent-block> --timeout 5s; echo $?   → 3（waitedms≈5000±500，appendedbytes=0）
后台 wsh agent send 后立刻 wait --timeout 60s                      → 0（appendedbytes>0，waitedms≈quiet+轮内）
wsh agent wait --block <id> --for turn-end --timeout 300s         → 0（pi 完整一轮；reason 含 turn）
wsh agent wait --block this（在 agent 块内执行）                  → 正常解析 WAVETERM_BLOCKID
wsh agent wait --block <不存在> --timeout 5s                     → exit 1，stderr 含 E_NOT_FOUND（不等待）
```

## 6. 风险与回滚

1. **Stat 轮询成本**：多 waiter 并发时的 zone 锁竞争。缓解：poll clamp [100,2000] 默认 250ms、
   wait 是短命调用非常驻订阅、P1 事件驱动后轮询归零兜底。可先真机压测 3 个并发 waiter。
2. **环形缓冲 wrap**：`Stat().Size` 是单调逻辑 size，wait 只比较 Size 不读内容，无 wrap 风险
   （ReadAt 才需要环形翻译）。
3. **turn-end 盲区**：无 hook / 无 session 的块四信号缺两路——照 waitForReply 惯例退化 +
   warnings 自报（`reply-no-*`），不谎称超时。
4. **与 send 的衔接**：baseline 在 wait 开始时采样。推荐编排 = send（自带 quiet window 与提交确认）
   返回后再 wait；文档明写，避免"边发边等"的基线歧义。
5. **注册面缺口**：agentscope 漏登记 → 外部 token 一律 E_FORBIDDEN。同 commit 补 scope 表，
   完整性测试钉死；MCP 工具镜像可后置。
6. **回滚**：全新命令 + 新文件 + 两个生成物 + 一行 scope 表，**零现有路径改动**；revert 单 commit
   即可，无数据迁移、无配置兼容问题。P1 事件订阅独立成 commit 再叠一层回滚点。

## 7. 明确不做（边界）

- 不做 push/streaming（wait 是单次阻塞原语；流式等待属 sessionwatch 的领地，且那是
  "往块里发消息"的唤醒模型，与本原语互补不重叠）。
- 不做 term 内容返回（wait 只返回 offset 语义；要看内容由调用方再做一次
  `block read --tail`——此时才付内容成本，与 INBOX #15① 的尾部范围读优化衔接）。
- 不改 `wsh session wait`、不收编 block read。
