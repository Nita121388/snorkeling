---
id: N-1211-sessionwatch-self-wake-guard
title: "session watch 自身事件回灌：订阅者块自己的状态跳变会投递给订阅者自身（巡检模式自唤醒闭环）"
type: bug
priority: P1
severity: S2
status: open
origin: internal
source: "状态 Hero（hero-feaa3f86 会话 26e6342d）2026-12-11 实测：wsh 0.14.6-beta.0.snorkeling.0.0.150 订阅全会话 state 后，唯一状态跳变是订阅者自己的 working→idle，--list 显示 delivered=1"
task: 12-11-sessionwatch-self-wake-guard
order: 95
touch: [pkg/sessionwatch/source.go, pkg/sessionwatch/deliver.go, pkg/sessionwatch/types.go, pkg/sessionwatch/sessionwatch_test.go, cmd/wsh/cmd/wshcmd-session.go, pkg/wshrpc/wshrpctypes.go, pkg/agentguide/agentguide.go, .trellis/spec/snorkeling-docs/backend/sessionwatch-contract.md, pkg/agentskill/content/snorkeling-control/reference/commands.md]
rollback: "纯 Go 事件过滤 + 可选 CLI 开关；无持久化、无数据迁移、RPC 签名不变。单 commit revert 即回到当前（含自身投递）行为，不影响已发布 0.0.150 的其它能力。"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-11T00:41:38Z"
---

# session watch 自身事件回灌：订阅者块自己的状态跳变会投递给订阅者自身（巡检模式自唤醒闭环）

## 背景

现象（真机实测）：Hero 块 2e569705 订阅 state/block-closed/session-created（notify=this、空 selector）→ 一轮问答结束、自身 working→idle → session watch --list 立即 delivered=1、dropped=0；投递目标就是自身块。代码路径：pkg/sessionwatch/source.go handleAgentStatus 没有任何 notify/owner 过滤；deliver.go matchesSession 空 selector 全放行；registry.go 只有 owner 限速 5/min 兜底，拦不住闭环。危害：巡检模式自维持闭环——被自身唤醒 → 干活 → 转 idle → 又产生自身 working→idle 事件 → 再唤醒，按 5/min 上限无限烧轮次；且唤醒文本进入 agent 会话后会被当成用户指令，语义混淆（分不清是人还是自己）。对照：状态 Hero CHARTER R5 明确排除自己，watch 面没有对应实现，说明这是功能落地时漏掉的口径而不是使用者误用。修复方向：投递前默认跳过 ev.BlockId == w.notify（自身块）；提供显式 --include-self 保留原行为；agentscope/agentskill/agentguide 三处文档补默认口径。配套真机 G7：他块跑完一轮 ≤10s 收到含 eid 唤醒；自身转 idle 后 delivered 不增。

## 来源

- internal：状态 Hero（hero-feaa3f86 会话 26e6342d）2026-12-11 实测：wsh 0.14.6-beta.0.snorkeling.0.0.150 订阅全会话 state 后，唯一状态跳变是订阅者自己的 working→idle，--list 显示 delivered=1

## 验收判据

- [ ] `go test ./pkg/sessionwatch/ -run SelfWake -count=1 && echo SW_SELFWATCH_OK` → `SW_SELFWATCH_OK`
- [ ] `go test ./pkg/sessionwatch/ -count=1 && go test ./pkg/wshrpc/wshserver/ -run SessionWatch -count=1 && echo SW_REG_OK` → `SW_REG_OK`
- [ ] `grep -c "include-self" cmd/wsh/cmd/wshcmd-session.go` → `1`

## 记录

_（待补）_
