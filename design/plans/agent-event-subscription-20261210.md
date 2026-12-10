# Agent 事件订阅（session watch）设计 — 含取消订阅、租约、投递语义

> 设计代理产出 · 2026-12-10 · 状态：待评审
> 需求来源：状态维护 Hero（hero-feaa3f86 / 会话 829e6cad）三天巡检实测 + 用户 2026-12-10 提问「订阅的话还需要取消订阅的机制吧」。
> 参考实证：`design/plans/wsh-agent-patrol-perf-20261210.md`（建议 #7 之后的缺口）。
> 本文只做设计，不含实现。所有「待定」项都给了倾向与理由。

## 0. 问题与目标

外部 agent（状态 Hero）需要「会话状态变化 → 自动唤醒我」。现状：

| 原语 | 缺口 |
|---|---|
| `wsh session wait`（`pkg/wshrpc/wshserver/session_commands.go:105`） | 单会话、阻塞轮询（250ms）、最长 5 分钟、无取消、无事件留痕 |
| `scheduledtask`（`pkg/scheduler/`） | 仅时间触发（cron/interval/once/daily/weekly），无事件触发 |
| 进程内 `pkg/wps` Broker | Subscribe/Publish/Persist 只发给前端 WebSocket route；外部 agent 的 `wsh` 进程一退出，route 注销即 `UnsubscribeAll`（`pkg/wshutil/wshrouter.go:878`），**没有「订阅者不在场也要被唤醒」的持久语义** |

目标：一个进程级**订阅注册表（watch registry）**——外部 agent 用一条命令登记「我关心哪些会话事件、事件发生时把我唤醒」，生命周期由**租约 + 显式取消 + 死亡检测**三方回收。取消/过期/回收是一等公民，不是补丁。

非目标（本设计明确不做）：给前端 UI 加订阅管理界面；把 `pkg/wps` Broker 改造成通用消息总线；跨机器推送。

## 1. 事件面清单（设计问题 1）

原则：**只做「会改变外部 agent 决策」的状态迁移，不做内容流**。判据 = 事件的漏发/迟到是否会让外部 agent 做错事。

| 事件 | 判据（何时发） | 数据源 | 频率 | 价值 | 期 |
|---|---|---|---|---|---|
| `state` | 会话规范状态迁移：`working→idle/done`、`working→blocked`、`→rate-limited/error`、非 working→working | `agentstatus` 规范状态（hook+provider+gate 合流，`session live` 同一真相源）经 `wps.Broker` 的 `Event_AgentStatus`（`block:<id>` scope） | 高（重度工具使用时每会话每秒若干次 hook 报告，**迁移级**事件经合并后低得多） | ★★★ Hero 的主唤醒触发 | P0 |
| `block-closed` | agent 块被删除 | 已有 `Event_BlockClose`（scope=block ref），无需新源 | 低 | ★★ 释放订阅、防止对着死块巡检 | P0 |
| `session-created` | 新 agent 会话首次出现（无对应 live 记录的 block 首次 report，或 `aisessions:sessionschanged` 新增） | `Event_AgentStatus` 首报 + `Event_AISessionsSessionsChanged`（`pkg/service/aisessionsservice/aisessionsservice.go:778`，已有 `HasSubscribers` 门） | 低 | ★★ Hero 的「从未维护」检测 | P0 |
| `card-changed` | 会话卡 note/tags/props/hash 变化 | **缺口**：`pkg/agentdata` patch 管线今天不发任何 broker 事件（实测 grep 零 Publish），需在 apply 成功后补一条 publish | 低 | ★ 跨 agent 卡片协同 | P1 |
| `stale` | agentstatus 工作态 TTL 过期衰减为 stale | `pkg/agentstatus/agentstatus.go:534` 的衰减目前是**惰性**的（读时判定），需要定时清扫器才能主动发 | 极低 | ★ 标记僵尸会话 | P1 |
| `dispatch` | agentdispatch 队列状态迁移（waiting_user / failed / confirmed） | `pkg/agentdispatch` 状态机 | 低 | ★★ 投递方（父代理）监督 | P1 |

**明确不做**（噪声或敏感，逐条理由）：

