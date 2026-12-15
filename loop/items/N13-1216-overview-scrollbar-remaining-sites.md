---
id: N13-1216-overview-scrollbar-remaining-sites
title: "Overview 剩余两处滚动条收口：甘特 timeline 与定时任务条去 scrollbar-width 接统一自绘"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-15T21:23:35Z"
task: 12-16-overview-scrollbar-remaining-sites
order: 100
touch: [frontend/app/session-overview/session-overview.scss, frontend/app/session-overview/overview-scrollbar-remaining-sites.test.ts]
rollback: null
budget: {minutes: 35}
releaseCandidate: false
createdAt: "2026-12-15T21:23:35Z"
---

# Overview 剩余两处滚动条收口：甘特 timeline 与定时任务条去 scrollbar-width 接统一自绘

## 背景

nita 2026-12-10 原话「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」。第 12 轮（N12-1216，commit `1443956e2`）按白名单只收了 `.session-overview-board`+`.session-overview-body`；同视图剩余两处 `scrollbar-width: thin`（`.session-overview-timeline` 甘特横滚 :2424 / `.session-overview-scheduled-tasks-strip` 定时任务横条 :3628）同根因——Chromium ≥ 121 里该声明禁用 `::-webkit-scrollbar` 自绘，回退成贯穿整边的原生粗长条。本包删声明并并入既有统一自绘块（6px 细轨 + 3px 圆角 + 2px 内缩 + 空闲透明 + 容器 hover 显形），Overview 视图滚动条观感就此统一。

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-scrollbar-remaining-sites.test.ts` → `Tests  5 passed (5)`
- [ ] `npx vitest run frontend/app/session-overview/` → `Tests  431 passed (431)`
- [ ] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证（G2）：`loop/red/N13-1216-overview-scrollbar-remaining-sites.txt`（改动前 HEAD `f00b7bd8f`，3 红 2 绿）。
- 修法：`session-overview.scss` 两处删 `scrollbar-width: thin`；统一自绘块选择器列表 +2（`.session-overview-timeline` / `.session-overview-scheduled-tasks-strip`），board/body 规则零改动（第 12 轮契约测试保持全绿）。
- prove 3/3 绿：新契约 5 passed、`frontend/app/session-overview` 431 passed (40 files)、tsc `62 = 基线 62`。
- GitNexus `detect-changes --scope all`：2 文件，0 索引符号重叠（纯 SCSS+测试）。
- 真机（G7）留 nita：夜间纪律不起 Electron，台账 skipped。
