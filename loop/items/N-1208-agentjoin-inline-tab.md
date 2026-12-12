---
id: N-1208-agentjoin-inline-tab
title: "外部 agent 建块接入内联 Tab 组（--join <blockid>）"
type: feature
priority: P2
status: open
origin: self
source: "nita 2026-12-08 提出：外部 agent 能建 agent block，但不能在 Tab 内联组里新增；当晚拍板走 E1（后端补 mergeinlinetab 动作 + --join 参数）"
task: 12-08-agentjoin-inline-tab
order: 100
touch: [pkg/wcore/**, pkg/wshrpc/wshserver/**, pkg/wshrpc/wshrpctypes.go, pkg/agentmcp/**, pkg/agentguide/**, cmd/wsh/cmd/wshcmd-block.go, cmd/wsh/cmd/wshcmd-agent-launch.go, frontend/layout/lib/**, docs/project/agent-control-surface.md, loop/**, .trellis/**]
rollback: "--join 默认空 = 旧行为；后端新增动作与前端新增事件分支各一处，单次 git revert 即回滚，无持久化 schema 变更"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-08T06:14:48Z"
---

# 外部 agent 建块接入内联 Tab 组（--join <blockid>）

## 背景

外部 agent 建块只有两个入口：`agent create`（只建 agent TUI 块）与 `block open`（建其他 view 类型）。
放置能力只有三种：追加默认位、`--split right|down|left|up`（切**整个 leaf**）、`--replace <blockid>`。
内联 Tab 组是「一个 leaf 持有多个 blockId」，由前端拖拽到中心触发 `MergeInlineTab` 产生
（`frontend/layout/lib/layoutTree.ts:213`），后端 `LayoutActionDataType` 词表里**没有**对应动作，
所以外部 agent 无法把新块并入已有内联组。

E1 方案：后端补 `LayoutActionDataType_MergeInlineTab`，两个入口加 `--join <blockid>`（目标块所在组），
新块作为该组的第 N 个内联 Tab 出现。语义与拖拽合组一致，前端事件总线复用同一套 node.data 变更。

## 来源

- self：nita 2026-12-08 提出；当晚拍板 E1（后端动作 + `--join`），放弃 E2（insert 语义复用）与 E3（先建后移）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver -run 'TestPlacementTargetAction|TestValidateJoinTarget|TestMergeInlineTabActionConstant' -count=1"` → `ok`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/wcore -count=1"` → `ok`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentmcp -count=1"` → `ok`
- [ ] `npx vitest run frontend/layout/tests 2>&1 | grep -oE "[0-9]+ passed" | tail -1` → `60 passed`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go run ./cmd/wsh block open --help" 2>&1 | grep -c -- "--join"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go run ./cmd/wsh agent launch --help" 2>&1 | grep -c -- "--join"` → `1`
- （人工）`node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` 全仓 62 个既有错误，本轮新增 0（`layoutModel.ts` 与新测试无 `error TS`；全量 tsc 太慢，不进 prove）
- [ ] 真机（需带新后端的实例）：`wsh agent launch --profile <p> --join <组内任一块>` 后 `wsh tab shot` 目视该 leaf 的 Tab 标签数为 N+1，且原块仍在

判据必须能看见缺陷（修复前为红）：新增 Go 测试断言 `CreateBlockCommand{TargetAction:"join"}` 排出的布局动作
`ActionType == "mergeinlinetab"` 且 `TargetBlockId` = 目标块；新增前端测试断言 `handleBackendAction` 对
`mergeinlinetab` 把新 blockId 追加进目标 leaf 且不新增 leaf。修复前两条都红。

## 记录

2026-12-08 实现完成（E1）：

- 红证：`loop/red/N-1208-agentjoin-inline-tab.txt`（Go build failed: undefined placementTargetAction/validateJoinTarget/MergeInlineTab；FE 4 failed / 5 passed）
- 绿：`go test ./pkg/wshrpc/wshserver -run 'TestPlacementTargetAction|TestValidateJoinTarget|TestMergeInlineTabActionConstant'` → ok；`./pkg/wcore` → ok；`./pkg/agentmcp` → ok
- 绿：`npx vitest run frontend/layout/tests` → 8 files / 60 tests passed（新增 9 条）
- 绿：`go run ./cmd/wsh block open --help` 与 `agent launch --help` 各有 `--join`
- tsc：全仓 62 条既有错误，改动文件 0 新增
- 未做：真机验证（需带新后端的实例；当前运行的 Snorkeling 是旧构建），待 nita 重启后按判据最后一条验证
- 已知既有红（与本事无关）：`pkg/wshrpc/wshserver` 全包跑会挂 `TestScheduledTaskHeroHeadlessCwd`（`printcwd.sh` 在 Windows 无法执行）

- 2026-12-12（交卷复核）：2026-12-12 复测：wshserver 目标 3 用例 ok；pkg/wcore ok；pkg/agentmcp ok；layout/tests 60 passed；`--join` 在 wsh block open 与 wsh agent launch 均存在。
