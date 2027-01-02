---
id: N-1102d-explorer-copy-i18n
title: "preview-explorer.tsx 右键/上下文菜单 3 处硬编码英文（Copy File Location ×2 / Copy Text Location）——i18n 盲区同型续扫（同文件已迁 17 处）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 133 轮 relay：i18n 盲区同型续扫 preview-explorer（红证实测 4≠0 行级 3 处）"
task: 01-02-1102d-explorer-copy-i18n
order: 100
touch: [frontend/app/view/preview/preview-explorer.tsx, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json, frontend/app/view/preview/preview-explorer-copy-i18n.test.ts]
rollback: "还原 3 处 i18n.t 与两 locale 新增键、删契约测试，零行为变化"
budget: {minutes: 25, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T06:42:54Z"
---

# preview-explorer.tsx 右键/上下文菜单 3 处硬编码英文（Copy File Location ×2 / Copy Text Location）——i18n 盲区同型续扫（同文件已迁 17 处）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 133 轮 relay：i18n 盲区同型续扫 preview-explorer（红证实测 4≠0 行级 3 处）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "\"(Copy File Location|Copy Text Location)\"" frontend/app/view/preview/preview-explorer.tsx` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/preview/preview-explorer-copy-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
