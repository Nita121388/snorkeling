---
id: N4-1216-preview-load-error-card
title: "Preview 专视图错误页升级为可复制错误卡片（CenteredDiv 纯文本 → select-text + 复制/重试）"
type: bug
priority: P2
severity: S3
status: open
origin: self
source: "2026-12-16 确定性工作接力第 4 棒选题（接第 3 棒线索 1：CenteredDiv 直出纯文本、长错误不可复制，只换文案来源不动渲染层）。preview.tsx SpecializedView 的 errorStr 分支从裸 CenteredDiv 升级为与 FileNotFoundPreview 同构的错误卡片：正文 select-text + whitespace-pre-wrap + break-words + 限高滚动，复制按钮写完整原文，重试按钮调 model.refresh()，i18n en/zh 补 title/copyError/retry 三键。红证 loop/red/N4-1216-preview-load-error-card.txt（模块缺失红，TDD 先行）"
task: 12-16-preview-load-error-card
order: 100
touch: [frontend/app/view/preview/preview-load-error-view.tsx, frontend/app/view/preview/preview-load-error-view.dom.test.tsx, frontend/app/view/preview/preview.tsx, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json, .trellis/tasks/12-16-preview-load-error-card/**, loop/red/N4-1216-preview-load-error-card.txt]
rollback: "单 commit revert 即回 CenteredDiv 纯文本；errorStr 判定与分流零改动"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-15T17:33:45Z"
---

# Preview 专视图错误页升级为可复制错误卡片（CenteredDiv 纯文本 → select-text + 复制/重试）

## 背景

_（待补）_

## 来源

- self：2026-12-16 确定性工作接力第 4 棒选题（接第 3 棒线索 1：CenteredDiv 直出纯文本、长错误不可复制，只换文案来源不动渲染层）。preview.tsx SpecializedView 的 errorStr 分支从裸 CenteredDiv 升级为与 FileNotFoundPreview 同构的错误卡片：正文 select-text + whitespace-pre-wrap + break-words + 限高滚动，复制按钮写完整原文，重试按钮调 model.refresh()，i18n en/zh 补 title/copyError/retry 三键。红证 loop/red/N4-1216-preview-load-error-card.txt（模块缺失红，TDD 先行）

## 验收判据

- [ ] `npx vitest run frontend/app/view/preview/preview-load-error-view.dom.test.tsx` → `5 passed (5)`
- [ ] `npx vitest run frontend/app/view/preview frontend/i18n` → `557 passed (557)`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 记录

_（待补）_
