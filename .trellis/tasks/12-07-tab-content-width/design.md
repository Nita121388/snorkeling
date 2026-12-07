# 设计：Tab 宽度按内容分档

## 现状（为什么要改布局引擎）

水平 Tab 栏是**绝对定位 + 统一槽宽**的布局：

- `frontend/app/tab/tabbar.tsx` `setSizeAndPosition()` 算出唯一的 `idealTabWidth = clamp(spaceForTabs / 基数, TabMinWidth(100), tabMaxWidth)`，然后对每个 Tab 写 `el.style.width` 与 `el.style.transform = translate3d(index * idealTabWidth, 0, 0)`。
- 槽宽被 `tabWidthRef.current` 缓存，拖拽边界（`maxRight = tabBarRectWidth - tabWidth`）、换位后其他 Tab 的落位（`index * tabWidth`）、滚动复位（`visibleTabIds.length * tabWidth`）、wrapper 宽度（同）、新建 Tab 动画（`tabWidth` prop）全部读它。
- 换位判定 `tab-drag-model.ts` 的 `computeNewTabIndex` 用同一个 `tabWidth` 比较被拖 Tab 右缘与邻居中点。
- `scripts/verify/tab-agent-status-modes/verify.mjs` 断言 `tabWidth === 档位宽`（100/130/180）。

结论：分档宽度必须先把「单值槽宽」升级为「每 Tab 宽度 + 前缀和」。

## 宽度规则（纯函数，可单测）

新增到 `frontend/app/tab/tab-width.ts`：

```ts
/** 有头像内容的 Tab 用档位宽；无头像内容（含纯 rail 模式）降一档。 */
export function resolveTabMaxWidthForContent(mode: TabWidthMode, hasAvatarContent: boolean): number;

/** 降一档的紧凑宽度：narrow→100、standard→100、wide→130。 */
export function resolveTabCompactWidth(mode: TabWidthMode): number;
```

- `narrow → 100`：档位本来就是 100，降档无变化。
- `standard → 100`：无头像 Tab 从 130 收到 100（约 −23%）。
- `wide → 130`：无头像 Tab 从 180 收到 130；宽档位的额外空间只给头像预算（1/2/4）使用，与档位引入时的意图一致。
- 有头像内容判定：`tab:agent-status-mode !== "rail"` 且该 Tab 的 `TabAgentStatusEntry[]` 长度 > 0。纯 rail 是底部覆盖层，不占宽度。
- 空间不足时保持现有语义：每个 Tab `width = clamp(spaceForTabs / 基数, 100, 自己的上限)`，同比例收缩，不改变公平性。

## 引擎改造（tabbar.tsx）

1. `tabWidthRef: number` → `tabWidthsRef: Map<tabId, number>`（布局顺序的宽度快照）+ 保持 `tabWidthRef` 作为兼容值（取激活 Tab 或首个可见 Tab 宽度），供 `TabV` 的 `tabWidth` prop 使用；改为从 map 取。
2. `setSizeAndPosition`：
   - `maxFor(tabId) = resolveTabMaxWidthForContent(tabWidthMode, avatarTabIds.has(tabId))`
   - `widthFor(tabId) = clamp(spaceForTabs / 基数, TabMinWidth, maxFor(tabId))`
   - 位置改为前缀和：`offsetOf(i) = Σ width(order[0..i-1])`
   - `newScrollable = Σ widths > spaceForTabs`
   - 写入 `el.style.width = widthFor(tabId)`（不再用统一值）
3. 派生值：`tabsWrapperWidth = Σ widths`；`updateScrollDebounced` 的 `scrollLeft = Σ widths`；拖拽 `maxRight` 用被拖 Tab 自身宽度；`totalDefaultTabWidth` 用各 Tab 上限之和。
4. 拖拽换位：`computeNewTabIndex` 增加可选 `widths: ReadonlyMap<string, number>`，存在时按相邻 Tab 自身宽度算中点（`currentX + draggedWidth > otherStart + otherWidth/2`／反向对称）；不传时退回旧的统一宽度语义（旧用例零改动）。换位后其他 Tab 的落位用 `order` 前缀和。
5. 重排触发：新增 `avatarTabIds` 聚合（`tabIds.map(id => getTabAgentStatusEntriesAtom(id))` 的 `useMemo` atom），effect 依赖加序列化 key；agent 内容变化时 `setSizeAndPosition(true)` 让宽度走过渡，不跳变。
6. `.tab.animate` 过渡补 `width`（`transition: transform .3s, width .25s, background-color .3s`），只在 `animate=true` 的重排上生效，避免和 `new-tab` 宽度 keyframes 打架。

## 兼容与边界

- 垂直 Tab 栏（`vtab.tsx` / `vtabbar.tsx`）不读这些值，行为不变。
- `TabV` 只用 `tabWidth` 算新建动画的 `--initial-tab-width`（2/3 宽），换成该 Tab 自身宽度即可。
- 名字截断策略（14 字 + CSS 省略号）不动。
- `tab:width` 配置与默认值不动；收起/更多/Hover 展开逻辑不动（它们只依赖 `visibleTabIds` 与 transform，前缀和保持相对顺序）。

## 测试与验证

- 单测：`tab-width.test.ts` 加分档宽度矩阵（三档 × 有/无头像）与单调性；`tab-drag-model.test.ts` 加「宽度不等时的换位判定」用例（旧统一宽度用例保留）。
- 真机台：`scripts/verify/tab-agent-status-modes/verify.mjs` 新增 `width-<mode>-compact` 断言：无 Agent 的 Tab 宽 ≤ 110px（standard/narrow）/ ≤ 140px（wide），有 Agent 的 Tab 宽 = 档位宽，且不重叠不溢出；档位断言改为「有 Agent 的 Tab」。
- 退回路径：单次提交可 `git revert`；无持久化副作用（纯布局计算）。
