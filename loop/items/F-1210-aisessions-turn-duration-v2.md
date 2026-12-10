---
id: F-1210-aisessions-turn-duration-v2
title: "AI 会话详情：轮内运行时长段 think/tool/reply/idle + 头部时长三元组"
type: feature
priority: P1
status: open
origin: self
source: "nita 2026-12-10 会话布置：时间线梳理收敛（design/plans/timeline-consolidation-20261210.md）后先实现 P0 最小可看。v2 = 首建漏传 accept 判据 drop 重建（任务目录与 PRD 不变）"
task: 12-10-aisessions-turn-duration
order: 10
touch: [frontend/app/view/aisessions/turn-segments.ts, frontend/app/view/aisessions/turn-segments.test.ts, frontend/app/view/aisessions/turn-duration-row.tsx, frontend/app/view/aisessions/turn-duration-row.scss, frontend/app/view/aisessions/session-detail.tsx, frontend/app/view/aisessions/session-detail-block.ts, frontend/i18n/locales/en/aisessions.json, frontend/i18n/locales/zh/aisessions.json, scripts/verify/aisessions-turn-duration/**, docs/project/verify-ledger.md, .trellis/tasks/12-10-aisessions-turn-duration/**]
rollback: "纯新增模块（turn-segments / turn-duration-row）+ session-detail 挂载点；revert 单 commit 即回旧界面；无数据迁移、无后端改动"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-10T07:35:23Z"
---

# AI 会话详情：轮内运行时长段 think/tool/reply/idle + 头部时长三元组

## 背景

用户诉求：详情时间线太简陋，要按会话拆运行时长并展示。口径已实证（overview-board-timeline.md §8，192 条真机消息中位数 0.5s/9.5s/135.5s）；地基全在 main（buildSeqTimestamps/formatDuration/DurationBar/分页轮分隔）。本包=P0 纯前端派生计算，零新表零后端；大阶段/十类标签是 P1/P2，不做。PRD 有 12 例夹具与 8 断言 verify 清单，照抄即可。

## 来源

- self：nita 2026-12-10 会话布置：时间线梳理收敛（design/plans/timeline-consolidation-20261210.md）后先实现 P0 最小可看。v2 = 首建漏传 accept 判据 drop 重建（任务目录与 PRD 不变）

## 验收判据

- [ ] `npx vitest run frontend/app/view/aisessions/turn-segments.test.ts` → `12 passed`
- [ ] `npx vitest run frontend/app/view/aisessions/fold-duration.test.ts` → `13 passed`
- [ ] `npx vitest run frontend/app/view/aisessions/timeline-virtual.test.ts` → `59 passed`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`
- [ ] `node scripts/verify/aisessions-turn-duration/verify.mjs` → `8/8`

## 记录

- 2026-12-10 夜班 **park:gate-reopen**（夹具自相矛盾，不许改判据需人裁决）：
  - 已完成 S2 实现 `turn-segments.ts`（严格按 design §3：纯问答轮=think、缺 ts 跳过、>60 合并、idle 归前一轮、未收口轮不出 idle）。
  - 实测 9/12 绿，3 例失败均为夹具内部矛盾（非实现缺陷）：
    1. **think 段数矛盾**：Test 1 断言 think 恰好 `[11000, 9500]`（2 段），Test 9 又要求第二轮纯问答（seq7→8，9000ms）产出 think——同一夹具 think 必为 3 段 `[11000, 9500, 9000]`，互斥。
    2. **idle 阈值矛盾**：Test 4/10 要求 135.5s gap 产出 idle；但 `IdleThresholdMs=5*60_000`（Test 5/6 用 299s/301s 锁死 5min 边界，design §3.3 同口径），135.5s（G3 实测用户回合中位数）< 5min，按口径不该产出。
  - 两个修法（需 nita 拍板）：
    - **A（推荐）**：修夹具——Test 1 期望改 `[11000, 9500, 9000]`；Test 4/10 的 idle 断言 gap 改为 ≥5min 的数字（如 301s 或 6m），135.5s 保留在注释里作为「中位数」出处而非断言值。设计零改动。
    - **B**：改设计——`IdleThresholdMs` 降到 ≤135s（如 60s 或 120s），Test 5/6 的 299s/301s 边界断言同步重造。
  - 实现文件保留在工作区未提交（`turn-segments.test.ts` 的 9 例已验证与新实现口径一致；等裁决后一并转绿提交）。