- `chat.isStreaming` / assistant_delta：SSE 高频内容流（`pkg/aisessions/chat/events.go`），毫秒级，对外部 agent 是纯噪声；chat 会话的「回合结束」语义已被 `state` 事件覆盖大半（见 §4.4 注意事项）。若 P2 需要，只做 `chat turn_end` 粗粒度。
- `annotation`、`emoji`：写路径已有 dry-run + hash 前提，消费方就是写入者自己，无第三方价值。
- `marked`（星标）：GUI 视图状态，不改变外部 agent 决策。
- 标题变化：`card-changed` 的 hash 变化已覆盖「有变化」信号，标题文本订阅者要时自己 `session get` 拉，不该推。
- `waveobj:update` 原始流：面向前端渲染，含全部 block meta，外部订阅=越权面。
- `blockfile` / PTY 输出：**敏感**——终端内容可能含 token/密钥（agentgate 的 redact 体系就是为此存在的），绝不进订阅事件。

## 2. 订阅生命周期（设计问题 2）

### 2.1 谁持有订阅

**进程级注册表，锚定订阅者的 blockId**。新增纯 Go 包 `pkg/sessionwatch`（镜像 `pkg/agentcontrol` 的编排层定位：wshserver 只转调，逻辑与测试 seam 都在包内）。

三种锚（anchor）：

| 锚 | 生命周期 | 用途 |
|---|---|---|
| **block 锚**（`OwnerBlockId`） | 持久于 app 进程内；block 关闭即回收；租约到期回收 | Hero / 外部 agent 的主形态（P0） |
| **task 锚**（`OwnerBlockId = "schedtask:<id>"`） | 跟随 scheduledtask 配置，启停/删除联动 | 事件触发定时任务（P1） |
| **route 锚** | 跟随 wsh 进程/route 存活，route 断开走既有 `UnsubscribeAll` | `--follow` 流式（P1） |

不做「session 锚」：订阅的主体是「观察者」，不是被观察对象。

### 2.2 状态机

```
              subscribe(幂等)                       lease 到期
  (不存在) ────────────────→ active ────────────────────→ expired(终态)
                             │  ↑                            ↑
        订阅者 block 关闭     │  │ 成功投递一次 = 隐式续租      │ 连续投递失败≥3 次
                             │  │ --renew 显式续租            │ 且块进程确认死亡
                             ↓  │                            
                        owner-gone(终态)        failing ──→（进程活着则回 active，等待重试）
                             ↑
              cancel（幂等，重复取消返回 already-cancelled）
```

迁移表（机器可判定）：

| 从 | 到 | 触发 | 动作 |
|---|---|---|---|
| — | active | subscribe | 登记、起租、返回 watchid |
| active | active | 同 owner + 同规范化过滤集再次 subscribe | **返回同一 watchid**，续租（幂等语义，巡检每轮重建=免费） |
| active | active | 成功投递事件到 notify 块 | 隐式续租（一次租约周期） |
| active | cancelled | `--cancel <id>` / `--cancel-all --owner` | 撤销、清队列；**再次 cancel 同 id → ok + already-cancelled，不报错** |
| active | owner-gone | 订阅者 block 的 `Event_BlockClose` | 立即回收 |
| active | expired | `LeaseDeadline` 过期（60s 扫描器） | 回收、日志 `[sessionwatch] expire` |
| active | failing | 连续投递失败 ≥ 3 | 记账；块进程已死 → 提前回收；活着 → 退避重试，不回收 |

### 2.3 租约

- 默认 **30 分钟**，`--lease` 范围 `[1m, 7d]`。
- 为什么默认 30m：Hero 巡检周期为分钟级（实测一轮 2.4s+写卡），30m 意味着「Hero 挂了最多 30 分钟后自愈」；且幂等 subscribe 让续租成本≈0。
- 隐式续租：投递成功即证明 owner 活着且能收 → 自动加一个租约周期。这覆盖「长时间挂机的长任务 agent」。
- 显式续租：`wsh session watch --renew <watchid> [--lease 30m]`（给不想被唤醒打扰只想保活的场景）。

## 3. 订阅者死亡检测（设计问题 3）

三层互补，避免「僵尸订阅继续投递」与「漏回收泄漏」：

