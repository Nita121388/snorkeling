---
id: N-1207-inlinetab-dropdown-shrink-v2
title: "修复 Tab 化 Block 更多/＋菜单溢出时行高被 Flex 压矮（补 flex-shrink: 0）"
type: bug
priority: P1
severity: S2
solution: fixed
status: accepted
origin: self
source: "nita 2026-12-07 截图反馈：Tab 化 Block 更多下拉框项数较多时每行被压成约 16px 矮条，指示不用真机验证（本机性能不足）"
task: 12-07-inlinetab-dropdown-shrink
order: 100
touch: [frontend/app/block/block.scss, frontend/app/block/inlinetab-menu-style.test.ts, scripts/verify/inline-tab-rowheight/verify.mjs, docs/project/verify-ledger.md, .trellis/spec/snorkeling-docs/frontend/quality-guidelines.md]
rollback: "git revert <commit>；纯 SCSS 声明与测试/台账/规范改动，回滚零依赖"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:33Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T06:50:15Z"
---

# 修复 Tab 化 Block 更多/＋菜单溢出时行高被 Flex 压矮（补 flex-shrink: 0）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-07 截图反馈：Tab 化 Block 更多下拉框项数较多时每行被压成约 16px 矮条，指示不用真机验证（本机性能不足）

## 验收判据

- [ ] `npx vitest run frontend/app/block/inlinetab-menu-style.test.ts frontend/app/block/inlinetab-dropdown.test.tsx frontend/app/block/inlinetab-addmenu.test.ts` → `21 passed`
- [ ] `node scripts/verify/inline-tab-rowheight/verify.mjs --dry` → `deps-resolve`

## 记录

_（待补）_
