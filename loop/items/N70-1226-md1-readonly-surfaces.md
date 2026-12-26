---
id: N70-1226-md1-readonly-surfaces
title: "Pack MD-1: 抽出轻量 MarkdownReadonly 收口 Hero Charter / Hero Bot / CommonText Hub / CommonText 详情纯文本渲染"
type: bug
priority: P0
severity: S2
status: open
origin: self
source: "2026-12-25T16:39:12Z"
task: 12-26-md1-readonly-surfaces
order: 100
touch: [frontend/app/element/markdown-readonly.tsx, frontend/app/element/markdown-readonly.dom.test.tsx, frontend/app/view/hero/**, frontend/app/commontext/**, frontend/i18n/locales/en/commontext.json, frontend/i18n/locales/zh/commontext.json, frontend/i18n/locales/en/hero.json, frontend/i18n/locales/zh/hero.json]
rollback: null
budget: {minutes: 45}
releaseCandidate: false
createdAt: "2026-12-25T16:39:12Z"
---

# Pack MD-1: 抽出轻量 MarkdownReadonly 收口 Hero Charter / Hero Bot / CommonText Hub / CommonText 详情纯文本渲染

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/element/markdown-readonly.dom.test.tsx frontend/app/view/hero/ frontend/app/commontext/` → `pass`
- [ ] `npm run i18n:check` → `allowlist 外 0 条`

## 记录

_（待补）_
