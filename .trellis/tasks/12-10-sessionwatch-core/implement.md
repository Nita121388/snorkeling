# implement — N-1210-sessionwatch-core（P0）

> 设计唯一来源：`design/plans/agent-event-subscription-20261210.md`（§2 生命周期 / §3 死亡检测 / §4 投递 / §5 合并背压 / §9 API 草图）。
> 本文是执行清单：按序做，每步带验证命令；白名单见 `loop/items/N-1210-sessionwatch-core.md` frontmatter。

## 红证先行（开工第一步）

对 `loop/items/N-1210-sessionwatch-core.md` 的判据跑一遍，全部落红（pkg/sessionwatch 不存在 → build failed；grep=0）。
产出 `loop/red/N-1210-sessionwatch-core.txt`，登记：`node E:/primary/projects/loop/bin/queue.mjs gate --id N-1210-sessionwatch-core --gate g2 --red-proof "<关键红行>"`。

## Step 1 — `pkg/sessionwatch` 纯逻辑层（不接 wshserver）

文件拆分建议（全部可单测，seam 注入，零外部依赖除 wps/agentstatus 只读接口）：

1. `types.go`：`SessionWatchRequest/Result/Info/CancelRequest/CancelResult/Event/EventKind` 常量（照设计文档 §9 草图；`From/To` 用两个显式字段）。
2. `registry.go`：`Registry`（mutex + `map[watchId]*Watch` + 全局 `seq` 计数器 + 每类事件环形 buffer 256）。
   - `Subscribe(req)`：规范化过滤集（events 排序去重、sessionIds 排序）→ 幂等键 = hash(owner + 规范化过滤) → 命中活跃 watch 返回同 id + 续租（`Created=false`）；否则新建，id 形如 `sw_<8hex>`。
   - `Cancel(id)`：不存在/已终态 → `{Cancelled:false, Reason:"already-cancelled"}`，**不报错**；`CancelAll(owner)`。
   - `Renew(id, leaseMs)`；`List(owner?)` 含 stats。
   - 上限：单 owner ≤50，全局 ≤500，超限 `E_LIMIT`。
3. `lease.go`：`StartSweeper(ctx, interval=60s)`——`nowFn` 可注入（var seam，测试缩百毫秒档，惯例见 wshserver `asyncQuietWaitMs`）；到期 → expired 终态 + 日志 `[sessionwatch] expire`。
4. `source.go`：内部订阅 `wps.Broker`——routeId 用注册表自己的固定 route（`sessionwatch.internal`），`Event_AgentStatus`（AllScopes）+ `Event_BlockClose`（AllScopes）+ `Event_AISessionsSessionsChanged`。
   - state 迁移判定：跟踪每 block 上次规范状态（`issueFromStatus` 同源逻辑：state + freshness），迁移才发事件；stale/unknown 不发。
   - `block-closed`：scope 匹配 blockId；同时**回收** OwnerBlockId=该块的 watch（owner 死亡路径）。
   - `session-created`：首报（未见过的 blockId/session）。
   - 启动门（`agentstatus.SourceGate`）不算 session-created。
5. `deliver.go`：per-watch worker goroutine。
   - 入队非阻塞，cap 100；满 → 队内同 session 丢最旧 + 追加 gap 标记事件。
   - debounce：per-(watch,session) 5s 窗口只留最新沿；kind ∈ {blocked, error, rate-limited} 目标态直发。
   - 限速：全局 10/min、per-owner 5/min（令牌桶，可注入时钟）；超限排队 + `throttled` 标志。
   - 打包 ≤20 条 → 拼消息（§9 形态）→ `notifyFn` seam（默认实现走 `wshclient.AgentSendCommand`… **注意方向**：wshserver 内用 seam 变量调 `AgentSendCommand{Async:true}`，镜像 `pkg/agentcontrol/block_ops.go` 的 tab 路由 seam 范式，避免 import 成环）。
   - 投递成功 → 隐式续租一个默认周期 + stats.delivered++；失败 → notifyFailures++；连续 3 次失败且目标块 controller 非 running → 提前回收（`owner-dead`）。

**验证**：`go test ./pkg/sessionwatch/ -count=1` 全绿（红转绿）。必测用例（写进 `*_test.go`）：
- 订阅→注入迁移→notifyFn 收到含 eid 消息（假时钟推 10s 内）；
- 同参订阅两次同 watchid；cancel 两次第二次 already-cancelled；
- blockclose 注入 → watch 消失；假时钟推过 lease → expired + sweeper 回收；
- 40 会话 ×3 迁移/5s → 唤醒 ≤ 限速阈值、dropped=0、gap=0；
- 队列溢出合成 gap；blocked 直发不受 debounce 吞。

## Step 2 — RPC + wshserver 转调

1. `pkg/wshrpc/wshrpctypes.go`：4 命令接口方法 + 请求/结果结构（照设计文档 §9；字段名 json camel，惯例见 SessionWaitRequest）。
2. `pkg/wshrpc/wshserver/sessionwatch.go`（新文件，薄转调；包内持有单例 registry 的接线放 wshserver 初始化处——**不**放 wps/init，避免启动期竞态；`sync.Once` 惰性初始化即可）。
3. `cmd/wsh/cmd/wshcmd-session.go`：4 个子命令 + flag（`--events` 默认 `state`；`--session` slice；`--lease` duration 解析成 ms，钳位 [1m,7d]；`--notify` 缺省 owner；`--cancel-all --owner`）。退出码沿用惯例：`--cancel` 幂等成功 exit 0。
4. `task generate` 刷新生成物（wshclient.go / gotypes.d.ts / wshclientapi.ts / agentskill reference/commands.md）。

**验证**：`go build ./cmd/wsh/` ok；`go test ./pkg/wshrpc/wshserver/ -run SessionWatch` 绿。

## Step 3 — 权限 + 文档

1. `pkg/agentscope/scope.go`：`sessionwatch`(Launch，因 notify 等价 agentsend)、`sessionwatchlist/watchcancel/watchrenew`(Observe)；**同一 commit** 更新 `TestAgentSurfaceRegistrationComplete` 期望（漏登记 = 运行时 E_FORBIDDEN）。
2. `pkg/agentguide/agentguide.go`：命令条目（含「事件不含 note 正文、载荷已脱敏」一句）。

**验证**：`go test ./pkg/agentscope/ ./pkg/agentskill/ -count=1` 绿。

## Step 4 — 收口

- `go vet ./pkg/sessionwatch/... ./pkg/wshrpc/... ./cmd/wsh/...`
- prove：`node E:/primary/projects/loop/bin/queue.mjs prove --id N-1210-sessionwatch-core`（只认数字）。
- g5 合规：`node E:/primary/projects/loop/bin/queue.mjs gate --id N-1210-sessionwatch-core --gate g5`。
- 单 commit（只收白名单内文件 + 生成物 + loop 台账引擎自写部分不收）；commit message 引 `N-1210-sessionwatch-core`。
- G7 留真机复核（prd 验收判据最后一条，两 agent 块互唤醒场景）。

## 已知坑（前包教训，直接避）

- gofmt 只做文件级，不要整目录（HEAD 里可能有他人不 clean 文件）。
- 改 Go 文件注意 CRLF：编辑工具按字节替换，勿用会转换换行的管道改写。
- 判据命令 `&&` 在 PowerShell 5.1 非法——prove 走 cmd.exe，别往判据里塞 powershell 内联。
- wshserver 不能 import wshclient（成环）——用 seam 变量。