1. **block 关闭（最快路径）**：registry 内部订阅 `Event_BlockClose`，scope 匹配任一 watch 的 OwnerBlockId → 立即回收全部相关订阅。实测路径已有（`wsh edit --wait` 就靠它）。
2. **租约 TTL（兜底路径）**：60 秒周期扫描器（可注入时钟，测试缩百毫秒档——沿用 `asyncQuietWaitMs` 等既有 var seam 惯例）。防「block 还在但 agent 进程僵死」。
3. **投递健康（语义路径）**：每次唤醒经 agentdispatch（见 §4.1），失败状态可观测。区分两种死：
   - **块进程没了**（`blockcontroller.GetBlockControllerRuntimeStatus` 非 running）→ 连续 3 次失败即提前回收（不等租约）。
   - **块进程活着但忙**（agent send 的 400ms 安静窗拿不到）→ 这**不是死亡**，agentdispatch 队列本来就会排队 + `waiting_user` 门挂起，不计数、不回收，只记 `notifyFailures`。

上限防泄漏：单 owner ≤ 50 条 watch，全局 ≤ 500 条；超限 `E_LIMIT` 拒收。MCP/route 锚定的 `--follow` 订阅不需要租约——route 断开即由既有 `UnsubscribeAll` 回收。

## 4. 投递语义（设计问题 4）

### 4.1 唤醒通道：复用 `wsh agent send`，走异步 dispatch

**结论：不新建推送通道。** 唤醒 = `AgentSendCommand{Async: true}`（`pkg/wshrpc/wshserver/agentdispatch_rpc.go`：立即返回 dispatchid，后台投递，带启动门 waiting_user 挂起与重试）。理由：

1. 这条通道已实测可用（Hero 的唯一唤醒路径），400ms 安静窗、忙时失败重试的**全部坑已被 agentdispatch 解决**——再造一条通道等于把这些坑重踩一遍。
2. agent send 是「写进订阅者自己的块」，权限、脱敏、审计（pslog agent.pubsub trace）全部现成。
3. 异步 dispatch 天然抗「订阅者正在忙」：排队而非失败。

代价：唤醒文本要能被订阅者当提示词消化 → 消息形态固定、带 eventId（见 §9）。

### 4.2 at-least-once + 消费端幂等

- **at-least-once**：agentdispatch 重试、隐式续租后的窗口重叠，都可能让同一事件投两次。唤醒是提示词不是状态写入，重复唤醒的代价=订阅者多跑一次「检查」，而漏唤醒的代价=整个订阅失效。取舍明确。
- **去重键 = `eventId`**（全局单调递增 seq，随事件文本下发）。订阅者自己决定要不要记最近 N 个 id 去重；对 Hero 的巡检模式（每次醒来全量 `session live` 对账），重复唤醒天然无害。
- **顺序**：per-watch 单 worker 串行投递 → 单会话内事件有序；跨会话 best-effort。
- **重放窗口**：registry 进程内环形 buffer，每事件类 256 条（沿用 broker Persist 的 ring 思路，`pkg/wps/wps.go` `MaxPersist=4096` 同构）。`--since-seq <n>` 订阅时补齐错过的；buffer 覆盖不到（seq 过旧）→ 返回 `seqgap:true` 标志 + 一条合成 `gap` 事件，提示订阅者用 `session live` 全量对账。**跨重启不重放**（见 §6）。
- **积压上限**：per-watch 待投队列 100 条。超限丢同会话最旧事件并追加合成 `gap` 标记（丢什么都不能静默）。唤醒本身受全局限速（§5），队列 100 条实际很难满。

### 4.3 `state` 事件的判定要借鉴 replysignal 的教训

`pkg/wshrpc/wshserver/replysignal.go` 开头实证：agentstatus hook 报告**可能迟到、丢失、惰性衰减**，「回合是否结束」不能只看单一信号。因此：

- `state` 事件以 **agentstatus 规范状态的迁移沿**为准（与 `session live`/`session wait` 同一真相源——CLI/GUI/订阅三者永不歧义，这是 `session wait` 已确立的原则）；
- hook 报告迟到导致的短暂 flapping（working→idle→working）由 §5 的 debounce 吸收，不额外加判定器；
- 不承诺「turn 真正落盘」——需要回合级确认的消费者用 `agent send --wait-reply`（建议 #7 已点明它是监督子代理最省事的原语），订阅事件只做「该去看一眼了」。

## 5. 合并与背压（设计问题 5）

