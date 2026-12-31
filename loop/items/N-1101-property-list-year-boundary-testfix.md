---
id: N-1101-property-list-year-boundary-testfix
title: "property-list.dom.test.tsx 跨年时间炸弹：title 断言硬编码 toContain(\"2026\")，2027-01-01 跨年后全量 vitest 红 1 例（expected Jan 1, 2027 03:21 to contain 2026）——改年份动态断言"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-01 第 108 轮 relay：第 107 轮收尾全量 vitest 复核发现（stash 本改动后同样红=预存缺陷）"
task: 01-01-property-list-year-boundary-testfix
order: 100
touch: [frontend/app/view/aisessions/property/property-list.dom.test.tsx]
rollback: "还原断言一行，零产品改动"
budget: {minutes: 15, retries: 1}
releaseCandidate: false
createdAt: "2026-12-31T19:29:01Z"
---

# property-list.dom.test.tsx 跨年时间炸弹：title 断言硬编码 toContain("2026")，2027-01-01 跨年后全量 vitest 红 1 例（expected Jan 1, 2027 03:21 to contain 2026）——改年份动态断言

## 背景

测试 179-184 行：const now = Date.now()（模块收集期）→ updatedAt = now - 3min → expect(title).toContain("2026")。跨年（本地 2027-01-01 03:28）后 updatedAt 落在 2027，断言必红（全量 497 文件唯一红）。修法：断言改为含 String(new Date(now - 3*60_000).getFullYear())（动态年份，跨年不炸），语义不变：title 含绝对年份。

## 来源

- self：2027-01-01 第 108 轮 relay：第 107 轮收尾全量 vitest 复核发现（stash 本改动后同样红=预存缺陷）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/aisessions/property/property-list.dom.test.tsx 2>&1 | grep -c "25 passed"` → `1`（判据修正：vitest 末行是 JUNIT 提示非 ok，L-0012 同型笔误）
- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -c "toContain(\"2026\")" frontend/app/view/aisessions/property/property-list.dom.test.tsx` → `0`

## 记录

- 红证：`loop/red/N-1101-property-list-year-boundary-testfix.txt`——跨年 2027-01-01 后全量唯一红：AssertionError expected 'Jan 1, 2027 03:26' to contain '2026'（property-list.dom.test.tsx:183 硬编码年份）；git stash 107 改动后同样红 → 预存缺陷。
- 修法（1 行）：断言改动态年份 String(new Date(now - 3*60_000).getFullYear())（title 含 updatedAt 绝对年份，语义不变）。
- prove 2/2 绿（判据 1 修正 1 次：vitest 末行是 JUNIT 提示非 ok → 改 grep "25 passed"，N44b 先例）；全量 497 文件 5214 passed 0 failed 恢复全绿。
- 来源：第 107 轮收尾全量复核顺带发现（跨年时间炸弹，因本班跨 12-31→01-01 午夜才现形）。

