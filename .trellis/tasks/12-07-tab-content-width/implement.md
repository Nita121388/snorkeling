# 执行计划：Tab 宽度按内容分档

## 0. 红证（G2 前置，先写测试再动实现）

1. `frontend/app/tab/tab-width.test.ts` 加用例：`resolveTabMaxWidthForContent` / `resolveTabCompactWidth` 矩阵（三档 × 有/无头像）。函数不存在 → vitest 编译失败 = 红。
2. `frontend/app/tab/tab-drag-model.test.ts` 加用例：`computeNewTabIndex({ widths })` 在不等宽时按邻居自身中点换位。参数不存在 → 红。
3. `scripts/verify/tab-agent-status-modes/verify.mjs` 新增 `width-standard-compact` 断言（无 Agent Tab ≤ 110px）。改造前的实测输出 = 红证。
4. 红证输出落 `loop/items/N-1207-tab-content-width.md` 的「红证」段路径，再 `queue gate --id N-1207-tab-content-width --gate g2 --red-proof <文件>`。

## 1. 纯函数层（tab-width.ts）

- [ ] `resolveTabCompactWidth(mode)`：narrow 100 / standard 100 / wide 130。
- [ ] `resolveTabMaxWidthForContent(mode, hasAvatarContent)`：有头像 → `resolveTabMaxWidth(mode)`；无 → `resolveTabCompactWidth(mode)`。
- [ ] 保留 `resolveTabMaxWidth` / `avatarBudgetForWidth` / `normalizeTabWidthMode` 语义不变。

## 2. 布局引擎（tabbar.tsx）

- [ ] `avatarTabIds` 聚合 atom（`getTabAgentStatusEntriesAtom` × tabIds）+ `agentStatusMode` 订阅；`avatarTabIdsRef` 供命令式布局读。
- [ ] `tabWidthsRef: Map<tabId, number>` 替换 `tabWidthRef` 的槽宽语义；`getTabWidth(tabId)` / `sumWidths(order)` / `offsetInOrder(order, index)` 三个小工具。
- [ ] `setSizeAndPosition`：per-tab 上限 + clamp + 前缀和 transform；`newScrollable` 用宽度和。
- [ ] `tabsWrapperWidth`、`updateScrollDebounced`、拖拽 `maxRight`、`totalDefaultTabWidth` 改宽度和。
- [ ] 换位落位（handleMouseMove）+ mouseup 落点（handleMouseUp）改前缀和。
- [ ] 渲染处 `tabWidth={getTabWidth(tabId)}`。
- [ ] agent 内容 / 模式变化时触发重排（effect 依赖序列化 key，`animate=true`）。

## 3. 拖拽模型（tab-drag-model.ts）

- [ ] `DragIndexInput` 增可选 `widths`；存在时两侧中点用各自宽度，缺失时退回 `tabWidth` 统一语义。

## 4. 样式（tab.scss）

- [ ] `.tab.animate` 过渡加 `width .25s ease`。

## 5. 真机验证（scripts/verify/tab-agent-status-modes）

- [x] 断言已按新语义改写：`width-<mode>-content-tier`（建一个无 Agent 的 Tab，逐档断言有/无头像宽度）。
- [ ] ~~跑 area 出报告，台账追加一行~~ → 用户 2026-12-07 豁免（本机性能不足，不跑真机台）。
      改为 L1 证据：vitest 全绿 + tsc 基线不变；台账记 `⏭ skipped`。

## 6. 类型白名单

- [x] `frontend/app/tab/tabbarenv.ts`：`getSettingsKeyAtom` 键白名单补 `tab:agent-status-mode`（否则 tsc 新增 1 条红）。

## 验证命令

```bash
npx vitest run frontend/app/tab                 # 151 passed（含新增 3 条）
node scripts/run-task.mjs check:ts              # 62 条基线，0 条落在 app/tab 改动文件
```

## 回滚点

- 单次提交（纯布局/hover 计算），`git revert <sha>` 回到统一宽度。
- 真机台本轮 skipped（用户豁免）；性能恢复后补跑 `node scripts/verify/tab-agent-status-modes/verify.mjs`，
  重点看 `width-*-content-tier` 三条断言。
