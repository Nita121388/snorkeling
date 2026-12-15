---
id: N8c-1216-block-header-tooltip-i18n
title: "Block 头部图标按钮 tooltip i18n 化（9 处硬编码英文，zh 界面弹英文 tooltip）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16 接力第 8 轮自主选点：blockframe-header.tsx 图标按钮 tooltip 9 处硬编码英文（More/Close/Split Horizontally/Vertically/Show in Tab/Add to Layout/Restore as Block/Merge into Previous Block/Close Preview/More (N hidden)），同文件上下文菜单与相邻 tooltip 均已走 block:headerMenu.*——zh 界面每个 Block 头部悬浮都弹英文，属承诺与实现不一致"
task: 12-16-block-header-tooltip-i18n
order: 100
touch: [frontend/app/block/blockframe-header.tsx, frontend/i18n/locales/en/block.json, frontend/i18n/locales/zh/block.json, frontend/i18n/block-header-tooltip-i18n.test.ts]
rollback: "单 commit revert；en 词条逐字等于原字面量（en 观感零变化），revert 后契约测试回红"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-15T19:31:13Z"
---

# Block 头部图标按钮 tooltip i18n 化（9 处硬编码英文，zh 界面弹英文 tooltip）

## 背景

_（待补）_

## 来源

- self：2026-12-16 接力第 8 轮自主选点：blockframe-header.tsx 图标按钮 tooltip 9 处硬编码英文（More/Close/Split Horizontally/Vertically/Show in Tab/Add to Layout/Restore as Block/Merge into Previous Block/Close Preview/More (N hidden)），同文件上下文菜单与相邻 tooltip 均已走 block:headerMenu.*——zh 界面每个 Block 头部悬浮都弹英文，属承诺与实现不一致

## 验收判据

- [ ] `npx vitest run frontend/i18n/block-header-tooltip-i18n.test.ts --reporter=dot` → `5 passed`
- [ ] `npx vitest run frontend/app/block frontend/i18n --reporter=dot` → `203 passed`
- [ ] `node scripts/i18n/check-parity.mjs 2>&1 | tail -1` → `键 parity diff: 0`
- [ ] `node scripts/i18n/scan-hardcoded.mjs; echo exit=$?` → `exit=0`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62`

## 记录

_（待补）_
