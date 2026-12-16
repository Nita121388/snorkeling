---
id: N20-1216-session-note-ime-escape
title: "SessionNoteSection 备注 textarea Escape 补 IME 合成守卫（合成期取消候选不再退出备注编辑）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T05:31:24Z"
task: .trellis/tasks/12-16-session-note-ime-escape
order: 100
touch: [frontend/app/element/info-card/session-note-section.tsx, frontend/app/element/info-card/session-note-section-ime-escape.dom.test.tsx, .trellis/tasks/12-16-session-note-ime-escape/**, loop/red/N20-1216-session-note-ime-escape.txt]
rollback: "还原 session-note-section.tsx 的 onKeyDown 守卫即可，零持久化状态"
budget: {minutes: 45}
releaseCandidate: false
createdAt: "2026-12-16T05:31:24Z"
---

# SessionNoteSection 备注 textarea Escape 补 IME 合成守卫（合成期取消候选不再退出备注编辑）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/element/info-card/session-note-section-ime-escape.dom.test.tsx` → `6 passed`
- [ ] `npx vitest run frontend/app/element/info-card` → `71 passed`
- [ ] `npx vitest run frontend/app/block/session-detail-info-card.test.tsx frontend/app/view/term/agent-hover-card-squares.dom.test.tsx` → `20 passed`
- [ ] `npx eslint frontend/app/element/info-card/session-note-section.tsx frontend/app/element/info-card/session-note-section-ime-escape.dom.test.tsx && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`

## 记录

_（待补）_
