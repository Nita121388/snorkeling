---
id: N-1231-settings-schema-regen
title: "schema/settings.json 补 A 系列包漏跑的再生（+103 行：hub source kinds loop-repo/trellis-repo、agent:workflowhooks、defaultHero、hub:views 等）——wconfig Go 类型 12-26 A 系列包更新后 schema 漂移，monaco 设置校验缺新键"
type: chore
priority: P2
status: open
origin: self
source: "2026-12-31 第 100 轮 relay：第 99 轮 worker 白名单外发现（run-task.mjs generate 暴露 +104 行既有漂移，当时按纪律回滚转独立工作项）"
task: 12-31-settings-schema-regen
order: 100
touch: [schema/settings.json]
rollback: "git checkout schema/settings.json，零代码零运行时行为变化（schema 为 monaco 校验用纯增量）"
budget: {minutes: 30, retries: 1}
releaseCandidate: false
createdAt: "2026-12-30T23:23:22Z"
---

# schema/settings.json 补 A 系列包漏跑的再生（+103 行：hub source kinds loop-repo/trellis-repo、agent:workflowhooks、defaultHero、hub:views 等）——wconfig Go 类型 12-26 A 系列包更新后 schema 漂移，monaco 设置校验缺新键

## 背景

A 系列包（12-26）改了 wconfig Go 类型但漏跑 schema 再生，schema/settings.json 落后 +103 行（loop-repo/trellis-repo hub source kinds、agent:workflowhooks WorkflowHookRuleType、defaultHero、hub:views HubViewConfigType 等）。消费方 frontend/app/monaco/schemaendpoints.ts（设置编辑器校验）——纯增量，用户设置含新键时不再误报未知属性。本轮主链路直接执行（regen 已生成）。

## 来源

- self：2026-12-31 第 100 轮 relay：第 99 轮 worker 白名单外发现（run-task.mjs generate 暴露 +104 行既有漂移，当时按纪律回滚转独立工作项）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && [ $(grep -c "agent:workflowhooks" schema/settings.json) -ge 1 ] && [ $(grep -c "defaultHero" schema/settings.json) -ge 1 ] && [ $(grep -c "loop-repo" schema/settings.json) -ge 1 ] && echo KEYSOK` → `KEYSOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/waveconfig/ 2>&1 | grep -c "111 passed"` → `1`（判据修正：原 grep "passed" 匹配 Test Files+Tests 两行计数 2，L-0012 同型笔误；基线 13 文件 111 用例）

## 记录

- 定性：chore 覆盖收口——A 系列包（12-26）改 wconfig Go 类型漏跑 schema 再生，schema/settings.json 落后 +103 行。来源：第 99 轮 worker 白名单外发现（当时按纪律回滚转独立工作项）。
- 改动：`schema/settings.json` +103/-1（`task generate --force` 再生；loop-repo/trellis-repo hub source kinds、`agent:workflowhooks` WorkflowHookRuleType、defaultHero、`hub:views` HubViewConfigType、deck/cockpit/capmap 配置等）。消费方 frontend/app/monaco/schemaendpoints.ts（设置编辑器校验）——纯增量，含新键的用户设置不再误报未知属性。
- prove 3/3 绿：三键锚点命中 / tsc 62=62 / waveconfig 面 13 文件 111 passed。
- 判据修正 1 次：原 grep "passed" 匹配 Test Files+Tests 两行计数恒 2（L-0012 同型笔误第 3 次）→ 改 grep "111 passed"。
- 经验教训：`task generate` 有增量缓存（"up to date"），漂移验证必须 `--force` 再生。
- 边界：G7 ⏭ skipped（schema 纯增量）；「改 wconfig 类型必须跑 schema 再生」应进 CI 或 lesson 提议（记入下轮线索）。

