# design/prototypes 索引（按功能域）

> 生成方式：2026-11-08 目录整理后人工/脚本辅助整理。状态以各原型 `README.md` 为准；此处为导航清单。

## agent
- `agent/agent-card-accent/` — 同步状态：▼ 过时（2026-11-03 被 `agent-card-hybrid` 取代：左侧 3px 色条已从 `info-card.scss` 移除，状态改由右上 chip + 标题引用线表达）
- `agent/agent-card-beautify/` — 同步状态：▲ 设计活跃（未实现）
- `agent/agent-card-hybrid/` — 同步状态：◐ 部分落地（2026-11-03：C 行骨架 + 头像/引用块 + 右上三件套已写入真实组件；折叠与 usage 指标仍是备选）
- `agent/agent-id-card/` — 同步状态：▲ 设计活跃（未实现）
- `agent/new-agent-panel/` — 同步状态：◐ 部分落地（阶段 1 已实现，继承开关为 future concept）
- `agent/new-agent-vendor.html` — （单文件原型）
- `agent/notion-property-agent-card/` — 同步状态：▲ 设计活跃（未实现）
- `agent/property-add-scope/` — 同步状态：◐ 部分落地（UI 浮层 + scope 数据模型 + 外部通道已实现，真机验证未跑）

## aisessions
- `aisessions/aisessions-annotation-card-ux/` — 同步状态：▲ 设计活跃（未实现）
- `aisessions/aisessions-timeline-v2/` — 同步状态：▲ 设计活跃（未实现；设计文档 `design/plans/aisessions-annotation-timeline-v2.md`）
- `aisessions/aisessions-chat-redesign/` — 同步状态：▲ 设计活跃（未实现）｜● 已落地｜▼ 过时待清理｜◐ 部分落地
- `aisessions/aisessions-fold-redesign/` — 同步状态：▲ 设计活跃（未实现）
- `aisessions/aisessions-freshness-encoding/` — 同步状态：（待确认）
- `aisessions/aisessions-list-redesign/` — 同步状态：▲ 设计活跃（原型已落地，未实现）｜镜像源：frontend/app/view/aisessions/aisessions.tsx, session-row.tsx
- `aisessions/aisessions-no-tag-filter.html` — （单文件原型）
- `aisessions/aisessions-path-filter/` — 同步状态：◐ 部分落地（前端+后端已实现，待真实 UI 验证）
- `aisessions/aisessions-running-indicator/` — 同步状态：▲ 设计活跃（未实现）
- `aisessions/list-grouping-modes/` — 同步状态：▲ 设计活跃（待确认是否仍作为现行参考）
- `aisessions/pi-skill-messages-guide/` — 同步状态：▲ 设计活跃（未实现）
- `aisessions/session-detail-block-header/` — 同步状态：▲ 设计活跃（未实现）
- `aisessions/session-detail-density-v1/` — 同步状态：▲ 设计活跃（2026-12-29，未实现）｜会话详情界面优化三轴原型：① 密度与分组（分桶头瘦身/工具组内联/用户 meta 浮层化）② Composer 与 chat-redesign v2 衔接（内容列限宽 768 vs 880 + gitbar 折叠）③ 长会话滚动观感（跳最新 pill 带计数/all 模式位置条/新消息锚点 flash）；单 Header 融合不重做、链回 session-detail-block-header｜镜像源：session-detail.tsx, session-message.tsx, chat-composer.tsx, tool-group.tsx, annotation-pager.tsx, git-status-bar.tsx, scroll-to-bottom-button.tsx, annotation-rail.scss
- `aisessions/session-detail-card-redesign/` — 同步状态：● 已落地（2026-12-03，A 方案进入 `session-detail-info-card.tsx` + `property-list.scss`；B/C 作对照保留）｜aisession detail 悬浮 info card 直接复用 `.info-card.agent-card` 骨架（同 CSS / 同类名 / 同 `SessionNoteSection variant="hover"`），只多 Connection / Path 两行、少状态 chip；含字段映射表、基线复刻、A/B/C、远程 / 新对话 / 加载态边界对照｜镜像源：session-detail-info-card.tsx, info-card.scss, session-note-section.tsx, property-list.scss, agent-hover-card.tsx

