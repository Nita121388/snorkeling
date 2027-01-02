---
id: N-1102f-markdown-placeholder-i18n
title: "markdown.tsx 块编辑器空态 placeholder 16 处硬编码英文（Heading 1-6/List item/To-do/Quote/Note/Warning/Tip/Code/Table/Type / for commands）——i18n 盲区系统性清理续"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-03 第 146 轮 relay：i18n 盲区系统性清理续（markdown.tsx 最大件 16 处，红证实测 16≠0）"
task: 01-02-1102f-markdown-placeholder-i18n
order: 100
touch: [frontend/app/element/markdown.tsx, frontend/i18n/locales/en/element.json, frontend/i18n/locales/zh/element.json, frontend/app/element/markdown-placeholder-i18n.test.ts]
rollback: "还原 16 处 placeholder 与两 locale 新增键、删契约测试，零行为变化"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T09:05:50Z"
---

# markdown.tsx 块编辑器空态 placeholder 16 处硬编码英文（Heading 1-6/List item/To-do/Quote/Note/Warning/Tip/Code/Table/Type / for commands）——i18n 盲区系统性清理续

## 背景

_（待补）_

## 来源

- self：2027-01-03 第 146 轮 relay：i18n 盲区系统性清理续（markdown.tsx 最大件 16 处，红证实测 16≠0）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "placeholder:\\s*\"[A-Z]|placeholder: \"Type /" frontend/app/element/markdown.tsx` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/element/markdown-placeholder-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
