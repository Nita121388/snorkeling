> **Confirmed: 2026-12-06 @nita**

# Overview Tab 组对齐 Tab 栏可见性（F-1205-overview-tab-visibility）

> Loop 包：`F-1205-overview-tab-visibility`（feature / P1）。G1 签字对象 = 本文件「Goal / 做什么 / 不做什么 / 验收判据」四段。

## Goal

让 Overview 看板/列表里的 Tab 分组与 Tab 栏**当前实际展示的 Tab** 一致：被收进右上角「更多」的 Tab
默认不再在 Overview 里占组/占卡，但保留一个开关把它们放出来；同时退役已经过时的「本次打开的 Tab」筛选。

## 背景

两套可见性口径已经漂移：

- **Tab 栏**（`frontend/app/tab/tab-more-model.ts` 的 `isTabHiddenFromBar`）：
  激活的 Tab 常驻；有未读 agent 状态点的 Tab 强制露出（否则用户永远发现不了新结果）；
  其余被收进右上角「更多」下拉——含手动「收起到更多」（`collapsedTabIdsAtom`）和
  本次启动未打开过（`openedThisLaunchTabIdsAtom`）两类。
- **Overview**（`frontend/app/session-overview/overview-tab-groups.ts` 的 `buildTabGroups`）：
  只要 Tab 在 `workspace.tabids` 里就画组，只认「本次是否打开过」一个信号（`hideUnopenedTabs`）。

结果：Tab 栏上根本看不见的 Tab，Overview 里照样占着整组和卡片；而右上角「本次打开的 Tab」
筛选按钮的口径与收纳不一致，随着收纳功能上线已经起不到「Overview ≈ 我正在看的 Tab」的作用。

nita 2026-12-05 拍板方向：**Overview 的 Tab 显示对齐 Tab 栏——收进「更多」的 Tab 默认不展示，
但要保留放出来的途径；旧「本次打开的 Tab」筛选退役。**

## 做什么（Requirements）

### R1 单一口径（对齐）

Overview 判定「一个 Tab 是否在 Tab 栏可见」必须复用 `tab-more-model.ts` 的
`isTabHiddenFromBar`（激活 > 未读点 > 手动收起 > 本次未打开，四信号合成），
**不得在 Overview 侧再写第二份判定**。两侧口径由同一纯函数保证，永不打架。

### R2 默认隐藏 + 可放出

- 列表视图：被收进「更多」的 Tab（`hiddenInBar`）其组**默认不展示**——组不渲染、组内行不渲染。
- 「empty / loading」组不受此开关影响，仍常驻（2026-11-22 tab-first 契约：组头不许因过滤消失；
  唯一例外从 `hideUnopenedTabs 删 unopened 组` 换成 `showCollectedTabs=false 删 collected 组`）。
- 右上角提供开关（占用旧按钮位置）：打开后已收纳 Tab 的组回到 Overview 展示。
- 开关状态持久化（新 localStorage key；旧 `hideUnopenedTabs` key 不迁移，语义已不同）。

### R3 两视图同口径

看板（board）视图的卡片来源就是列表视图的 `displayedTabGroups` 派生流，隐藏已收纳组后其卡片
在所有看板分组（status / tab / provider / project / tags）下同步消失，不出现「列表看不见、看板还有」的撕裂。

### R4 旧筛选退役

- `hideUnopenedTabsAtom` / `setHideUnopenedTabs` / `HideUnopenedTabsStorageKey` / `panel.openedTabs` 文案全部移除。
- `buildTabGroups` 的 `hideUnopenedTabs` / `openedThisLaunch` / `activeTabId` 入参收敛为
  `barContext: TabMoreVisibilityContext` + `showCollectedTabs: boolean`。

### R5 性能护栏（Wave 2-2 口径延续）

- 新增订阅只限 2 个源：`collapsedTabIdsAtom`、`getTabsWithUnreadDotsAtom(tabIds)`
  （`openedThisLaunchTabIdsAtom` 原本已订阅）；可见集合计算是 O(tabs) 纯函数 + useMemo。
- 不引入轮询 / watcher / 新 RPC；不进 30s `now` tick 依赖；不做每个 Tab 的独立订阅。
- 判定纯函数落在 `overview-tab-groups.ts`（无 React/jotai 依赖），vitest 锁行为。

## 不做什么（非目标）

- 不改 Tab 栏 /「更多」下拉本身的行为。
- 不改 `agentsOnly` 筛选语义（只过滤组内行、永不删组）。
- 不做按组“放出后单独记住”的粒度记忆（一个全局开关足够，nita 未要求）。
- 不新增 RPC / 不改后端。

## 验收判据

见 `loop/items/F-1205-overview-tab-visibility.md`（数字判据）：

1. `npx vitest run frontend/app/session-overview/overview-tab-groups.test.ts` → `13 passed`
2. `npx vitest run frontend/app/session-overview frontend/app/tab/tab-more-model.test.ts` → `382 passed`
3. `node scripts/i18n/check-parity.mjs` → `PARITY_OK`

G7（人验收）：真机把一个 Tab 收进「更多」→ Overview 该组消失；打开右上角新开关 → 组回来；
有未读点的已收纳 Tab 不受影响。

## G1 签字
