---
id: N-1215-preview-image-notfound-and-read-perf
title: "修复不存在图片预览静默黑屏、消除图片/流媒体冗余 FileReadCommand、补齐图片视口自适应"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-15 实测 waveapp.log 复现：旧 .jpg 被替换为 .png 后 Preview 静默进空 Monaco 编辑器黑屏；PreviewModel 构造函数无条件订阅 fullFile 导致每次打开图片/流媒体触发多余整文件 RPC Read；StreamingImagePreview 裸 img 无容器适配"
task: 12-15-preview-image-notfound-and-read-perf
order: 100
touch: [frontend/app/view/preview/preview-notfound.ts, frontend/app/view/preview/preview-notfound-view.tsx, frontend/app/view/preview/preview-model.tsx, frontend/app/view/preview/preview.tsx, frontend/app/view/preview/preview-streaming.tsx, frontend/app/view/preview/preview-image-notfound-perf.test.ts, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json, design/plans/preview-image-notfound-and-read-perf-2026-12-15.md]
rollback: "单 commit revert；文本及无后缀路径的 notfound 仍保持 codeedit 不变；文本冲突检测改为首次 fileContent 读盘时懒捕获 diskBaseContent"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-15T07:45:58Z"
---

# 修复不存在图片预览静默黑屏、消除图片/流媒体冗余 FileReadCommand、补齐图片视口自适应

## 背景

_（待补）_

## 来源

- self：2026-12-15 实测 waveapp.log 复现：旧 .jpg 被替换为 .png 后 Preview 静默进空 Monaco 编辑器黑屏；PreviewModel 构造函数无条件订阅 fullFile 导致每次打开图片/流媒体触发多余整文件 RPC Read；StreamingImagePreview 裸 img 无容器适配

## 验收判据

- [ ] `npx vitest run frontend/app/view/preview/preview-image-notfound-perf.test.ts` → `passed`
- [ ] `npx vitest run frontend/app/view/preview/preview-model.test.ts frontend/app/view/preview/preview-model-path-usage.test.ts frontend/app/view/preview/preview-remote-reconnect.test.ts` → `passed`
- [ ] `npx vitest run frontend/i18n/` → `passed`
- [ ] `node scripts/check-tsc-baseline.mjs` → `基线`

## 记录

_（待补）_
