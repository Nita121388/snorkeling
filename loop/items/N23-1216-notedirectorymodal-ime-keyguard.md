---
id: N23-1216-notedirectorymodal-ime-keyguard
title: "NoteDirectoryModal 目录输入框补 IME 合成守卫（合成期 Enter 不把半成品拼音存成 note:dir）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T07:04:19Z"
task: .trellis/tasks/12-16-notedirectorymodal-ime-keyguard
order: 100
touch: [frontend/app/modals/notedirectorymodal.tsx, frontend/app/modals/notedirectorymodal.dom.test.tsx, loop/red/N23-1216-notedirectorymodal-ime-keyguard.txt, .trellis/tasks/12-16-notedirectorymodal-ime-keyguard/**]
rollback: "还原 frontend/app/modals/notedirectorymodal.tsx Input onKeyDown 入口守卫 + 删除 frontend/app/modals/notedirectorymodal.dom.test.tsx，零持久化状态"
budget: {minutes: 25}
releaseCandidate: false
createdAt: "2026-12-16T07:04:19Z"
---

# NoteDirectoryModal 目录输入框补 IME 合成守卫（合成期 Enter 不把半成品拼音存成 note:dir）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/modals/notedirectorymodal.dom.test.tsx` → `4 passed`
- [ ] `npx vitest run frontend/app/modals` → `132 passed`
- [ ] `npx eslint frontend/app/modals/notedirectorymodal.tsx frontend/app/modals/notedirectorymodal.dom.test.tsx && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`

## 记录

_（待补）_
