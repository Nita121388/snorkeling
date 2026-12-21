> 状态：▲ 评审候选稿（未合入根目录 `README.zh-CN.md`）
> 镜像源：`README.zh-CN.md`
> 配套方案：[readme-redesign-2026-12-21.md](./readme-redesign-2026-12-21.md)
> 说明：正式合入根目录 `README.zh-CN.md` 时，移除此评审头即可；文中图片与文档路径均按仓库根目录编写。

---

<p align="center">
  <a href="https://github.com/Nita121388/snorkeling">
    <img alt="Snorkeling Logo" src="./assets/snorkeling-icon.svg" width="180">
  </a>
</p>

<h1 align="center">Snorkeling（浮潜）</h1>

<p align="center">
  <strong>AI Agent 原生多代理终端工作台。</strong><br/>
  在同一个终端内完成 Codex、Claude Code、OpenCode、Pi、Gemini 的智能启动、实时监控、会话回溯、Hero 角色工作区、文件/Git/SVN 审阅、提示词库与持久化 SSH，让日常开发尽可能“足不出终端”。
</p>

<p align="center">
  <a href="https://github.com/Nita121388/snorkeling/releases"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/Nita121388/snorkeling?include_prereleases&label=Release&color=2ea44f"></a>
  <img alt="Platforms" src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-1f6feb">
  <a href="./LICENSE"><img alt="License" src="https://img.shields.io/github/license/Nita121388/snorkeling?color=6e7781"></a>
  <a href="https://nita121388.github.io/snorkeling/"><img alt="Docs" src="https://img.shields.io/badge/Docs-Snorkeling%20文档站-0969da"></a>
</p>

<div align="center">

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [한국어](README.ko.md)

</div>

<p align="center">
  <em>基于 <a href="https://github.com/wavetermdev/waveterm">Wave Terminal</a> 深度定制演进，为多 Agent 编程工作流而生。</em>
</p>

<!-- 📸 P0 必补头图：替换为真实截图 assets/readme/hero-workspace.png -->
![Snorkeling 工作台全景](./assets/readme/hero-workspace.png)

---

## 为什么选择 Snorkeling？

AI 时代的日常开发往往要同时盯多个终端 Agent（本地仓库 + 远程 SSH），还要频繁看文件、审 Diff、复用提示词、确认哪个 Agent 正卡在审批。

Snorkeling 把终端升级为一站式 **多 Agent 指挥工作台**：

| 能力维度 | 普通终端 | 原版 Wave | **Snorkeling** |
|---|---|---|---|
| 多 Agent 上下文启动（本地 & SSH） | 手动切目录输命令 | 手动启动 | **右侧 `Agent` 一键启动，自动继承终端与 Files 路径上下文** |
| 多供应商与账号隔离（`cc-switch`） | 全局环境变量冲突 | — | **按块隔离供应商配置（Codex / Claude / OpenCode / Pi / Gemini）** |
| 多 Agent 实时监控与时间线 | 来回切 Tab 肉眼盯 | — | **Session Overview 总控板、阶段着色时间线、块内标签状态灯、智能桌面通知** |
| 跨工具 AI 会话历史与恢复 | 散落各目录难以回查 | — | **统一 SQLite 索引 Sessions 中心：搜索、大纲、`#标签`、备注、一键恢复** |
| 持久化角色工作区与定时调度 | 零散脚本维护 | — | **Hero 人设系统（`CHARTER.md` + `MEMORY/`）与 Cron 定时 Agent 任务** |
| 面向外部 Agent 的控制面（`wsh` & MCP） | 无 | 基础工作区 CLI | **默认拒绝的 `observe / data / launch` 权限模型、渐进式读取与 `session watch`** |
| 内置 VCS、Diff、提示词库与笔记 | 切回外部 IDE | 编辑器与预览 | **Git/SVN VCS + 可视化 Diff/历史、Common Text 同步与审批门、内联 Markdown 笔记** |
| 日常主力体验打磨 | 参差不齐 | 深色主题 / 英文 | **Inline Tabs 块内多标签、三套主题、中英双语、一键数据目录迁移** |

---

## 核心能力

### 1. 多 Agent 智能启动与供应商隔离

告别重复开空白终端、手动 `cd` 以及不同 API 配置互相覆盖的烦恼。

- **智能上下文继承**：点击右侧栏 `Agent`，自动结合当前聚焦的本地终端、远程 SSH 会话与 `Files` 路径——上下文一致时直接命中启动，存在多个候选时弹出简洁选择器。
- **多工具 Profile 体系**：内置支持 **Codex**、**Claude Code**、**OpenCode**、**Pi**、**Gemini**，可通过 `settings.json` 中的 `agent:defaultprofile` 与 `agent:profiles` 灵活定制命令、模型与环境变量。
- **`cc-switch` 按块供应商隔离**：只读接入 `~/.cc-switch/cc-switch.db`，按单个 Agent 块注入独立配置与环境变量，互不污染全局配置。
- **自动会话续接**：自动记录区块关联的 Provider 与 Session ID（兼容 Windows PowerShell / CMD 输出格式），重开或恢复更可靠。

