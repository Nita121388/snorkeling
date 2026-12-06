---
id: F-1205-newtab-visible
title: "Overview 新建 Tab 立即标记「本次已打开」：不激活也在 Tab 栏与 Overview 可见"
type: fix-small
priority: P1
severity: S2
status: open
origin: self
source: "nita 2026-12-05 会话拍板（F-1205 跟进）：从 Overview 新建、不激活的 Tab 在新可见性口径下两边都看不见，像没建成；采纳方案 B —— 建完立即标记本次已打开（手动收起到「更多」仍然生效）"
task: 12-06-f-1205-newtab-visible
order: 100
touch: [frontend/app/session-overview/overview-new-tab.ts, frontend/app/session-overview/overview-new-tab.test.ts, frontend/app/session-overview/session-overview.tsx, docs/project/verify-ledger.md, .trellis/spec/, loop/]
rollback: null
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-06T08:30:34Z"
---

# Overview 新建 Tab 立即标记「本次已打开」：不激活也在 Tab 栏与 Overview 可见

## 背景

submitNewTab 走 WorkspaceService.CreateTab(..., activateTab=false)，activateTab=false 不会触发 markTabOpenedThisLaunch，于是 isTabHiddenFromBar 判定为 collected → Tab 栏进「更多」、Overview 默认不展示。修法：建完（且只有建成功时）调 markTabOpenedThisLaunch(tabId)。落点收进纯函数 createTabAndMarkOpened(createTab, markOpened) 以便单测锁「建完必标记 / 建失败不标记」。

## 来源

- self：nita 2026-12-05 会话拍板（F-1205 跟进）：从 Overview 新建、不激活的 Tab 在新可见性口径下两边都看不见，像没建成；采纳方案 B —— 建完立即标记本次已打开（手动收起到「更多」仍然生效）

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-new-tab.test.ts --maxWorkers=1` → `8 passed`

## 记录

- 2026-12-05（实现）：新建 Tab 的落库链抽成 `createTabAndMarkOpened(createTab, markOpened)`
  （`overview-new-tab.ts`，纯函数、可单测）；`submitNewTab` 改用它，建成功后调
  `markTabOpenedThisLaunch(tabId)` → 新 Tab 立刻在 Tab 栏（不进「更多」）与 Overview 可见，
  仍不抢焦点（activateTab=false 不变）。手动「收起到更多」照旧生效（收起优先级高于未打开判定）。
  建失败抛错 / 返回空 id 时**不标记**（异常原样上抛，弹窗保留可重试）。
- 2026-12-05（回归）：`overview-new-tab.test.ts` 5 → **8 passed**（新增 3 条：建成功标记 /
  抛错不标记且上抛 / 空 id 不标记）；`npx tsc --noEmit` → **62 = 基线 62**。
- 2026-12-05（真机验证 skipped）：nita 指示本机性能不足。G7 归 nita：Overview 工具栏「＋ 新建 Tab」
  建空 Tab 后立即在 Overview 与 Tab 栏看到它（不切激活）；在 Tab 栏右键「收起到更多」后两边消失，
  点「已收纳 Tab」或「更多」可再看到。
