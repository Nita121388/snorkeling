---
id: N-1101-term-menu-i18n
title: "term-model.ts 右键菜单/会话菜单 25 处硬编码英文（Copy/Copy Logical Line/Open in Preview/Show in Folder/Copy File Path/Send to Wave AI/Paste/Split Horizontally/Vertically/File Browser/Save Session As + 保存 scrollback 失败提示）——i18n 盲区 term-model 71 处分片 1"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-01 第 109 轮 relay：i18n 盲区 scout 同型续扫 term-model 71 处分片 1（1372-1810 菜单族 25 处）"
task: 01-01-term-menu-i18n
order: 100
touch: [frontend/app/view/term/term-model.ts, frontend/i18n/locales/en/term.json, frontend/i18n/locales/zh/term.json, frontend/app/view/term/term-model-menu-i18n.test.ts]
rollback: "还原 25 处 i18n.t 调用与 en/zh term.json 新增键、删契约测试，零行为变化"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T22:51:24Z"
---

# term-model.ts 右键菜单/会话菜单 25 处硬编码英文（Copy/Copy Logical Line/Open in Preview/Show in Folder/Copy File Path/Send to Wave AI/Paste/Split Horizontally/Vertically/File Browser/Save Session As + 保存 scrollback 失败提示）——i18n 盲区 term-model 71 处分片 1

## 背景

_（待补）_

## 来源

- self：2027-01-01 第 109 轮 relay：i18n 盲区 scout 同型续扫 term-model 71 处分片 1（1372-1810 菜单族 25 处）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && sed -n "1372,1810p" frontend/app/view/term/term-model.ts | grep -cE "(label|title|text|children)\s*:\s*[\"\x60][A-Z]"` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/term/term-model-menu-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
