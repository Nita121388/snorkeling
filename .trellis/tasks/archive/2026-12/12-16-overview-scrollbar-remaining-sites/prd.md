# Overview 剩余两处滚动条收口：甘特 timeline 与定时任务条

> 第 13 棒（确定性工作接力）。上游：nita 2026-12-10 原话「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」；第 12 轮（`12-10-overview-scrollbar-aesthetics`，commit `1443956e2`）按白名单只收了 board+body，本包收尾同视图剩余两处。

## Goal

Overview 视图里还有两处 `scrollbar-width: thin`：`.session-overview-timeline`（甘特横滚，session-overview.scss）与 `.session-overview-scheduled-tasks-strip`（定时任务横条）。根因同第 12 轮——Chromium ≥ 121 里声明 `scrollbar-width` 会**禁用** `::-webkit-scrollbar` 自绘（app.scss 全局 4px 细条失效），回退成贯穿整边的原生粗长条。修法 = 删声明 + 并入第 12 轮的统一自绘块（6px 细轨 + 3px 圆角 + 2px 内缩 + 空闲透明 + 容器 hover 显形）。

## Requirements

- **R1 根治**：两处 `scrollbar-width: thin` 声明删除（保留 `overflow-x: auto` 滚动能力）。
- **R2 统一观感**：两个选择器并入既有 `.session-overview-body, .session-overview-board` 统一滚动条自绘块（同 6px/圆角/空闲隐藏/hover 显形/hover 色主题 token）。
- **R3 不越界**：不动 board/body 的既有规则（第 12 轮契约测试必须保持全绿）；不动 `.session-overview-timeline` 的 `min-width: 560px` 网格布局与甘特 bar 定位；不动定时任务卡样式。
- **R4 四主题**：只用既有主题 token（`--scrollbar-thumb-color` / `--scrollbar-thumb-hover-color`），无新 token、无硬编码色。

## Acceptance Criteria

- [ ] AC1 新契约测试（compiled SCSS）：`.session-overview-timeline` 与 `.session-overview-scheduled-tasks-strip` 的规则体内 `scrollbar-width` 为 null（改动前为 `thin`，红证）。
- [ ] AC2 新契约测试：两选择器均出现在统一自绘块（`::-webkit-scrollbar` width/height 6px、thumb 圆角 3px、空闲透明、容器 hover 显形 `var(--scrollbar-thumb-color)`）。
- [ ] AC3 `npx vitest run frontend/app/session-overview/overview-scrollbar-style.test.ts`（第 12 轮契约）全绿不回归。
- [ ] AC4 `npx vitest run frontend/app/session-overview/` 全绿。
- [ ] AC5 `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] AC6 GitNexus `detect-changes --scope all` 复核（预期纯 SCSS+测试，无生产符号重叠）。
- [ ] 真机（夜间纪律不起 Electron）→ 台账标 ⏭ skipped，G7 留 nita：甘特横滚与定时任务条空闲不见滚条、容器 hover 显形细圆角条、拖拽可辨识。

## Notes

- 改动范围（touch 白名单）：`frontend/app/session-overview/session-overview.scss`、`frontend/app/session-overview/overview-scrollbar-remaining-sites.test.ts`（新）、HANDOFF/relay/loop 台账。
- 依据：第 12 轮已验证同修法在同文件 board 生效（426 passed）。
