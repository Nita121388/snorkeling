# 执行计划：--join 接入内联 Tab 组

环境前置：Go/Task/npm 自检走 `npm run setup` + `scripts/use-local-env.ps1`（AGENTS.md 本地工具链规则）。
Go 测试用子 PowerShell：`powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ..."`。

## TDD 顺序（先红后绿，红证落 loop/red/N-1208-agentjoin-inline-tab.txt）

- [ ] 1. Go 测试先行：`pkg/wshrpc/wshserver/agentjoin_test.go`
      - `TestPlacementTargetActionJoin`：join 优先/互斥矩阵（split+join、replace+join、单独 join）
      - `TestAgentJoinInlineTab`：`AgentLaunchCommand` 带 `Join` → 排出 `mergeinlinetab` 动作、TargetBlockId 正确
      - `TestBlockOpenJoinInlineTab`：`BlockOpenCommand` 带 `Join` → 同上；目标块不在 Tab → `E_NOT_FOUND`
- [ ] 2. 前端测试先行：`frontend/layout/lib/layoutModel` 新增 mergeinlinetab 用例（≥8 断言：追加/激活/不增 leaf/目标缺失不写树）
- [ ] 3. 跑 1+2 采红证（应红）→ 写入 `loop/red/N-1208-agentjoin-inline-tab.txt` → `queue gate --id N-1208-agentjoin-inline-tab --gate g2 --red-proof loop/red/N-1208-agentjoin-inline-tab.txt`

## 实现（红 → 绿）

- [ ] 4. `pkg/wcore/layout.go`：加 `LayoutActionDataType_MergeInlineTab`
- [ ] 5. `wshserver.go` CreateBlockCommand：`case "join"`（含目标块 ∈ tab.BlockIds 校验）
- [ ] 6. `block_commands.go`：`placementTargetAction` 三参化；`BlockOpenCommand` 校验 join 目标
- [ ] 7. `agentlaunch.go` + `wshrpctypes.go`：`Join` 字段与透传
- [ ] 8. 前端 `layoutModel.ts`：`mergeinlinetab` 事件分支
- [ ] 9. CLI：`wshcmd-agent-launch.go` / `wshcmd-block.go` 加 `--join`
- [ ] 10. MCP schema：`tools.go` 两处加 `join`
- [ ] 11. agentguide + `docs/project/agent-control-surface.md` 同步

## 收尾验证（判据见 prd.md，全绿才进 G7）

- [ ] 12. `go test ./pkg/wshrpc/wshserver ./pkg/wcore ./pkg/agentmcp -count=1` → ok
- [ ] 13. `npx vitest run frontend/layout/lib` → pass
- [ ] 14. `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json | grep -c "error TS"` → 不涨
- [ ] 15. `wsh block open --help` / `wsh agent create --help` 含 `--join`
- [ ] 16. 真机：建组 → `wsh agent create --join` → `wsh tab shot` 目视 N+1 标签（登记 verify-ledger 或 loop 记录）
- [ ] 17. `node E:/primary/projects/loop/bin/loop.mjs queue prove --id N-1208-agentjoin-inline-tab` 采数

## 回滚点

- 步骤 4-8 任一失败：按单文件 revert（动作常量/命令分支/前端 case 互相独立）。
- 步骤 9-11 只是参数面，不回滚核心。
