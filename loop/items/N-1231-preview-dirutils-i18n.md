---
id: N-1231-preview-dirutils-i18n
title: "preview-directory-utils.tsx 整文件 0 处 i18n：删除确认对话框（Are you sure…/Delete/Delete Recursively）+ 目录排序菜单 + VCS/文件操作菜单 ~30 串硬编码英文（zh UI 右键菜单/确认框全英文，i18n 盲区候选 5）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2026-12-31 第 105 轮 relay：i18n 盲区 scout 候选 5（preview-directory-utils.tsx:180-256 删除确认、:302-340 目录排序/隐藏文件、:589-806 VCS/文件操作菜单；grep i18n=0，同目录 preview-model 已迁 140 处）"
task: 12-31-preview-dirutils-i18n
order: 100
touch: [frontend/app/view/preview/preview-directory-utils.tsx, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json, frontend/app/view/preview/preview-dirutils-i18n.test.ts]
rollback: "还原各 i18n.t 调用与两 locale 新增键、删契约测试，零行为变化"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T00:44:22Z"
---

# preview-directory-utils.tsx 整文件 0 处 i18n：删除确认对话框（Are you sure…/Delete/Delete Recursively）+ 目录排序菜单 + VCS/文件操作菜单 ~30 串硬编码英文（zh UI 右键菜单/确认框全英文，i18n 盲区候选 5）

## 背景

preview-directory-utils.tsx 整文件无 i18n（0 处），用户可见串 ~30：data-confirm 删除对话框文案与按钮（含 {{path}}/{{fileName}}/{{count}} 插值与换行）、Failed to delete 报错、Directory Sort Order/Name/Last Modified/Show Hidden Files/On/Off、Version Control/Detecting/Open All Repos/View History/View Diff/Open VCS Block/New File/New Folder/Rename/Move to.../Move Here 提示/Set as Tab Default/Default Settings。消费方 preview-explorer/preview-directory/preview-model 直接渲染（ErrorMsg 横幅+右键菜单）。修法：preview 命名空间加 delete/dirMenu/fileMenu/vcsMenu 键组（en 逐字一致含标点换行、zh 自然中文含插值）+ i18n.t 调用期求值 + 契约测试 2 用例。

## 来源

- self：2026-12-31 第 105 轮 relay：i18n 盲区 scout 候选 5（preview-directory-utils.tsx:180-256 删除确认、:302-340 目录排序/隐藏文件、:589-806 VCS/文件操作菜单；grep i18n=0，同目录 preview-model 已迁 140 处）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -c "Are you sure you want" frontend/app/view/preview/preview-directory-utils.tsx` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/preview/preview-dirutils-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1231-preview-dirutils-i18n.txt`——grep i18n **0**（整文件零 i18n）；"Are you sure you want" ≥3 等 ~30+ 串用户可见英文；消费方直接渲染 ErrorMsg/菜单；不在 allowlist（i18n 盲区 scout 候选 5）。
- 修法（`preview-directory-utils.tsx`）：整文件 i18n 收口——**70 处 i18n.t 调用 / 62 个不同键**（新键 54：deleteDialog 13 / dirMenu 6 / fileMenu 18 / vcsMenu 17 + 复用既有键 8 防重复造键）；en/zh preview.json 各 +62 行（en 逐字含 \n/标点/插值；zh 自然中文，占位用 {{num}} 规避 i18next 复数后缀）。
- 契约测试（`preview-dirutils-i18n.test.ts`，2 用例）：源码契约（26 条硬编码回归锁 + 7 组前缀覆盖 + 源码引用键 en/zh 全存在防笔误）+ locale 契约（四组键集相等、en 逐字、zh 含中文、占位符集合一致）。
- 必要同步：`preview-directory-utils.test.ts` +5 行（resetModules 后重新 initI18n("en")，同路径先例）。
- prove 4/4 绿：grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62；preview 面 48 文件 578 passed；**detect-changes 33 symbols HIGH → 全量 vitest 495 文件 5210 passed 0 failed 背书**；eslint exit 0。
- 边界：G7 ⏭ skipped（菜单/确认框文案；原英文逐字保留 en 基线）。

