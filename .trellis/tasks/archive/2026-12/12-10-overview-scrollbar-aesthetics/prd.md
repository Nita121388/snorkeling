# 看板滚动条美化：水平/垂直滚动条过长过重

## Goal

美化 Session Overview 看板的水平与垂直滚动条：当前过长过重，需缩短轨道观感、细/圆角/低对比或自动隐藏，水平垂直观感统一。

## 现象（用户反馈，2026-12-10）

- 用户原话：「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」
- 截图：`C:/Users/chemclin/AppData/Local/snorkeling/Data/overview-send-images/waveterm_paste_1796885967353_7zyvn.png`
  - 画面：Overview 看板（多列卡片组），右侧垂直滚动条 + 底部水平滚动条均呈现为**贯穿整边的长条**，与卡片化的精致感不匹配。

## 证据链（预调研，file:line）

- 横向滚动容器：`.session-overview-board` — `frontend/app/session-overview/session-overview.scss:1496-1510`（`overflow-x: auto` + `scrollbar-width: thin`）
- 纵向滚动容器：`.session-overview-body` — `session-overview.scss:266-270`（`overflow: auto`）
- 全局 webkit 滚条：`frontend/app/app.scss:48-66`（4px、圆角 4px、track/thumb 用 CSS 变量）
- 已存在「悬停才显形」工具类：`app.scss:76-84`（`.scrollbar-hide-until-hover`）——可作为自动隐藏方案参考
- 待调查疑点（blocker 不阻碍记录，实施前先确认）：
  1. 截图中的滚条观感（粗/长/贴边）与 4px webkit 规则不符——确认看板是否走 OverlayScrollbars（`app.scss:88-92` 有 `os-scrollbar` 变量）或被外层容器/平台原生滚动覆盖
  2. 「太长」的确切语义：thumb 占比大（内容多）属正常，用户痛点应改为**观感重/轨道贯穿整边**（细、内缩、低对比、自动隐藏）

## Requirements

1. 水平与垂直滚动条观感统一：细轨、圆角 thumb、低对比/半透明，不贴容器边缘（留 2-4px 内缩）
2. 尽量空闲自动隐藏、hover/滚动时显形（参考 `.scrollbar-hide-until-hover` 或 os-scrollbar 主题变量）
3. 不破坏：board 的横向 `scroll-snap-type: x proximity` 与 `overscroll-behavior-x: contain` 行为不变
4. 只改样式（scss/主题变量），不动滚动逻辑与数据结构

## Acceptance Criteria

- [ ] 看板横/纵滚动条视觉统一（宽度、圆角、颜色、悬停态一致），截图对比前后可见改善
- [ ] thumb 在内容多时仍可辨识可拖拽；空闲时隐藏或弱化符合预期
- [ ] `npx vitest run app/session-overview` 相关测试不回归（若涉及 DOM 类名变化，补对应测试）
- [ ] `npm run build:dev` 通过

## 边界

- 只改 `frontend/app/session-overview/session-overview.scss`、`frontend/app/app.scss`（必要时）及相关测试；不碰逻辑文件
- 不 commit / 不 push（记录态任务，实施另开工）

## Notes

- 本任务是**问题记录**（2026-12-10 用户指示「记录这个问题」），实施阶段可直接续用本任务。
- 环境坑（采证时发现）：本机 `python3` 指向 WindowsApps 桩（静默 exit 49），Trellis 脚本需用 `python`（miniforge3）。
