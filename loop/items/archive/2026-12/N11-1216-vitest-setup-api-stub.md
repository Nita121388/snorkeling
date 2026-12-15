---
id: N11-1216-vitest-setup-api-stub
title: "vitest 全局 setup 装最小 window.api 桩：消除 DOM 测试 initGlobalAtoms 90+ 行 stderr 噪音"
type: fix-small
priority: P2
severity: S3
status: open
origin: self
source: "2026-12-15T20:44:26Z"
task: 12-16-vitest-setup-api-stub
order: 100
touch: [test/vitest-setup.ts, test/vitest-setup-api-stub.test.ts, .trellis/tasks/12-16-vitest-setup-api-stub/**, loop/red/N11-1216-vitest-setup-api-stub.txt]
rollback: "git revert 单次提交即回旧 setup（无 schema/持久化副作用）"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-15T20:44:26Z"
---

# vitest 全局 setup 装最小 window.api 桩：消除 DOM 测试 initGlobalAtoms 90+ 行 stderr 噪音

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run test/vitest-setup-api-stub.test.ts` → `6 passed（改前 6 红，红证 loop/red/N11-1216-vitest-setup-api-stub.txt）`
- [ ] `npx vitest run frontend/app/commontext` → `16 files / 228 passed，且输出 grep -c "failed to initialize" = 0（改前 93）`
- [ ] `npx vitest run frontend/app/commontext/commontext-compose-perf.test.tsx frontend/app/modals/scheduledtask-modal.test.tsx frontend/app/view/preview/preview-model.test.ts frontend/app/block/block-jump-signal.test.ts` → `4 files / 34 passed`
- [ ] `npx eslint test/vitest-setup.ts test/vitest-setup-api-stub.test.ts && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
