---
id: N21-1216-aiaudit-search-ime-keyguard
title: "AI Audit 搜索框补 IME 合成守卫（合成期 Enter 不误触发 load、Esc 不误清空搜索词）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T06:00:21Z"
task: .trellis/tasks/12-16-aiaudit-search-ime-keyguard
order: 100
touch: [frontend/app/view/aiaudit/aiaudit-view.tsx, frontend/app/view/aiaudit/aiaudit-view.dom.test.tsx, loop/red/N21-1216-aiaudit-search-ime-keyguard.txt, .trellis/tasks/12-16-aiaudit-search-ime-keyguard/**]
rollback: "还原 frontend/app/view/aiaudit/aiaudit-view.tsx 搜索框 onKeyDown 入口守卫 3 行 + revert 测试新增 describe，零持久化状态"
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T06:00:21Z"
---

# AI Audit 搜索框补 IME 合成守卫（合成期 Enter 不误触发 load、Esc 不误清空搜索词）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/view/aiaudit/aiaudit-view.dom.test.tsx` → `11 passed`
- [ ] `npx vitest run frontend/app/view/aiaudit` → `22 passed`
- [ ] `npx eslint frontend/app/view/aiaudit/aiaudit-view.tsx frontend/app/view/aiaudit/aiaudit-view.dom.test.tsx && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`

## 记录

_（待补）_
