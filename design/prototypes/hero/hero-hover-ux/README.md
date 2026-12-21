# PROTOTYPE · Hero 悬浮交互三变体

> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/view/hero/hero.tsx, frontend/app/view/hero/hero-model.ts, frontend/app/workspace/hero-launch-window.tsx
> 最后同步：2026-12-18

## 概述

验证「**悬浮 hero 触发点 → 选 hero → 在 hero 行左侧展开 与该 hero 的对话 / 批准按钮 / 信息通知 面板**」这条链路的三种**结构性不同**的做法。单文件原型（内联 CSS/JS，零依赖，`file://` 可用），2026-12-18 归位自 task-dispatcher `work/prototypes/hero-hover-ux`（其据点工作产物，越界纠正后移交原型库）。

**2026-12-18 样式对齐**：按当前 App 实拍界面（nita 提供截图）重做了视觉层，对齐两处真实 chrome——

- **触发点**：不再是右下角悬浮圆钮，改为右侧 **WidgetsBar**（`widgets.tsx`）里的 🛡 hero 图标（悬停高亮绿，与实测一致）；A/B 的选择弹窗从它左侧弹出
- **选择弹窗（A/B）**：逐像素复刻真实 `HeroLaunchFloatingWindow`（`hero-launch-window.tsx`）的壳：头「选择 Hero」＋ ✕、①「选择 agent 类型」chips（选中项左侧 2px accent 条）＋ 模型输入（占位「模型（可选，默认用 Hero 卡片）」，选中 hero 有模型时显示模型名）、②「选择一个 Hero (19)」单行列表（emoji + 名字 + 右侧职责灰字，选中行 `bg-accent/10`）、「＋ 新建 Hero…」尾行、③ 注入主工作目录 checkbox + 取消/确认（确认键 = 实际上展开面板）
- **色彩/字型**：全部改用 `theme.scss` token（`#232323` modalbg、`rgba(255,255,255,.16)` border、`rgb(88,193,66)` accent、绿色主按钮黑字、`text-xxs` 11px 等）；浮层统一 `rounded-xl + backdrop-blur` 的 modal chrome；工作区背景换成当前 App 的样子（顶栏 tab / wave tabs / 文件树 / 终端 / agent 会话块）
- **数据**：hero 名字同步真实 `hero.json` 显示名（App Installer / 精力天平 / 磁盘保洁Hero / …，共 19 个含工作总结官）

## 切换变体

- 底部浮动条左右箭头，或键盘 `←` `→`（输入框聚焦时不抢键）
- URL 键：`?variant=A` / `?variant=B` / `?variant=C`
  - `http://` 下写入 search param，可分享、刷新稳定
  - `file://` 下浏览器安全策略拒绝 `replaceState`，自动降级为 `#variant=X`（同样可直接拼 URL 打开）
- `Esc` 收起当前打开的弹窗/面板
- 截图模式：URL 追加 `&demo=1`（`#variant=A&demo=1`）直接摆好「弹窗 + 面板全开」状态，方便无头截图/评审

## 三个变体各自验证什么问题

| 键 | 结构 | 验证的问题 |
|----|------|-----------|
| **A 级联飞出** | WidgetsBar hero 图标悬停 → 复刻真实弹窗的纵向 hero 列表 → 选中后**再向左滑出第二级面板**，Tab 切 对话 / 审批 / 通知 | 两级临时浮层是否可导航（移动鼠标跨浮层、离开后 420ms 收起）；Tab 分栏能否让「和 hero 对话」与「批准动作」在同一面板里各占一角；悬停不选中、点击才展开，能否避免选错人 |
| **B 头像网格 + 整卡展开** | hero 图标悬停 → 同款弹窗壳，但列表换 19 头像网格（右上角数字=待批准、右下角绿点=未读）→ 点头像在**工作区左缘整卡展开**，聊天流里**内嵌**批准卡片与通知卡，未读徽标在卡头 | 头像网格是否比 19 行文字列表扫得快；批准/通知长在对话流里（而不是切成 Tab）是否更贴近「hero 在跟你说话」的心智 |
| **C 边栏 rail + 停靠抽屉** | 名册折叠成 56px 图标 rail（常驻，位于 WidgetsBar 左侧）→ 悬浮图标出**迷你卡**（职责/模型/待批准/未读）→ 点击把**右侧停靠抽屉钉住常驻**，对话 / 待批准 / 通知 三个 section 一屏同现；钉住时悬浮别的图标，迷你卡浮在抽屉左侧可快速换人 | 常驻 rail + 钉住抽屉是否比临时 hover 弹窗更适合高频反复使用；三块内容一屏同览是否过载 |

三者都必须完整走通核心链路：**hover 出选择弹窗 → 选中 hero → 行左侧展开面板（对话、批准、通知）**。故意做出结构差异（浮层级数 / 网格 vs 列表 / 临时 vs 钉住 / Tab vs 流内嵌 vs 同屏堆叠），不是换色。

## 每个变体请亲手走一遍

1. 悬浮触发点（A/B：右侧 WidgetsBar 的 🛡 hero 图标；C：hero rail 任一图标）→ 选择弹窗出现，hero 图标亮绿
2. 选中一个 hero（A 点行、B 点头像、C 点图标；A/B 也可先点行选中再点「确认」）→ 左侧面板展开
3. 面板里点 **批准 / 拒绝 / 稍后**：卡片状态切换、列表行 `⚡` 徽标随之增减（「稍后」仍保留待批准）、决定回写进对话流（A 还可「撤销这次决定」）
4. 通知：未读绿点 / 「未读」小标 → 点开或「全部标为已读」后徽标消失

## 数据与状态

- 19 个 hero 的显示名 / emoji / 职责 / 模型取自真实名册（heros 据点 `.index/HEROES.md` + 各自 `.hero/hero.json` 的 `name`）
- 对话、审批提议、通知内容全为中文 mock（任务汇报、等你批准的提议、坑库/日报/证书到期等），与真实 hero 职责挂钩
- 状态只在内存：刷新回默认；**切换变体会保留已做的批准/已读决定**，方便同一个人在不同结构下对比手感

## 这版刻意不验证（别在这上面花时间）

- 键盘可达性 / 屏幕阅读器（Tab 顺序、aria）
- 后端契约（HeroOverview RPC、`wsh hero inbox/approve` 命令、容量分桶）
- 19+ 名册的滚动/搜索性能；弹窗在窄窗口下的 flip/shift 定位
- WidgetsBar 其余图标的真实行为（纯背景参照）

## 文件

- `index.html` — 原型本体（顶部有 PROTOTYPE 标注）
- `shot-A.png` / `shot-B.png` / `shot-C.png` — 三变体「弹窗 + 面板全开」状态的验证截图（Chrome 1500×900，`#demo=1` 实拍，2026-12-18 样式对齐版）
