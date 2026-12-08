> **Confirmed: 2026-12-08 @nita**

# 外部 agent 建块接入内联 Tab 组（--join <blockid>）

## Goal

外部 agent 建块入口（`agent create` / `block open`）目前只能「追加默认位 / `--split` 切新 pane / `--replace` 整块替换」，
无法把新块并进一个已存在的**内联 Tab 组**（一个 leaf 持有多个 blockId，前端拖拽到中心触发 `MergeInlineTab` 产生）。
根因：后端 `LayoutActionDataType` 词表没有 merge 动作，`TargetAction` 只有 replace/splitright/splitleft/splitup/splitdown。

本次按 E1 方案补齐：后端新增 `LayoutActionDataType_MergeInlineTab`，两个入口加 `--join <blockid>`（指向组内任一块），
新块作为该组第 N 个内联 Tab 出现；语义与前端拖拽合组一致（`mergeSourceNodeIntoTargetNode` 同款 node.data 变更）。

## Requirements

- R1 后端布局动作：`pkg/wcore/layout.go` 新增 `LayoutActionDataType_MergeInlineTab = "mergeinlinetab"`；
  `CreateBlockCommand` 的 `TargetAction` 新增 `"join"` 分支，排出的 `LayoutActionData` 为
  `{ActionType: mergeinlinetab, BlockId: 新块, TargetBlockId: 目标块, Focused}`。
- R2 参数面：`AgentLaunchRequest` / `BlockOpenRequest` 新增 `Join string`（blockid）；`splitTargetAction` 扩为
  `placementTargetAction(split, replace, join)`，三者互斥（`E_USAGE`），`join` 优先级与 `replace` 同级。
- R3 目标校验：join 目标块必须存在于目标 Tab 的 `BlockIds` 中，否则 `E_NOT_FOUND`（沿用 `resolveTabTarget` 解析的 Tab）。
- R4 CLI：`wsh agent create --join <blockid>`、`wsh block open --join <blockid>`（`cmd/wsh/cmd/wshcmd-agent-launch.go`、
  `wshcmd-block.go`）。
- R5 MCP：`snorkeling_agent_create` / `snorkeling_block_open` schema 加 `join`（scope 不变：launch / navigate）。
- R6 前端事件总线：`frontend/layout/lib/layoutModel.ts` 的 `applyEventbusAction` 新增 `mergeinlinetab` case——
  按 `targetblockid` 找目标 leaf，把 `blockid` 追加进其 `data.blockIds` 并设为 `activeBlockId`，
  `commitInlineTabMutation` 持久化；目标找不到时 console.error 并跳过（不写坏树）。
- R7 agentguide/文档：`pkg/agentguide/agentguide.go` 的 `block open` flags + notes 加 `--join`；
  `docs/project/agent-control-surface.md` 同步。
- R8 scope 登记：无新命令（复用 `agentlaunch` / `blockopen`），`pkg/agentscope/scope.go` 不改。

## 不做什么

- 不动前端拖拽合组 / 内联 Tab 重排 / 拆组路径（`inlineTabs.ts` 其余函数）。
- 不做「join 时指定插入位置/激活顺序」——新块永远追加到组尾并激活（与拖拽一致）。
- 不改 `createblock` 的外部可达性（仍不在 scope 表）。
- 不给 headless launch 加 join（headless 不建块）。

## Acceptance Criteria

- [ ] `go test ./pkg/wshrpc/wshserver -run 'TestPlacementTargetAction|TestAgentJoinInlineTab|TestBlockOpenJoinInlineTab' -count=1` → `ok`
- [ ] `go test ./pkg/wcore -count=1` → `ok`
- [ ] `go test ./pkg/agentmcp -count=1` → `ok`
- [ ] `npx vitest run frontend/layout/lib` → `pass`（新增 merge 动作 case ≥ 8）
- [ ] `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json | grep -c "error TS"` → 不高于既有基线
- [ ] `wsh block open --help | grep -c -- '--join'` → `1`
- [ ] `wsh agent launch --help | grep -c -- '--join'` → `1`（CLI 子命令名是 launch，MCP 工具名才是 snorkeling_agent_create）
- [ ] 真机：`wsh agent create --profile <p> --join <组内任一块>` 后 `wsh tab shot` 目视该 leaf Tab 标签数为 N+1，原块仍在

## Notes

- 调研结论页：`docs/answers/外部agent建块能力-层级与缺口-20261208.html`
- 前端消费侧现状：`MergeInlineTab` reducer 要求 source node 已在树中（`mergeInlineTabAction`），
  而后端排入的新块没有 source node，所以 R6 不能直接复用 reducer，要走「追加 blockId 进目标 leaf」的等价变更。

## G1 签字

- [ ] nita 确认「做什么 / 不做什么 / 验收判据」三段
