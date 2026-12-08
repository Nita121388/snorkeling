---
id: F-1205-overview-tab-visibility
title: "Overview Tab 组对齐 Tab 栏可见性：收进「更多」的 Tab 默认不展示 + 开关放出 + 旧「本次打开的 Tab」筛选退役"
type: feature
priority: P1
status: released
origin: self
source: "nita 2026-12-05：Overview 看板里的 Tab 分组与 Tab 栏当前实际展示的 Tab 不一致；希望收进「更多」的 Tab 在 Overview 里默认也不展示，但保留放出来的途径；右上角旧「本次打开的 Tab」筛选已随收纳功能上线而过时"
task: 12-05-f-1205-overview-tab-visibility
order: 100
touch: [frontend/app/session-overview/overview-tab-groups.ts, frontend/app/session-overview/overview-tab-groups.test.ts, frontend/app/session-overview/session-overview.tsx, frontend/app/session-overview/session-overview-model.ts, frontend/app/session-overview/session-overview.scss, frontend/i18n/locales/zh/session-overview.json, frontend/i18n/locales/en/session-overview.json, scripts/verify/overview-ux/, scripts/verify/README.md, docs/project/verify-ledger.md, docs/project/ui-verify-playbook.md, .trellis/spec/, loop/]
rollback: null
budget: {minutes: 180, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:34Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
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
