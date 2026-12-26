# Snorkeling Subagent 操作指南 — Pack H1 (`N72-1226-h1-hero-ux-concurrency`)

> 执行角色：Snorkeling Pi Worker（`deepseek/deepseek-v4.1-flash`）
> **唯一允许工作目录**：`E:\code\snorkeling-h1`（独立 `git worktree`，分支 `feat/pack-h1`）
> **严禁触碰**：`E:\code\snorkeling` 主目录、`loop/**`、`.trellis/**`；**严禁执行 `git commit` / `git push` / `git checkout` / `git stash`**。

## 1. 精确任务拆解

### 子任务 1：L64 `pkg/agentrun` 并发上限修正 + Idle LRU 回收
1. 先阅读 `pkg/agentrun/types.go:75-100,185-205`、`pkg/agentrun/manager.go:108-245`、`pkg/agentrun/agentrun_test.go:475-520`。
2. 修改 `pkg/agentrun/types.go`：
   - `DefaultMaxConcurrentRuns = 10`（原 6）；
   - 新增 `DefaultMaxResidentRuns = 16`；
   - `ManagerConfig` 增可选 `MaxResident int`（`<=0` 时取 `max(DefaultMaxResidentRuns, cfg.MaxConcurrent)`）。
3. 修改 `pkg/agentrun/manager.go` `Start()`：
   - 定义 helper `isExecutingState(s RunState) bool`：`StateQueued || StateSending || StateStreaming`；
   - 统计 `executing`（仅 `isExecutingState(r.State)`）与 `resident`（`r.State != StateClosed`）；
   - 若 `executing >= m.cfg.MaxConcurrent` → 返回 `ErrConcurrencyLimit`（附当前占用摘要，如 `active: r-xxx(hero=foo,state=streaming)`）；
   - 若 `resident >= m.cfg.MaxResident` → 查找 `UpdatedAt` 最老且 `State == StateIdle` 的 run，释放锁后调用 `m.Close(ctx, oldestIdleID)`（或同锁内安全摘除再关闭 session），成功腾出槽位后继续启动；若全部驻留都在执行或无法回收则返回 `ErrConcurrencyLimit`。
4. 更新/新增单测：
   - 核对既有 `TestAgentRun_ConcurrencyLimit`（若原测试依赖 `StateIdle` 占位，调整夹具让第 1 个 run 保持 `StateSending`/`StateStreaming` 真正运行态，锁死真并发限制）；
   - 新增 `TestAgentRun_IdleDoesNotBlockConcurrency`（`MaxConcurrent=2, MaxResident=6`，先让 2 个 run 跑到 `StateIdle`，再启动第 3 个 run 必须成功！）；
   - 新增 `TestAgentRun_EvictsOldestIdleAtResidentCap`（`MaxConcurrent=4, MaxResident=2`，2 个 run 均 `StateIdle` 后启动第 3 个 run → 最老的自动变 `StateClosed`，第 3 个启动成功！）。

### 子任务 2：L63 钉住按钮纯图标化（`hero-hover-companion.tsx`）
1. 阅读 `frontend/app/workspace/hero-hover-companion.tsx:285-342` 与 `hero-hover-companion.dom.test.tsx`。
2. 把 `data-testid="hero-hover-pin-btn"` 改为 `h-6 w-6` 纯图标按钮：`<i className={clsx("fa fa-solid fa-thumbtack text-[11px] transition-transform", !isPinnedVisual && "-rotate-45")} aria-hidden="true" />`，保留 `aria-pressed={isPinnedVisual}`、`aria-label` 与 `title` 双态提示，**不再渲染任何可见文字**。
3. 在 `hero-hover-companion.dom.test.tsx` 更新/新增断言验证 `pinBtn.textContent.trim() === ""`、`aria-pressed` 切换正常、`title` 双态正确。

### 子任务 3：L59 升格/续接 TUI 禁止静默回退（`hero-hover-companion.tsx` + `hero.tsx`）
1. 阅读 `frontend/app/workspace/hero-hover-companion.tsx:180-205,310-325` 与 `frontend/app/view/hero/hero.tsx:250-320`。
2. `hero-hover-companion.tsx`：
   - `botSession == null` 时禁用「升格 TUI」按钮（`disabled={resumingTui || botSession == null}`），title 提示无 Bot 会话；绝不调 `onFallbackLaunchTui()`；
   - `resumeTui` 抛错时保存 `resumeError`（显示在头部下方红色错误条），并提供两个显式按钮：「重试续接」与「改为新建 TUI」（只有用户点「改为新建 TUI」才调 `onFallbackLaunchTui()`！）。
3. `hero.tsx`（Hero 详情页）：
   - `onResumeTui` 的 `catch` 不再自动调 `onLaunch(row)`，改为设置 `resumeError` 状态展示错误条 + 「重试」/「新建 TUI」按钮。
4. 同步补齐 `frontend/i18n/locales/{en,zh}/{workspace,hero}.json` 双语键，并在 `hero-hover-companion.dom.test.tsx` 与 `hero-view.dom.test.tsx` 新增断言锁死「`resumeTui` 抛错时不自动新建，点显式按钮才新建」。

### 子任务 4：L61 Hero Bot 发送框自适应增高 + 剪贴板贴图（`hero-bot-chat.tsx`）
1. 阅读 `frontend/app/view/hero/hero-bot-chat.tsx:445-491` 以及 `frontend/app/commontext/commontext-paste-image.ts`（了解 `extractPastedImages` / `pasteImagesToMarkdown` 或现有接口）。
2. 为 `hero-bot-chat.tsx` 的 `<textarea>` 加 `textareaRef` + `useLayoutEffect` 自适应高度（重置 `height = "auto"` 后取 `Math.min(scrollHeight, isCompact ? 160 : 240)`，保留 `min-h-[34px]`/`min-h-[48px]`）。
3. 接入 `onPaste`：当剪贴板含图片文件时阻止默认并调用 `commontext-paste-image` 管线落盘（或支持可注入 `pasteImageHandler` 便于单测）把生成的 Markdown 图片引用插入 `draft`；失败时写入 `errMsg`；纯文本粘贴直接放行。
4. 在 `hero-bot-chat.dom.test.tsx` 补测多行增高与粘贴图片插入引用（及纯文本粘贴不受阻）。

## 2. 验证命令（在 `E:\code\snorkeling-h1` 执行）
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -v ./pkg/agentrun/... -run 'TestAgentRun_(ConcurrencyLimit|IdleDoesNotBlock|EvictsOldestIdle)'; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go test ./pkg/agentrun/...; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go vet ./pkg/agentrun/..."
npx vitest run frontend/app/workspace/hero-hover-companion.dom.test.tsx frontend/app/view/hero/
npm run i18n:check
npx tsc --noEmit
NODE_OPTIONS=--max-old-space-size=4096 npx electron-vite build
git status --short
```
（确认 `tsc` 触及文件 0 错误、所有修改在白名单内，严禁 commit。）
