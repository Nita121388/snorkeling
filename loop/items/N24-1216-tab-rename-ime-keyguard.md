---
id: N24-1216-tab-rename-ime-keyguard
title: "Tab 重命名 contenteditable 补 IME 合成守卫（合成期 Enter 不把半成品拼音提交成 Tab 名）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T07:31:54Z"
task: .trellis/tasks/12-16-tab-rename-ime-keyguard
order: 100
touch: [frontend/app/tab/tab.tsx, frontend/app/tab/tab-ime-keyguard.dom.test.tsx, loop/red/N24-1216-tab-rename-ime-keyguard.txt, .trellis/tasks/12-16-tab-rename-ime-keyguard/**]
rollback: "还原 frontend/app/tab/tab.tsx handleKeyDown 入口守卫 7 行 + 删除 frontend/app/tab/tab-ime-keyguard.dom.test.tsx，零持久化状态"
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T07:31:54Z"
---

# Tab 重命名 contenteditable 补 IME 合成守卫（合成期 Enter 不把半成品拼音提交成 Tab 名）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/tab/tab-ime-keyguard.dom.test.tsx` → `5 passed`
- [ ] `npx vitest run frontend/app/tab` → `173 passed`
- [ ] `npx eslint frontend/app/tab/tab.tsx frontend/app/tab/tab-ime-keyguard.dom.test.tsx && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`

## 记录

_（待补）_
