---
id: N-1207-block-shot-single-rect
title: "block shot：单块 Tab 截图回退整容器矩形的 bug 修复"
type: bug
priority: P3
severity: S3
solution: fixed
status: accepted
origin: self
source: "2026-12-07T06:25:53Z"
task: 12-07-block-shot-single-rect
order: 100
touch: [frontend/app/store/tabrpcclient.ts, frontend/app/store/tabrpcclient.test.ts, frontend/layout/lib/layoutModel.ts, frontend/layout/tests/, docs/project/verify-ledger.md]
rollback: null
budget: {minutes: 90, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:40Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T06:25:53Z"
---

# block shot：单块 Tab 截图回退整容器矩形的 bug 修复

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/store && echo STORE_OK` → `STORE_OK`
- [ ] `npx vitest run frontend/layout/tests && echo LAYOUT_OK` → `LAYOUT_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
