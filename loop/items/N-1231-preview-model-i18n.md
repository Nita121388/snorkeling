---
id: N-1231-preview-model-i18n
title: "preview-model.tsx 工具栏/菜单 ~30 串硬编码英文（iconbutton title：Preview Options/Refresh/Table of Contents/Edit/Show-Hide Hidden Files/Scroll Sync ternary 等 + 路径面板与文件菜单）——与 3714 完全同型的 ternary-in-object（857 行），i18n 盲区候选 3（量最大）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2026-12-31 第 107 轮 relay：i18n 盲区 scout 候选 3（preview-model.tsx:608/692/701/715/722/730-740/833/847/857/878/897/909/921/934/944/958/968/2661-2781；同文件 140 处已迁 i18n.t，preview.json 存在——B6 批次漏网）"
task: 12-31-preview-model-i18n
order: 100
touch: [frontend/app/view/preview/preview-model.tsx, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json, frontend/app/view/preview/preview-model-i18n.test.ts]
rollback: "还原各 i18n.t 调用与两 locale 新增键、删契约测试，零行为变化"
budget: {minutes: 50, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T01:20:24Z"
---

# preview-model.tsx 工具栏/菜单 ~30 串硬编码英文（iconbutton title：Preview Options/Refresh/Table of Contents/Edit/Show-Hide Hidden Files/Scroll Sync ternary 等 + 路径面板与文件菜单）——与 3714 完全同型的 ternary-in-object（857 行），i18n 盲区候选 3（量最大）

## 背景

preview-model.tsx 的 endIconButtons/startIconButtons/菜单构建对象字面量里 ~30 串硬编码英文（iconbutton title 渲染为 tooltip、menu label 渲染为菜单文本）。scout 标注 857 行 title: syncEnabled ? A : B 与已修 3714 完全同型。修法：preview:toolbar.* / preview:menu.* 键组（en 逐字、zh 自然中文含插值）+ i18n.t（既有 import）+ 契约测试 2 用例。若既有 preview-model 测试断言英文需钉 initI18n(en) 基线（同 105/106 先例）。

## 来源

- self：2026-12-31 第 107 轮 relay：i18n 盲区 scout 候选 3（preview-model.tsx:608/692/701/715/722/730-740/833/847/857/878/897/909/921/934/944/958/968/2661-2781；同文件 140 处已迁 i18n.t，preview.json 存在——B6 批次漏网）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "title: \"(Preview Options|Refresh|Table of Contents|Edit|Loading)\"|Scroll Sync" frontend/app/view/preview/preview-model.tsx` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/preview/preview-model-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1231-preview-model-i18n.txt`——同文件 140 处已 i18n.t 而工具栏/菜单对象字面量 ~32 串硬编码英文（847 Preview Options / 857 ternary Scroll Sync 同 3714 型 / 878 VCS / 894/958 Refresh / 909 hidden files ternary / 921 HTML Open Mode / 934 TOC / 944 Obsidian / 968 Edit / 692-704 Click to copy full path + Go to Path ×2 / 715 Loading ... / 722 Read Only / 608 New Files Window / 730-740 Preview Here 等 / 2661-2781 菜单 15 串 / 299-313 openTargetLabel 5 串）。
- 修法（`preview-model.tsx` +42/-38）：三组新键 preview:toolbar.*（19）/ preview:openTarget.*（5）/ preview:menu.*（15）= 39 键 + 39 处 i18n.t 调用（ternary 改条件式 i18n.t、模板串改 {{dir}}/{{label}}/{{px}} 插值）；en 逐字原文（en 观感零变化）、zh 自然中文含插值。
- 契约测试（`preview-model-i18n.test.ts`，2 用例）：源码契约（24 条硬编码字面量不回归 + ≥30 调用 + 源码引用键双语存在）+ locale 契约（en 原文逐字 + zh 含中文 + 键集相等 + 占位符）；htmlEntry（"HTML: {{label}}" 两语言同文）单独锁定。
- 必要同步：`preview-model.test.ts` 加 beforeAll(initI18n("en")) 钉 en 基线（既有英文 title 断言）。
- prove 4/4 绿：grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62；preview 面 49 文件 580 passed；全量 497 文件 5214 passed 0 failed；eslint exit 0。
- **过程事故**：两任 worker 各 30 分钟超时（任务对该模型过大）且第一任把 preview.json 缩进 4→2 空格整文件重排（682 行假 diff）→ 主链路 git checkout 回滚 + 改主链路直接完成（Python 加键 4 空格 indent + 脚本化精准替换 + 契约测试 + 全量复核）。
- 边界：G7 ⏭ skipped（工具栏/菜单文案）。

