---
id: N-1127-perf-tab-queue-decouple
title: "冷切 Tab 队列解耦：先锁 6 项竞态单测，再开 action-queue / wave-ready 解耦开关（可回滚）"
type: bug
priority: P2
severity: S2
solution: fixed
status: released
origin: self
source: "HANDOFF.md 遗留 follow-up 4 + .trellis/tasks/11-19-tab-switch-queue-decouple/prd.md"
task: 11-19-tab-switch-queue-decouple
order: 100
touch: [emain/emain-window.ts, emain/emain-tabview.ts]
rollback: null
budget: {minutes: 120}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:37Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-27T01:25:18Z"
---

# 冷切 Tab 队列解耦：先锁 6 项竞态单测，再开 action-queue / wave-ready 解耦开关（可回滚）

## 背景

_（待补）_

## 来源

- self：HANDOFF.md 遗留 follow-up 4 + .trellis/tasks/11-19-tab-switch-queue-decouple/prd.md

## 验收判据

- [ ] `npx vitest run emain/emain-window-queue-decouple.test.ts --pool=threads && echo DECOUPLE_OK` → `DECOUPLE_OK`
- [ ] `npx vitest run emain/ --pool=threads && echo EMAIN_ALL_OK` → `EMAIN_ALL_OK`
- [ ] `node scripts/check-tsc-baseline.mjs && echo TSC_BASELINE_OK` → `TSC_BASELINE_OK`

## 记录

- 2026-12-08（macOS 实现收口）：开关 `TABSWITCH_QUEUE_DECOUPLE_ENABLED = false`（默认关闭，逐项回滚点）。
  解耦路径：switchtab 的 wave-ready 等待移出串行队列（后端 activetabid 顺序仍由队列保证），
  activeTabView 互斥改由「切换代次 + 同步提交块」保证；6 项竞态各自有纯函数 + 测试锁
  （1 被取代视图 keep-loaded 不上屏 / 2 bounds 轮询让位在飞切换 / 3 晚到视图不抢焦点 /
  4 joinedInit 不重发 wave-init / 5 R9.2 去重同时看在飞 / 6 关闭后迟到提交放弃）。
  顺带修真 bug：挂起槽位旧实现无条件覆盖 [1]，会吞掉挂起的 closetab/createtab/switchworkspace。
  实跑：解耦 9 例全绿 / emain 13 文件 122 passed / tsc 62 = 基线 62。红证：loop/red/N-1127-perf-tab-queue-decouple-g2.txt。
