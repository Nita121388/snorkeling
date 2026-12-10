> **Confirmed: 2026-12-10 @nita**

# session watch P0：进程级事件订阅注册表（租约 / 幂等取消 / 三层死亡回收 / agent send 唤醒）

> 设计文档（唯一技术来源）：`design/plans/agent-event-subscription-20261210.md`
> 本 PRD 只写「做什么 / 不做什么 / 验收判据」；技术方案与逐步清单见同目录 `implement.md` 与设计文档。

## Goal

外部 agent（如状态 Hero）需要「会话状态变化 → 自动唤醒我」。P0 交付一个进程级订阅注册表 `pkg/sessionwatch`：订阅幂等、取消幂等、租约 TTL + block 关闭 + 投递健康三层回收，事件发生时通过**现有** `wsh agent send` 异步 dispatch 唤醒订阅者块。CLI 形态 `wsh session watch`。

## 需求来源（实证）

- 状态 Hero 三天巡检实测（`design/plans/wsh-agent-patrol-perf-20261210.md`）：外部 agent 只能轮询，无法被事件唤醒。
- 用户 2026-12-10 明确提问：「订阅的话还需要取消订阅的机制吧」——**取消/过期/回收必须是一等公民**。
- 现状缺口：`session wait` 单会话阻塞轮询无取消；`scheduledtask` 仅时间触发；`pkg/wps` Broker 只发前端 WebSocket，wsh 进程退出 route 注销即失联（`pkg/wshutil/wshrouter.go:878`）。

## 做什么（P0 范围，对应设计文档 §11）

1. 新包 `pkg/sessionwatch`：
   - **3 类事件**：`state`（agentstatus 规范状态迁移：working→idle/done、→blocked、→rate-limited/error、非 working→working；blocked/error 直发不防抖）、`block-closed`（复用 Event_BlockClose）、`session-created`（首报 + aisessions:sessionschanged）。
   - **订阅生命周期**：subscribe 幂等（同 owner + 同规范化过滤集 → 同 watchid + 续租）；`cancel` 幂等（重复取消返回 already-cancelled 不报错）；租约默认 30m（范围 1m~7d），投递成功隐式续租，`renew` 显式续租。
   - **三层死亡回收**：订阅者 block 的 Event_BlockClose → 立即回收；60s TTL 扫描器（可注入时钟）→ 过期回收；连续 3 次投递失败且块进程确认死亡（blockcontroller 非 running）→ 提前回收（「忙」走 agentdispatch 排队不算失败）。
   - **投递**：per-watch 单 worker；at-least-once；事件带全局单调 eventId；per-(watch,session) 5s debounce 只投最新沿；一次唤醒打包 ≤20 条事件；全局 10 次/分钟、per-owner 5 次/分钟限速（超限排队标记 throttled）；待投队列上限 100，溢出丢同会话最旧 + 合成 gap 事件。
   - **stats**：delivered/coalesced/dropped/notifyFailures/lastDeliveredAt/lastError，`--list` 可见。
2. 4 个 RPC：`sessionwatch`（订阅，含幂等重建）、`sessionwatchlist`、`sessionwatchcancel`（幂等）、`sessionwatchrenew`。
3. CLI：`wsh session watch [--events state,block-closed,session-created] [--session <sel>]... [--lease 30m] [--notify <block|this>] --json` / `--list` / `--cancel <id>|--cancel-all --owner <id>` / `--renew <id> [--lease 30m]`。
4. agentscope 登记：`sessionwatch`（含 notify，Launch 档——唤醒等价 agentsend）、`sessionwatchlist`/`sessionwatchcancel`/`sessionwatchrenew`（Observe 档）。
5. 唤醒消息形态（注入订阅者 TUI）：`[sessionwatch wid=… eid=1234] state <sessionKey> working→idle provider=pi "标题"`，一行一事件，机器可解析。
6. 生成物刷新：`task generate`（wshclient.go / gotypes.d.ts / wshclientapi.ts / agentskill reference/commands.md）+ agentguide 命令条目。

## 不做什么（P0 明确出界）

- **不做** 持久化（默认不保留是设计决策，重启即失效，幂等重建兜底）——`--persist` 是 P2。
- **不做** `--since-seq` 重放、`--follow` 流式、canary heartbeat（P1）。
- **不做** card-changed / stale / dispatch 事件（P1）；chat.isStreaming、annotation、emoji、marked、标题、waveobj 原始流、PTY 内容**永远不做**（噪声/敏感，见设计文档 §1）。
- **不碰** `session wait` 现有行为（保留原样，P2 才考虑内部换实现）；**不碰** `pkg/wps` Broker 本体（只作为订阅者，不改造）；**不碰** scheduledtask（P1 再加事件触发）；**不做** MCP 工具（P2）；**不做** 远程连接订阅（P2）。
- 事件载荷**不带 note 正文**（只带 hash 变化标志——P0 连 card 事件都没有，此条为约束预防）；Message/Reason 复用 `agentcontrol.RedactString`；PTY/终端内容绝不进事件。

## Acceptance Criteria

- [ ] `go test ./pkg/sessionwatch/ -count=1 && echo SW_CORE_OK` → `SW_CORE_OK`（含：订阅→注入假 agentstatus 迁移→notifyFn seam 收到含 eid 的唤醒 ≤10s；幂等订阅/取消红绿断言；block 关闭回收；假时钟推过租约→expired；40 会话洪峰被 debounce+限速压住、dropped=0）
- [ ] `go test ./pkg/wshrpc/wshserver/ -run SessionWatch -count=1 && echo SW_SERVER_OK` → `SW_SERVER_OK`（RPC 转调）
- [ ] `go test ./pkg/agentscope/ ./pkg/agentskill/ -count=1 && echo SW_SCOPE_OK` → `SW_SCOPE_OK`（surface 登记完整 + skill 手册 drift）
- [ ] `go vet ./pkg/sessionwatch/... ./pkg/wshrpc/... ./cmd/wsh/... && echo SW_VET_OK` → `SW_VET_OK`
- [ ] `go build ./cmd/wsh/ && echo SW_BUILD_OK` → `SW_BUILD_OK`
- [ ] `node scripts/run-task.mjs generate && grep -c SessionWatch pkg/wshrpc/wshclient/wshclient.go` → `12`（4 命令 × 注释/func/泛型返回行，2026-12-10 实测修正；建包时误估 8）
- [ ] G7 真机（留实机复核，沿 12-09 惯例）：两个真实 agent 块 A/B——A 订阅全部会话 `state`，B 跑完一轮 → A 在 ≤10s 内收到含 eid 的唤醒文本；`wsh session watch --list` 数字与实际一致；关 A 的块 → `--list` 清空。

## Notes

- 设计文档 12 问结论、RPC 结构草图、状态机、失败模式表：`design/plans/agent-event-subscription-20261210.md`。
- 执行清单与 seam 设计：`implement.md`。
- 本包为三包拆分的 P0：P1 = `N-1211-sessionwatch-events-p1`（card-changed/stale/dispatch/重放/follow/scheduledtask 事件触发），P2 = `F-1212-sessionwatch-mcp-remote`（persist/MCP long-poll/远程）——P1/P2 待 P0 验收后再建包。
