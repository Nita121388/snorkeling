# session watch 自身事件回灌：订阅者块自己的状态跳变会投递给订阅者自身（巡检模式自唤醒闭环）

## Goal

`session watch` 投递前默认跳过「事件产生者就是订阅者自身的 notify 块」的事件
（`ev.BlockId == notify`），并新增 `--include-self` 保留原行为；补 agentguide /
agentskill 文档口径与单测。

## 背景（真机实测）

Hero 块 `2e569705` 订阅 `state,block-closed,session-created`（`--notify this`、空 selector），
一轮问答结束自身 `working→idle` 后 `session watch --list` 立刻 `delivered=1`，投递目标即自身块。

危害：
1. 巡检模式自维持闭环——被自身唤醒 → 干活 → 转 idle → 又产生自身 `working→idle` → 再唤醒，
   只受 `registry.go` 的 owner 限速 5/min 约束，可无限烧轮次；
2. 唤醒文本进入 agent 会话后被当作"用户指令"，分不清是人还是自己。

对照：状态 Hero CHARTER R5 明确排除自己，watch 面漏实现（口径缺失，不是使用者误用）。

## Requirements

- R1 默认排除自身：`dispatchEvent` 分发时，若 `!includeSelf && ev.BlockId != "" && ev.BlockId == w.notify`
  则该 watch 不投递本事件（**只丢这一条，不终止 watch**）。
- R2 显式开关：`wsh session watch --include-self`（默认 false）透传到 RPC `IncludeSelf`，恢复当前行为。
- R3 幂等口径：`watchIdempotencyKey` 必须把 `IncludeSelf` 并入哈希，否则先订默认再订 `--include-self`
  会命中旧 watch、开关失效。
- R4 文档：agentguide / agentskill 补「默认跳过自身事件，需要时 `--include-self`」。
- 不做：不改 block-closed 的 owner 回收语义（`source.go:133` 已覆盖自身块关闭即回收）；
  不做持久化；不改租约/限速常量。

## Acceptance Criteria

- [ ] `go test ./pkg/sessionwatch/ -run SelfWake -count=1 && echo SW_SELFWATCH_OK` → `SW_SELFWATCH_OK`
- [ ] `go test ./pkg/sessionwatch/ -count=1 && go test ./pkg/wshrpc/wshserver/ -run SessionWatch -count=1 && echo SW_REG_OK` → `SW_REG_OK`
- [ ] `grep -c "include-self" cmd/wsh/cmd/wshcmd-session.go` → `1`
- [ ] 三条新单测：① 默认自身事件不投递且 `Delivered` 不增；② `IncludeSelf=true` 原样投递；
      ③ 同 owner 两种口径是两个不同 watchId（idempotency 不串）
- [ ] 白名单外零改动（`git diff --name-only` 全部落在 8 条 touch 路径内）

## Notes

- 白名单已扩 1 个文件：`pkg/wshrpc/wshrpctypes.go`（RPC 请求体加字段，只加不删，老客户端兼容）。
- G7 真机复核（可延后到富余机器）：A 块订阅他块 → B 跑完一轮 ≤10s A 收到含 eid 唤醒；
  A 自己转 idle 后 `--list` 的 delivered **不增**。
