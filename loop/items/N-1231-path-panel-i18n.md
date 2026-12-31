---
id: N-1231-path-panel-i18n
title: "path-panel-model 纯函数工厂 7 串硬编码英文（分区标题 Search/Pinned/Frequent/Recent + 空态 No matching paths 等）——preview 新建文件面板在 zh UI 全英文，纯 .ts 零 i18n（i18n 盲区候选 4）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2026-12-31 第 104 轮 relay：i18n 盲区 scout 候选 4（path-panel-model.ts:125/128/140/146/149/153/156；消费方 preview-new-files.tsx:77/202/207 直接渲染 section.title/emptyHint）"
task: 12-31-path-panel-i18n
order: 100
touch: [frontend/app/view/preview/path-panel-model.ts, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json, frontend/app/view/preview/path-panel-i18n.test.ts]
rollback: "还原 i18n.t 调用与两 locale 键、删契约测试，零行为变化"
budget: {minutes: 25, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T00:33:13Z"
---

# path-panel-model 纯函数工厂 7 串硬编码英文（分区标题 Search/Pinned/Frequent/Recent + 空态 No matching paths 等）——preview 新建文件面板在 zh UI 全英文，纯 .ts 零 i18n（i18n 盲区候选 4）

## 背景

buildPathPanelSections() 返回结构被 preview-new-files.tsx:202/207 直接渲染 {section.title}/{section.emptyHint}。纯 .ts 工厂 0 处 i18n。修法：preview:pathPanel.* 7 键（search/pinned/frequent/recent/emptySearch/emptyFrequent/emptyRecent；en 逐字一致、zh 自然中文），调用期求值（i18n.t 单例，Pattern F，不做模块顶层常量）。

## 来源

- self：2026-12-31 第 104 轮 relay：i18n 盲区 scout 候选 4（path-panel-model.ts:125/128/140/146/149/153/156；消费方 preview-new-files.tsx:77/202/207 直接渲染 section.title/emptyHint）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "title: \"(Search|Pinned|Frequent|Recent)\"|No matching paths|will show up here" frontend/app/view/preview/path-panel-model.ts` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/preview/path-panel-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1231-path-panel-i18n.txt`——path-panel-model.ts grep i18n **0**（纯 .ts 工厂零 i18n）；6+ 处硬编码英文（4 分区标题 Search/Pinned/Frequent/Recent + 3 空态）；消费方 preview-new-files.tsx:202/207 直接渲染 → zh UI 面板全英文；不在 allowlist（i18n 盲区 scout 候选 4）。
- 修法：7 处改 `i18n.t("preview:pathPanel.*")`（调用期求值，@/i18n/config 单例，同目录 image-pager-model.ts 先例）；en/zh preview.json 各 +pathPanel 段 7 键（en 逐字一致、zh 自然中文）。
- 契约测试（`path-panel-i18n.test.ts`，2 用例：源码契约 + locale 契约）。
- **白名单补记**：既有 `path-panel-model.test.ts` 断言英文文案，同步加 `beforeAll(initI18n("en"))` 钉 en 基线（同 image-pager-model.test 先例）——必要同步、主链路验收（touch 清单遗漏该文件，如实登记）。
- prove 4/4 绿：grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62；preview 面 47 文件 576 passed（基线 46/574+2）0 failed；detect-changes 12 symbols low。
- 边界：G7 ⏭ skipped（面板分区/空态文案）。

