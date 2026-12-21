# 设置 · 插件与 Hook 中心 × 能力驱动多 Agent GUI 对话（交互原型）

> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/view/waveconfig/agentpluginshooks/, frontend/app/view/aisessions/chat-composer.tsx, frontend/app/view/aisessions/chat-capabilities.ts, frontend/app/workspace/hero-launch-window.tsx, frontend/app/workspace/hero-hover-companion.tsx
> 最后同步：2026-12-21
> 对应设计文档：design/plans/agent-plugins-hooks-multichat-2026-12-21.md

---

## 本原型演示什么

单文件零外链交互原型（`index.html`），完整覆盖三大核心界面且**状态双向联动**：

1. **⚙️ 设置 · 插件与 Hook 中心**（嵌入真实 `WaveConfigView` 左侧导航结构）：
   - **Agent 插件注册表**：内置 5 家（Antigravity / Codex / Pi / Claude Code / OpenCode）+ 外部插件（Cursor CLI 待信任「先审后挂」、Aider ACP 摘要漂移 `trust_stale`、一键模拟发现 Gemini CLI），5 切片能力点阵、SHA-256 审查信任弹窗、右侧详情抽屉（含 `manifest.json` 源码）。
   - **托管 Hook 足迹**：精确到宿主文件路径、版本漂移（`v24 → v25`）、**交互式 Unified Diff 预览**、自动备份安装/升级、二次确认干净卸载。
   - **实时探针与日志**：按 Agent 发送 **Ping 探针**（模拟真实脚本执行与往返耗时 ms）、筛选与展开 JSON/stderr 载荷、复制诊断包。
   - **工作流钩子**：与系统 Hook 清晰分层，展示 `onSessionDone` / `onAskUser` 联动 CommonText 牌桌与 Hero 唤醒（带 `TriggerDispatcher` 防乒乓冷却与 Dry-Run 模拟触发）。
2. **💬 多 Agent GUI 对话（能力驱动预览）**：
   - 按优先级排布：**Antigravity → Codex → Pi → Claude Code → OpenCode → Cursor CLI（外部 ACP 插件）**；
   - 切换 Agent 时，能力矩阵条与底部 Paseo 风格 `ChatComposer` 实时按 `Capabilities` 显隐/降级控件；
   - 支持实时发送流式回复、模拟工具调用与 **`AskUser` 高危授权 → 一键转发 CommonText 审批牌桌**；
   - **跨视图状态联动**：在设置页「信任并启用 Cursor CLI」后，切到 GUI 对话页即可立刻启用 Cursor CLI 试聊。
3. **🦸 Hero 悬浮直聊（`hero-hover-ux` 方案 A）**：
   - 悬浮/点击右侧 WidgetsBar `Hero` 图标展开右浮层 `picker-a` 与左侧伴随面板 `panel-a`（含 8px 共享悬停安全走廊）；
   - **无需进入 Hero 详情页**，直接在 `panel-a` 内真实对话（聚焦自动钉住防误关）、切换 `审批` Tab 批准提案（实时回写对话流并清零行上 `⚡N` 徽标）、读 `通知`、切换驱动 Agent（Antigravity / Codex / Pi），以及一键 `🖥 升格 TUI`。

## 如何打开

直接用任意浏览器打开本目录下的 `index.html`（无 CDN、无构建步骤、完全离线可用）。
