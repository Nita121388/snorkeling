---
id: N3-1216-preview-error-i18n
title: "Preview 专视图错误文案 i18n 化（getSpecializedView 9 处硬编码英文 → preview:loadError.*）"
type: bug
priority: P2
severity: S3
status: open
origin: self
source: "2026-12-16 确定性工作接力第 3 棒选题（换面：连续两轮都在 Modal/Esc，本轮选 Preview 面）。PreviewModel.getSpecializedView/openLivePreviewBlock 共 9 处用户可见错误文案硬编码英文，zh 界面弹英文错误（红证 loop/red/N3-1216-preview-error-i18n.txt：zh 用例旧实现红）"
task: 12-16-preview-error-i18n
order: 100
touch: [frontend/app/view/preview/preview-model.tsx, frontend/app/view/preview/preview-remote-reconnect.test.ts, frontend/app/view/preview/preview-load-error-i18n.test.ts, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json, .trellis/tasks/12-16-preview-error-i18n/**, loop/red/N3-1216-preview-error-i18n.txt]
rollback: "单 commit revert 即回英文硬编码；纯文案来源替换，无逻辑改动"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-15T17:01:49Z"
---

# Preview 专视图错误文案 i18n 化（getSpecializedView 9 处硬编码英文 → preview:loadError.*）

## 背景

_（待补）_

## 来源

- self：2026-12-16 确定性工作接力第 3 棒选题（换面：连续两轮都在 Modal/Esc，本轮选 Preview 面）。PreviewModel.getSpecializedView/openLivePreviewBlock 共 9 处用户可见错误文案硬编码英文，zh 界面弹英文错误（红证 loop/red/N3-1216-preview-error-i18n.txt：zh 用例旧实现红）

## 验收判据

- [ ] `npx vitest run frontend/app/view/preview/preview-load-error-i18n.test.ts frontend/app/view/preview/preview-remote-reconnect.test.ts frontend/app/view/preview/preview-image-notfound-perf.test.ts` → `83 passed (83)`
- [ ] `npx vitest run frontend/app/view/preview frontend/i18n` → `552 passed (552)`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 记录

_（待补）_