<!-- 📸 P1 推荐图：Agent 启动器 & cc-switch 供应商选择 -->
![Agent 启动与供应商隔离](./assets/readme/agent-picker.png)

---

### 2. 多 Agent 实时总控台

并行跑多个 Agent 时，一眼看清谁在思考、谁在跑命令、谁已完成、谁在等你点批准。

- **Session Overview 总览面板**：跨 Tab 聚合当前工作区所有活跃 Agent 区块，随时查看进展并一键跳转定位。
- **阶段着色活跃时间线**：工作时段按阶段直观区分——**思考**、**Shell 命令**、**等待批准**与**工具执行**。
- **轻侵入状态灯**：实时状态圆点直达 **Inline Tabs** 与区块头部，状态切换自动亮起未读提示。
- **智能原生桌面通知**：针对 `done`（完成）与 `blocked`（阻塞待批）事件触发系统通知，支持**系统空闲检测**（你正在打字时不打扰）与**冷却窗口合并**（多个完成事件自动汇总为一条通知）。

<!-- 📸 P0 必补图：Session Overview 面板 + 阶段着色时间线 -->
![Session Overview 与阶段时间线](./assets/readme/session-overview.png)

---

### 3. 统一 AI Sessions 历史中心

把分散在不同 AI 编程工具里的本机历史会话统一收拢，随时检索、整理、一键续写。

- **跨工具聚合**：统一浏览 **Codex**、**Claude Code**、**OpenCode**、**Pi** 本机会话，并支持配置声明的自定义 SQLite Provider；所有标注与索引存放在 Snorkeling 独立数据目录中，不改动原始会话文件。
- **高速检索与时间戳查询**：基于优化后的 SQLite 索引与命中即停的流式全文搜索，同时支持 ISO 8601 与 Unix Epoch 前缀时间匹配。
- **长对话快速定位**：自动按用户提问生成**对话大纲（Outline）**点击即跳；支持按需展开 Tool Calls、折叠长消息与单条复制。
- **整理与一键恢复**：支持自由文本 **Note**（内联 `#tag` 标签）、星标收藏、按来源/项目/Hero 筛选、二次确认软删除，以及在原项目目录一键 **Resume** 恢复会话。

> *当前范围为本机会话文件，远程 SSH 主机会话浏览属于后续扩展方向。*

<!-- 📸 P0 必补图：AI Sessions 历史列表 + 详情 + 对话大纲 -->
![统一 AI Sessions 历史中心](./assets/readme/ai-sessions.png)

---

### 4. Hero 角色人设与定时 Agent 任务

从一次性的临时对话，升级为可沉淀记忆、可自动值守的持久化 Agent 协作体系。

- **Hero 角色系统**：为长期高频角色（如代码评审、文档维护、发布助手）创建独立工作目录，包含人类维护的 `CHARTER.md`、结构化 `MEMORY/`（`facts` / `lessons` / `journal` / `inbox`）、隔离 `work/` 与自动生成的 `HEROES.md` 名册。支持从侧栏 `Hero` 快捷启动，并在 AI Sessions 中按 `🎭 Hero` 自动归组。
- **Scheduled Tasks 定时任务**：通过侧栏定时任务面板或 `wsh scheduledtask` 创建基于 Cron 的周期性 Agent 任务，内置可读化周期说明与运行记录留痕。

<!-- 📸 P1 推荐图：Hero 名册视图（可按需再附 scheduled-tasks.png） -->
![Hero 角色名册](./assets/readme/hero-roster.png)

---

### 5. 面向外部 Agent 的控制面（`wsh` CLI + MCP）

运行在 Snorkeling 内部或外部的编排 Agent，可以通过受控接口安全感知与操作工作台，无需直接碰内部数据库。

```mermaid
flowchart LR
    A["外部 Agent / 自动化脚本<br/>(wsh CLI 或 MCP)"] --> B["作用域权限闸门<br/>(默认拒绝: observe / data / launch)"]
    B --> C["wavesrv RPC 控制面"]
    C --> D["实时感知与事件订阅<br/>(info / users / turns / wait / watch)"]
    C --> E["Agent 生命周期与区块控制<br/>(launch / send / resume / refresh)"]
    C --> F["结构化数据与审批门<br/>(Card Patch / Hero / CommonText 审核)"]
```