## hero
- `hero/heroes-v2.html` — 同步状态：▲ 设计活跃（2026-12-10 评审后优化版：信箱默认入口 + 统一 inbox 条目模型 + 批量审批门槛 + charter 折叠 + 存储内联）
- `hero/heroes-a-c.html` — 初稿对照（A+C 版，保留原样）
- `hero/hero-hover-ux/` — 同步状态：▲ 设计活跃（未实现；悬浮 hero 触发点 → 选人 → 左缘展开 对话/批准/通知 面板，A 级联飞出 / B 头像网格整卡 / C rail 停靠抽屉 三结构变体；2026-12-18 归位自 task-dispatcher，同日按实拍界面重做视觉：WidgetsBar 触发 + 选择弹窗复刻 HeroLaunchFloatingWindow + theme.scss token）

## collab
- `collab/ui-prototypes/` — 同步状态：（待确认）

## commontext
- `commontext/commontext-cloud-sync-notion/` — 同步状态：▲ 设计活跃（未实现）
- `commontext/commontext-compose-modal-improved.html` — （单文件原型）
- `commontext/commontext-list-meta-sort/` — 同步状态：✅ 已落地（2026-11-05，`frontend/app/commontext/`，分支 `feat/commontext-list-meta-sort`）
- `commontext/commontext-pinned-detail-insert.html` — （单文件原型）
- `commontext/commontext-row-filter-polish/` — 同步状态：● 已落地（2026-11-21，列表行 44→52px 修裁切 + 徽章居右 + 筛选区单行化 + 排序 chip 菜单）
- `commontext/commontext-send-agent-unify/` — 同步状态：▲ 设计活跃（2026-11-25）｜CommonText 发送目标浮层统一 Overview New Agent 的选择语言：命名 Agent chip + 模型下拉 + 可见滚动路径列表 + 左 2px accent 选中轨；保留聚焦/新建、Tab→路径联动、后台执行与动态发送文案；暗/亮/单色三主题可交互｜镜像源：commontext-send-button.tsx, overview-add-agent-modal.tsx, widgets.tsx
- `commontext/commontext-send-agent-block/` — 同步状态：● 已落地（2026-11-10，`frontend/app/commontext/commontext-send-button.tsx` + `pending-input.ts` + `term.tsx`）
- `commontext/commontext-send-compact/` — 同步状态：◐ 部分落地（2026-11-18，A 档常显 + 目录候选随 Tab；B 折叠档未实现）
- `commontext/notebook-unify/` — 同步状态：▲ 设计活跃（2026-11-30，未实现）｜CommonText × Session Note 融合为「随手记」。**F 一框流**为唯一用户面（一个捕获框 + 时间流，零决策捕获、归属自动盖章、`#` 自动成标签、未整理弱计数、回顾抽屉）；A–E（统一 scope / 收件箱 / 双轨桥接 / 便笺贴纸 / AI 备忘流）退为内部决策参考；`smoke.mjs` 入库（24 项断言，当前 20 PASS / 4 待修，见 README 进度快照）｜跨域：aisessions note（见该域 `session-note-*` 镜像源）
- `commontext/commontext-emoji-select/` — 同步状态：▲ 设计活跃（2026-11-30，等 nita 拍板 Q1）｜CommonText 三个 emoji 入口候选：列表行 emoji 槽（Q1a 主推荐，写 `CommonTextItem.emoji`）+ 详情头 PageIconSlot 对照（已实现）+ 发送目标卡 emoji（Q1b，读会话 emoji 同源显示面）；picker 与右键搜索词编辑器 1:1 镜像真实组件；关联任务 .trellis/tasks/11-30-emoji-external-surface｜镜像源：commontext-compose-modal.tsx, commontext-page-icon.tsx, commontext-send-button.tsx, emoji-picker.tsx
- `commontext/commontext-search-virtual.html` — （单文件原型）
- `commontext/data-driven-hub/` — 同步状态：▲ 设计活跃（2026-12-19，未实现）｜Hero（Bot + TUI 双模式）× CommonText（联邦数据驱动中枢）一体化原型：不接管项目原文件，通过联邦数据源挂载聚合跨项目 INBOX.md 与 Hero Markdown，统一驱动审批中心/跨项目 Inbox/角色总览/Note/Text/数据与 Schema 视角，演示 Agent 提议挂载源与建视图、动作反驱 Hero 与右侧 Hero/Text 极速入口联动｜镜像源：commontext-compose-modal.tsx, commontext_store.go, patch.go, hero.tsx, hero-launch-window.tsx, pkg/agentrun/types.go

