---
id: N-1101-clipboard-menu-i18n
title: "app.tsx 剪贴板上下文菜单 4 处硬编码英文（Cut/Copy/Paste role 菜单 + Open Clipboard URL 插值）——i18n 盲区同型（common:contextMenu 组已有 saveImage 先例）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-01 第 112 轮 relay：i18n 盲区 scout 同型续扫（app.tsx 剪贴板菜单 4 串，grep 实测 4≠0）"
task: 01-01-clipboard-menu-i18n
order: 100
touch: [frontend/app/app.tsx, frontend/i18n/locales/en/common.json, frontend/i18n/locales/zh/common.json, frontend/app/clipboard-menu-i18n.test.ts]
rollback: "还原 4 处 i18n.t 调用与 en/zh common.json 新增键、删契约测试，零行为变化"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T23:28:26Z"
---

# app.tsx 剪贴板上下文菜单 4 处硬编码英文（Cut/Copy/Paste role 菜单 + Open Clipboard URL 插值）——i18n 盲区同型（common:contextMenu 组已有 saveImage 先例）

## 背景

_（待补）_

## 来源

- self：2027-01-01 第 112 轮 relay：i18n 盲区 scout 同型续扫（app.tsx 剪贴板菜单 4 串，grep 实测 4≠0）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "label: \"(Cut|Copy|Paste)\"|Open Clipboard URL \(" frontend/app/app.tsx` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/clipboard-menu-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