- **per-(watch, session) debounce 5s**：窗口内同会话多次状态迁移只投**最新沿**（working→idle→working→idle = 一条 working→idle）。紧急沿（→blocked、→error、→rate-limited）**跳过 debounce 直发**——blocked 意味着可能等人，迟到最贵。
- **批量打包**：一次唤醒消息最多 20 条事件（多会话同时迁移时，如批量发版夜）。每次 `agent send` 都要付一次安静窗等待，打包把 N 次唤醒并成 1 次。
- **限速**：全局 10 次唤醒/分钟、per-owner 5 次/分钟；超限排队（不丢弃）并给 watch 打 `throttled` 标志（`--list` 可见）。40 块规模（Hero 实测）远达不到这个量级，这是为事件洪峰（如 46 块全部同时收工）准备的。
- 30 秒内多变 → debounce 已天然合并；不做更长的窗口聚合（订阅者要新鲜度）。

## 6. 持久化与重启（设计问题 6）

**默认不保留，重启即失效。** 理由：

1. 唤醒目标是 agent 块，app 重启后块虽可恢复但订阅者的「正在等什么」上下文已不可信，陈旧唤醒弊大于利；
2. 幂等 subscribe 使重建成本≈0（Hero 每轮巡检顺手重建）；
3. 跨重启重放需要持久 ring buffer + 事件序列持久化，复杂度与收益严重不成比例。

**可选 `--persist`（P2）**：写进 `settings.json`（跟随 scheduledtask 的存储惯例）。重启恢复语义：只恢复「订阅关系」不恢复「错过的事件」——恢复时给订阅者发一条合成 `restart-gap` 事件（即「醒来后先全量对账」），恢复前 owner block 必须仍存在，否则静默丢弃并日志。

## 7. 权限与隔离（设计问题 7）

- 本机 app token（用户自己的块内）：不设限（`pkg/agentscope` 的既有语义：空 grant = app 级）。
- 外部 agent token：`sessionwatch`（订阅/续租）+ `sessionwatchlist` = **Observe 档**（读状态面）；带 `--notify` 的订阅 = **Launch 档**（因为唤醒动作等价 `agentsend`，`commandScopes["agentsend"]=Launch`，`pkg/agentscope/scope.go:130`）。`--follow` 流式 = Observe。同步要求 `TestAgentSurfaceRegistrationComplete` 的名单更新（少登记 = 运行时 E_FORBIDDEN）。
- **脱敏边界**：事件载荷只带 `sessionKey/sessionId/blockId/provider/title/from/to/eventId/occurredAt`。Message/Reason 复用 `agentcontrol.RedactString`（live 记录同款）。**不带 note 正文**——`card-changed` 只给 hash + 变更标志，note 内容订阅者凭自己的权限走 `session get` 拉。title 纳入（低敏感、决策需要）。PTY/终端内容绝不进事件（§1）。
- 远程连接（`--conn`）与远程 MCP：**P2**。P0/P1 只做本机；远端唤醒需要跨机 agent send 通道，另立设计。

## 8. 与现有原语的关系（设计问题 8）

| 原语 | 决策 |
|---|---|
| `wsh session wait` | **保留，原样不动**。它是单发阻塞原语（Observe、5 分钟上限、超时非错误），与 watch 不冲突。P2 可选把它内部改走 watch registry 消掉 250ms 轮询（对消费者零语义变化），但 P0 不碰——控制 blast radius。 |
| `scheduledtask` | P1 加事件触发：`ScheduledTaskScheduleType` 增 `Type: "event"` + `EventFilter`（事件类+可选会话过滤），CLI `--trigger session-state:working→idle`。**catchup 不补跑**：`FindMissedOccurrence`（`pkg/scheduler/catchup.go`）的 switch 没有 event 分支 → 天然返回 zero（不错误补跑）；但要**补一条显式测试锁死** type=event 必返回 zero，防止将来有人往 switch 里加分支。事件错过的兜底是消费侧全量对账（Hero 巡检），不是补跑。`GetNextRunTime` 对 event 类型返回 zero → `AddTask` 现有代码自动不挂 timer（`scheduler.go:66-68`），零改动接入。武装方式：registry 起一个 task 锚订阅（§2.1），notify = `RunNow` 路径。 |
| MCP | 注册类工具三件套（watch / watch-list / watch-cancel）+ **long-poll 工具**（watch-poll：带 watchid 阻塞最多 25 秒返回事件批量）。**不做 server push**：stdio MCP 无反向通道；long-poll 是务实形态，25s < 常见客户端 30s 超时。 |
| `wsh agent send` | 复用为唯一唤醒通道（§4.1），不叠加。 |