- **默认拒绝的权限模型**：细粒度 `observe` / `data` / `launch` 作用域白名单授权，配合基于发现文件的 Token 机制，应用重启后无需全部重签。
- **渐进式会话读取**：四层单会话点查（`session info` → `users` → `turns` → `turn`），带硬上限保护，避免单次调用撑爆上下文。
- **进程级协同原语**：`wsh session live --json`、`wsh session wait`（最长 30 分钟且退出码语义明确）以及支持 include / `!` 排除选择器的 `wsh session watch`。
- **安全写入与 Windows UTF-8 友好**：卡片与 Hero 写入默认 dry-run 并要求 `--expected-hash` 防并发覆盖；全系文本入口支持 `--send-file` / `--text-file` / `--prompt-file` / `--message-file`（`-` 表示 stdin），彻底规避 Windows argv 中文与 Emoji 乱码。

```sh
# 查看实时运行中的 Agent 并等待里程碑事件
wsh session live --json
wsh session wait <sessionKey> --timeout 600000

# 通过文件或 stdin 安全发送 UTF-8 中文提示词
wsh agent send <blockId> --send-file prompt.md

# 由 Agent 提交常用提示词草稿（落入待批准区，人工点 ✓ 后生效并同步）
wsh data create --title "PR 审查清单" --text-file checklist.md --tags review
```

---

### 6. 足不出终端的全栈开发工作台

围绕 Agent 工作的每一个高频动作——看文件、审 Diff、管提示词、记笔记、排布局——都打磨到位。

- **Git / SVN 版本控制**：独立 `VCS`、`File Diff`（并排/内联）、`File History`、`Repo Commits` 区块，本地与远程 SSH 仓库均可用；支持勾选提交、Fetch/Pull/Push、SVN Update 以及从历史记录直开 Diff。
- **增强 Files 与 `Copy Context`**：自然排序目录树、定向打开目标（`🧭 ← → ↑ ↓`）、`Open VS Code Here`、选中文本搜文件，以及 `🪧 Copy Context`（一键复制绝对路径 + 行号 + Markdown 代码块，直接贴给 Agent）。
- **Common Text 常用提示词库**：支持搜索、标签、组合发送弹窗、多端同步，以及针对 Agent 创建草稿的行内**人工批准/拒绝闸门（`✓` / `✗`）**。
- **内联 Markdown 笔记**：独立 `Note` 区块支持双击内联编辑、`/` 斜杠命令、`::` 表情选择、有序列表自动重排与大纲跳转。
- **工作台体验打磨**：区块内 **Inline Tabs**、区块最小化悬浮抽屉、`Move Tab to New Window`、Web 块动态网页图标与标题、**Dark / Light / Monochrome** 主题可视化切换、**简体中文 / English** 双语界面，以及带 `VACUUM INTO` 快照校验与失败自动回滚的**一键数据目录迁移**（`设置 → 数据位置`）。

<!-- 📸 P1 推荐图：VCS + Diff + Common Text / Note 同屏展示 -->
![足不出终端开发工作台](./assets/readme/dev-workbench.png)

<!-- 📸 P2 可选图：Dark / Light / Monochrome 三主题对比（如有补图可取消注释）
![三套主题对比](./assets/readme/themes-showcase.png)
-->

---

<details>
<summary><strong>面向主力高频使用的工程与性能优化（点击展开）</strong></summary>

- **启动包瘦身**：Monaco / Shiki 脱离入口静态闭包（`31.52MB → 10.62MB`），重型视图按需懒加载。
- **大体积会话库优化**：AI Sessions SQLite 索引重构（删除重复索引、user 部分索引缩小约 95%），全文搜索流式判定命中即停。
- **低后台开销**：目录列表虚拟化、终端热更新路径收敛、隐藏标签定时器休眠、`sysinfo` 零订阅停采、RPC 反射结果缓存。
- **中文输入法打磨**：IME 合成守卫统一收敛到 `keyutil` 并覆盖全输入面，合成期按键不再被吞。

</details>

---

## 继承自 Wave Terminal 的底层底座

