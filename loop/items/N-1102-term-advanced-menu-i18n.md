---
id: N-1102-term-advanced-menu-i18n
title: "term-model.ts Advanced 子菜单 20 处硬编码英文（Allow Bracketed Paste Mode/On/Off ×4 组/Clear Output On Restart/Run On Startup/Debug Connection 三档/Session Durability 两分支/Advanced/Close Toolbar）——i18n 盲区 term-model 71 处分片 3"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 115 轮 relay：i18n 盲区 term-model 71 处分片 3（2031-2215 Advanced 菜单 20 处，红证实测 20≠0）"
task: 01-02-term-advanced-menu-i18n
order: 100
touch: [frontend/app/view/term/term-model.ts, frontend/i18n/locales/en/term.json, frontend/i18n/locales/zh/term.json, frontend/app/view/term/term-advanced-menu-i18n.test.ts]
rollback: "还原 20 处 i18n.t 调用与 en/zh term.json 新增键、删契约测试，零行为变化"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T01:01:43Z"
---

# term-model.ts Advanced 子菜单 20 处硬编码英文（Allow Bracketed Paste Mode/On/Off ×4 组/Clear Output On Restart/Run On Startup/Debug Connection 三档/Session Durability 两分支/Advanced/Close Toolbar）——i18n 盲区 term-model 71 处分片 3

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 115 轮 relay：i18n 盲区 term-model 71 处分片 3（2031-2215 Advanced 菜单 20 处，红证实测 20≠0）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && sed -n "2031,2215p" frontend/app/view/term/term-model.ts | grep -cE "(label|title|text|children)\s*:\s*[\"\x60][A-Z]"` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/term/term-advanced-menu-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
