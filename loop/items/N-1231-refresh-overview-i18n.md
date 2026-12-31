---
id: N-1231-refresh-overview-i18n
title: "UI 普查 ★项：Overview 头部刷新按钮 title 硬编码英文 \"Refresh overview\"/\"Refreshing overview…\"（session-overview.tsx:3714 对象字面量逃过 scan-hardcoded 闸门，与 12-17 conntypeahead 同型；zh UI 显示英文 tooltip）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2026-12-31 第 101 轮 relay：UI 债务普查首轮（dev:cdp 实例 CDP 截图+DIM 采样发现；ui-polish/issue-ledger.md #1 ★直接修）"
task: 12-31-refresh-overview-i18n
order: 100
touch: [frontend/app/session-overview/session-overview.tsx, frontend/i18n/locales/en/session-overview.json, frontend/i18n/locales/zh/session-overview.json, frontend/app/session-overview/refresh-overview-i18n.test.ts]
rollback: "还原 title 的 i18n.t 调用与两 locale 键、删契约测试，零行为变化"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T23:55:45Z"
---

# UI 普查 ★项：Overview 头部刷新按钮 title 硬编码英文 "Refresh overview"/"Refreshing overview…"（session-overview.tsx:3714 对象字面量逃过 scan-hardcoded 闸门，与 12-17 conntypeahead 同型；zh UI 显示英文 tooltip）

## 背景

session-overview.tsx:3714 title: syncing ? "Refreshing overview…" : "Refresh overview"（iconbutton 对象字面量）。zh UI 下 tooltip 英文，且不在 scripts/i18n/allowlist.json（grep=0）。修法：i18n.t("session-overview:panel.refreshOverview") 等两键 en/zh 同步 + 契约测试（源码不含硬编码字面量 + 两 locale 键存在且 zh 为中文）。

## 来源

- self：2026-12-31 第 101 轮 relay：UI 债务普查首轮（dev:cdp 实例 CDP 截图+DIM 采样发现；ui-polish/issue-ledger.md #1 ★直接修）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -c "Refresh overview" frontend/app/session-overview/session-overview.tsx` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/session-overview/refresh-overview-i18n.test.ts 2>&1 | grep -c "passed"` → `2`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1231-refresh-overview-i18n.txt`——数字锚点：源码 grep "Refresh overview" = **1**（改后 0）、allowlist grep = 0（非豁免）、CDP 实机 zh locale DOM 采样 title 英文；对象字面量逃过 scan-hardcoded（同 12-17 conntypeahead 前科）。
- 修法：`session-overview.tsx` title 改 `i18n.t("session-overview:panel.refreshOverview"/"refreshingOverview")`；en 键与原文逐字一致（观感零变化），zh = 刷新总览/正在刷新总览…。
- 契约测试（`refresh-overview-i18n.test.ts`，2 用例）：① 源码不含硬编码字面量且含两个 i18n.t 调用；② locale 双语键存在、en 逐字一致、zh 非空非英文。
- prove 4/4 绿：grep 0 / 2 passed / i18n 扫描 0 + parity diff 0 / tsc 62=62；session-overview 整面 44 文件 448 passed 无回归。
- 来源：UI 债务普查首轮（dev:cdp 实例 CDP 截图 + DOM 采样）★直接修项（ui-polish/issue-ledger.md #1）。
- 边界：G7 ⏭ skipped（tooltip 文案）；普查其余 7 条 ☆ 待 nita 拍板（issue-ledger）。

