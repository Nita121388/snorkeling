---
id: N17b-1216-ime-compose-modal-keyguard
title: "IME 合成期弹窗不抢键：Overview 新建 Tab 弹窗 Enter 不误建 Tab + Modal 壳 Esc 不误关弹窗（isComposing/keyCode 229/Process 三口径）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T04:05:48Z"
task: .trellis/tasks/12-16-overview-new-tab-modal-ime-enter-guard
order: 100
touch: [frontend/app/session-overview/overview-new-tab-modal.tsx, frontend/app/session-overview/overview-new-tab-modal.dom.test.tsx, frontend/app/modals/modal.tsx, frontend/app/modals/modal.dom.test.tsx]
rollback: "还原 overview-new-tab-modal.tsx onKeyDown 入口守卫一行 + modal.tsx onKeyDown 入口守卫块 + 删除 overview-new-tab-modal.dom.test.tsx、revert modal.dom.test.tsx 新增 2 用例，零持久化状态"
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T04:05:48Z"
---

# IME 合成期弹窗不抢键：Overview 新建 Tab 弹窗 Enter 不误建 Tab + Modal 壳 Esc 不误关弹窗（isComposing/keyCode 229/Process 三口径）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-new-tab-modal.dom.test.tsx` → `5 passed`
- [ ] `npx vitest run frontend/app/modals/modal.dom.test.tsx` → `19 passed`
- [ ] `npx vitest run frontend/app/session-overview` → `Tests  436 passed (436)`
- [ ] `npx vitest run frontend/app/modals` → `Tests  123 passed (123)`

## 记录

_（待补）_
