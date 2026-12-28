# VTabBar 垂直侧边栏重设计 — 可折叠 icon rail + 展开面板（交互原型）

> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/tab/vtabbar.tsx, frontend/app/tab/vtab.tsx, frontend/app/tab/tabbar.tsx, frontend/app/tab/tab-mode-picker.tsx, frontend/app/session-overview/session-overview.tsx
> 最后同步：2026-12-28
> 任务源：`E:/primary/heros/task-dispatcher/work/tasks/snorkeling-vertical-sidebar-redesign-prototype.md`（INBOX L86 / I6）

## 打开方式

浏览器直接双击 `index.html`（零 CDN 依赖，完全离线可用）。

## 现状理解（摘要）

当前 `VTabBar` 是「工作区 Tab 的竖排文本列表」：

- 顶部 `SessionOverviewButton`（总览入口）+ macOS header 区，中部为可滚动的 VTab 列表（徽章 + 名称，点击 = **切换整个工作区 Tab**），底部「更多（收起的 Tab）」+「+」。
- `VTab` 行支持：双击重命名、右键菜单、拖拽排序（FLIP 动画）、hover 关闭、agent 状态点（avatars/rail/hybrid 三模式）。
- 与水平 `tabbar.tsx` 是同一模型的两种排列：**点击即切换工作区**，没有「面板/浏览层」概念（水平栏仅另有 block sidebar / widget bar 两个展开位）。

## 重设计模型（原型所示）

VS Code activity bar 式：**icon rail（48px）+ 点击展开对应内容面板（264px）**：

- rail 项：总览 / Tabs / Sessions / Agents / Files / 常用文本 / 设置（底部）。
- 点击 icon = 开合对应面板；再点同一 icon、点面板收起按钮、或按 `Esc` = 折回窄轨。
- **心智区分**：水平 Tab 与现状 VTab = 切换工作区（整窗内容换）；侧栏面板 = 浏览层（Tab 列表、会话、Agent、文件），不动当前工作区。切换工作区的动作收进 Tabs 面板内完成。

## 原型覆盖的交互

- 深浅色主题切换（顶栏与设置面板两处入口）
- 折叠/展开过渡动画（宽度 + 内容淡入，`prefers-reduced-motion` 降级）
- 面板切换 + 当前项高亮（左侧 accent 指示条）
- 状态徽章：运行中（蓝色脉冲）/ 待审批（橙色计数，Agents 面板「批准」后联动消减）/ 未读（绿点）
- rail 图标拖拽排序；`Esc` 收起
- 对照模式：顶栏「现状（竖排 Tab 列表）」可切回旧形态直接对比

## 待用户拍板的歧义点（设计前不自行定案）

1. **Tabs 面板的内容口径**：A. 仅工作区 Tab 列表（本原型）；B. Tab + 其下块（block）树；C. 与水平 Tab 完全合并，水平栏仅保留 inline-tab。
2. **rail 项集合**：Sessions/Agents/Files/常用文本 哪些进 rail、哪些维持现 widget 区；「总览」是否保留独立 icon。
3. **窄轨宽度**：44 / 48 / 52 px 取值（原型用 48，设置面板留了选项示意）。
4. **面板展开方式**：点击展开（本原型）vs hover 预展开（设置里留了示意开关）。

## 状态

- 2026-12-28 建立原型，等待用户审批；未获批不动 `frontend/` 源码。
