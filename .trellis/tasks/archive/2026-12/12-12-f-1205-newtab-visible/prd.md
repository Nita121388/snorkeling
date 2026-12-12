# Overview 新建 Tab 立即标记本次已打开：不激活也在 Tab 栏与 Overview 可见

## Goal

从 Overview 工具栏「＋ 新建 Tab」建出的 Tab（`CreateTab(activateTab=false)`，不抢焦点）必须在建成功后
立即 `markTabOpenedThisLaunch(tabId)`，使 Tab 栏与 Overview 立刻可见；手动「收起到更多」仍优先。

## 状态

**代码已于 2026-12-05 落地（commit `8baa0dd4e`），本任务只做判据复核 + 台账交卷 + 归档。**

## 背景

Tab 可见性判定优先级：激活 > 未读点 > 手动收起 > 本次未打开（collected）。
`activateTab=false` 不触发激活链路里的 `markTabOpenedThisLaunch` → 新 Tab 被判成 collected →
Tab 栏收进「更多」、Overview 默认不展示，用户以为没建成。

## Requirements（已实现，照录）

- R1 建成功后调用 `markTabOpenedThisLaunch(tabId)`；建失败抛错 / 返回空 id **不标记**，异常上抛（弹窗可重试）。
- R2 规则抽成纯函数 `createTabAndMarkOpened(createTab, markOpened)`，可单测。
- R3 `activateTab=false` 不变：新建不抢焦点。
- R4 手动收起优先：收起集合判定高于「本次已打开」。

## Acceptance Criteria

- [x] `npx vitest run frontend/app/session-overview/overview-new-tab.test.ts --maxWorkers=1` → `8 passed`
      （2026-12-12 复核实测 8 passed / 1 file，`queue prove` 采数绿）
- [x] 三条关键断言在测：建成功标记 / 抛错不标记且上抛 / 空 id 不标记
- [x] tsc 62 = 基线 62（2026-12-05 记录）
- [ ] G7 真机（留 nita，本机不起实例）：Overview「＋ 新建 Tab」→ 立刻两边可见（不切激活）；
      右键「收起到更多」→ 两边消失；开「已收纳 Tab」/「更多」可再看到

## Notes

- 验证台账已有对应行：`docs/project/verify-ledger.md:751`（2026-12-05 newtab-visible，⏭ skipped + G7 待 nita）。
- 本任务零代码改动；`touch` 白名单未动。
