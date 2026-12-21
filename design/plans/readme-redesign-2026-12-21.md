# Snorkeling README 优化设计方案

> 状态：▲ 设计活跃（未实现）
> 镜像源：`README.md`、`README.zh-CN.md`、`README.zh-TW.md`、`README.ko.md`
> 对应原型：无（配套渲染预览候选稿见 [readme-draft-en-2026-12-21.md](./readme-draft-en-2026-12-21.md) 与 [readme-draft-zh-CN-2026-12-21.md](./readme-draft-zh-CN-2026-12-21.md)）
> 创建日期：2026-12-21

---

## 1. 背景与现状诊断

当前根目录 `README.md`（及 `zh-CN` / `zh-TW` / `ko`）虽然已完成四语言一级结构对齐与断链清理，但整体仍停留在**“上游 WaveTerm 原版 README + 顶部贴一段定制更新摘要”**的过渡形态，无法体现 Snorkeling 经过半年多演进后的真实产品核心。

### 核心痛点清单

| 维度 | 当前现状 | 带来的问题 |
|---|---|---|
| **品牌与定位割裂** | 顶部标题为 `Snorkeling (Wave-based)`，但第 66–205 行完全回落为上游 Wave 的宣传文案（`Wave is an open-source...`、`Wave AI Free Beta`、`Sponsoring Wave`、Wave Discord/X/Roadmap） | 访客难以判断 Snorkeling 与 WaveTerm 的边界，缺乏独立产品心智 |
| **核心能力被埋没** | 亮点区偏内部研发周报口吻（如 `archive/upstream-main`、`31.52MB → 10.62MB`、`keyutil`、`sysinfo` 零订阅停采），而真正差异化的产品支柱（**多 Agent 总览与阶段时间线、Hero 角色人设、cc-switch 供应商隔离、Scheduled Tasks、Common Text 同步与人工审批门、Inline Tabs、三套主题、中英双语、一键数据目录迁移**）大多缺失或藏在一句话里 | 外部开发者看不出“为什么要装 Snorkeling 而不是普通终端 / 原版 Wave” |
| **配图严重过期** | `assets/snorkeling-custom-screenshot.png` 停留在 2026-05 早期版本（仍是绿色 Wave 图标，缺 Sessions / Hero / Common Text / Note / Scheduled Tasks / Overview / Inline Tabs），且下方仍展示原版 `wave-screenshot.webp` | 第一眼视觉无法传达最新能力，双图并列稀释品牌 |
| **下载与转化断链** | `Installation` 指向 `www.waveterm.dev/download`（上游官网），徽章仍是上游 Wave 的 FOSSA Shield | 想试用 Snorkeling 的用户会下错成原版 WaveTerm |

---

## 2. 产品定位重塑

### 一句话定位

- **English**:
  > **Snorkeling — The AI-Agent-Native Terminal Workbench.**
  > Launch, monitor, orchestrate, and resume Codex, Claude Code, OpenCode, Pi, and Gemini — alongside files, Git/SVN diffs, notes, and durable SSH — without leaving your terminal.
- **简体中文**:
  > **Snorkeling（浮潜）—— AI Agent 原生多代理终端工作台。**
  > 在同一个终端工作台内完成 Codex、Claude Code、OpenCode、Pi、Gemini 的智能启动、实时监控、会话回溯、Hero 角色工作区、文件/Git/SVN 审阅、提示词库与定时任务，让 AI 时代的日常开发尽可能“足不出终端”。

### 定位原则
1. **Snorkeling 是主角，WaveTerm 是致谢底座**：全篇以 Snorkeling 第一人称叙事；专门保留简短、体面的“继承自 Wave 的基础能力”与“上游致谢”段落，遵守 Apache-2.0 署名规范。
2. **先讲用户场景，再讲技术硬核**：首页主干突出“我能用它干什么”；性能指标与工程优化收进折叠区（`<details>`），既体现功底又不打断阅读节奏。
3. **只写已落地事实**：所有文案严格对齐当前代码库（`v0.14.6-beta.0.snorkeling.0.0.156` 及 `HANDOFF.md` / `docs/docs/`），不把未交付能力写成已上线功能。

---

## 3. 新版信息架构

