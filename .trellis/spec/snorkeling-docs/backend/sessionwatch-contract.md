# Session Watch 订阅契约（N-1210 P0）

> 适用范围：`pkg/sessionwatch/**`（注册表/投递）、`pkg/wshrpc/wshserver/sessionwatch.go`（转调+接线）、
> `cmd/wsh/cmd/wshcmd-session.go`（CLI）、`pkg/agentscope/scope.go`（登记）。
> 来源：2026-12-10 `N-1210-sessionwatch-core`；设计唯一来源 `design/plans/agent-event-subscription-20261210.md`。

## 为什么有这个契约

外部 agent（状态 Hero）需要「会话状态变化 → 自动唤醒我」。历史上只有三条腿都不对路：
`session wait` 单会话阻塞轮询、`scheduledtask` 只有时间触发、`wps.Broker` 只发前端。
session watch 补上事件驱动订阅，但唤醒通道、生命周期、背压三处都踩过坑，此契约把踩过的坑冻结。

## 硬约束（违反即 bug）

1. **唤醒永远复用 `AgentSendCommand{Async:true}`**，不新建推送通道。400ms 安静窗、忙排队、
   waiting_user 门已由 agentdispatch 解决；绕开它等于重踩一遍。wshserver 里用 seam 变量调
   （`sessionwatch.NotifyFn`），避免 import 成环。
2. **订阅是 at-least-once + 全局单调 eventId**。重复唤醒代价 = 订阅者多查一次；漏唤醒代价 =
   整个订阅失效。消费端按 eid 去重，醒来先 `session live` 全量对账（gap-safe）。
3. **取消/过期/回收是一等公民**：`cancel` 幂等（重复取消返回 already-cancelled 不报错）；
   三层死亡回收缺一不可——owner block 关闭（Event_BlockClose 立即）、租约 TTL（60s 扫描器兜底）、
   投递健康（连续 3 失败且块进程非 running 提前回收；「忙排队」不算失败）。
4. **默认不持久化**。重启丢订阅是设计决策；幂等 subscribe（同 owner + 同规范化过滤集 → 同
   watchid + 续租）让巡检每轮重建免费。加持久化必须走新设计（P2 --persist）。
5. **`state` 事件只认 agentstatus 规范状态迁移沿**（与 `session live` 同一真相源）：
   过期报告（`now >= ExpiresAt`）不算沿；stale/unknown/release 不发；blocked/error/rate-limited
   直发不进 debounce。hook 报告迟到的 flapping 由 5s debounce 吸收，不加判定器。
6. **事件载荷脱敏边界**：只带 sessionKey/sessionId/blockId/provider/title/from/to/eventId；
   永不带 note 正文、PTY/终端内容。title 进消息前压平成单行（换行伪造第二条事件行）。
7. **背压必须可见**：队列溢出丢同会话最旧 + **合成 gap 事件**（丢什么都不能静默）；
   限速超限排队标 throttled 不丢弃；全部计数进 `--list`。
8. **锁序**：registry.mu → watch.mu，绝不反向。watch 内的待投队列是 **mutex 保护的 slice**，
   不是 channel——持锁对 channel 做阻塞 receive 会与 worker 的 select 竞争死锁（本包开发期实测踩到）。
   per-watch/owner 级资源（如 owner limiter）要在拿 watch.mu **之前**解析。
9. **block-closed / session-created / gap 不进 debounce**：单沿事件无可合并，关块不该等窗口。
10. **进程内事件订阅走 `wshclient.GetBareRpcClient()` + EventSubCommand**（blockcontroller 同款
    范式），不要自建 route；wshserver 单测里 DefaultRouter 为 nil，先 `ensureTestRouter()`。
11. **session-created 由 agentstatus 首报派生**（SourceGate 启动门不算会话出生）；
    `aisessions:sessionschanged` 只带 diff 计数无会话身份，P0 只订阅不派发。
12. **新增事件类（card-changed/stale/dispatch）先扩 `AllEventKinds` 白名单**——RPC 层未知
    kind 必须拒绝（E_USAGE），CLI 不得透传未登记名。
13. **agentscope 登记与命令同 commit**：`sessionwatch`=Launch（唤醒等价 agentsend），
    list/cancel/renew=Observe；漏登记 = 运行时 E_FORBIDDEN（TestAgentSurfaceRegistrationComplete 锁死）。
14. **默认跳过订阅者自身事件**（N-1211，2026-12-11）：`dispatchEvent` 分发时若
    `!includeSelf && ev.BlockId == w.notify` 则不投递该事件（只丢这一条，**不终止 watch**）。
    巡检 agent 订阅"全会话 state"时，自己的 `working→idle` 若被投递回来就是自维持闭环——
    唯一旧刹车是 5/min owner 限速，拦不住。`--include-self` / `IncludeSelf` 显式恢复原行为，
    且**必须进 `watchIdempotencyKey`**：否则先订默认再订 `--include-self` 会命中旧 watch、开关静默失效。
    自身块关闭不受影响：`handleBlockCloseEvent` 的 owner 回收分支先跑，watch 直接终止。

## 判据（prove 形态）

- `go test ./pkg/sessionwatch/ -count=1` → ok（8 用例含：eid 唤醒、幂等订阅/取消、block 关闭回收、
  假时钟租约过期、40 会话洪峰 debounce+限速 dropped=0、blocked 直发、owner-dead 回收）
- `go test ./pkg/sessionwatch/ -run SelfWake -count=1` → ok（3 用例：默认跳过自身事件且 other-block
  仍投递 / `--include-self` 恢复自身投递 / 两种口径是两个不同 watchId）
- `go test ./pkg/wshrpc/wshserver/ -run SessionWatch -count=1` → ok
- `grep -c SessionWatch pkg/wshrpc/wshclient/wshclient.go` → **12**（4 命令 × 注释/func/泛型返回行；
  建包时误估 8，2026-12-10 实测修正）

## 相关

- P1（card-changed/stale/dispatch/重放/follow/scheduledtask 触发）与 P2（persist/MCP long-poll/远程）
  拆包边界见设计文档 §11；`session wait` 保留不动（P2 才考虑内部换实现）。
