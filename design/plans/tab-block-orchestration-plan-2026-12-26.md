# Tab 与 Block 编排统一方案（L40 / L51 / L52）

- 日期：2026-12-26
- 覆盖 INBOX：`L40`（`aisessions` 选 Tab / Tab 化 Block）、`L51`（Block 跨 Tab/group 精确落位）、`L52`（单 agent TUI Block 原地新建 agent 成组）
- 状态：**方案待确认**（确认后按 `TB-1 → TB-2 → TB-3` 依次落地，全部可离线单测验证）

---

## 一、现状取证（精确到代码行）

| 能力 | 已有底层原语 | 缺口根因 |
|---|---|---|
| **L40 `aisessions` 恢复/打开选 Tab** | `BlockOpenCommand` / `AgentLaunchCommand` 支持 `Tab` + `Join`（`pkg/wshrpc/wshserver/block_commands.go:45-92`、`agentlaunch.go:74`） | `frontend/app/view/aisessions/agent.tsx:623-642`（`restoreSession`）硬编码 `createBlock({ meta: restoreMetaForSession(context) })`，无 `tabId` / `joinBlockId` 参数 |
| **L51 Block 跨 Tab 移动 & 精确落位** | `ObjectService.MoveBlockToTab`（`pkg/service/objectservice/objectservice.go:215`）→ `wcore.MoveBlockToTab`（`pkg/wcore/block.go:180-230`）；前端 `frontend/layout/lib/inlineTabs.ts:174-240` 已有 `mergeSourceNodeIntoTargetNode` / `moveBlockBetweenInlineTabNodes` / `reorderInlineTabNodeBlockIds` | ① 菜单入口对所有非 `preview`、有 `workspace+tabId` 的块统一渲染（`blockframe-header.tsx:728-741`、`makeBlockMoveMenuItems`），但**后端拒绝 subblock（`block.go:200`）和跨 workspace（`block.go:222`）**；② `MoveBlockToTab` 只能追加到目标 Tab 根布局，无 `group` / `index` 参数 |
| **L52 单 agent TUI Block 原地新建并成组** | 后端 `AgentLaunchRequest.Join` / `BlockOpenRequest.Join`（`pkg/wshrpc/wshrpctypes.go:1733,2044`）与 `placementTargetAction`（`agentlaunch.go:74`）已完整支持 `targetAction="join"` | 前端 `blockframe-header.tsx` 无「新建 agent 并入当前组」快捷入口，用户必须先新建块再拖入成组 |

---

## 二、统一设计（最小改动、复用既有原语）

### Pack TB-1（最小、零后端改动）：L52 单 agent TUI Block 原地新建 agent 成组
- **入口**：在 `isAgentBlock` 成立的 `BlockFrame_Header` 右侧动作/菜单新增 **`+ 加入组`（New Agent in Group）** 按钮（也可在右键菜单加一项 `New Agent in Inline Group…`）。
- **路径**：弹出精简的 agent profile 选择浮层（复用 `useAgentProfiles` / `agent-launch` 已有配置逻辑），确认后**直接调用 `RpcApi.AgentLaunchCommand({ profile, join: blockId, cwd })`**（或走 `layoutModel.addBlockToInlineTab(blockId, blockDef)`，推荐优先复用后端 `AgentLaunchCommand.Join`，与 `nblk --join` 完全同构）。
- **影响面**：仅 `frontend/app/block/blockframe-header.tsx`（及菜单/header 局部子组件）+ `block` i18n；零后端改动。
- **验收判据**：
  - 菜单/header 契约测试：仅 `isAgentBlock === true` 的块出现该入口，非 agent 块（如 preview/webview）不出现
  - 调用断言：点击选择 profile 后，发起的 `AgentLaunchCommand` 携带 `join === currentBlockId`

