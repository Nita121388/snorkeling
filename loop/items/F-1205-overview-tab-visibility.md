---
id: F-1205-overview-tab-visibility
title: "Overview Tab 组对齐 Tab 栏可见性：收进「更多」的 Tab 默认不展示 + 开关放出 + 旧「本次打开的 Tab」筛选退役"
type: feature
priority: P1
status: open
origin: self
source: "nita 2026-12-05：Overview 看板里的 Tab 分组与 Tab 栏当前实际展示的 Tab 不一致；希望收进「更多」的 Tab 在 Overview 里默认也不展示，但保留放出来的途径；右上角旧「本次打开的 Tab」筛选已随收纳功能上线而过时"
task: 12-05-f-1205-overview-tab-visibility
order: 100
touch: [frontend/app/session-overview/overview-tab-groups.ts, frontend/app/session-overview/overview-tab-groups.test.ts, frontend/app/session-overview/session-overview.tsx, frontend/app/session-overview/session-overview-model.ts, frontend/app/session-overview/session-overview.scss, frontend/i18n/locales/zh/session-overview.json, frontend/i18n/locales/en/session-overview.json, scripts/verify/overview-ux/, scripts/verify/README.md, docs/project/verify-ledger.md, docs/project/ui-verify-playbook.md, .trellis/spec/, loop/]
rollback: null
budget: {minutes: 180, retries: 2}
releaseCandidate: false
createdAt: "2026-12-05T09:07:08Z"
---

# Overview Tab 组对齐 Tab 栏可见性：收进「更多」的 Tab 默认不展示 + 开关放出 + 旧「本次打开的 Tab」筛选退役

## 背景

现状两套口径：Tab 栏用 tab-more-model.isTabHiddenFromBar（激活 > 未读点 > 手动收起 > 本次未打开），Overview 用 buildTabGroups 只看 hideUnopenedTabs（本次未打开单信号），于是收进「更多」的 Tab 仍在 Overview 占组/占卡。方案：Overview 复用 isTabHiddenFromBar/selectBarVisibleTabIds 作单一真源，默认隐藏 hiddenInBar 组，右上角开关（替代旧按钮）可放出；board 视图由 displayedTabGroups 派生自动同口径。

## 来源

- self：nita 2026-12-05：Overview 看板里的 Tab 分组与 Tab 栏当前实际展示的 Tab 不一致；希望收进「更多」的 Tab 在 Overview 里默认也不展示，但保留放出来的途径；右上角旧「本次打开的 Tab」筛选已随收纳功能上线而过时

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-tab-groups.test.ts --maxWorkers=1` → `13 passed`
- [ ] `npx vitest run frontend/app/tab/tab-more-model.test.ts --maxWorkers=1` → `31 passed`
- [ ] `node scripts/i18n/check-parity.mjs && echo PARITY_OK` → `PARITY_OK`

## 记录

- 2026-12-05（实现）：`buildTabGroups` 换 `barContext`（复用 `isTabHiddenFromBar`）+ `showCollectedTabs`；
  `hideUnopenedTabsAtom`/`setHideUnopenedTabs`/旧存储 key/`panel.openedTabs` 文案全部退役；
  新增 `showCollectedTabsAtom`（key `snorkeling:session-overview:show-collected-tabs`，默认 false）。
  board 视图由 `displayedTabGroups` 派生自动同口径；`overview-ux` 真机台同步改写
- 2026-12-08（macOS 复核收口）：判据第 3 行 Windows `>nul` 包装改 POSIX；
  实跑：overview-tab-groups 13 passed / tab-more-model 31 passed / parity diff 0。

## 记录

- 2026-12-05（实现）：`buildTabGroups` 换 `barContext`（复用 `isTabHiddenFromBar`）+ `showCollectedTabs`；
  `hideUnopenedTabsAtom`/`setHideUnopenedTabs`/旧存储 key/`panel.openedTabs` 文案全部退役；
  新增 `showCollectedTabsAtom`（key `snorkeling:session-overview:show-collected-tabs`，默认 false）。
  board 视图由 `displayedTabGroups` 派生自动同口径；`overview-ux` 真机台同步改写
  （台自建 Tab 全部未激活 → 先点开 👁 再数；断言 4 改为「关只删 collected、开回恢复基线」）。
- 2026-12-05（回归，人工证据）：`npx vitest run frontend/app/session-overview --maxWorkers=1`
  → **382 passed**（22:26 默认 worker / 23:16 maxWorkers=1 各跑一次全绿）；
  本机当前内存压力下 prove 单条 120s 上限跑不完整个目录（串行 2m48s、shard 1/2 2m40s），
  故 prove 判据收窄到直接触达面，全目录回归以本条人工证据为准。
  `npx tsc --noEmit` → **62 errors = 基线 62**（无新增）。
- 2026-12-05（真机验证 skipped）：nita 指示本机性能不足。G7 归 nita 日常使用：
  收一个 Tab 进「更多」→ Overview 该组消失；开右上角「已收纳 Tab」→ 组回来（带「已收进更多」徽章、
  灰化、默认折叠）；有未读点的已收纳 Tab 不受影响（Tab 栏与 Overview 都强制露出）。