## 9. API 形态（设计问题 9）

### CLI

```
wsh session watch --events state,block-closed,session-created \
    [--session <key|id|blockId>]... \        # 缺省 = 全部会话
    [--lease 30m] [--notify <blockId|this>] [--json]
  → {"watchid":"sw_xxx","created":true,"leaseDeadlineMs":...,"events":[...]}

wsh session watch --list [--json]
  → 每条含 watchid/owner/notify/events/state/leaseRemainMs/
    stats{delivered,coalesced,dropped,notifyFailures,lastDeliveredAt,lastError}

wsh session watch --cancel <watchid>          # 幂等：再取消返回 already-cancelled
wsh session watch --cancel-all --owner <blockId|this>
wsh session watch --renew <watchid> [--lease 30m]
wsh session watch --follow [...] [--since-seq N]   # P1：阻塞流式，逐行 JSON，Ctrl-C 退出即注销
```

### RPC 结构草图（`pkg/wshrpc/wshrpctypes.go`）

```go
// 事件类
const (
    WatchEventState          = "state"           // From→To
    WatchEventBlockClosed    = "block-closed"     // BlockId
    WatchEventSessionCreated = "session-created"  // SessionKey/Provider
    WatchEventCardChanged    = "card-changed"     // P1: CardHash + ChangedFields
    WatchEventStale          = "stale"            // P1
    WatchEventDispatch       = "dispatch"         // P1: DispatchId + State
    WatchEventGap            = "gap"              // 合成：去重/重启/溢出的对账提示
)

type SessionWatchRequest struct {
    Events        []string `json:"events,omitempty"`   // 空 = ["state"]
    SessionIds    []string `json:"sessionids,omitempty"` // key/id/blockId 选择器；空 = 全部
    OwnerBlockId  string   `json:"ownerblockid,omitempty"` // 缺省 "this" 解析
    NotifyBlockId string   `json:"notifyblockid,omitempty"` // 缺省 = owner
    LeaseMs       int      `json:"leasems,omitempty"`
    SinceSeq      int64    `json:"sinceseq,omitempty"`   // P1 重放
    Persist       bool     `json:"persist,omitempty"`   // P2
}
type SessionWatchResult struct {
    WatchId string `json:"watchid"`
    Created bool   `json:"created"` // false = 幂等重建
    LeaseDeadlineMs int64 `json:"leasedeadlinems"`
    LastSeq int64  `json:"lastseq"` // 供 --since-seq 对账
}
type SessionWatchEvent struct {
    EventId      int64  `json:"eventid"`  // 全局单调，app 生命周期内
    Kind         string `json:"kind"`
    SessionKey   string `json:"sessionkey,omitempty"`
    SessionId    string `json:"sessionid,omitempty"`
    BlockId      string `json:"blockid,omitempty"`
    Provider     string `json:"provider,omitempty"`
    Title        string `json:"title,omitempty"`
    From, To     string `json:"from,omitempty,omitzero"` // state 专用（示意）
    OccurredAtMs int64  `json:"occurredatms"`
}
type SessionWatchCancelRequest struct {
    WatchId string `json:"watchid,omitempty"`
    All     bool   `json:"all,omitempty"`
    OwnerBlockId string `json:"ownerblockid,omitempty"`
}
```

### MCP 工具（46 → 50）

`snorkeling_session_watch`（订阅，Launch 档因含 notify）/ `snorkeling_session_watch_list`（Observe）/ `snorkeling_session_watch_cancel`（Observe）/ `snorkeling_session_watch_poll`（Observe，long-poll ≤25s）。

### 唤醒消息形态（注入订阅者 TUI 的文本）

```
[sessionwatch wid=sw_xxx eid=1234]
state <sessionKey> working→idle provider=pi "标题文本"
[sessionwatch wid=sw_xxx eid=1239]
block-closed <blockId>
```

一行一事件、机器可解析、eventId 显式；订阅者醒来后 `session live` 对账（gap-safe 模式）。