## connections-settings
- `connections-settings/ssh-config-edit/` — 同步状态：▲ 设计活跃（未实现）

## design-foundations
- `design-foundations/brand/` — 
- `design-foundations/skeleton-loaders/` — 同步状态：▲ 设计活跃（未实现）｜20 种水下主题骨架加载动画画廊：焦散/声呐/气泡/潮位等，可切暗亮主题、点卡复制 CSS，含两轮评审记录
- `design-foundations/design-system.html` — （单文件原型）
- `design-foundations/light-theme-variations.html` — （单文件原型）
- `design-foundations/review-boundary/` — 

## editor-block-ux
- `editor-block-ux/block-info-cards/` — 同步状态：▲ 设计活跃（未实现）
- `editor-block-ux/message-queue-redesign/` — 同步状态：▲ 设计活跃（未实现）

## files-preview
- `files-preview/files-block-media-view/` — 同步状态：▲ 设计活跃（未实现）｜Files Block 目录浏览第三视图「媒体」：画廊式素材浏览（类型过滤/三态分组/降噪默认开）、多选 + 待剪辑队列（可导出清单）、底部预览 Sheet；面向视频剪辑工作流
- `files-preview/files-block-favorites/` — 同步状态：▲ 设计活跃（未实现）
- `files-preview/folder-index-badges/` — 同步状态：▲ 设计活跃（未实现）｜文件夹索引徽标：index.md 状态表 + badges.js 用户脚本 + Agent 定向刷新 Block；判据与待拍板 D1-D5 见 README
- `files-preview/files-header-split-reveal/` — 同步状态：● 已落地（2026-11-07，task 11-07-files-header-hover-latch）
- `files-preview/files-vcs-header-enhance/` — 状态：**设计中（待确认）**，真实代码未改动
- `files-preview/markdown-banner/` — 同步状态：● 已落地（真实组件已实现）
- `files-preview/save-conflict-protection/` — 同步状态：▲ 设计活跃（未实现）

## logging
- `logging/diagnostics-hub/` — 同步状态：▲ 设计活跃（未实现）｜AI 调用审计 × 运行日志融合面：三视图（审计 / 运行日志 / 联合时间线）+ 双向跳转 + 共享详情抽屉 + 导出诊断包。设计文档 `design/plans/project-logging.md`；smoke test 30 项 PASS

## misc

## overview-dashboard
- `overview-dashboard/agent-card-metrics/` — 同步状态：◐ 部分落地（2026-11-09，`session-metrics{,-view}.tsx`）｜看板卡/列表行补消息数・体积・活跃跨度・创建时间（A 度量轨 / B 2×2 / C 内联三变体，含实测卡高）
- `overview-dashboard/board-chip-polish/` — 同步状态：◐ 部分落地（2026-11-09，`session-overview.scss` 的 `.session-overview-board-chip` 已改为 A 形态）｜before/after 可切换 + 三主题 + 实时宽高测量
- `overview-dashboard/combine-dashboard-legacy.html` — （单文件原型）
- `overview-dashboard/overview-board-v2/` — 
- `overview-dashboard/overview-card-click/` — 同步状态：（待确认）
- `overview-dashboard/agent-card-hierarchy/` — 同步状态：▲ 设计活跃（2026-11-22）｜属性行去名字前缀（select/status 胶囊、单 emoji 直显）+ 卡面浮起（表面色/阴影/hover 抬升）+ 卡内四段层次（度量轨上抬分割线）｜变体 A 卡面浮起 / B + 状态左轨，暗/亮双主题｜镜像源：overview-board.tsx, overview-board-model.ts, session-overview.scss
- `overview-dashboard/overview-add-agent-card/` — 同步状态：● 已落地（2026-11-20，overview-add-agent{,-modal} + board/panel 接线）｜Tab 分组看板底部「＋ 新建」占位卡 → 居中弹窗（chrome 与 New Agent 弹窗同款：profile chip 行 + 模型框 + 可滚动路径候选列表）→ 建块入该 Tab｜镜像源：frontend/app/session-overview/overview-board.tsx, session-overview.tsx, commontext-send-button.tsx
- `overview-dashboard/overview-group-views/` — 同步状态：（待确认）
- `overview-dashboard/overview-emoji-select/` — 同步状态：▲ 设计活跃（2026-11-30，等 nita 拍板 Q2）｜Overview 两个缺 emoji 入口的原型：看板卡 emoji 热区（agent 卡现状对照 + Q2 非 agent 卡变体开关）+ 新建 Agent 弹窗顶部 PageIconSlot 式 emoji 槽（随 `AgentLaunchRequest.emoji` 创建链路）；picker 与右键搜索词编辑器 1:1 镜像真实组件；关联任务 .trellis/tasks/11-30-emoji-external-surface｜镜像源：overview-board.tsx, overview-add-agent-modal.tsx, emoji-picker.tsx, commontext-page-icon.tsx
- `overview-dashboard/overview-kanban/` — 
- `overview-dashboard/tab-group-more-actions/` — 同步状态：▲ 设计活跃（2026-11-24，等 nita 拍板）｜**Overview 分区模型**：用「打开的 Tab / 更多 Tab（默认折叠一行入口）」两段替代右上角「本次打开的 Tab」过滤按钮；配套组头右键「收藏到更多 / 查看更多」+ Tab 栏「更多」下拉「★ 已收藏」分区；含三视图影响矩阵与 D1–D6｜镜像源：session-overview.tsx, overview-tab-groups.ts, overview-board.tsx, session-overview-model.ts, tab-more-menu.tsx, tab-more-model.ts, tab-collapse-state.ts, emain/tab-collapse-store.ts