### Pack TB-2（纯前端 + 可选小后端增强）：L40 `aisessions` 选 Tab / 并入组
- **口径明确**：采用最清晰的双路径，不改现有快路径：
  1. 左键点击「恢复会话」保持现行默认（当前 Tab 直接 `createBlock`）
  2. 右侧下拉/箭头按钮或 Shift+Click 弹出复用现有 **`TabTargetModal`**（`blockframe-header.tsx:686` 同款），支持：**当前 Tab / 指定已有 Tab / 新建 Tab / 并入当前 Tab 某 inline group**
- **实现**：
  - 在 `AgentViewModel.restoreSession(session, target?: { tabId?: string; newTab?: boolean; joinBlockId?: string })`（`frontend/app/view/aisessions/agent.tsx:623`）分流：
    - 默认 → 现有 `createBlock`
    - `tabId` / `newTab` → 走 `CreateBlockInTab` / `TabCreateCommand`
    - `joinBlockId` → 走 `BlockOpenCommand` 或 `layoutModel` `join`
- **影响面**：`frontend/app/view/aisessions/agent.tsx` + 对应会话行组件 + `aisessions` i18n。
- **验收判据**：
  - 单测验证默认无 target 时行为与现状 100% 一致
  - 指定 `tabId` / `newTab` / `joinBlockId` 时分别命中对应创建路径

### Pack TB-3（前后端协同）：L51 Block 精确落位（`Tab → Tab group → 第 N 个`）
- **方案 A（全 Block 支持移动边界）**：
  - 保持 `MoveBlockToTab` 对所有顶级块开放（已在 `blockframe-header.tsx:728-741` 统一开放）；对 `subblock` 在 UI 显式提示原因并禁用；跨 workspace 移动**本批不做**（涉及独立窗口/状态同步，成本高且风险大，单独留议）。
- **方案 B（精确落位参数与入口）**：
  - **数据契约**（向后兼容）：
    - `BlockMoveRequest` / `ObjectService.MoveBlockToTab` 保留旧签名不变，新增可选方法 `MoveBlockToPlacement(ctx, blockId, targetTabId, targetGroupBlockId, targetIndex, activateTargetTab)`（`targetGroupBlockId == ""` 表示根布局，`targetIndex < 0` 表示末尾）
    - CLI：`wsh block move <blockId> --tab <name|id> [--group <blockId>] [--index <N>]`（复用现有 Tab 名解析逻辑）
  - **落地策略**：
    - 跨 Tab 阶段沿用 `wcore.MoveBlockToTab` 保证原子 DB 事务与广播
    - 同 Tab / 落位阶段调用 `frontend/layout/lib/inlineTabs.ts` 既有的 `mergeSourceNodeIntoTargetNode` 与 `reorderInlineTabNodeBlockIds`（纯函数已有，直接复用）
  - **UI 入口**：复用 `MoveBlockToTabModal`（`TabTargetModal`），选中目标 Tab 后可展开「位置」折叠项（根布局末尾 / 某 inline group 的第 N 位）。
- **影响面**：`pkg/wcore/block.go`、`pkg/service/objectservice/objectservice.go`、`pkg/wshrpc/wshrpctypes.go`、`cmd/wsh/cmd/wshcmd-block.go`、`frontend/layout/lib/inlineTabs.ts`、`frontend/app/block/blockframe-header.tsx`。
- **验收判据**：
  - `inlineTabs.ts` 纯函数单测：插入 index 0 / 中间 / 末尾 / 越界钳制
  - Go 单测：移动后目标 Tab 与源 Tab `BlockIds` 原子一致，subblock 返回明确错误
  - CLI 单测：`--tab` / `--group` / `--index` 参数校验与负数拒收

---

## 三、推荐执行顺序

1. **先做 TB-1（L52）**：改动最小、零后端风险、立刻解决最频繁的「单 agent 块原地加一个并成组」痛点
2. **再做 TB-2（L40）**：复用现成 `TabTargetModal`，恢复会话可选落位 Tab
3. **最后做 TB-3（L51）**：补齐 `MoveBlockToPlacement` 与 `wsh block move --tab --group --index`
