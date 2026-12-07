# 定时任务 send 模式：向已有 agent block 投递消息

## Goal

ScheduledTaskType 新增第三种模式 `send`：到点向**已存在的 agent block** 投递 Prompt（复用 AgentSendCommand 投递链路），**绝不新建 block**。支撑 5 分钟级高频巡检（block 模式每 5 分钟一次会一天新建 288 个块，不可用）。

## Requirements

### 1) 数据模型（pkg/wconfig/settingsconfig.go）

- `ScheduledTaskType` 新增可选字段（全部 omitempty，旧 JSON 不多出字段）：
  - `Block string `json:"block,omitempty"`` — 目标块 id（优先）
  - `FallbackLaunch bool `json:"fallbackLaunch,omitempty"`` — 预留，默认 false：目标找不到就报错，不偷偷新建块

### 2) 目标解析 resolver（pkg/scheduler，纯逻辑可单测）

解析顺序（返回 blockid + 命中原因）：
- a. `task.Block` 非空 → 校验该块存在且是 agent/term 块；
- b. 否则 `task.Tab`（必须是显式 tabid，不接受 "new"）+ `task.Hero` 在活块里找 hero meta（`hero`/`hero:name`）匹配的块；
- c. 若 tab 内只有一个 agent 块，也可命中（日志说明）；
- d. 多个候选 → 报 E_NOT_FOUND 并列出候选 blockid + 标题，不猜。

为保持 pkg/scheduler 与 wstore 解耦（沿用 LaunchBlock 注入模式）：scheduler 定义最小 `LiveBlockInfo` 结构 + `ResolveSendTarget(task, []LiveBlockInfo)` 纯函数；wshserver 注入「构造活块列表 + AgentSendCommand」的 `SendToBlock func(task) error`。

### 3) 执行 send 模式

- 走 AgentSendCommand：Submit=true、Wait 默认 true、WaitMs 默认 30000；Prompt 走 Text64（与 block 模式一致）；
- 不新建块、不改目标块 meta、不动 hero；
- 结果写入现有 RunResult/Store：success + output `sent to block <id>`；失败透传错误。
- 目标块已关闭/被删 → E_NOT_FOUND，错误带 task 名与期望的 block/tab，不影响其他任务；
- 目标块属于别的 hero → 允许发（block id 明确指定时），日志打出 hero 名；
- 目标 agent 正在干活 → 交给 AgentSendCommand 现有退避机制，不自建 sleep。

### 4) 并发/防重入（关键）

- per-task in-flight 守卫在 `DefaultTaskRunner.RunTask`（定时器 `go s.runner.RunTask` 与手动 `wsh scheduledtask run` 汇聚点）；
- 同一 task 上一轮还没结束 → 本轮记 status=`skipped`、output "previous run in flight"，直接返回，不排队；
- 新增 `RunStatusSkipped` 常量（沿 RunStatus* 风格）；skipped 也走 Store.RecordRun + UpdateMeta（RunCount +1、LastRunStatus=skipped，run/list 可见）。

### 5) CLI（cmd/wsh/cmd/wshcmd-scheduledtask.go）

- create/update 增加 `--block <blockid>`；
- 校验：`--mode send` 时必须有 `--block`，或（`--tab` 显式 tabid 且 `--hero`），否则 E_USAGE；`--tab new` 与 send 互斥；
- 帮助文本补 send 一节（含 5min 高频适用说明）；
- `list --json` 原样输出新字段（writeJSON 本就原样，验证即可）。

### 6) 兼容

- 现有 headless/block 行为字节级不变；旧 settings JSON 不多出字段（omitempty）。

## Acceptance Criteria

- [x] 单测（pkg/scheduler）：resolver block 命中 / tab+hero 命中 / 多候选报错 / 找不到报错（新增 10 例全绿）；
- [x] 单测：send 模式不改块数（LaunchBlock 零调用断言；前后对比由真机台负责）、in-flight 第二次记 skipped；
- [x] 单测（cmd/wsh）：send 模式参数校验 + JSON 字段（validateSendTarget 9 子例 + block/fallbackLaunch omitempty）；
- [x] `go build ./...` 通过（exit 0）；
- [x] `go test ./pkg/scheduler/... ./pkg/wshrpc/wshserver/... ./cmd/wsh/...` 全绿（含既有 headless/block 测试；wshserver 仅 2 个既有环境红，stash 对照 HEAD 同败：TestResolveAgentCmdForLaunch、TestScheduledTaskHeroHeadlessCwd，HANDOFF:25 已记）；
- [ ] 真机手工验证（⏭ skipped：nita 2026-12-07 本机性能不足，esbuild OOM 起不来实例）：验证台 `scripts/verify/scheduled-send/verify.mjs` 已就绪（11 条断言），待性能恢复后补跑。台账见 docs/project/verify-ledger.md scheduled-send 行。

## 边界与已知约束

- 命令行传中文可能被 MSYS 编码搞坏（已知坑），手工验证用英文 prompt；
- `heroBlockMetaPatch` 不盖 agent:emoji 是另一个已知小坑，本任务不碰。
