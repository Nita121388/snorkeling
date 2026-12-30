---
id: N-1230-selection-copy-shuffle-fix
title: "selection-copy-overlay 测试乱序依赖收口：dup 用例 findDuplicateCommonText mockReturnValue 残留（vi.clearAllMocks 只清调用不清实现），乱序时反馈用例走了 Already exists 分支"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-30 第 87 轮 relay：第 86 轮全量 --sequence.shuffle --sequence.seed=3 复扫发现的第 6 个顺序依赖（白名单外按纪律停手转本轮）"
task: 12-30-selection-copy-shuffle-fix
order: 100
touch: [frontend/app/element/selection-copy-overlay.test.ts]
rollback: "还原 beforeEach 的 mock 默认值钉回两行，零产品改动"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T12:28:45Z"
---

# selection-copy-overlay 测试乱序依赖收口：dup 用例 findDuplicateCommonText mockReturnValue 残留（vi.clearAllMocks 只清调用不清实现），乱序时反馈用例走了 Already exists 分支

## 背景

dup 用例 findDuplicateCommonText.mockReturnValue(dupItem) 在 vi.clearAllMocks() 下不清除（clearAllMocks 只清调用历史不清实现），乱序时 feedback 用例（期望 Saved/success/item-1）走到 Already exists 分支。修法：beforeEach 把两个模块 mock 钉回工厂默认（findDuplicateCommonText → null、addSelectionToCommonText → mockReset）。

## 来源

- self：2026-12-30 第 87 轮 relay：第 86 轮全量 --sequence.shuffle --sequence.seed=3 复扫发现的第 6 个顺序依赖（白名单外按纪律停手转本轮）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/element/selection-copy-overlay.test.ts --sequence.shuffle --sequence.seed=1 2>&1 | grep -c "6 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/element/selection-copy-overlay.test.ts --sequence.shuffle --sequence.seed=3 2>&1 | grep -c "6 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/element/selection-copy-overlay.test.ts --sequence.shuffle --sequence.seed=5 2>&1 | grep -c "6 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/element/selection-copy-overlay.test.ts 2>&1 | grep -c "6 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1230-selection-copy-shuffle-fix.txt`——单文件 `--sequence.shuffle --sequence.seed=1` 未修实现 1 failed（seed=3/5 同红；seed=2/4/6/7 侥幸绿）：feedback 用例期望 `('Saved','success',true,'item-1')`，收到走 Already exists 分支的结果。
- 根因：`vi.clearAllMocks()` 只清调用历史、不清实现；dup 用例的 `findDuplicateCommonText.mockReturnValue(dupItem)` 残留，乱序时 feedback 用例（应先查重→null）被污染。
- 修法（`frontend/app/element/selection-copy-overlay.test.ts`，+3 行）：beforeEach 里 `findDuplicateCommonText.mockReturnValue(null)` + `addSelectionToCommonText.mockReset()` 钉回工厂默认。产品零改动。
- prove 5/5 绿：单文件 seed=1/3/5 乱序 6 passed + 正常序 6 passed + tsc 62=62；另全量 `--sequence.shuffle --sequence.seed=3` = **488 文件 5193 passed | 2 skipped | 0 failed**（乱序全绿达成）。
- 边界：G7 ⏭ skipped（纯测试隔离，无产品行为变化）。

