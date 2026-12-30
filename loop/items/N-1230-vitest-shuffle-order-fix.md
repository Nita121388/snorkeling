---
id: N-1230-vitest-shuffle-order-fix
title: "vitest --sequence.shuffle 顺序依赖收口：5 个测试文件在随机顺序下红（i18n 语言泄漏×2 / mock 覆盖不还原 / 共享 oref id 段缓存污染 / doMock 泄漏）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-30 第 86 轮 relay：npx vitest run --sequence.shuffle 压力采数发现（seed 固定可复现：3/1/2）"
task: 12-30-vitest-shuffle-order-fix
order: 100
touch: [frontend/app/modals/conntypeahead-i18n.test.tsx, frontend/app/view/preview/preview-load-error-i18n.test.ts, frontend/app/store/wos-prime.test.ts, emain/emain-datadir-migration.test.ts, frontend/util/previewutil.test.ts]
rollback: "5 个测试文件的隔离修补逐处还原，产品零改动"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T11:55:43Z"
---

# vitest --sequence.shuffle 顺序依赖收口：5 个测试文件在随机顺序下红（i18n 语言泄漏×2 / mock 覆盖不还原 / 共享 oref id 段缓存污染 / doMock 泄漏）

## 背景

乱序跑暴露 5 个测试内部顺序依赖：① conntypeahead-i18n en 用例 changeLanguage(en) 后不还原 zh；② preview-load-error-i18n zh 用例切 zh 不还原、en 用例只靠 beforeAll(en)；③ wos-prime 首用例 oref(0..189) 与其他用例的 oref(0/1) 共享区段，乱序时被 WOV 缓存污染成 189；④ emain-datadir-migration configured 用例 getWaveDataDir.mockImplementation 覆盖后不还原（默认 /fake/data/home 被改）；⑤ previewutil 首用例 doMock(platformutil) 泄漏。修法均为测试隔离修补，产品零改动。

## 来源

- self：2026-12-30 第 86 轮 relay：npx vitest run --sequence.shuffle 压力采数发现（seed 固定可复现：3/1/2）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/modals/conntypeahead-i18n.test.tsx frontend/app/view/preview/preview-load-error-i18n.test.ts frontend/app/store/wos-prime.test.ts frontend/util/previewutil.test.ts emain/emain-datadir-migration.test.ts --sequence.shuffle --sequence.seed=3 2>&1 | grep -c "45 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/modals/conntypeahead-i18n.test.tsx frontend/app/view/preview/preview-load-error-i18n.test.ts frontend/app/store/wos-prime.test.ts frontend/util/previewutil.test.ts emain/emain-datadir-migration.test.ts --sequence.shuffle --sequence.seed=1 2>&1 | grep -c "45 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/modals/conntypeahead-i18n.test.tsx frontend/app/view/preview/preview-load-error-i18n.test.ts frontend/app/store/wos-prime.test.ts frontend/util/previewutil.test.ts emain/emain-datadir-migration.test.ts --sequence.shuffle --sequence.seed=2 2>&1 | grep -c "45 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/modals/conntypeahead-i18n.test.tsx frontend/app/view/preview/preview-load-error-i18n.test.ts frontend/app/store/wos-prime.test.ts frontend/util/previewutil.test.ts emain/emain-datadir-migration.test.ts 2>&1 | grep -c "45 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1230-vitest-shuffle-order-fix.txt`——`npx vitest run <5 文件> --sequence.shuffle --sequence.seed=3` 未修实现 4 文件 13 用例红（seed=1：6 红；seed=2：8 红；全量乱序 5 文件 11-13 红）。
- 根因分型与修法（全部测试隔离修补，产品零改动）：
  1. `conntypeahead-i18n.test.tsx`：zh describe 加 `beforeEach(initI18n("zh"))`（en 用例切 en 不再污染 zh 断言）。
  2. `preview-load-error-i18n.test.ts`：describe 加 `beforeEach(changeLanguage("en"))`（zh 用例切 zh 不再污染 en 断言）。
  3. `wos-prime.test.ts`：首用例改用独占 id 段 `oref(5000+i)`（不再与 oref(0)/oref(1) 用例共享区段，WOV 缓存不再吃掉 1 个）。
  4. `emain-datadir-migration.test.ts`：afterEach 还原 `getWaveDataDir` 默认实现 `/fake/data/home`（configured 用例覆盖不再泄漏）。
  5. `previewutil.test.ts`：reveals 用例自持 platformutil doMock（isWindows=true，锁 Windows 语义；原先靠首用例泄漏才在 Mac 上过——乱序即现形）。
- prove 5/5 绿：5 文件 seed=3/1/2 乱序各 45 passed + 正常序 45 passed + tsc 62=62。
- 边界：全量 `--sequence.shuffle --sequence.seed=3` 复扫发现第 6 个顺序依赖（`frontend/app/element/selection-copy-overlay.test.ts`，dup 用例 findDuplicateCommonText mockReturnValue 残留、vi.clearAllMocks 不清实现）——白名单外，转第 87 轮；其余 487 文件 seed=3 全绿。G7 ⏭ skipped（纯测试隔离，无产品行为变化）。

