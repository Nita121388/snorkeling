---
id: N-1210-sessionwatch-core
title: "session watch P0：进程级事件订阅注册表（租约 TTL / 幂等取消 / 三层死亡回收 / wsh agent send 唤醒 / state+block-closed+session-created 三类事件）"
type: feature
priority: P1
status: open
origin: internal
source: "状态 Hero（hero-feaa3f86/会话 829e6cad）提案 + 用户 2026-12-10 要求「订阅必须有取消机制」；设计文档 design/plans/agent-event-subscription-20261210.md（2026-12-10 定稿，含 12 问结论与分期）"
task: 12-10-sessionwatch-core
order: 90
touch: [pkg/sessionwatch/, pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshserver/sessionwatch.go, pkg/wshrpc/wshclient/wshclient.go, pkg/agentscope/scope.go, pkg/agentguide/agentguide.go, pkg/agentskill/content/snorkeling-control/reference/commands.md, frontend/types/gotypes.d.ts, frontend/app/store/wshclientapi.ts, cmd/wsh/cmd/wshcmd-session.go]
rollback: "纯新增包 + RPC/CLI 接线，无数据迁移无持久化（默认不持久化是设计决策）；单 commit revert 即回滚，wps.Broker/agentstatus 零改动（只订阅不改造）。"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-10T05:36:30Z"
---

# session watch P0：进程级事件订阅注册表（租约 TTL / 幂等取消 / 三层死亡回收 / wsh agent send 唤醒 / state+block-closed+session-created 三类事件）

## 背景

现状：session wait 单会话阻塞轮询无取消；scheduledtask 只有时间触发；wps Broker 只发前端。Hero 三天巡检（design/plans/wsh-agent-patrol-perf-20261210.md）实证需要事件驱动唤醒。用户 2026-12-10 点名取消订阅必须一等公民。唤醒通道复用 wsh agent send 异步 dispatch（400ms 安静窗/忙排队/waiting_user 门全是现成解），不新建推送通道。

## 来源

- internal：状态 Hero（hero-feaa3f86/会话 829e6cad）提案 + 用户 2026-12-10 要求「订阅必须有取消机制」；设计文档 design/plans/agent-event-subscription-20261210.md（2026-12-10 定稿，含 12 问结论与分期）

## 验收判据

- [x] `go test ./pkg/sessionwatch/ -count=1 && echo SW_CORE_OK` → `SW_CORE_OK` ✅ 2026-12-10（8 用例全绿：eid 唤醒 / 幂等订阅 / 幂等取消 / block 关闭回收 / 假时钟租约过期 / 40 会话洪峰 debounce+限速 dropped=0 / blocked 直发 / owner-dead 三失败回收）
- [x] `go test ./pkg/wshrpc/wshserver/ -run SessionWatch -count=1 && echo SW_SERVER_OK` → `SW_SERVER_OK` ✅ 2026-12-10（5 用例：owner 必填 / this 无块 E_NOT_FOUND / 四命令转调幂等 / cancel-all / 未知事件类拒绝；wshserver 整包 -count=1 亦全绿 16.5s）
- [x] `go test ./pkg/agentscope/ ./pkg/agentskill/ -count=1 && echo SW_SCOPE_OK` → `SW_SCOPE_OK` ✅ 2026-12-10
- [x] `go vet ./pkg/sessionwatch/... ./pkg/wshrpc/... ./cmd/wsh/... && echo SW_VET_OK` → `SW_VET_OK` ✅ 2026-12-10
- [x] `go build ./cmd/wsh/ && echo SW_BUILD_OK` → `SW_BUILD_OK` ✅ 2026-12-10（`session watch --help` 冒烟通过）
- [x] `node scripts/run-task.mjs generate && grep -c SessionWatch pkg/wshrpc/wshclient/wshclient.go` → `12`（修正：建包时按「注释+函数」估 2 行/命令；生成器实际每命令 3 行——注释/func/泛型返回行——4×3=12，非 8。判据数字以实测为准修正）

## 记录

- 2026-12-10 夜班实现完成（macOS 本机，loop 引擎不可用，台账手记）：
  - 新包 `pkg/sessionwatch`（types/registry/lease/sweeper、source 状态机、deliver worker：slice 队列 + wake 信号 + per-(watch,session) 5s debounce + 全局 10/min·per-owner 5/min 限速 + ≤20 打包 + 隐式续租 + owner-dead 三失败回收）。
  - 设计口径落地的两处修正：① 队列不用于 channel 存储（阻塞 receive 持锁会与 worker select 竞争死锁），改 mutex 保护的 slice；② block-closed/session-created 不进 debounce（无沿可合并，关块不该等窗口）。
  - source 层：session-created 由 agentstatus 首报派生（SourceGate 不算）；`aisessions:sessionschanged` 只带 diff 计数无会话身份，P0 订阅但不派发（注释已写明，P1 card/stale 复用该路由）。
  - RPC 四命令 + wshserver 薄转调（`bareRpcEventSource` 复用 GetBareRpcClient，与 blockcontroller 同款进程内订阅范式）；`sessionwatch`=Launch（唤醒等价 agentsend），其余 Observe；agentguide 条目含「事件不含 note 正文、载荷已脱敏」。
  - 生成物已刷新（wshclient 12 行 / gotypes.d.ts / wshclientapi.ts / agentskill commands.md——launch 档命令按 SkillMarkdown 分组规则不进 skill，agent guide Text/JSON 含）。
  - G7 真机复核留实机（两 agent 块 A/B 互唤醒，prd 最后一条），沿 12-09 惯例不阻塞发版。
