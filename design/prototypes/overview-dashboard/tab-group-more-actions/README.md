# Overview Tab 分区模型 v2：打开区 / 更多区（口径对齐 Tab 栏）

> 同步状态：▲ 设计活跃（未实现，等 nita 拍板 D-A～D-D）
> 镜像源：`frontend/app/session-overview/session-overview.tsx`（工具栏 `hideUnopenedTabs` 按钮 + 列表渲染）、`frontend/app/session-overview/overview-tab-groups.ts`（`buildTabGroups` 四状态）、`frontend/app/tab/tab-more-model.ts`（`isTabHiddenFromBar`）、`frontend/app/tab/tab-collapse-state.ts`、`emain/tab-collapse-store.ts`
> 最后同步：2026-11-27（v2：把判定口径从 `openedThisLaunch` 改为复用 Tab 栏判定 + 有 agent 豁免）

入口：`index.html`（单文件，双击即可，无依赖）。
自检开关：`?view=list|board|timeline` 直切视图 · `?seg=1` 默认展开「更多」区 · `?ctx=1` 自动展开组头菜单 · `?more=1` 自动展开 Tab 栏「更多」下拉 · `?rule=any|active` 切换 D-A 口径。

---

## 一、需求原话（三轮演进）

1. 初版（2026-11-24）：「希望 Overview 中 Tab 标签 支持右键收藏到更多 和查看更多」
2. 定性（2026-11-24）：「右上角有个本次打开的 Tab 这个筛选功能 实际上存在问题，应该区分为打开的和收藏的更多的」
3. **最新口径（2026-11-27）**：「右上角本次打开的 Tab，应该改为显示**所有 Tab**：**当前打开的 Tab（不在更多中的）**、**有 agent 的**」

第 3 句是本版 v2 的判定真源：**打开区 = Tab 栏可见 ∪ 有 agent 的 Tab；其余进更多区**。

## 二、现状代码事实（v2 复核）

| 项 | 现状 |
|---|---|
| 工具栏按钮 | `.session-overview-filter-button`「本次打开的 Tab」→ `overviewModel.setHideUnopenedTabs()`；文案 key `session-overview:panel.openedTabs` / `panel.hideUnopened` |
| 持久化 | `snorkeling:session-overview:hide-unopened-tabs`（localStorage boolean） |
| Overview 判定 | `buildTabGroups`：`unopened = !openedThisLaunch.has(tabId) && tabId !== activeTabId`；`hideUnopenedTabs === true` 时 `groups.filter(g => g.status !== "unopened")` —— **直接从结果里删掉** |
| Tab 栏判定（真源） | `tab-more-model.ts: isTabHiddenFromBar()`：**激活 > 未读 agent 点 > 手动收起 `collapsedTabIds` > 本次启动未打开** |
| Tab 栏「更多」 | `collapsedTabIds`（主进程真源 + `userData/tab-collapse.json`） |
| 「有 agent」维度 | Overview 与 Tab 栏都**没有**把它作为独立可见理由（Tab 栏只有「未读点」豁免） |
| 收藏 | **完全没有**（最接近的是 `tab:flagcolor` 旗标色、`tab-pinned-order` 自动 pinned） |

## 三、问题定性（v2）

1. **一刀切隐藏、无入口**：`hideUnopenedTabs` 打开后，未打开的组从 DOM 消失，没有计数、没有展开入口，用户不知道藏了几个、也回不去。
2. **两套隐藏口径撕裂**：Tab 栏认 `isTabHiddenFromBar`（含手动收起与未读点），Overview 只认 `openedThisLaunch`。同一个 Tab 在两个面命运不同；重启后 Overview 还会大面积置灰折叠。
3. **有 agent 的 Tab 没有可见性豁免**：agent 还在跑、但本次启动没打开过的 Tab，在 Overview 里被当成噪音藏掉。
4. **分区与动作没有落点**：即使展开，也没有「收起到更多 / 移回」的入口，用户只能切到 Tab 栏操作。

## 四、方案：两段分区（替代过滤按钮）

```
┌ 打开的 Tab            [N]   ← Tab 栏可见 ∪ 有 agent
│   ├ PPT 组头（右键：打开 / 收起·移回 / 查看更多 / 重命名 / 复制 ID / 关闭）
│   └ aisessions …
└ ▶ 更多 Tab  [m]  已收起 k · 未打开 j    ← 默认折叠一行，点开见全部
```

**判定（唯一口径，纯函数）**

```
hiddenFromBar(tab) = active  ? false
                   : unread  ? false
                   : collapsed ? true
                   : !openedThisLaunch

bucket(tab) = !hiddenFromBar(tab) → "open"
             hasAgent(tab)         → "open"   // D-A 口径
             其余                   → "more"
```

- **组永不消失，只换桶**（保住 2026-11-22 锁下的「组永不消失」契约）。
- `hasAgent` 的宽窄是 **D-A**：① 任何 agent 块（含历史）② 仅活跃/未读 agent。原型默认 ②，并带开关对比。
- 旧 localStorage key 迁移成「更多区展开态」初值（`true` → 默认展开）。
- 更多区一行入口常显计数（已收起 / 未打开），彻底解决「藏了不知道、回不去」。

