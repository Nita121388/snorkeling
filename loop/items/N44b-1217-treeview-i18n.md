---
id: N44b-1217-treeview-i18n
title: "Files 目录树 treeview 分片硬编码英文迁 preview:tree：合成行（Loading/错误/截断）+ 悬浮卡片（Size/Modified/Not found/类型徽章）zh 不再弹英文（N44 判据踩坑重建：eslint 0 problems 时不打印行，判据改 exit code）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-17T03:21:47Z"
task: .trellis/tasks/12-17-treeview-i18n
order: 100
touch: [frontend/app/treeview/treeview.tsx, frontend/app/treeview/treeview-file-tooltip.tsx, frontend/app/treeview/treeview-file-tooltip.test.ts, frontend/app/treeview/treeview-i18n.test.ts, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T03:21:47Z"
---

# Files 目录树 treeview 分片硬编码英文迁 preview:tree：合成行（Loading/错误/截断）+ 悬浮卡片（Size/Modified/Not found/类型徽章）zh 不再弹英文（N44 判据踩坑重建：eslint 0 problems 时不打印行，判据改 exit code）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `./node_modules/.bin/vitest run frontend/app/treeview 2>&1 | grep -E "Tests +39 passed" | wc -l | tr -d " "` → `1`
- [ ] `./node_modules/.bin/vitest run frontend/app/view/preview 2>&1 | grep -E "Tests +558 passed" | wc -l | tr -d " "` → `1`
- [ ] `npx eslint frontend/app/treeview > /dev/null 2>&1; echo $?` → `0`
- [ ] `node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
