<p align="center">
  <a href="https://github.com/Nita121388/snorkeling">
	<picture>
		<source media="(prefers-color-scheme: dark)" srcset="./assets/snorkeling-icon.svg">
		<source media="(prefers-color-scheme: light)" srcset="./assets/snorkeling-icon.svg">
		<img alt="Snorkeling Logo" src="./assets/snorkeling-icon.svg" width="220">
	</picture>
  </a>
  <br/>
</p>

# Snorkeling（基于 Wave）

<div align="center">

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [한국어](README.ko.md)

</div>

[![FOSSA Status](https://app.fossa.com/api/projects/git%2Bgithub.com%2Fwavetermdev%2Fwaveterm.svg?type=shield)](https://app.fossa.com/projects/git%2Bgithub.com%2Fwavetermdev%2Fwaveterm?ref=badge_shield)

> 本文件为社区简体中文版本，最新英文内容请参阅 [README.md](README.md)。

## Snorkeling 定制开发重点

- 本仓库基于官方 `wavetermdev/waveterm` 持续定制维护，主开发分支为 `main`（默认分支）；归档分支：`archive/upstream-main`（上游镜像）、`archive/refactor-snorkeling`（历史开发线）。上游同步通过 `upstream` remote。
- 产品目标：尽可能让核心流程“足不出 Terminal”（打开、编辑、对比、提交、启动 Agent）。
- 品牌资源：Snorkeling 图标采用 Twemoji 潜水面镜（`🤿`，`1f93f`），仓库源文件为 [`assets/snorkeling-icon.svg`](./assets/snorkeling-icon.svg)。

**Agent 工作流**

- 右侧导航独立 `Agent` 入口；启动同时考虑终端上下文与当前聚焦的 Files 路径——一致时自动命中直接启动，不一致时弹选择器供选择。
- 支持 Agent Profile 配置（`agent:defaultprofile`、`agent:profiles`）与会话自动续接。
- 外部 Agent 控制面：`wsh` CLI 与 MCP 工具可 launch/send/resume，observe/data scope 模型默认拒绝、显式白名单授权。
- Hero Bot（双模式）：常驻无头对话抽屉，由 `pkg/agentrun` 驱动，支持三阶段连续性（热复用 -> 冷会话恢复 -> CHARTER+摘要重建），并可一键通过 `AgentResumeCommand` 升级为交互式 TUI 区块（`pkg/hero/thread.go`、`frontend/app/view/hero/hero-bot-chat.tsx`）。
- 联邦式数据驱动 Hub：CommonText 内置多视图 Hub（圆桌审批台、审批列表、跨项目收件箱、笔记、Hero Studio、数据源），只查询外部项目的 `INBOX.md` 而不接管其所有权，执行哈希锁定的原地回写，强制 `schema_mount` 审批闸门，并以防乒乓冷却触发 Hero 唤醒（`pkg/hub`、`frontend/app/commontext/hub/`）。
- 外部插件体系：agent 插件带 Manifest v1、安装级信任门禁与 ACP sidecar 生命周期，并自带零配置示例闭环 `echo-acp`（`pkg/agentplugin/manifest.go`、`pkg/agentplugin/trust.go`、`pkg/agentplugin/acp_sidecar.go`）。
- Hook 引擎：声明式工作流规则 + 设置页「插件与 Hook 中心」（`pkg/agenthook/workflow_runner.go`、`frontend/app/view/waveconfig/agentpluginshooks/plugins-tab.tsx`）。
- 人在环内容审批：agent 创建的 CommonText 卡片带 Pending review 徽章、批准后才同步；agent AskUser 权限请求落圆桌审批台，批准/拒绝双向回写（`pkg/commontextstore`、`pkg/hub/adapter_askuser.go`）。
- 声明式 `hub:views` 数据视图：先审后挂，仅桌面 UI 可批准——agent 不能自审自挂（`pkg/hub/views.go`）。
- 内置晨报 Hero：06:50 每日跨仓脉冲模板，`wsh hero morning-brief install` 一键安装（`pkg/hero/morningbrief.go`）。

**AI Sessions**

- 右侧导航独立 `Sessions` 入口，浏览本机 Codex、Claude Code、OpenCode、Pi 会话历史，并支持配置声明的 SQLite provider。
- 支持搜索、来源筛选、新旧排序、对话大纲、备注、标记、删除二次确认与恢复会话。
- 搜索同时匹配时间戳（ISO 8601 / epoch 前缀）；会话概览时间线按阶段（思考 / 命令 / 待批准）给 working 段着色。
- 会话搜索可选启用 FTS5 trigram 预筛选（构建加 `-tags sqlite_fts5`；默认构建自动回落既有扫描路径，行为不变）（`pkg/aisessions/fts5_index.go`）。
- 设置页「数据位置」维护行：占用显示 + 会话索引一键 VACUUM（实测 -44%）（`pkg/wshrpc/wshserver/session_commands.go`）。
- 当前范围是本机会话文件，远程主机会话浏览是后续扩展方向。

**文件与版本控制**

- 支持定向打开目标（`🧭`、`←`、`→`、`↑`、`↓`），文件/目录可在目标区块打开。
- 编辑器与 Diff 视图支持 `🪧 Copy Context`（绝对路径 + 行号 + 代码片段）；Files 右键菜单支持 `Open VS Code Here`（本地连接）。
- 独立 `VCS`、`File History`、`File Diff` 区块：并排/内联可视化 Diff、从历史记录直接打开 Diff、仓库路径/链接复制与跳转远程仓库。

**输入与可用性**

- IME 合成守卫收敛到 `keyutil` 并覆盖各输入面，合成期按键不再被吞。
- 支持 `Move Tab to New Window`（将当前 Tab 弹出到新窗口）。

**性能与稳定性**

- 入口 chunk 布局治理：Monaco/shiki 脱离入口静态闭包（31.52MB → 10.62MB），重型视图懒加载。
- 目录列表虚拟化、终端热更新路径缩窄、隐藏定时器休眠。
- AI Sessions SQLite 索引整改：删重复索引、user 索引改部分索引（约 -95%），全文搜索流式判定命中即停。
- 后端降 CPU：sysinfo 零订阅者停止采集、RPC 反射结果缓存。
- 数据位置迁移向导：预检 + VACUUM INTO 快照复制 + 行数对拍 + 失败全量回滚（`pkg/datamigrate`）。

**wsh CLI 与集成**

- UTF-8 文本参数 flag（`--send-file` / `--text-file` / `--prompt-file` / `--message-file`，`-`=stdin）覆盖 agent / run / scheduledtask / ai 入口，非 ASCII 文本不再受 Windows argv 乱码影响。
- Session watch 支持 include / `!` 排除 selector 订阅进程级会话事件。
- `wsh block refresh` 原地重载 web 块（blockId 与 URL 均不变）。
- 外部 Agent 易用性：`wsh agent list --json`、`wsh session wait` 上限 30 分钟且退出码有文档说明。
- `wsh hub sources|list|act|propose-mount` 默认 dry-run；并为无头 Hero Bot 与 ScheduledTask 运行自动注入临时 `observe+data` 的 `SNORKELING_AGENT_TOKEN_FILE`（`cmd/wsh/cmd/wshcmd-hub.go`、`pkg/wshrpc/wshserver/headless_auth.go`）。
- 新无头入口：`wsh agent run`（后台运行：start/list/get/logs/send/abort/close）、`wsh agentstatus`、`wsh hero`、`wsh data create`、`wsh session annotate`（`cmd/wsh/cmd/wshcmd-agent-run.go`、`cmd/wsh/cmd/wshcmd-agentstatus.go`、`cmd/wsh/cmd/wshcmd-hero.go`、`cmd/wsh/cmd/wshcmd-data.go`、`cmd/wsh/cmd/wshcmd-session.go`）。

Wave 是一款开源、集成 AI 的终端应用，支持 macOS、Linux 和 Windows。它可与任意 AI 模型协作。你可以自行提供 OpenAI、Claude、Gemini 的 API Key，也可以通过 Ollama 与 LM Studio 运行本地模型，无需账号。

Wave 还支持持久化 SSH 会话：即使网络中断或应用重启，也能自动重连并恢复工作状态。你可以用内置图形编辑器直接编辑远程文件，并在终端内联预览文件内容。

### 界面预览

定制效果图（Snorkeling）：

![Snorkeling 定制效果图](./assets/snorkeling-custom-screenshot.png)

原始截图（Wave）：

![WaveTerm Screenshot](./assets/wave-screenshot.webp)

## 关键特性

- Wave AI：可读取终端输出、分析组件上下文并执行文件操作的上下文感知助手
- 持久化 SSH 会话：连接中断、网络切换、Wave 重启后自动重连并保留会话状态
- 灵活拖拽布局：自由编排终端块、编辑器、网页浏览器与 AI 助手
- 内置编辑器：支持远程文件编辑、语法高亮和现代编辑能力
- 丰富文件预览：支持 Markdown、图片、视频、PDF、CSV、目录等远程文件类型
- 块级全屏切换：任意块可快速全屏并一键回到多块布局
- 多模型 AI 聊天：支持 OpenAI、Claude、Azure、Perplexity、Ollama
- Command Blocks：按命令隔离与追踪输出
- 一键远程连接：完整访问远端终端与文件系统
- 本地安全密钥存储：使用系统原生后端保存 API Key 与凭据
- 高度自定义：标签页主题、终端样式、背景图片
- 强大的 `wsh` 命令系统：CLI 管理工作区并在会话间共享数据
- `wsh file` 文件互通：本地与远程 SSH 主机间复制和同步文件
- 本机 AI 会话浏览：支持 Codex 与 Claude Code 对话历史

## Wave AI

Wave AI 是具备工作区上下文感知能力的终端助手：

- **终端上下文**：读取终端输出与滚动缓冲，用于分析与调试
- **文件操作**：支持读写和编辑文件，带自动备份与用户确认
- **CLI 集成**：通过 `wsh ai` 在命令行中直接管道输出或附加文件
- **BYOK 支持**：支持 OpenAI、Claude、Gemini、Azure 等多家模型提供方
- **本地模型**：可使用 Ollama、LM Studio 及其他 OpenAI 兼容接口
- **免费 Beta**：体验优化期间提供 AI 额度
- **即将上线**：命令执行（需用户授权）

更多说明请参考 [Wave AI 文档](https://nita121388.github.io/snorkeling/waveai) 和 [Wave AI Modes 文档](https://nita121388.github.io/snorkeling/waveai-modes)。

Snorkeling 专属功能请见 [Snorkeling 文档站](https://nita121388.github.io/snorkeling/) 中的 [Snorkeling 功能](https://nita121388.github.io/snorkeling/snorkeling-features)、[Agent 工作流](https://nita121388.github.io/snorkeling/agent-workflow)、[AI 会话](https://nita121388.github.io/snorkeling/ai-sessions)、[版本控制](https://nita121388.github.io/snorkeling/version-control) 页面。

## 安装

Wave Terminal 支持 macOS、Linux 和 Windows。

各平台安装说明见 [Getting Started](https://docs.waveterm.dev/gettingstarted)。

也可直接从下载页安装：[www.waveterm.dev/download](https://www.waveterm.dev/download)。

### 最低系统要求

Wave Terminal 支持：

- macOS 11 及以上（arm64、x64）
- Windows 10 1809 及以上（x64）
- 基于 glibc-2.28 及以上的 Linux（Debian 10、RHEL 8、Ubuntu 20.04 等）（arm64、x64）

WSH 辅助程序支持：

- macOS 11 及以上（arm64、x64）
- Windows 10 及以上（x64）
- Linux Kernel 2.6.32 及以上（x64），Linux Kernel 3.1 及以上（arm64）

## 路线图

Wave 持续演进中。每个版本的目标会更新在 [ROADMAP](./ROADMAP.md)。

欢迎加入 [Discord](https://discord.gg/XfvZ334gwU) 或提交 [Feature Request](https://github.com/wavetermdev/waveterm/issues/new/choose) 提出建议。

## Snorkeling 项目文档

- 项目章程（中文）：[docs/project/snorkeling-project-charter.md](./docs/project/snorkeling-project-charter.md)
- Agent 配置（中文）：[docs/project/agent-config.md](./docs/project/agent-config.md)
- AI Sessions（中文）：[docs/project/ai-sessions.md](./docs/project/ai-sessions.md)
- CI/CD 与发布（中文）：[docs/project/ci-cd-release.md](./docs/project/ci-cd-release.md)
- 上游同步手册（中文）：[docs/project/upstream-sync-playbook.md](./docs/project/upstream-sync-playbook.md)

## 链接

- 官网 &mdash; https://www.waveterm.dev
- 下载页 &mdash; https://www.waveterm.dev/download
- 文档 &mdash; https://docs.waveterm.dev
- X &mdash; https://x.com/wavetermdev
- Discord 社区 &mdash; https://discord.gg/XfvZ334gwU

## 从源码构建

请查看 [Building Snorkeling](BUILD.md)。

### 开发快速上手

先安装 Git 与 Node.js 22.12 或更高版本，然后在仓库根目录执行：

```sh
npm run setup
npm run dev
```

`npm run setup` 会把固定版本的 Task、Go 与 Zig 工具链安装到仓库 `.tools/` 目录，不修改系统 PATH。`npm run dev` 使用该工具链，并把开发数据保存在 `.runcfg/`。

带显式 profile 与 Vite 端口再启动一个实例：

```sh
npm run dev -- --profile review --vite-port 51742
```

需要 Electron CDP 检视时使用预置调试入口：

```sh
npm run dev:cdp
```

它使用 `cdp` profile，并从 Vite 端口 `51742` 与 CDP 端口 `9222` 开始探测；启动器会自动跳过被占用的端口并打印实际地址，用打印出的值访问 `curl.exe .../json/version` 和 `inspect-electron-ui.mjs`。Profile 数据位于 `.runcfg/<profile>/`。加 `--strict-port` 可让端口冲突直接失败而不是自动切换。

## 贡献

Wave 使用 GitHub Issues 跟踪问题。

更多内容见 [贡献指南](CONTRIBUTING.md)，包括：

- [如何贡献](CONTRIBUTING.md#contributing-to-wave-terminal)
- [贡献规范](CONTRIBUTING.md#high-level-expectations)

### 赞助 Wave

如果 Wave Terminal 对你或你的团队有帮助，欢迎赞助项目开发和维护。

- https://github.com/sponsors/wavetermdev

## 许可证

Wave Terminal 基于 Apache-2.0 协议发布。依赖许可信息见 [ACKNOWLEDGEMENTS](./ACKNOWLEDGEMENTS.md)。