### 与 11-24 v1 方案的差异

| 维度 | v1（2026-11-24） | v2（本版） |
|---|---|---|
| 更多区判定 | `starred` 或 `!openedThisLaunch` | `isTabHiddenFromBar()` 为真 **且** 无 agent 豁免 |
| 主口径 | Overview 自建 `openedThisLaunch` | **直接复用 Tab 栏判定**（口径统一） |
| 收藏 | 一等公民（`tab:starred`） | 剥离为后续包（D-C），本期不引入新 meta |
| 显式隐藏动作 | 「收藏到更多」 | 「收起到更多」= 现成 `collapseTabIds()`（零新 IPC） |

## 五、三视图影响

| 视图 | 是否改 | 说明 |
|---|---|---|
| 列表 | ✅ 改 | 两段分区 + 组头右键 + 删除旧过滤按钮 |
| 看板 | ◐ 小改 | 按 Tab 列头接同一右键菜单；**不分区、不补空列**（沿用 v1 D6） |
| 时间轴 | ❌ 不改 | 行是块级，无 Tab 维度 |

## 六、落地锚点

| # | 改动 | 文件 |
|---|---|---|
| ① | `buildTabGroups` 输出加 `bucket: "open" \| "more"`，删除「删组」路径；判定复用 `isTabHiddenFromBar` + `hasAgent` | `overview-tab-groups.ts` |
| ② | 列表两段渲染 + 「更多区」折叠入口行（计数 = 已收起 + 未打开） | `session-overview.tsx` |
| ③ | 删除工具栏「本次打开的 Tab」按钮；`hideUnopenedTabsAtom` 存 key 迁移为「更多区展开态」 | `session-overview.tsx` + `session-overview-model.ts` |
| ④ | 新 `buildOverviewTabContextMenu()`（打开 / 收起·移回 / 查看更多 / 重命名 / 复制 ID / 关闭） | 新增文件 + `session-overview.tsx` |
| ⑤ | 收起/移回走现成 `collapseTabIds()` / `expandCollapsedTabId()` | `tab-collapse-state.ts` 复用 |
| ⑥ | Tab 栏「更多」下拉分区：已收起 → 未打开（与 Overview 同判定） | `tab-more-model.ts` + `tab-more-menu.tsx` |
| ⑦ | 看板「按 Tab」列头右键接同一 builder | `overview-board.tsx` |

## 七、判据（实现后怎么算通过）

- 单测 `buildTabGroups`：
  - `!isTabHiddenFromBar` → `bucket: "open"`；
  - `isTabHiddenFromBar && hasAgent(D-A②)` → `"open"`；
  - 其余 → `"more"`；
  - **任何输入下返回组数 === tabIds 数量**（组永不消失）。
- 单测：手动收起 + 活跃 agent → 仍在 `open`（agent 结束 → 落 `more`）。
- 单测：重启态（`openedThisLaunch` 为空）下，Tab 栏可见的 Tab 与 Overview 打开区**逐项一致**，仅多出「有 agent」的豁免项。
- 单测 `buildTabMoreRows`：分区顺序 `已收起 → 未打开`，且与 Overview 桶一致。
- 单测回归：`groupOverviewCardsByTab` 仍不补空列。
- 真机：默认只看到打开区 + 一行「更多 Tab」；点开可见已收起/未打开；右键收起后组立刻掉进更多区且 Tab 栏同步收进 ⋯；重启后仍在更多区（`collapsedTabIds` 持久）。
- 真机：有活跃 agent 的 Tab 不随收起消失；agent 结束后自动落入更多区。

## 八、待拍板

- **D-A 「有 agent 的」口径**：① 任何 agent 块；② 仅活跃/未读 agent。
  - 推荐 **②** —— ① 会让跑过 agent 的 Tab 永不折叠，「更多」形同虚设。
- **D-B 看板/时间轴是否也分区**：推荐看板只接右键、不分区；时间轴不动。
- **D-C 「收藏 `tab:starred`」是否进本期**：推荐剥离后续；本期只做可见性对齐 + 收起/移回。
- **D-D 组头右键菜单是否同包**：推荐同包（收起 = `collapseTabIds()`，零新 IPC）。

## 九、与原型差异（实现时需注意）

- 真实组头还有 flag 颜色、badges、`AggregateStatusChip`、`SessionOverviewBadgeIcon`；原型只保留数量 + 状态徽标。
- 真实「更多」下拉有搜索框（`shouldShowTabMoreSearch`）与 info-card 悬浮卡。
- 真实的 `openedThisLaunch` / `collapsedTabIds` 由主进程广播；原型是本地模拟。
- 原型里的「已收起」= `collapsedTabIds`；「未打开」= 本次启动未打开且无 agent 豁免。
- 看板/时间轴在真实代码里经 `displayedTabGroups → boardBlocks` **间接继承**过滤结果；落地时要显式决定这两个视图是否跟分区联动（D-B）。
