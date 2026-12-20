# PROTOTYPE · Hero × CommonText 联邦数据驱动中枢（data-driven-hub）

> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/commontext/commontext-compose-modal.tsx, pkg/commontextstore/commontext_store.go, pkg/agentdata/patch.go, frontend/app/view/hero/hero.tsx, frontend/app/workspace/hero-launch-window.tsx, pkg/agentrun/types.go
> 最后同步：2026-12-19

## 一句话

验证 Snorkeling 的**双核终局形态**：
- **Hero（右侧活的执行层）**：从纯 Session 启动器演进为常驻 Bot（默认走 `pkg/agentrun` 后台静默接话），同时保留一键 **「↗ 打开 TUI 会话」** 升级为传统工作区终端块的双模式能力；
- **CommonText（联邦数据驱动中枢）**：作为统一的数据驱动中心（`RECORDS + SCHEMA + SOURCES + VIEWS + ACTIONS`），**不接管各项目原文件**，而是通过联邦数据源挂载查询项目内的 `INBOX.md` 与 Hero 的纯 Markdown 档案，统一投影为 **审批中心 / 跨项目 Inbox / 角色总览 / Note / Text / 联邦数据源**，并支持 **Agent 提议挂载新源与建新视图** 及 **数据动作反向驱动 Hero 执行**。

## 打开方式

- 零构建、零依赖，浏览器直接打开 `index.html`（`file://` 或 HTTP 均可）。
- 右侧 WidgetsBar 完整保留 `hero`（Bot 双模式抽屉）、`text`（0.5 秒极速常用文本浮窗）、`note` 与 `中枢` 入口。

## 建议按这 5 条链路亲手点一遍

1. **统一审批中心（唯一审批口）**：默认落地在 `⚡ 审批中心`，汇总了 4 类真实来源（Hero 记忆提议、运行门禁、CommonText Agent 待批卡、高风险清理动作）。可切换 `☰ 列表审批` 与 `🃏 牌桌逐条拍板`；每张卡都展示原文件位置与写回 diff，点「批准/放行」后右侧 `hero`/`text`/`中枢` 徽标同步减 1，审计链自动留痕，并唤醒对应 Hero 后台执行。
2. **跨项目 Inbox（不接管原文件）**：切到 `📥 跨项目 Inbox`，一次看到 `E:/code/snorkeling/INBOX.md`、`E:/code/hnode-demo/docs/INBOX.md` 与 Hero 档案的聚合记录，支持按项目/数据源筛选、一键「交给 Hero 处理」（原地回写 + 唤醒 Hero）与「存入 Note」。
3. **Agent 建立与驱动（核心亮点）**：点击顶部紫色按钮 **「🤖 Agent 提议挂载项目源 + 建视图」** → 审批中心出现挂载提议 → 点击「批准挂载 & 启用视图」→ 联邦数据源自动多出 `vault-notes/INBOX.md`（原文件不动），左侧导航动态长出 **「🚀 发版检查单」** 视图；切进去点「驱动 Hero 跑预检」即可观察数据反向唤醒右侧 Hero。
4. **Hero Bot ↔ TUI 双模式**：点击右侧 WidgetsBar 的 `hero` 图标 → 直接在抽屉里发消息（后台 `agentrun` 静默回复）或处理内嵌审批卡；再点右上角 **「↗ 打开 TUI 会话」** 展开传统 agent/model/注入工作目录配置，点「打开 TUI 块」即可在工作区真实生成该 Hero 的 TUI 会话块。
5. **Text 极速浮窗 & Note 视图 & 数据视角**：点击右侧 `text` 图标体验 0.5 秒轻量搜插（含与审批中心同步的 PendingReview 卡片）；切到 `🗒 Note 笔记` 可编辑 Markdown 并 `@Copilot` 派发；点右上角 **「数据 & Schema」** 可查看底层统一表、动态扩展的 Schema 与完整回写审计链。

## 自动化自检与截图

```bash
node design/prototypes/commontext/data-driven-hub/probe.mjs
```

验证截图：
- `shot-approval.png` — 审批中心（4 类审批源统一收口 + 原文件写回 diff）
- `shot-deck.png` — 牌桌逐条拍板（拟物卡堆 + 右下幽灵序号 + 键盘快捷键）
- `shot-inbox-federated.png` — 跨项目联邦 Inbox（不接管原文件，跨仓库聚合查询）
- `shot-studio.png` — 角色总览（Hero 双执行态、信任预算进度条）
- `shot-sources.png` — 联邦数据源（蓝点 = 外部原文件、绿点 = 内置托管）
- `shot-note.png` — Note 视图（编辑 / Markdown 预览双模式）
- `shot-hero-bot-drawer.png` — 右侧 Hero Bot 双模式抽屉（对话 + 内嵌审批 + TUI 启动开关）
- `shot-agent-extension.png` — Agent 提议挂载项目源获批后动态长出「🚀 发版检查单」视图 + 数据/Schema 视角

## 样式总纲（styles.css 头部注释同步维护）

1. **够用的最弱分隔**：留白 > 分割线 > 底色 > 外框，从轻到重；静态信息块只用底色，外框只留给可整体操作的对象（记录卡、牌桌卡、模态、可点行/片、终端块、选择器）。
2. **位置承担含义**：类型在左上、时间/版本在右上、状态徽标在标题行右侧、动作沉底。
3. **信息组块**：短小同类合并一行，长内容单独占行。
4. **组件匹配信息类型**：比例用进度条，计数用等宽数字，归属/状态用 6px 彩点 + 中性文本，只有风险（warn/danger）才允许文字着色；主操作浅色实底、次操作幽灵、危险红字。
5. **间距体系**：4 的倍数 token（`--sp-1` 4px … `--sp-8` 32px），嵌套越深越紧、关系越近越紧；圆角 token `--r-1…--r-5`（4/6/8/10/12）。
