---
id: N12-1216-overview-scrollbar-aesthetics
title: "看板滚动条美化：横/纵统一细轨+圆角+低对比+空闲隐藏（board 的 scrollbar-width:thin 在 Chromium≥121 禁用 4px 自绘滚条，回退原生粗长条）"
type: bug
priority: P2
severity: S3
status: open
origin: self
source: "nita 2026-12-10 原话「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」+ 截图（贯穿整边的粗长横/纵滚条），记入 Trellis 12-10-overview-scrollbar-aesthetics（planning，PRD 已带 file:line 预调研），未实施；2026-12-16 接力第 12 轮落地"
task: 12-10-overview-scrollbar-aesthetics
order: 100
touch: [frontend/app/session-overview/session-overview.scss, frontend/app/session-overview/overview-scrollbar-style.test.ts]
rollback: "单 commit revert；纯样式（board 删 scrollbar-width:thin + body/board 新增 ::-webkit-scrollbar 规则），revert 后恢复现状"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-16T00:00:00Z"
---

# 看板滚动条美化（横/纵统一，空闲隐藏）

## 背景

用户 2026-12-10 反馈：看板水平/垂直滚动条「太长了」，截图显示为贯穿整边的粗长条，
与卡片化的精致感不匹配。预调研（PRD）已定位两个滚动容器：
- 横向：`.session-overview-board`（session-overview.scss:1496-1510，`overflow-x: auto` + `scrollbar-width: thin`）
- 纵向：`.session-overview-body`（session-overview.scss:266-270，`overflow: auto`）

根因：Chromium ≥ 121 支持 `scrollbar-width` 后，一旦设置它会**禁用** `::-webkit-scrollbar`
自定义样式（app.scss:48-66 的 4px 细条），board 回退到原生「thin」滚条——观感粗且贯穿整边；
body 虽走 4px 自绘但轨道仍贯穿整边、无空闲弱化。

## 来源

- self：nita 2026-12-10「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」

## 验收判据

- [x] `npx vitest run frontend/app/session-overview/overview-scrollbar-style.test.ts --reporter=dot` → `4 passed`（新 compiled-SCSS 契约：board 不再声明 scrollbar-width；两容器滚条 6px + 圆角 + thumb 空闲透明；容器 hover 时 thumb 显形；snap/overscroll 行为声明保持不变）
- [x] `npx vitest run frontend/app/session-overview --reporter=dot` → 全绿（39 files 426 passed，既有 DOM 契约无回归）
- [x] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 记录

- 2026-12-16 接力第 12 轮（deepseek-v4.1-flash）：根因确认——Chromium ≥ 121 支持 `scrollbar-width` 后，设置它会禁用 `::-webkit-scrollbar` 自绘样式，`.session-overview-board` 此前的 `scrollbar-width: thin` 正是把全局 4px 自绘细条打回贯穿整边原生滚条的元凶。修法：删掉该声明；`.session-overview-body` + `.session-overview-board` 统一自绘（6px 细轨 + 3px 圆角 + 2px 内缩 + thumb 空闲透明、容器 hover 显形 `var(--scrollbar-thumb-color)`、滚条 hover 走 hover 色）。
- 范围决定：`.session-overview-timeline`（:2388）与 `.session-overview-scheduled-tasks-strip`（:3592）两处窄条同样带 `scrollbar-width: thin`，但不在用户反馈画面内、动它们会扩大白名单，本轮不动（下轮线索）。
- 红证：`loop/red/N12-1216-overview-scrollbar-aesthetics.txt`（旧实现 3 红 1 绿）。
- 数字：契约 4 passed、session-overview 426 passed (39 files)、tsc 62 = 基线 62、GitNexus detect-changes 3 文件无符号重叠（纯 SCSS+测试）。
- G7 真机（留 nita）：看板底部水平滚条与右侧垂直滚条在空闲时不可见、鼠标进入看板区显形为细圆角低对比条；hover 滚条本体变亮；拖拽仍可辨识；横向 snap 滑列手感不变。