Snorkeling 完整保留并延续了 [Wave Terminal](https://github.com/wavetermdev/waveterm) 的优秀地基：

- **持久化 SSH 会话**：网络波动或应用重启后自动重连并恢复会话状态。
- **自由拖拽区块布局**：终端、编辑器、文件预览、内置浏览器、监控面板任意分屏、拖拽与单块全屏。
- **内置 Monaco 编辑器与富预览**：直接编辑远程文件，内联预览 Markdown、图片、视频、PDF、CSV 等。
- **Wave AI（自带 Key 与本地模型）**：上下文感知终端助手，支持 OpenAI、Claude、Gemini、Azure、Ollama、LM Studio 等。
- **系统原生密钥存储与 `wsh file`**：安全保存凭据，在本地与远端主机间无缝同步文件。

---

## 安装与系统要求

请直接前往 **[GitHub Releases](https://github.com/Nita121388/snorkeling/releases)** 下载对应平台的 Snorkeling 安装包（后续更新通过 GitHub Releases 自动推送）：

- **macOS**：`.dmg`（Apple Silicon `arm64` / Intel `x64`）
- **Windows**：`.exe` 安装程序（`x64`）
- **Linux**：`.AppImage` / `.deb` / `.rpm`（`x64` / `arm64`）

### 最低系统要求

| 组件 | macOS | Windows | Linux |
|---|---|---|---|
| **Snorkeling 客户端** | macOS 11+（`arm64`, `x64`） | Windows 10 1809+（`x64`） | glibc 2.28+（`arm64`, `x64`） |
| **`wsh` 辅助程序** | macOS 11+（`arm64`, `x64`） | Windows 10+（`x64`） | Kernel 2.6.32+（`x64`）/ 3.1+（`arm64`） |

> **提示——系统盘空间紧张？** 打开 **设置 → 数据位置**（`app:datadir`），可一键将 AI Sessions 索引、应用数据与 Electron 用户目录安全迁移到其他磁盘，全程完整性校验，异常自动回滚。详见 [数据目录与迁移文档](https://nita121388.github.io/snorkeling/datadir)。

---

## 文档与资料

### Snorkeling 文档站

- [Snorkeling 特性总览](https://nita121388.github.io/snorkeling/snorkeling-features) · [Agent 工作流](https://nita121388.github.io/snorkeling/agent-workflow) · [AI Sessions](https://nita121388.github.io/snorkeling/ai-sessions) · [Agent 通知](https://nita121388.github.io/snorkeling/agent-notifications)
- [cc-switch 供应商配置](https://nita121388.github.io/snorkeling/cc-switch) · [版本控制](https://nita121388.github.io/snorkeling/version-control) · [数据目录与迁移](https://nita121388.github.io/snorkeling/datadir) · [wsh 参考手册](https://nita121388.github.io/snorkeling/wsh)

### 仓库工程文档

| 文档 | 内容范围 |
|---|---|
| [项目章程](./docs/project/snorkeling-project-charter.md) | Fork 目标、边界约束与基线需求 |
| [Agent Control Surface (EN)](./docs/project/agent-control-surface.md) | `wsh` / MCP 读写契约、渐进式读取与卡片补丁机制 |
| [Hero 系统实现事实](./docs/project/hero-system.md) | Hero 数据模型、名册、记忆纪律与 AISessions 集成 |
| [Agent 配置说明](./docs/project/agent-config.md) | Profile 配置与上下文启动解析 |
| [AI Sessions 设计与实现](./docs/project/ai-sessions.md) | 会话索引、Provider 适配与元数据存储 |
| [CI/CD 与发布流程](./docs/project/ci-cd-release.md) | 三平台 GitHub Actions 自动构建与发版链路 |
| [上游同步手册](./docs/project/upstream-sync-playbook.md) | 持续跟进 `wavetermdev/waveterm` 上游更新的同步规范 |

---

## 从源码构建与本地开发

先安装 **Git** 与 **Node.js 22.12+**，在仓库根目录执行（完整构建说明见 [BUILD.md](./BUILD.md)）：

```sh
npm run setup
npm run dev
```

- `npm run setup` 会将固定版本的 Task、Go 与 Zig 工具链安装到仓库 `.tools/` 目录，不修改系统 `PATH`。
- `npm run dev` 启动环境隔离的开发实例，运行数据保存在 `.runcfg/`。
- 启动第二个隔离实例：
  ```sh
  npm run dev -- --profile review --vite-port 51742
  ```
- 启动带 Electron CDP 调试端口的实例（用于 UI 检视）：
  ```sh
  npm run dev:cdp
  ```

---

## 贡献、致谢与许可证

- **反馈与贡献**：欢迎在 [Nita121388/snorkeling/issues](https://github.com/Nita121388/snorkeling/issues) 提交问题与建议，参与开发请参阅 [CONTRIBUTING.md](./CONTRIBUTING.md)。
- **上游致谢**：Snorkeling 是基于 Command Line Inc 开源的 [Wave Terminal](https://github.com/wavetermdev/waveterm) 衍生的独立定制项目；图标采用 Twemoji 潜水面镜（`🤿`，`1f93f`，源文件见 [`assets/snorkeling-icon.svg`](./assets/snorkeling-icon.svg)）。
- **开源协议**：本项目基于 [Apache-2.0 协议](./LICENSE) 发布。第三方依赖许可信息见 [ACKNOWLEDGEMENTS.md](./ACKNOWLEDGEMENTS.md)。