## 10. 失败模式与可观测性（设计问题 10）

| 失败模式 | 检测 | 缓解 | 暴露 |
|---|---|---|---|
| 订阅者忙，唤醒送不进 | agentdispatch waiting/重试 | dispatch 队列排队（现有） | watch stats `notifyFailures` |
| 订阅者块进程死亡 | controller runtime status | 连续 3 失败回收 | `[sessionwatch] recycle owner-dead` 日志 |
| 订阅者块被关 | Event_BlockClose | 立即回收 | 日志 + `--list` 消失 |
| 订阅者僵尸（活着不收） | 租约 TTL | 30m 后过期 | `expired` 状态 |
| 事件洪峰 | debounce+限速+队列上限 | 合并/排队/gap 标记 | `coalesced`/`dropped`/`throttled` 计数 |
| 漏发（hook 报告丢失） | 无法直接检测 | at-least-once 的边界即此 | **canary（P1）**：`--heartbeat 30m` 定期投合成事件，「30 分钟零事件」才可断定链路死 |
| registry 自身 bug 静默 | — | 全部计数进 `wsh session watch --list`；pslog `sessionwatch` 结构化事件；巡检 runbook 加一步「读 watch --list 对账 delivered 与 lastError」 | `--list` + 日志 |
| 重启丢订阅 | 设计如此（§6） | 幂等重建；P2 `--persist` | restart-gap 事件 |

自检命令：`wsh session watch --list --json`（数字齐全）；看板侧（P1）把 active watches / delivered/min 画进现有巡检报告。

## 11. 分期落地（设计问题 11）

**P0 — 最小可用（本机 block 唤醒 + 3 类事件 + 租约 + 取消）**

范围：`pkg/sessionwatch`（registry、lease 扫描器、debounce、限速、ring、stats；notifyFn/nowFn 可注入 seam）、`wshrpc` 类型 + wshserver 转调、`wsh session watch` CLI（create/list/cancel/renew）、agentscope 登记、agentguide 文档。

验收判据（全部机器可判定，prove 形态）：

1. `go test ./pkg/sessionwatch/...`：含「A 订阅 B 的 working→idle → 注入假 agentstatus 迁移 → notifyFn 收到含 eid 的消息，≤10s」；
2. 同参数 subscribe 两次 → 同 watchid，created=true/false；`--cancel` 后再 `--cancel` → ok + already-cancelled（幂等红绿断言）；
3. 关闭 owner block（Event_BlockClose 注入）→ `--list` 中消失；
4. 假时钟推过 lease → expired，扫描器回收；
5. 40 会话 5 秒内各 3 次迁移 → 实际唤醒 ≤ 40/5s 被 debounce+限速压到 ≤ 阈值，dropped=0，gap 事件数=0；
6. `go vet` + `go build ./cmd/wsh/` + agentscope 名单测试绿。

**P1 — 扩展事件与合并**

card-changed（agentdata patch 管线补 publish）、stale 清扫器、dispatch 事件、`--since-seq` 重放、`--follow` 流式、canary heartbeat、scheduledtask 事件触发（含 catchup zero 锁死测试）。验收：trigger 任务在状态迁移后 ≤10s 触发；`--since-seq` 补齐窗口内事件；`--follow` Ctrl-C 后 route 注销。

**P2 — 远程与持久**

`--persist` 重启恢复 + restart-gap、MCP long-poll 面、远程连接订阅。验收：重启后订阅重建且 owner 校验；MCP 工具名单与 poll 超时边界测试。

## 12. 与 repo 治理的关系（设计问题 12）

loop 门链（G1-G7，真相源 `loop/queue.json`）不变。本设计拆成三个可执行包（各自独立 trellis 任务 + loop 工作项 + 白名单 + 判据带数字）：