## persona
- `persona/` — 同步状态：▲ 设计活跃（未实现）｜设计文档 `design/plans/persona-system.md`（人设系统：右键创建向导 / 🎭 悬浮登场 / 人设名册 Block / 渐进披露 L0-L1-L2）

## tabs-shell-launch
- `tabs-shell-launch/block-sidebar/` — 同步状态：▲ 设计活跃（未实现）
- `tabs-shell-launch/env-launch-entry/` — 同步状态：◉ 已落地（阶段 2/3 进真实代码 + 阶段 4 的 OSC 10/11 应答根因修复）
- `tabs-shell-launch/inline-tab-add-menu/` — 同步状态：◉ 真实代码已落地（与本文原型存在两处行为差异，见末尾「与原型差异」）
- `tabs-shell-launch/move-block-modal-v3/` — 同步状态：● 已落地（菜单收敛 1 条 + 每行双图标 + New tab 置顶均已进 `tab-target-modal.tsx` / `blockframe-header.tsx` / `tab.scss`；v3 README 状态行待补）
- `tabs-shell-launch/move-block-modal-v4/` — 同步状态：▲ 设计活跃（未实现，等拍板）｜v4：目标粒度到「Tab 内具体位置（含内嵌标签块）」四种落点 + 中文词表「标签→标签页」12 key
- `tabs-shell-launch/quick-launch.html` — （单文件原型）
- `tabs-shell-launch/shell-settings/` — 同步状态：▲ 设计活跃（未实现）
- `tabs-shell-launch/tab-card-v2/` — 同步状态：◐ 部分落地（2026-11-02 起，变体 #4 v-notion 已进 `tab-info-card.tsx` 与 `info-card.scss`；其余 7 个变体仅作参考）
- `tabs-shell-launch/tab-agent-status/` — 同步状态：◐ 部分落地（2026-11-25，B/C/G 已实现）｜App Tab 显示每个 Agent 状态的七种编码：聚合计数 / 微头像栈 / 分段状态轨 / 状态轨+头像（推荐）/ 双层混合 / 激活展开 / 全量 chip；真实产品保留 B/C/G 与 Tab 右键全局设置，180px 宽度实验仅留在原型
- `tabs-shell-launch/widget-quick-launch/` — 同步状态：● 已落地（真实组件已实现）
- `vtabbar-sidebar/`（根目录，Tab/Shell 域） — 同步状态：▲ 设计活跃（未实现，待用户审批）｜垂直侧边栏重设计：可折叠 icon rail（48px）+ 点击展开内容面板（Tabs/Sessions/Agents/Files/常用文本/设置），深浅主题、Esc 收起、拖拽排序、运行中/待审批徽章，附「现状 vs 重设计」对照模式｜镜像源：frontend/app/tab/vtabbar.tsx, vtab.tsx, tabbar.tsx

