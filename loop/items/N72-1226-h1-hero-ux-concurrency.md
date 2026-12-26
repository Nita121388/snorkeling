---
id: N72-1226-h1-hero-ux-concurrency
title: "Pack H1: agentrun 并发上限不计 idle + LRU 回收 (L64) + Hero 升格 TUI 禁静默回退 (L59) + 发送框增高贴图 (L61) + 钉住改图标 (L63)"
type: bug
priority: P0
severity: S2
status: open
origin: self
source: "2026-12-25T18:00:39Z"
task: 12-26-h1-hero-ux-concurrency
order: 100
touch: [pkg/agentrun/**, frontend/app/workspace/hero-hover-companion.tsx, frontend/app/workspace/hero-hover-companion.dom.test.tsx, frontend/app/view/hero/hero-bot-chat.tsx, frontend/app/view/hero/hero-bot-chat.dom.test.tsx, frontend/app/view/hero/hero.tsx, frontend/app/view/hero/hero-view.dom.test.tsx, frontend/i18n/locales/en/workspace.json, frontend/i18n/locales/zh/workspace.json, frontend/i18n/locales/en/hero.json, frontend/i18n/locales/zh/hero.json]
rollback: null
budget: {minutes: 50}
releaseCandidate: false
createdAt: "2026-12-25T18:00:39Z"
---

# Pack H1: agentrun 并发上限不计 idle + LRU 回收 (L64) + Hero 升格 TUI 禁静默回退 (L59) + 发送框增高贴图 (L61) + 钉住改图标 (L63)

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentrun/..."` → `ok`
- [ ] `npx vitest run frontend/app/workspace/hero-hover-companion.dom.test.tsx frontend/app/view/hero/` → `pass`
- [ ] `npm run i18n:check` → `allowlist 外 0 条`

## 记录

_（待补）_
