---
id: N18-1216-editable-title-ime-keyguard
title: "EditableTitle 标题内联编辑补 IME 合成守卫（合成期 Enter 不提交标题 / Escape 不放弃草稿）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T04:23:04Z"
task: .trellis/tasks/12-16-editable-title-ime-keyguard
order: 100
touch: [frontend/app/element/info-card/editable-title.tsx, frontend/app/element/info-card/editable-title.test.tsx, .trellis/tasks/12-16-editable-title-ime-keyguard/**, loop/red/N18-1216-editable-title-ime-keyguard.txt]
rollback: "还原 editable-title.tsx handleKeyDown 入口守卫 + revert editable-title.test.tsx 新增 IME 合成守卫 describe，零持久化状态"
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T04:23:04Z"
---

# EditableTitle 标题内联编辑补 IME 合成守卫（合成期 Enter 不提交标题 / Escape 不放弃草稿）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/element/info-card/editable-title.test.tsx` → `21 passed (21)`
- [ ] `npx vitest run frontend/app/element/info-card` → `65 passed (65)`
- [ ] `npx vitest run frontend/app/modals/agentcardmodal.dom.test.tsx frontend/app/block/session-detail-info-card.test.tsx` → `20 passed (20)`
- [ ] `npx eslint frontend/app/element/info-card/editable-title.tsx frontend/app/element/info-card/editable-title.test.tsx && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`

## 记录

_（待补）_
