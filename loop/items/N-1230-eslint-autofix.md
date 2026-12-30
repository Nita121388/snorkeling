---
id: N-1230-eslint-autofix
title: "eslint warnings 收敛：prefer-const 自动修复 109 条 + 4 处失效 disable 注释清理（269→160，0 errors 保持）"
type: chore
priority: P3
status: open
origin: self
source: "2026-12-30 第 79 轮 relay：12-28 夜报「eslint 269 warnings 水位稳定，~109 可 --fix 自动收敛，建议另排一轮」"
task: 12-30-eslint-autofix
order: 100
touch: [frontend/**, emain/**]
rollback: "git revert 单 commit（纯 prefer-const 与失效注释清理，零运行行为变更）"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T04:46:39Z"
---

# eslint warnings 收敛：prefer-const 自动修复 109 条 + 4 处失效 disable 注释清理（269→160，0 errors 保持）

## 背景

_（待补）_

## 来源

- self：2026-12-30 第 79 轮 relay：12-28 夜报「eslint 269 warnings 水位稳定，~109 可 --fix 自动收敛，建议另排一轮」

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx eslint frontend emain electron.vite.config.ts 2>&1 | grep -c "160 problems (0 errors, 160 warnings)"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx eslint frontend emain electron.vite.config.ts 2>&1 | grep -c "0 errors and 160 warnings potentially fixable"` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：改前基线 `npx eslint frontend emain electron.vite.config.ts` = **269 problems (0 errors, 269 warnings)，其中 109 fixable**（12-28 夜报口径复现实测）。
- 修法：`eslint --fix` 落 29 文件 109 条（`--fix-dry-run --format json` 逐文件预检），diff 逐类核对：**非 prefer-const（let→const / for-of const）变更行 = 0**；另 4 处未生效 `eslint-disable-next-line no-console` 注释被移除（reportUnusedDisableDirectives），--fix 留下的 4 行纯空格行手工删除（emain-i18n.ts / agent-runtime-metadata-store.test.ts ×2 / agent-card-title-source-mark.test.tsx）。
- prove 3/3 绿：eslint `160 problems (0 errors, 160 warnings)`（fixable 剩 0）/ tsc `62 = 基线 62`。主链路亲测全量 vitest：**488 文件 / 5191 passed | 2 skipped / 0 failed**（71.4s，与 12-28 夜班基线 488/5191 完全一致）；剩余 160 warnings 为 no-unused-vars 等非自动收敛类，水位另行治理。
- G7 真机：⏭ skipped（零运行行为变更——prefer-const 语义等价 + 注释清理）。

_（待补）_
