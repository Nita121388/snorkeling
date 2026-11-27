# Design：Overview 关 Block 留空格修复

## 改动总览

三处改动，全部在前端，不动后端：

```
frontend/layout/lib/layoutModel.ts
  + findNodeByBlockIdInTree(blockId): LayoutNode | null   // 新增，走 treeState.rootNode
  ~ registerTileLayout(): 挂载后本地直接跑 cleanupOrphanedBlocks()  // R3 自愈

frontend/app/session-overview/session-overview.tsx
  ~ closeOverviewBlock(): plan 判定改用 findNodeByBlockIdInTree
                          layout-close-block 且无 onNodeDelete 时补 DeleteBlock

frontend/app/session-overview/block-removal.ts / .test.ts
  ~ planBlockRemoval 输入语义不变（hasNode 由新查找提供），补测试
```

## 1. `findNodeByBlockIdInTree(blockId)`

```ts
findNodeByBlockIdInTree(blockId: string): LayoutNode | null {
    if (!blockId || this.treeState?.rootNode == null) return null;
    let found: LayoutNode = null;
    walkNodes(this.treeState.rootNode, (node) => {
        if (found != null || node.children?.length) return;
        if (layoutDataContainsBlockId(node.data, blockId)) found = node;
    });
    return found;
}
```

- 只匹配**叶子节点**（`!node.children?.length`），与 `getNodeByBlockId` 的"leaf"语义对齐；inline tab 组节点是叶子（data 里带多个 blockIds），`layoutDataContainsBlockId` 天然覆盖。
- `treeState` 在模型构造时由 `initializeFromWaveObject()` 从 layout 对象水化，非挂载 Tab 也有效（这正是 getNodeByBlockId 的缺陷点）。
- **不改 `getNodeByBlockId`**：它被 14 个文件 42 处调用，语义是"可见叶子"（依赖 leafs/additionalProps），乱改会波及 keymodel、tabrpcclient、block-minimize、preview 等。

## 2. `closeOverviewBlock()` 调整

```ts
const layoutModel = block.tabId ? getLayoutModelForTabById(block.tabId) : null;
const node = layoutModel?.findNodeByBlockIdInTree(block.blockId) ?? null;   // ← 改这一行
...
if (plan.kind === "layout-close-block") {
    const tabLayoutModel = getLayoutModelForTabById(plan.tabId);
    if (tabLayoutModel?.findNodeByBlockIdInTree(plan.blockId) != null) {    // ← 同步替换
        await tabLayoutModel.closeBlock(plan.blockId);
        // R2：非挂载 Tab 没有 onNodeDelete（那是挂载时 TileLayout 注册的 DeleteBlock 调用点），
        // 布局已摘但块对象会留在 tab.blockids → 看板幽灵卡。显式补删。
        if (tabLayoutModel.onNodeDelete == null) {
            await ObjectService.DeleteBlock(plan.blockId);
        }
        return;
    }
    await ObjectService.DeleteBlock(plan.blockId);
    return;
}
```

顺序与并发：
- `closeBlock()` 内部 `treeReducer` → `persistToBackend()` 是 100ms debounce 后 `WOS.setObjectValue`（写 layout 对象）；`ObjectService.DeleteBlock` 是独立 RPC（写 tab 对象 + 删块对象）。两者写**不同对象**，无字段冲突。
- DeleteBlock 先返回、persist 后落盘也无碍：中间态是"布局已无节点 + blockids 已摘"，比现状（dangling 节点）严格更优。
- 若 DeleteBlock 失败：块对象还在 → 看板卡还在 → 用户可重试；布局节点已摘但 cleanupOrphanedBlocks 的反向分支（blockids 有、布局没有 → onNodeDelete 删块）会在下次挂载兜底删掉，不产生新 ghost。

## 3. `registerTileLayout()` 自愈（R3）

现状：`fireAndForget(() => BlockService.CleanupOrphanedBlocks(tab.oid))` 排队 pending 布局动作，等一个（非 static Tab 永远不存在的）订阅来触发 `processPendingBackendActions`。

改为：本地直接跑

```ts
this.updateTree();                       // 先让 leafs 就绪（displayContainerRef 此刻已有）
await this.cleanupOrphanedBlocks();     // 内部：摘 dangling 节点 + 删孤儿块 + persist
```

- `cleanupOrphanedBlocks()`（layoutModel.ts:440）本来就是双刃：a) rootnode 有节点但 blockids 没有 → RemoveNodeFromLayout（修我们的空格）；b) blockids 有但布局没有 → onNodeDelete（删孤儿块）。两个方向都需要。
- 已有安全阀：`treeState.rootNode == null` 早退；`onNodeDelete` 未注册时 b) 分支静默跳过（不会误删）。
- 时序：`useTileLayout` 的两个 mount effect 顺序是 `onTreeStateAtomUpdated(true)` → `registerTileLayout`，treeState 已水化后再跑 cleanup，所见即 tab 当前真实状态。
- 保留原 RPC 排队与否：**移除**原 `CleanupOrphanedBlocks` RPC 调用（本地直接跑等价且更可靠），避免同一清理跑两遍；`BlockService.CleanupOrphanedBlocks` RPC 本身保留（其他调用方不动）。

## 4. 数据流（修后）

```
看板 ×（非当前 Tab 的块）
  → closeOverviewBlock
    → findNodeByBlockIdInTree 命中
    → plan = layout-close-block
    → closeBlock: deleteNode + persist（layout 对象更新，rootnode 无该节点）
    → onNodeDelete==null → ObjectService.DeleteBlock（块对象删 + tab.blockids 摘）
  → 看板卡消失 + 切回 Tab 无空格
```

## 权衡与回滚

- 改动小而集中（1 个新方法 + 2 处调用点 + 1 处挂载自愈），无 schema/协议变更。
- 回滚 = revert 单 commit；自愈逻辑独立，可单独摘除。
- 风险点：`cleanupOrphanedBlocks` b) 分支在"布局刚建、persist 未落"的瞬态可能误删新块——但它在 `registerTileLayout`（挂载时机）跑，treeState 来自已持久化的 layout 对象，且现状里它本来就存在（只是从不被触发），非新增风险面。真机验证时专门盯"新建块后立即切走再切回"。
