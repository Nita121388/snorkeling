---
id: N-1231-refresh-status-icon-i18n
title: "refresh-status-icon 整模块无 i18n：aisessions 头部刷新状态图标 tooltip/ariaLabel/相对时间全英文（Up to date/Syncing sessions…/just now/…s ago 等 ~20 处，STATUS_CONFIG 常量表+局部变量赋值逃过闸门）——i18n 盲区扫描候选 1"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2026-12-31 第 102 轮 relay：i18n 盲区 scout（scan-hardcoded 只扫 JSX text/attr，对象字面量不扫；refresh-status-icon.tsx grep i18n=0，唯一消费方 aisessions.tsx:355-372 未传 tooltip override 走默认英文分支）"
task: 12-31-refresh-status-icon-i18n
order: 100
touch: [frontend/app/element/refresh-status-icon.tsx, frontend/i18n/locales/en/element.json, frontend/i18n/locales/zh/element.json, frontend/app/element/refresh-status-icon.test.ts]
rollback: "还原组件 i18n.t 调用与两 locale 新增键、删契约测试，零行为变化"
budget: {minutes: 35, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T00:10:45Z"
---

# refresh-status-icon 整模块无 i18n：aisessions 头部刷新状态图标 tooltip/ariaLabel/相对时间全英文（Up to date/Syncing sessions…/just now/…s ago 等 ~20 处，STATUS_CONFIG 常量表+局部变量赋值逃过闸门）——i18n 盲区扫描候选 1

## 背景

i18n 系统性盲区首个自包含修复：refresh-status-icon.tsx 整文件 0 处 i18n（STATUS_CONFIG 5 个 ariaLabel + tooltip 5 分支 + formatElapsed/formatCountdown 相对时间 8 串，全部英文）。zh UI 下 aisessions 面板出现英文 tooltip（Up to date/Syncing sessions…）。修法：element 命名空间新增 refreshStatus.* 键（en 逐字一致、zh 自然中文含 {{n}} 插值）+ 组件走 i18n.t（注意 render 期求值不冻结 locale，STATUS_CONFIG 若为模块常量需改为函数或在 render 期取文案）+ 契约测试 2 用例。

## 来源

- self：2026-12-31 第 102 轮 relay：i18n 盲区 scout（scan-hardcoded 只扫 JSX text/attr，对象字面量不扫；refresh-status-icon.tsx grep i18n=0，唯一消费方 aisessions.tsx:355-372 未传 tooltip override 走默认英文分支）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "Up to date|Syncing sessions|just now|s ago" frontend/app/element/refresh-status-icon.tsx` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/element/refresh-status-icon.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1231-refresh-status-icon-i18n.txt`——数字锚点：refresh-status-icon.tsx grep i18n **0**（整模块零 i18n）；"Up to date"/"Syncing sessions"/"just now" 等 3+ 处硬编码；唯一消费方 aisessions.tsx:355-372 未传 tooltip override 走默认英文分支；不在 allowlist（对象字面量/局部变量赋值不进 scan-hardcoded 任何分支）。
- 修法（`refresh-status-icon.tsx`）：整模块接入 i18n.t（element:refreshStatus.* 17 键）：formatElapsed 4 档 / formatCountdown 3 档 / STATUS_CONFIG 5 个 ariaLabel 改 `ariaLabelKey`（StatusAriaLabelKey 字面量联合类型——避免 i18n.t(string) 触发 TS2345，tsc 曾 +1 已修）/ tooltip 5 分支（{{time}}/{{last}} 插值）；i18n.t 调用期/render 期求值不冻结 locale。en 逐字一致、zh 自然中文。
- 契约测试（`refresh-status-icon.test.ts`，2 用例）：① 源码契约——9 个带引号英文文案不存在 + 存在 element:refreshStatus. 与 i18n.t(；② locale 契约——en/zh 键集逐键相等（≥10 键）、en 关键键逐字一致、zh 全键含中文。首版断言过宽命中 doc 注释 → 改锁带引号形态。
- prove 4/4 绿：grep 0 / 2 passed / i18n 扫描 allowlist 外 0 + parity diff 0 / tsc 62=62；aisessions 面 71 文件 1044 passed 无回归；eslint exit 0（1 既有 warning）。
- 来源：i18n 盲区 scout 候选 1（系统性盲区 ~290 处/45 文件，闸门提案已入 INBOX 待 nita 拍板）。
- 边界：G7 ⏭ skipped（tooltip 文案）。

