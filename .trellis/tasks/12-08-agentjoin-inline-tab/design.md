# 设计：--join 接入内联 Tab 组

## 边界与契约

```
CLI/MCP --join <blockid>
  └─ placementTargetAction(split, replace, join) → (targetBlockId, targetAction="join")
       └─ CreateBlockCommand{TargetBlockId, TargetAction:"join"}
            ├─ wcore.CreateBlock（先写块 + tab.BlockIds）
            ├─ 校验 TargetBlockId ∈ tab.BlockIds（E_NOT_FOUND）
            ├─ QueueLayoutActionForTab{ActionType:"mergeinlinetab", BlockId:新块, TargetBlockId, Focused}
            └─ Broker.SendUpdateEvents
                 └─ FE layoutModel.applyEventbusAction("mergeinlinetab")
                      ├─ getNodeByBlockId(targetblockid) → 目标 leaf（找不到：console.error，跳过）
                      ├─ leaf.data.blockIds = [...ids, blockid]; activeBlockId = blockid
                      └─ commitInlineTabMutation(leaf.id)
```

## 为什么不用现有 `MergeInlineTab` reducer

`LayoutModel.mergeInlineTabAction` 要求 `sourceNodeId` 已在树中且该 leaf 只有 1 个 block
（`frontend/layout/lib/layoutModel.ts:1808`）。后端排入的新块此时**没有**布局节点，所以直接复用会让
reducer 返回 false、动作被丢弃。因此事件总线分支做「追加 blockId 进目标 leaf」的等价变更，
与 `mergeSourceNodeIntoTargetNode`（`inlineTabs.ts:174`）里对 target 的处理完全一致，只是省掉 source 节点。

备选（未采用）：在后端动作前先插一个临时 leaf 再走 reducer——会多一次树抖动，且临时 leaf 的
`IndexArr` 需要造，收益只有「复用一行 reducer」，不划算。

## 后端改动点

| 文件 | 变更 |
|---|---|
| `pkg/wcore/layout.go` | 新增常量 `LayoutActionDataType_MergeInlineTab = "mergeinlinetab"` |
| `pkg/wshrpc/wshserver/wshserver.go` | `CreateBlockCommand` 的 `switch data.TargetAction` 加 `case "join"`；不做 DeleteBlock |
| `pkg/wshrpc/wshserver/block_commands.go` | `splitTargetAction` → `placementTargetAction(split, replace, join)`；`BlockOpenRequest.Join` 透传 |
| `pkg/wshrpc/wshserver/agentlaunch.go` | `AgentLaunchRequest.Join` → `TargetBlockId/TargetAction` |
| `pkg/wshrpc/wshrpctypes.go` | 两个 Request 加 `Join string`；`TargetAction` 注释补 `"join"` |
| `pkg/agentmcp/tools.go` | 两个 tool schema 加 `join`，`agentCreateArgs` 加字段 |
| `pkg/agentguide/agentguide.go` | `block open` flags/notes 加 `--join`；`agent create` 条目若存在同改 |
| `cmd/wsh/cmd/wshcmd-block.go` / `wshcmd-agent-launch.go` | `--join` flag + 互斥校验 |

## 前端改动点

| 文件 | 变更 |
|---|---|
| `frontend/layout/lib/layoutModel.ts` | `applyEventbusAction` 新增 `mergeinlinetab` case（追加 blockId + commit） |
| `frontend/layout/lib/layoutModel.test.ts`(新) | 断言追加后 leaf 的 blockIds/activeBlockId、未新增 leaf、目标缺失时不写树 |

## 兼容与回滚

- `join` 默认空 → `placementTargetAction` 返回旧结果，线上行为零变化。
- 无持久化 schema 变更：`LayoutActionData` 复用既有 `BlockId/TargetBlockId` 字段，旧版本前端遇到未知 action 会走
  `default: console.warn("unsupported layout action")` 跳过，不写坏树。
- 回滚：单次 `git revert` 即可；后端动作常量与前端 case 各自独立，可分别回退。

## 风险

- R1 目标校验要按「目标块属于该 Tab」判断，否则 join 到别的 Tab 的块会排出跨 Tab 无效动作 → 用
  `tabObj.BlockIds` 判断，失败返回 `E_NOT_FOUND`（不静默降级成 split，避免调用方误判）。
- 目标 leaf 是**单块**时也走同一路径：结果就是把单块 leaf 变成 2 块的内联组（与拖拽一致），无需特判。
