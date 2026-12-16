---
id: N17-1216-overview-new-tab-modal-ime-enter-guard
title: "OverviewNewTabModal 的 window 级 Enter/Esc 处理器补 IME 合成守卫（中文输入法打 Tab 名确认候选不再误创建 Tab）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T03:49:52Z"
task: .trellis/tasks/12-16-overview-new-tab-modal-ime-enter-guard
order: 100
touch: [frontend/app/session-overview/overview-new-tab-modal.tsx, frontend/app/session-overview/overview-new-tab-modal.dom.test.tsx]
rollback: "还原 overview-new-tab-modal.tsx onKeyDown 入口守卫一行 + 删除新增测试文件即可，零持久化状态"
budget: {minutes: 25}
releaseCandidate: false
createdAt: "2026-12-16T03:49:52Z"
---

# OverviewNewTabModal 的 window 级 Enter/Esc 处理器补 IME 合成守卫（中文输入法打 Tab 名确认候选不再误创建 Tab）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-new-tab-modal.dom.test.tsx` → `5 passed`
- [ ] `npx vitest run frontend/app/session-overview` → `Tests  436 passed (436)`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 记录

_（待补）_
