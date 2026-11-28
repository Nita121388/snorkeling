# PRD：Overview 看板「按 Tab」列头右键菜单（与 Tab 栏一致）

## Goal

Overview 看板切到「按 Tab」分组后，右键 Tab 列头弹出的菜单 = App Tab 栏右键**同一份菜单**（`buildTabContextMenu`），含「收起到更多」；置灰规则、切换行为、关闭确认与 Tab 栏完全一致。两个面共用 `collapsedTabIds` 真源（收起后 Tab 栏同步收进 ⋯ 下拉）。

## Background

- 2026-11-27 与 nita 对齐（原型 `design/prototypes/overview-dashboard/tab-group-more-actions/`，v2 口径）：Overview 的 Tab 隐藏口径必须与 Tab 栏 `isTabHiddenFromBar()` 统一；本包是其中先行落地的一小块：看板列头右键。
- 真源：`frontend/app/tab/tabcontextmenu.ts` `buildTabContextMenu(id, renameRef, onClose, env, visibility)`。Tab 栏侧调用样例 `frontend/app/tab/tab.tsx:337`、`frontend/app/tab/vtabbar.tsx:202`。
- 看板列头现状：`frontend/app/session-overview/overview-board.tsx:1004` `<h3 class="session-overview-board-column-head">`，无任何右键。
- visibility 口径（vtabbar.tsx:248-262）：`activeTabId` / `openedThisLaunch` / `unreadTabIds` / `collapsedTabIds` 四元组 + `pickCollapseSwitchTarget()`。

## Requirements

- R1 看板 `group === "tab"` 的列头（`column.key = "tab:<tabId>"`）挂 `onContextMenu` → 调 `buildTabContextMenu` → `env.showContextMenu(menu, e)`。真源函数一行不改。
- R2 `status / provider / project / tags` 列头不挂（列不是 Tab）。
- R3 visibility 三参数与 vtabbar 同一套口径：
  - `active`：该列 tab === 当前激活 tab；
  - `hasUnreadDot`：`getTabsWithUnreadDotsAtom([tabId])`；
  - `switchTargetTabId`：`pickCollapseSwitchTarget(orderedTabIds, tabId, visibilityCtx)`（含四元组，与 vtabbar 完全一致）。
- R4 重命名条目：经 `tabModel.startRenameCallback` 触发；该 Tab 无回调（在 ⋯ 里不可见）时**置灰**，不造第二套重命名 UI。
- R5 关闭条目：复用 `confirmCurrentTabClose` / `confirmCloseTabIfHasContent` + `env.electron.closeTab(workspace.oid, tabId, false)`，与 vtabbar 逐字一致。
- R6 收起后的表现：看板该 Tab 列不消失（列 = 有卡的列，契约不变）；Tab 栏侧由 `collapsedTabIds` 真源同步收进 ⋯。

## Acceptance Criteria（机器可判）

- [ ] DOM 测试：右键 tab 列头 → `showContextMenu` 收到的菜单含「收起到更多」（i18n key `tab:contextMenu.collapseToMore`）；右键 status/provider 列头 → 不弹。
- [ ] 单测/DOM：有未读 agent 状态点的 Tab → 收起项 `enabled === false`；激活 Tab → 收起项带切走目标（switchTarget）。
- [ ] 单测/DOM：已收进 ⋯ 的 Tab（无 rename 回调）→ 重命名项 `enabled === false`。
- [ ] 回归：`tabcontextmenu.test.ts`、vtabbar/tab 相关测试不动全绿；session-overview 相关测试全绿；tsc 不高于基线。
- [ ] 真机：`overview-board` verify 台补一条「右键 tab 列头菜单含收起到更多」断言并过。

## Out of Scope

- 列表视图组头右键、打开区/更多区分区模型（W1 大包，见原型 README）。
- 看板列头排序调整、列头补空列。
- 「收藏 tab:starred」（D-C 已拍板剥离后续）。

## Notes

- 改动集中在 `frontend/app/session-overview/overview-board.tsx`（+ 一个小 helper/子组件），零新 i18n。