| 包（建议名） | 类型/档 | 触达白名单（核心） | 门 |
|---|---|---|---|
| `N-1210-sessionwatch-core` | feature S2 | `pkg/sessionwatch/**`（新）、`pkg/wshrpc/**`（类型+生成物）、`pkg/wshrpc/wshserver/sessionwatch.go`（新转调）、`cmd/wsh/cmd/wshcmd-session.go`、`pkg/agentscope/scope.go`、docs | G1 需求签字（本文档即 prd 底稿）→ G2 器具（单测红证先行）→ G5 合规 → G6 方案（本文档）→ G7 真机（两 agent 块互相唤醒实测） |
| `N-1211-sessionwatch-events-p1` | feature S3 | `pkg/agentdata/**`（card publish）、`pkg/agentstatus/**`（stale 清扫）、`pkg/agentdispatch/**`、scheduler 触发器 | 同上，另加 catchup-zero 锁死测试 |
| `F-1212-sessionwatch-mcp-remote` | feature S4 | `pkg/agentmcp/**`、persist、远程面 | 同上 + MCP 名单断言 |

执行者：夜班值班 agent 按队列取件；Hero（需求方）在 G7 提供真机双 agent 唤醒场景与打分。判据先写「命令→期望输出」（如上 §11 六条），写不出判据不进队列。红证先行：先写注定失败的单测（watch 包不存在即 build failed），沿用 `loop/red/` 归档惯例。

## 13. 开放问题（待定 + 倾向 + 理由）

| # | 问题 | 倾向 | 理由 |
|---|---|---|---|
| 1 | lease 默认 30m 还是 60m | 30m | Hero 巡检分钟级，30m 已是 6-10 个巡检周期；首版宁短勿长，回收错误可承受、漏回收不可察 |
| 2 | debounce 5s 会不会吞掉关键短事件 | 只对普通迁移 debounce，blocked/error 直发（已入设计） | blocked 可能等人，迟到最贵；普通迁移 5s 晚到无实害 |
| 3 | card-changed 数据源：patch 管线 publish vs 轮询 hash 对比 | patch 管线 publish | 轮询违背事件本意且引入扫描压力（scan contract 禁全量扇出）；patch 管线是唯一准确的写点 |
| 4 | `--persist` 存哪 | settings.json（scheduledtask 同款） | 单一配置源，加载/校验链路现成 |
| 5 | MCP long-poll 阻塞上限 | 25s | 低于常见 30s 客户端超时，留 5s 余量 |
| 6 | 事件要不要带 note 摘要 | 不带正文只带标志 | note 属用户内容（卡片写着用户可读的巡检结论），推送面越窄越好；要内容自己拉 |

## 14. 关键决策速览（评审抓手）

1. **注册表进程级、锚定订阅者 blockId**；取消=幂等、租约 TTL+block 关闭+投递健康三层回收——取消/过期/回收是一等公民。
2. **唤醒通道复用 `wsh agent send`（异步 dispatch）**，不新建推送通道；at-least-once + eventId 消费端幂等 + 5s debounce + 限速。
3. **默认不持久化**，重启即失效靠幂等重建；`session wait` 保留不动；scheduledtask 事件型触发**不补跑**（catchup 天然 zero，加测试锁死）。

## 15. 落地注册（2026-12-10）

用户指示「落入详细的文档中晚上进行开发」。本文档已拆为三个可执行包；**P0 已建包**（loop 引擎 + Trellis 任务齐套，判据全部带数字）：

| 项 | 值 |
|---|---|
| loop 包 | `N-1210-sessionwatch-core`（feature / P1 / budget 240min）→ `loop/items/N-1210-sessionwatch-core.md` |
| Trellis 任务 | `.trellis/tasks/12-10-sessionwatch-core/`（prd.md = 本设计「做什么/不做什么/验收判据」三段；implement.md = 四步执行清单 + seam 设计 + 前包教训） |
| 门链状态 | feature 门链 = G1(人签 prd) → G2(红证) → G5(合规) → G7(人验收)。G2 红证本文档落包时已采；**G1 待 nita 签**：`node E:/primary/projects/loop/bin/queue.mjs gate --id N-1210-sessionwatch-core --gate g1 --by nita`（签完即可 `queue next` 取件，夜班开发） |
| P1 / P2 | `N-1211-sessionwatch-events-p1`、`F-1212-sessionwatch-mcp-remote` 待 P0 验收后建包（§12 门要求不变） |

夜班开发流程：G1 签字 → `queue run --id N-1210-sessionwatch-core --dry-run` 准入 → 按 implement.md 四步走（红证先行已在建包时完成一轮，取件时复跑确认）→ prove 数字 → g5 → 单 commit → G7 真机两 agent 块互唤醒场景（Hero 是现成需求方）。
