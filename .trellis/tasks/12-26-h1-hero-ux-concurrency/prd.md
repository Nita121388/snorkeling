# PRD — Pack H1：Hero 悬浮止痛 + `agentrun` 并发上限根因修复（L59 / L61 / L63 / L64）

- Loop ID：`N72-1226-h1-hero-ux-concurrency`
- Trellis 任务目录：`.trellis/tasks/12-26-h1-hero-ux-concurrency`
- 隔离 Worktree：`E:\code\snorkeling-h1`（分支 `feat/pack-h1`，基线 `c7ff89d17`）
- 关联总设计：`design/plans/hero-gui-suite-redesign-2026-12-25.md` §2 Pack H1

## Goal

一次性修复 4 个高频 Hero 体验与并发痛点：
1. **L64 `E_CONCURRENCY_LIMIT (6)` 根因修复（`pkg/agentrun/`）**：
   - 将 `MaxConcurrent`（默认提高至 `10`）改为仅统计**真正活跃运行中**的 run（`StateQueued`/`StateSending`/`StateStreaming`），不再把早已完成回合的 `StateIdle` 热进程算进并发执行配额；
   - 新增独立常驻上限 `DefaultMaxResidentRuns = 16`（`cfg.MaxResident` 可配）：当总非关闭驻留数达到上限时，按最近活跃时间（`UpdatedAt` 最早）自动优雅关闭最老的 `StateIdle` run 释放子进程，再放行新 run；真撞并发上限时错误消息列出当前占用 runId/heroId/state。
2. **L59 Hero Bot 升格/续接 TUI 禁止静默回退新建（`hero-hover-companion.tsx` + `hero.tsx`）**：
   - `botSession == null` 时禁用「升格 TUI」按钮（附清晰 tooltip），绝不悄悄开新 TUI；
   - `AgentResumeCommand` 抛错时绝不自动调用 `onFallbackLaunchTui()` / `onLaunch(row)`，而是在面板顶部/错误条展示错误原因并提供两个显式按钮：「重试续接」与「改为新建 TUI」。
3. **L61 Hero Bot 发送框自适应增高 + 粘贴图片落盘引用（`hero-bot-chat.tsx`）**：
   - `<textarea>` 随 `draft` 的 `scrollHeight` 自动增高（`compact`：`34px..160px`；`full`：`48px..240px`），清空即缩回；
   - 接入 `onPaste` 复用 `frontend/app/commontext/commontext-paste-image.ts`（或最小包装）将剪贴板图片落盘并插入 Markdown 图片引用，纯文本粘贴零干扰。
4. **L63 钉住按钮去文字改图标（`hero-hover-companion.tsx`）**：
   - `data-testid="hero-hover-pin-btn"` 改为 `h-6 w-6` 纯图标按钮（`fa-thumbtack`，未钉住微旋转 `-rotate-45`、已钉住竖直高亮），保留 `aria-pressed` 与双态 `title`/`aria-label`。

## Non-Goals
- 不做运行中 Hero emoji 方块条与会话列表 Tab（留 Pack H2/H3）；
- 不碰 `frontend/app/tab/**`、`pkg/hub/**`、`loop/**`，不 commit。

## Acceptance Criteria
1. `go test ./pkg/agentrun/...` 全绿，含 `TestAgentRun_IdleDoesNotBlockConcurrency` 与 `TestAgentRun_EvictsOldestIdleAtResidentCap`（同时保留 `TestAgentRun_ConcurrencyLimit` 覆盖真运行态并发上限）。
2. `npx vitest run frontend/app/workspace/hero-hover-companion.dom.test.tsx frontend/app/view/hero/` 全绿：钉住按钮仅图标无文字 + `aria-pressed`；`resumeTui` 抛错不调 `onFallbackLaunchTui` 而显示显式错误与操作按钮；发送框多行增高 + 粘贴图片插入引用。
3. `npm run i18n:check` allowlist 外 0 / parity 0；`tsc --noEmit` 触及文件 0 错；`electron-vite build` exit 0。
