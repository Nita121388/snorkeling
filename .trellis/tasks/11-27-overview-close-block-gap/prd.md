# PRD：Overview 看板关 Block 后 Tab 留空格（dangling 布局节点）

## Goal

在 Overview 看板关掉（×）**非当前 Tab** 上的 Block 后，切回该 Tab 不得留下空格：布局节点必须与块对象一起被清掉。已被污染的历史数据在 Tab 挂载时能自愈。

## Background（根因证据链，2026-11-27 调查）

1. 看板卡片覆盖所有 Tab 的块（数据源 `tab.blockids`），但只有当前 Tab 的 TileLayout 挂载。
2. `frontend/app/session-overview/session-overview.tsx:243` `closeOverviewBlock()` 用 `getLayoutModelForTabById(tabId).getNodeByBlockId(blockId)` 判断"块在不在布局里"，决定删除路径。
3. `frontend/layout/lib/layoutModel.ts:2204` `getNodeByBlockId()` 只查 `this.leafs`；`leafs` 只有 `updateTree()` 才填，而 `updateTree()` 第一行 `if (this.displayContainerRef.current)`（:807-808）——容器 ref 仅 TileLayout 挂载时存在。**非当前 Tab 的模型 leafs 恒空 → getNodeByBlockId 恒 null**（尽管 `treeState.rootNode` 里有节点）。
4. `hasNode:false` → `planBlockRemoval`（`frontend/app/session-overview/block-removal.ts:11`）判成 `delete-block` → `ObjectService.DeleteBlock`。
5. 后端 `pkg/wcore/block.go:29` `removeBlockIdFromTab` 只摘 `tab.BlockIds`、删块对象，**不碰 layoutstate.rootnode 里的布局节点**。
6. Block 组件在块对象不存在时 `return null`（block.tsx `blockIsNull`），但布局节点仍占 flex 尺寸 → "块没了、空间还在"。
7. 自愈机制失效：`registerTileLayout`（layoutModel.ts:687）经 RPC 排队 `cleanuporphaned` pending 动作，但 layout 状态订阅只在模型创建时 `tabId===staticTabId` 才挂（`layoutModelHooks.ts:30-35`），模型又被 `layoutModelMap` 永久缓存、treeState 只在构造时水化一次 → pending 动作无人处理。

## Requirements

- R1（P0）非挂载 Tab 的节点判定不得依赖 `leafs`：close 流程改用直接走 `treeState.rootNode` 的查找，plan 必须正确判成 layout-close-block（含 inline tab 组节点）。
- R2（P0）非挂载 Tab 走布局删除路径后，必须显式补删块对象（`onNodeDelete` 未注册时），否则 `tab.blockids` 留幽灵 → 看板残留幽灵卡（镜像 bug）。
- R3（P1 自愈）Tab 挂载（`registerTileLayout`）时本地直接跑一次 `cleanupOrphanedBlocks()`，修复历史残留空格；不依赖 pending 动作订阅。
- R4 不改 `getNodeByBlockId` 公共语义（42 处调用 / 14 文件）。
- R5（可选项，本轮可不做）后端 `deleteBlockObj` 兜底摘 rootnode —— 仅作其他调用方（wsh CLI/agent）的兜底，不能替代 R1/R2。

## Acceptance Criteria（机器可判）

- [ ] 单测：非挂载 Tab（leafs 空、`treeState.rootNode` 含该块节点）→ plan 为 layout-close-block 而非 delete-block。
- [ ] 单测：inline tab 组节点（多 blockIds）只摘目标 blockId，不动同组其他块。
- [ ] 单测：layout-close-block 且无 `onNodeDelete` → close 流程仍调用 `ObjectService.DeleteBlock`。
- [ ] 集成/DOM：非当前 Tab 建块 → 看板关掉 → ① `tab.blockids` 无该 id ② rootnode 无该节点 ③ 切到该 Tab 无空 pane。
- [ ] 自愈：rootnode 有节点 + blockids 已删（造污）→ Tab 挂载 → 节点被摘除并持久化。
- [ ] 既有回归（layout/overview 相关测试文件 + tsc 基线）全绿。

## Out of Scope

- 非 static Tab 的 layoutStateAtom 常驻订阅（pending 动作实时处理）——单独 follow-up，避免本轮改动面扩大。
- 后端 rootnode 兜底清理（R5，若时间允许再评估）。
- 最小化/隐藏块（minimized/hidden）的关闭语义变化。

## Notes

- 改动集中在 `frontend/app/session-overview/` + `frontend/layout/lib/layoutModel.ts`（新增查找方法 + registerTileLayout 自愈），不动公共访问器语义。
