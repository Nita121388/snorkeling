---
id: N22-1216-userinputmodal-ime-keyguard
title: "UserInputModal 输入框补 IME 合成守卫（合成期 Enter 不误提交回答、Esc 不误发取消响应）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T06:20:00Z"
task: .trellis/tasks/12-16-userinputmodal-ime-keyguard
order: 100
touch: [frontend/app/modals/userinputmodal.tsx, frontend/app/modals/userinputmodal.dom.test.tsx, loop/red/N22-1216-userinputmodal-ime-keyguard.txt, .trellis/tasks/12-16-userinputmodal-ime-keyguard/**]
rollback: "还原 frontend/app/modals/userinputmodal.tsx handleKeyDown 入口守卫块 + 删除 frontend/app/modals/userinputmodal.dom.test.tsx，零持久化状态"
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T06:20:00Z"
---

# UserInputModal 输入框补 IME 合成守卫（合成期 Enter 不误提交回答、Esc 不误发取消响应）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/modals/userinputmodal.dom.test.tsx` → `5 passed`
- [ ] `npx vitest run frontend/app/modals` → `128 passed`
- [ ] `npx eslint frontend/app/modals/userinputmodal.tsx frontend/app/modals/userinputmodal.dom.test.tsx && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`

## 记录

_（待补）_
