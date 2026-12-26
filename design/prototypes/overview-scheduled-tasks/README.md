> 同步状态：● 已落地（方案 D 已实现，真实组件已合入主线）
> 镜像源：`frontend/app/session-overview/session-overview.tsx`、`frontend/app/session-overview/overview-scheduled-tasks-panel.tsx`、`frontend/app/session-overview/overview-scheduled-tasks.ts`、`frontend/app/session-overview/session-overview.scss`
> 最后同步：2026-12-26
> 对应任务：`loop/INBOX.md` L74 / `heros/task-dispatcher/work/tasks/snorkeling-overview-scheduled-tasks-redesign.md`

# Overview 看板定时任务显示位置重设计（多方案对比原型）

直接用浏览器打开 [`index.html`](./index.html)，无需构建或起服务。

## 1. 现状梳理（file:line）

- **挂载位置**：`frontend/app/session-overview/session-overview.tsx:3436`，位于工具栏（视图切换 + 筛选 + 新建 Tab + 消息数）**正下方**、`session-overview-body`（List / Board / Timeline）**正上方**。
- **形态与样式**：`frontend/app/session-overview/overview-scheduled-tasks-panel.tsx:118-189` + `session-overview.scss:3658-3775`。
  - 每张任务卡是一枚 `height: 24px`、`border-radius: 12px`、`font-size: 10px`、`background: transparent`、`max-width: 320px` 的极小横向胶囊，塞在 `overflow-x: auto` 横条里。
- **核心痛点**：
  1. **打断主内容首屏**：只要存在 ≥1 条定时任务，就在主看板/时间线顶部永久插一条横带，同时挤占标题栏和主体空间。
  2. **信息密度失衡**：`10px` 透明边框胶囊在深色主题下视觉层级极弱，下次执行时间、状态文字、Hero 头像、启停开关挤成一团，缺少层次感与异常告警突出度。
  3. **横向滚动反直觉**：任务超过 4–5 条时右侧被截断，需要横向滚条翻找，无法一眼看到「哪些任务失败了 / 下一条什么时候跑」。
  4. **职责错位**：定时任务属于「跨 Tab 全局调度资产」，放在「当前 Workspace 视图切换之下、内容区之上」既不像工具栏全局控制，也不像独立视图，且无法筛选/搜索/快速新建。

## 2. 五种结构性不同方案与取舍

| 方案 | 位置与形态 | 优点 | 缺点 / 取舍 | 适合场景 |
|---|---|---|---|---|
| **A. 现状基线** | 工具栏下、主体上的横向滚动胶囊条 | 改动 0；无任务时完全隐身 | 挤首屏、10px 视觉弱、横向截断、异常不突出 | 仅作对比参照 |
| **B. 工具栏徽章 + 弹出抽屉** | 收进顶栏工具栏为一个带「异常红点 + 下一条倒计时」的紧凑按钮，点击弹出悬浮面板 | **主内容 0 像素损耗**；随时可见下一条 & 失败数；面板空间充足可放搜索/筛选/新建/启停 | 无法同时常驻查看所有任务详情 | 任务数 1–15、强调主看板沉浸感（**高频推荐**） |
| **C. 可折叠右侧细轨** | 主内容右侧 `264px` 竖轨（可收起到 `40px` 图标条），竖排高可读卡片 | 与 List/Board/Timeline **并行常驻可见**；竖向滚动符合直觉；信息层次最舒展 | 窄窗口（`<1100px`）需自动折叠或变覆盖层，与 Board 多列抢宽度 | 宽屏重度调度用户 |
| **D. 独立第 4 顶层视图 Tab** | 在 `OverviewViewModesImplemented` 增加 `schedules` Tab（列表/看板/时间线/**定时任务**） | 管理能力最完整（表格、按 Hero/状态分组、24h 触发预览、新建）；彻底零污染其它 3 个视图 | 不切过去就看不到任务状态（建议搭配 B 的顶栏轻量计数徽章互补） | 任务 >10 条、需要运维管理面 |
| **E. 底部可折叠停靠栏** | 贴底 `34px` 状态条（显示下一条即将运行 + 失败数 + 快捷开关），展开为 `190px` 卡片网格 | 不打断顶部主阅读流；常驻感知时间节奏；展开后多列卡片一屏尽览 | 略微缩短主区底部可见高度（`34px`） | 想要「常驻可见 + 不挤顶部」的折中 |

> **推荐组合**：**B（顶栏紧凑徽章 + 抽屉）作为默认常态** + **D（独立 `Schedules` 视图 Tab）承接完整管理面**。平时零占空间、一眼看到异常红点与下一条倒计时；需要批量运维时点「全部管理 →」直切 `Schedules` 视图。

## 3. 原型交互说明

- 顶部方案切换条：一键切换 **A / B / C / D / E**（支持键盘 **`1`–`5`** 快捷键）
- 联动模拟控件：
  - **Overview 主视图切换**：List / Board / Timeline（验证每种定时任务布局在不同主视图下的共存效果）
  - **任务数量切换**：`0` 条 / `4` 条 / `10` 条（验证空态、常态、溢出滚动场景）
  - **主题切换**：深色 / 浅色（对齐 `frontend/app/theme.scss` 变量）
  - **真实交互**：启停开关 Toggle（即时重排与更新计数）、异常筛选、点击卡片打开编辑模拟弹窗、方案取舍对比表抽屉

## 4. 验收标准（用户选定方案后进入实现）

1. 无任务态（0 条）：保持优雅空态/零占高（若选 D，Tab 内展示清晰引导与新建按钮）。
2. 首屏侵占：选定方案不得在未展开态插入 >36px 的顶部横带。
3. 可读性：主文案字号 ≥ `12px`，状态使用独立语义色（成功绿 / 错误红 / 运行蓝 / 禁用灰），时间统一 `tabular-nums`。
4. 异常可见性：任一启用任务 `lastStatus === "error" | "timeout"` 时，无需展开即可看到异常数量提示。
5. 复用既有数据层：继续走 `ScheduledTaskListCommand` / `ScheduledTaskUpdateCommand` 与 `buildScheduledTaskCards` 纯函数（零后端改动）。
6. 完整键盘可达 + 中英文 `i18n` key 成对 + 响应式窄屏（`<1100px`）不溢出。