## vcs
- `vcs/files-vcs-tree-status/` — 状态：**设计中（待确认）**，未改动任何真实代码
- `vcs/vcs-block-redesign/` — 同步状态：▲ 设计活跃（未实现）
- `vcs/vcs-block-tabs/` — 同步状态：● 已落地（真实组件已实现）
- `vcs/vcs-header-hover-panel/` — 同步状态：▲ 设计活跃（未实现）
- `vcs/vcs-repo-switcher/` — 同步状态：▲ 设计活跃（未实现）
- `vcs/vcs-repo-switcher-v2/` — 同步状态：◐ 部分落地
- `vcs/vcs-status-settings/` — 状态：**设计中（待确认）**，未改动真实代码
- `vcs/vcs-remote-sync-widget/` — 同步状态：◐ 部分落地（代码已实现，真机截图验证待做），Remote 区上游行 + Incoming/Outgoing 列表美化
- `vcs/vcs-history-graph/` — 同步状态：▲ 设计活跃（未实现），History tab 泳道提交图（节点连线 + ref 徽章 + 头像 + 展开文件），graph.js 纯函数布局算法可直接移植

## webview
- `webview/webblock-header-ux/` — 同步状态：▲ 设计活跃（2026-12-06，未实现；v2）｜Web Block Header + URL 栏重设计：**四方案对照**（A 智能文本 = 文件名加粗 + 路径中段省略 / B 分段 Omnibox = 根块 + 逐段 + 末段强调 / C 面包屑 = 段可点击跳目录 / D 页面身份 = 标题为主 + 地址退右侧）+ 共享「bar 底漆」（22px/6px 圆角/边框 hover 提亮/字体层级/焦点环/加载进度线）+ 无 homepage 不渲染 Home + file:// 语义动作 + hover 复制 URL｜三场景（本地报告 / 网页 / 加载中）× 240–1200px 宽度窄块降级 × 深浅主题，Playwright 冒烟无 console error｜镜像源：frontend/app/view/webview/webview.tsx, frontend/app/block/blockframe-header.tsx, frontend/app/block/block.scss, frontend/app/view/webview/webview.scss

## updater
- `updater/updater-flow/` — 同步状态：▲ 设计活跃（未实现）｜镜像源：frontend/app/tab/updatebanner.tsx, frontend/app/modals/about.tsx, emain/updater.ts

## _archive
- `_archive/meta/__REVIEW_GUIDE__.md`（历史审阅指南）
- `_archive/meta/vcs-block-redesign.root.html`（根目录重复快照）


## settings
- `settings-unified/` — 同步状态：▲ 设计活跃（2026-11-29，等 nita 拍板）｜**13 个设置面板统一「可视化 ⇄ 原始 JSON」双模式** + 逐面重设计：外壳分组侧栏 + 搜索 + 状态 chip、一份 model 两个视图双向同步、`file`/`projection`/`masked` 三种 JSON 语义、instant/draft 两种保存心智、每面板「高级 · N 个键」映射折叠；含主题预览、通知 toast 预演、Hero 存储条、Sync 传输卡渐进展开、Secrets 掩码 JSON｜验证：`verify-runs/settings-unified/smoke.mjs` 42 断言 PASS + inspector 0 FAIL｜镜像源：frontend/app/view/waveconfig/* + frontend/app/element/setting-card.tsx
- `settings-density/` — 同步状态：▲ 设计活跃（未实现）｜镜像源：frontend/app/view/waveconfig/*（waveconfig.tsx / agentnotifysettings.tsx / syncsettings.tsx 等）｜只覆盖 3 个面板的排版去密化，已被 `settings-unified` 全集化

## ui-ux-audit-batch（跨域审计批次）
- `ui-ux-audit-batch/` — 同步状态：▲ 设计活跃（未实现）｜10 项核心组件/页面 UI/UX 优化方案 + 可交互原型｜入口 `index.html`｜镜像源见批次 README
  - 01 TabBar / 02 Block 头部 / 03 Overview 看板时间线 / 04 AI Sessions / 05 Agent chip
  - 06 Files+目录树 VCS / 07 VCS diff+commits / 08 WidgetsBar / 09 CommonText / 10 Launcher+Settings
