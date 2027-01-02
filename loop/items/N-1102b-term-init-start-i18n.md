---
id: N-1102b-term-init-start-i18n
title: "term-init-start.ts header 状态按钮 3 处硬编码英文（Checking Controller Status…/Click to Start Command|Shell/Redraw TUI）——i18n 盲区 term 族最后独立片，含既有测试必要同步"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 125 轮 relay：i18n 盲区 term 族最后独立片（红证实测 3≠0；term-header-status-button.test.ts 英文断言需必要同步，白名单含该测试文件）"
task: 01-02-1102b-term-init-start-i18n
order: 100
touch: [frontend/app/view/term/term-init-start.ts, frontend/i18n/locales/en/term.json, frontend/i18n/locales/zh/term.json, frontend/app/view/term/term-init-start-i18n.test.ts, frontend/app/view/term/term-header-status-button.test.ts]
rollback: "还原 3 处 i18n.t 与常量导出、还原测试断言即回到改前"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T03:56:05Z"
---

# term-init-start.ts header 状态按钮 3 处硬编码英文（Checking Controller Status…/Click to Start Command|Shell/Redraw TUI）——i18n 盲区 term 族最后独立片，含既有测试必要同步

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 125 轮 relay：i18n 盲区 term 族最后独立片（红证实测 3≠0；term-header-status-button.test.ts 英文断言需必要同步，白名单含该测试文件）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "\"(Checking Controller Status…|Click to Start |Redraw TUI)\"" frontend/app/view/term/term-init-start.ts` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/term/term-init-start-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
