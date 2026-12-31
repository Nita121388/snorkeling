---
id: N-1231-tsunami-menu-i18n
title: "tsunami 右键菜单 4 项硬编码英文（Stop WaveApp / Restart WaveApp / Restart WaveApp and Force Rebuild / Remix WaveApp in Builder）——对象字面量 ContextMenuItem label 逃过闸门，同文件其余文案已迁 i18n（i18n 盲区候选 2）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2026-12-31 第 103 轮 relay：i18n 盲区 scout 候选 2（tsunami.tsx:204/208/212/223 ContextMenuItem label；tsunami 命名空间已存在且已注册）"
task: 12-31-tsunami-menu-i18n
order: 100
touch: [frontend/app/view/tsunami/tsunami.tsx, frontend/i18n/locales/en/tsunami.json, frontend/i18n/locales/zh/tsunami.json, frontend/app/view/tsunami/tsunami-menu-i18n.test.ts]
rollback: "还原菜单 label 的 i18n.t 调用与两 locale 键、删契约测试，零行为变化"
budget: {minutes: 25, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T00:24:56Z"
---

# tsunami 右键菜单 4 项硬编码英文（Stop WaveApp / Restart WaveApp / Restart WaveApp and Force Rebuild / Remix WaveApp in Builder）——对象字面量 ContextMenuItem label 逃过闸门，同文件其余文案已迁 i18n（i18n 盲区候选 2）

## 背景

tsunami 右键菜单 4 项 label 硬编码英文（品牌名 WaveApp 可保留，动词短语应 i18n：停止/重启/强制重建并重启/在构建器中 Remix）。同文件其余文案已用 i18n.t（tsunami:title/start/error.*）。修法：tsunami json 加 menu.stop/menu.restart/menu.restartRebuild/menu.remix 4 键（en 逐字一致、zh 自然中文）+ label 改 i18n.t + 契约测试 2 用例。

## 来源

- self：2026-12-31 第 103 轮 relay：i18n 盲区 scout 候选 2（tsunami.tsx:204/208/212/223 ContextMenuItem label；tsunami 命名空间已存在且已注册）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "Stop WaveApp|Restart WaveApp|Remix WaveApp" frontend/app/view/tsunami/tsunami.tsx` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/tsunami/tsunami-menu-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1231-tsunami-menu-i18n.txt`——tsunami.tsx 204/208/212/223 行 4 个 ContextMenuItem label 硬编码英文（Stop/Restart/Restart and Force Rebuild/Remix WaveApp in Builder）；同文件其余文案已 i18n.t 迁移；对象字面量逃过 scan-hardcoded；i18n 盲区 scout 候选 2。
- 修法：4 个 label 改 `i18n.t("tsunami:menu.stop"/"restart"/"restartRebuild"/"remix")`（调用期求值）；en/zh tsunami.json 各 +menu 段 4 键（en 逐字一致；zh 自然中文 WaveApp 品牌保留）。
- 契约测试（`tsunami-menu-i18n.test.ts`，2 用例）：① 源码不含带引号硬编码英文且含 4 处 tsunami:menu.* 调用；② locale 契约（menu 键齐、en 逐字、zh 含中文异于 en）。tsunami 目录此前无测试文件（首测入口）。
- prove 4/4 绿：grep 0 / 2 passed / i18n 扫描 allowlist 外 0 + parity diff 0 / tsc 62=62；detect-changes 2 symbols low。
- 边界：G7 ⏭ skipped（菜单文案）。

