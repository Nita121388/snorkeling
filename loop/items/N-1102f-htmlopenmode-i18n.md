---
id: N-1102f-htmlopenmode-i18n
title: "preview-text-modes HtmlOpenModeEntries label 英文直出 4 消费点（含 105 轮 dirutils 漏网的 HTML: 硬编码模板）——zh UI html 打开方式菜单半英文"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-03 第 148 轮 relay：i18n 盲区清理续（HtmlOpenModeEntries 3 label + 4 消费点含 105 轮漏网 HTML: 模板；红证实测 3≠0 与 1≠0）"
task: 01-02-1102f-htmlopenmode-i18n
order: 100
touch: [frontend/app/view/preview/preview-text-modes.ts, frontend/app/view/preview/preview-model.tsx, frontend/app/view/preview/preview-directory-utils.tsx, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json, frontend/app/view/preview/preview-text-modes-i18n.test.ts]
rollback: "还原 4 消费点与 entry 字段、删两 locale 新增键与契约测试，零行为变化"
budget: {minutes: 35, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T10:00:42Z"
---

# preview-text-modes HtmlOpenModeEntries label 英文直出 4 消费点（含 105 轮 dirutils 漏网的 HTML: 硬编码模板）——zh UI html 打开方式菜单半英文

## 背景

_（待补）_

## 来源

- self：2027-01-03 第 148 轮 relay：i18n 盲区清理续（HtmlOpenModeEntries 3 label + 4 消费点含 105 轮漏网 HTML: 模板；红证实测 3≠0 与 1≠0）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "\"(Source|Internal Preview|System Default App)\"" frontend/app/view/preview/preview-text-modes.ts` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -c "HTML: " frontend/app/view/preview/preview-directory-utils.tsx` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/preview/preview-text-modes-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`

## 记录

_（待补）_
