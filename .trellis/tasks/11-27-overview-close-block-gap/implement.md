# Implement：Overview 关 Block 留空格修复

## 步骤（顺序执行，每步有可跑判据）

### S1 新增 `findNodeByBlockIdInTree`（frontend/layout/lib/layoutModel.ts）

- 工具：`walkNodes`（layoutNode，已 import）、`layoutDataContainsBlockId`（layout/lib/inlineTabs）。
- 放在 `getNodeByBlockId`（:2204）旁边，带注释说明"为什么不用 leafs"。
- 判据：新增 `frontend/layout/tests/` 或 `layoutModel-findnode.test.ts`
  - `npx vitest run frontend/layout/tests/layoutModel-findnode.test.ts`
  - 用例：leafs 未初始化（不挂载）时仍能由 rootNode 命中单块节点 / inline 组节点 / 返回 null（块不在树里）。

### S2 `closeOverviewBlock` 换用新查找 + 补删块对象（frontend/app/session-overview/session-overview.tsx:243）

- 两处 `getNodeByBlockId` → `findNodeByBlockIdInTree`。
- `layout-close-block` 分支内 `onNodeDelete == null` → `await ObjectService.DeleteBlock(plan.blockId)`。
- 判据：`npx vitest run frontend/app/session-overview/`（现有 block-removal.test.ts 全绿）+ 新增用例：非挂载模型（mock `onNodeDelete` 为 undefined）→ 断言 DeleteBlock 被调用一次。

### S3 `registerTileLayout` 挂载自愈（layoutModel.ts:687 附近）

- 移除 `fireAndForget(() => BlockService.CleanupOrphanedBlocks(tab.oid))`，改为 `updateTree()` 后 `await this.cleanupOrphanedBlocks()`（fireAndForget 包裹，不阻塞挂载）。
- 判据：新增/改造单测：造污（rootNode 含节点、tab.blockids 无）→ 调 `cleanupOrphanedBlocks()` → rootNode 不含该节点 + `persistToBackend` 被调用（spy）。
- 回归：`npx vitest run frontend/layout/` 全绿。

### S4 全量回归 + 类型基线

- `npx vitest run frontend/app/session-overview/ frontend/layout/`
- 相关面：`frontend/app/block/`（block-minimize、block-sidebar 依赖 layout API）
- `node scripts/check-tsc-baseline.mjs`（基线不得上升）

### S5 真机验证（nita 执行 / 或本机 CDP）

- 造场景：Tab A（非当前）放 2 块，当前在 Tab B 的 Overview 看板 → × 掉 A 的一块 → 切到 A：
  - 判据 1：无空 pane（`TileLayout` 叶子数 = 预期，DOM 上无 `blockIsNull` 空槽）
  - 判据 2：看板无幽灵卡
  - 判据 3：`tab.rootnode` 里搜不到该 blockId（CDP eval WOS 读取）
- 自愈：手工造污（改根因前的库）→ 挂载 Tab → 空格消失。
- 台账：`docs/project/verify-ledger.md` 追加一行结论。

## 回滚点

- S2 单独回滚：保留 S1/S3 也安全（S1 是只读新增；S3 是既有清理的触发方式修正）。
- S3 单独回滚：恢复 RPC 排队调用即可。

## 待确认（开工前默认按推荐）

- D1 `action` 字段：`overview-block-removal.test.ts` 若已存在则在原文件加用例（推荐，不再新建文件）。
- D2 自愈是否也覆盖"当前 Tab"：是（挂载即跑，两个方向都受益）。
