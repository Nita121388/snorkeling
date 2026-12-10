---
id: F-1210-aisessions-turn-duration
title: "AI 会话详情：轮内运行时长段 think/tool/reply/idle + 头部时长三元组"
type: feature
priority: P1
status: open
origin: self
source: "nita 2026-12-10 会话布置：时间线梳理收敛（design/plans/timeline-consolidation-20261210.md）后先实现 P0 最小可看"
task: 12-10-aisessions-turn-duration
order: 10
touch: [frontend/app/view/aisessions/turn-segments.ts, frontend/app/view/aisessions/turn-segments.test.ts, frontend/app/view/aisessions/turn-duration-row.tsx, frontend/app/view/aisessions/turn-duration-row.scss, frontend/app/view/aisessions/session-detail.tsx, frontend/app/view/aisessions/session-detail-block.ts, frontend/i18n/locales/en/aisessions.json, frontend/i18n/locales/zh/aisessions.json, scripts/verify/aisessions-turn-duration/**, docs/project/verify-ledger.md, .trellis/tasks/12-10-aisessions-turn-duration/**]
rollback: "纯新增模块（turn-segments / turn-duration-row）+ session-detail 挂载点；revert 单 commit 即回旧界面；无数据迁移、无后端改动"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-10T07:32:44Z"
---

# AI 会话详情：轮内运行时长段 think/tool/reply/idle + 头部时长三元组

## 背景

用户诉求：详情时间线太简陋，要按会话拆运行时长并展示。口径已实证（overview-board-timeline.md §8，192 条真机消息中位数 0.5s/9.5s/135.5s）；地基全在 main（buildSeqTimestamps/formatDuration/DurationBar/分页轮分隔）。本包=P0 纯前端派生计算，零新表零后端；大阶段/十类标签是 P1/P2，不做。PRD 有 12 例夹具与 8 断言 verify 清单，照抄即可。

## 来源

- self：nita 2026-12-10 会话布置：时间线梳理收敛（design/plans/timeline-consolidation-20261210.md）后先实现 P0 最小可看

## 验收判据

_（待补）_

## 记录

_（待补）_