```text
1. Hero 首屏
   ├─ Snorkeling Logo + 标题 + 一句话定位
   ├─ 语言切换（English | 简体中文 | 繁體中文 | 한국어）
   ├─ 本项目 Badges（GitHub Release / Platforms / License / Docsite）
   └─ 全景主图（hero-workspace.png）

2. Why Snorkeling?（Snorkeling vs 原版 Wave / 普通终端 对比表）
   └─ 8 行核心能力对照，10 秒看懂 Fork 价值

3. 核心能力（6 大支柱，图文结合）
   ├─ 3.1 多 Agent 上下文启动 & cc-switch 供应商隔离
   ├─ 3.2 多 Agent 实时总控台（Session Overview + 阶段时间线 + 智能通知）
   ├─ 3.3 统一 AI Sessions 历史中心（跨工具检索 + 大纲 + 笔记/标签 + 一键恢复）
   ├─ 3.4 Hero 角色人设系统 & Scheduled Tasks 定时任务
   ├─ 3.5 Agent-to-App 控制面（wsh CLI + MCP + 权限隔离 + Mermaid 架构图 + 最小命令示例）
   └─ 3.6 足不出终端开发工作台（Files / Git·SVN VCS / Common Text / Note / Inline Tabs / 主题与双语 / 数据迁移）

4. 工程品质与性能优化（可折叠 <details>）
   └─ 启动包瘦身、SQLite 索引与流式搜索、虚拟化、IME 守卫、后台降 CPU

5. 继承自 Wave Terminal 的底层底座（精简 5 条）
   └─ 持久化 SSH、拖拽布局、内置 Monaco 与富预览、BYOK/本地 Wave AI、原生密钥存储

6. 安装与系统要求
   ├─ 直接下载入口：GitHub Releases（macOS / Windows / Linux）+ 自动更新说明
   ├─ 最低系统要求（App + wsh）
   └─ 数据目录与一键迁移提示（app:datadir）

7. 文档索引与本地开发快速上手
   ├─ Docsite + docs/project/ 精选文档表
   └─ npm run setup / npm run dev / npm run dev:cdp

8. 上游致谢、贡献与许可证
   └─ 致谢 wavetermdev/waveterm、Snorkeling Issues/Contributing、Apache-2.0
```

---

## 4. 补图清单与拍摄规范

建议统一将新版 README 图片存放在 `assets/readme/` 目录，替换老旧的 `assets/snorkeling-custom-screenshot.png` 并移除 README 中对 `assets/wave-screenshot.webp` 的引用。

### 通用拍摄规范
- **窗口尺寸**：建议 `1600×1000` 至 `1920×1100`（16:10 或 16:9），保证文字清晰、侧栏完整、留白舒适。
- **界面语言**：若仅维护一套截图，推荐 **英文 UI**（兼顾 GitHub 国际访客与中文读者）；如后续有精力也可提供 `assets/readme/zh/`。
- **默认主题**：主图与功能图优先使用 **Dark 深色主题**（与终端工具审美一致），三主题拼图单独展示 Light / Monochrome。
- **脱敏要求**：关闭或遮盖真实 API Key、内网 IP/主机名、私人工作目录，尽量以 `snorkeling` 仓库本身作为演示项目。

### 图片明细表

| 优先级 | 文件路径 | 用途 / 对应章节 | 推荐构图与必露元素 |
|---|---|---|---|
| **P0 必补** | `assets/readme/hero-workspace.png` | 首屏全景头图 | 同一窗口内展示：① 左侧/中部 Files 或代码/Diff + 带 **Inline Tabs** 的终端块；② 右侧正在运行或刚完成任务的 **Agent 块**（Claude Code / Codex / Pi）；③ 最右侧完整露出新版 **WidgetsBar**（`terminal / agent / hero / files / sessions / text / note / web / scheduled tasks`）；④ 顶部 Tab 栏露出 Snorkeling 潜水面镜图标与 **Agent 状态圆点**。 |
| **P0 必补** | `assets/readme/session-overview.png` | 3.2 多 Agent 实时总控台 | 打开 **Session Overview** 面板，同屏显示 3–5 个不同状态的 Agent 会话，清晰展示**按阶段着色的 Timeline**（思考紫 / 命令青 / 待批准黄 / 工作蓝）以及状态徽章、跳转入口。 |
| **P0 必补** | `assets/readme/ai-sessions.png` | 3.3 AI Sessions 历史中心 | 左侧会话列表露出多种 Provider 图标（Codex / Claude Code / OpenCode / Pi）+ `#tag`/备注（或 Hero `🎭` 分组）；右侧露出消息详情 + **右侧对话大纲（Outline）** + 顶部 Resume / Note / Mark 操作栏。 |
| **P1 推荐** | `assets/readme/agent-picker.png` | 3.1 Agent 启动与供应商隔离 | 悬停或点击右侧 `Agent` 按钮展开启动浮窗，展示多 Agent Profile 列表与 **`cc-switch` 供应商芯片 / 上下文路径选择**。 |
| **P1 推荐** | `assets/readme/hero-roster.png` | 3.4 Hero 角色人设 | 打开 **Hero 名册视图**（或悬浮启动器），展示 2–4 个带 emoji、角色定位、模型配置的 Hero 卡片。 |
| **P1 推荐** | `assets/readme/scheduled-tasks.png` | 3.4 定时 Agent 任务 | 打开 **Scheduled Tasks** 管理界面，展示 2–3 条 Cron 定时任务（含人类可读周期描述与最近运行状态）。*（若想控制图片总量，可与 `hero-roster.png` 合并或只留 `hero-roster.png`）* |
| **P1 推荐** | `assets/readme/dev-workbench.png` | 3.6 足不出终端开发台 | 同屏展示 **VCS 变更面板 + File Diff 并排对比**，旁边打开 **Common Text 弹窗**（或内联编辑状态的 Markdown Note），体现“写、看、改、提、复用提示词”一站式完成。 |
| **P2 可选** | `assets/readme/themes-showcase.png` | 3.6 三主题展示 | 由 Dark / Light / Monochrome 三张同场景截图拼接成一张横向三联对比图（你只需提供三张原图，可用脚本自动拼接）。 |
| **自动生成** | 内置 Mermaid 图（无需截图） | 3.5 Agent 控制面 | 已直接写在候选稿中，展示 `External Agent / CLI / MCP → Scope Gate (observe/data/launch) → wavesrv RPC → Workspace & Data` 闭环。 |

---

## 5. 候选稿与评审要点

本次同步在 `design/plans/` 下生成了两份可直接预览渲染效果的完整候选稿：
- 英文主稿：[readme-draft-en-2026-12-21.md](./readme-draft-en-2026-12-21.md)
- 简体中文稿：[readme-draft-zh-CN-2026-12-21.md](./readme-draft-zh-CN-2026-12-21.md)

### 评审请重点确认
1. **叙事顺序与权重**：6 大支柱的先后顺序是否符合你最想打出去的卖点？（例如：`Hero`、`Common Text`、`Scheduled Tasks`、`Agent Control Surface` 的曝光权重是否合适？）
2. **图片档位**：确认采用 **3 张精简版（仅 P0）** 还是 **6–7 张完整版（P0 + P1）**；如果某些图决定不放，正式替换时移除对应图片位即可。
3. **四语言同步范围**：
   - 推荐方案：英文 + 简体中文评审定稿、补齐截图后，同批同步更新 `README.zh-TW.md` 与 `README.ko.md`，保持四文件 `##` 二级标题数与结构 100% 对齐。
4. **旧图处理**：正式上线新版截图后，建议移除 README 对 `assets/wave-screenshot.webp` 与旧 `assets/snorkeling-custom-screenshot.png` 的引用（旧文件是否删除可单独确认，避免影响历史文档链接）。

---

## 6. 正式落地验收清单（合入根目录 README 时执行）

- [ ] `assets/readme/` 下所有被引用的图片文件真实存在且非空、已脱敏
- [ ] 四份 README（`README.md` / `README.zh-CN.md` / `README.zh-TW.md` / `README.ko.md`）二级标题（`##`）数量与顺序完全对齐
- [ ] 无残留上游错误引导（下载页指向 `Nita121388/snorkeling/releases`，无上游 FOSSA/Sponsor/Wave AI Free Beta 误导）
- [ ] 全部站内相对链接与 Docsite 链接经校验无 404 / 断链
- [ ] Mermaid 图在 GitHub Markdown 渲染器下语法合法、无报错
- [ ] 上游 `wavetermdev/waveterm` 致谢与 Apache-2.0 协议完整保留
