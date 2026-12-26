# Snorkeling Subagent 操作指南 — Pack HR-1 (`N71-1226-hr1-headless-runs-hub`)

> 执行角色：Snorkeling Pi Worker（`deepseek/deepseek-v4.1-flash`）
> **唯一允许工作目录**：`E:\code\snorkeling-hr1`（独立 `git worktree`，分支 `feat/pack-hr1`）
> **严禁触碰**：`E:\code\snorkeling` 主目录、`loop/**`、`.trellis/**`；**严禁执行 `git commit` / `git push` / `git checkout` / `git stash`**。

## 1. 开工前必读规范（Trellis 硬约束）
- **单轴滚动**：纵向列表/日志容器写全 `overflow-y-auto overflow-x-hidden`，内容加 `min-w-0 break-words`。
- **卡片/列表项性能**：列表行 `React.memo`，父回调 `useCallback`，严禁按钮内嵌套按钮。
- **禁静默回退**：点击「接管为 TUI」调用 `AgentResumeCommand` 失败时，必须在面板内显式报错，**绝不静默新开空白 TUI**。
- **i18n 铁律**：所有用户可见文案走 `i18n.t("commontext:...")`，同步补齐 `en/commontext.json` 与 `zh/commontext.json`，`npm run i18n:check` 必须 0 违规 / 0 parity diff。
- **不要改动 `hub-views.tsx` 中原本的审批正文 `<pre>`**（那是并行包 MD-1 的白名单；你只负责在 `hub-views.tsx` 接入 `"runs"` Tab 路由和顶栏运行计数角标，保持最小增量 diff 便于后续零冲突 rebase！）。

## 2. 精确任务拆解

### 子任务 1：Go 侧 `runTitle` UTF-8 修复 + `wsh agent run start --title`
1. 阅读 `pkg/agentrun/manager.go:170-195`、`pkg/agentrun/agentrun_test.go`、`cmd/wsh/cmd/wshcmd-agent-run.go`。
2. 修复 `runTitle(req StartRequest)`：用 `runes := []rune(normalized)` 判定 `if len(runes) > 48 { normalized = string(runes[:48]) + "…" }`（严禁字节切片！）。
3. 在 `cmd/wsh/cmd/wshcmd-agent-run.go` 的 `agentRunStartCmd` 新增 `--title string` flag，赋值给 `req.Title`。
4. 补单测：`TestRunTitleUTF8Safe`（纯中文+emoji > 60 字节 → `utf8.ValidString == true`、不含 `\uFFFD`、优先使用 `req.Title`）+ `TestAgentRunStartTitleFlag`（CLI flag 正确解析）。

### 子任务 2：前端共享水合 Store（`frontend/app/store/headless-runs-store.ts`）
1. 先阅读 `frontend/app/view/aisessions/session-run-badge.tsx`（了解当前 `HeadlessAgentRun` 类型与 WPS 订阅方式）以及 `frontend/app/store/wshclientapi.ts` 中的 `AgentRunListCommand` / `AgentRunLogsCommand` / `AgentRunAbortCommand` / `AgentRunCloseCommand` 签名。
2. 新建 `frontend/app/store/headless-runs-store.ts`：
   - 维护模块级 `jotai` atom：`headlessRunsMapAtom`（按 `runId` 索引，支持同 sessionId 查找最新非关闭 run）；
   - `ensureHeadlessRunsHydrated()`：首次调用单飞拉取 `RpcApi.AgentRunListCommand(TabRpcClient, { activeOnly: false })` 并写入 atom，同时注册一次 `waveEventSubscribeSingle({ eventType: "agentrun", ... })` 接收实时更新；
   - 导出：`useHeadlessRuns()`（返回按优先级排序的数组）、`useHeadlessRunCounts()`（`{ running, idle, error, totalActive }`）、`useSessionHeadlessRun(sessionId)`、`refreshHeadlessRuns()`，以及测试专用 `__resetHeadlessRunsStoreForTest` / `__setHeadlessRunsClientForTest`；
   - 更新 `frontend/app/view/aisessions/session-run-badge.tsx` 复用该 Store，保持既有导出与 `session-run-badge.test.tsx` 100% 兼容通过。
3. 新建 `frontend/app/store/headless-runs-store.test.ts`：覆盖首次订阅触发 `AgentRunListCommand` 水合、WPS 增量覆盖、按 `sessionId` 匹配最新 run、`refreshHeadlessRuns` 刷新。

### 子任务 3：CommonText Hub 新增 `⚙️ 后台运行` Tab（`frontend/app/commontext/hub/`）
1. 阅读 `frontend/app/commontext/hub/hub-model.ts`、`hub-views.tsx`、`hub-workspace.dom.test.tsx`。
2. 更新 `hub-model.ts`：
   - `HubViewId` 增加 `"runs"`；
   - `HubViewDefs` 在 `"approval"` 后加入 `{ id: "runs", icon: "⚙️", labelKey: "commontext:hub.viewRuns", descKey: "commontext:hub.viewRunsDesc" }`；
   - `HubClient` 可选扩展（或为 `HubRunsView` 提供独立可注入 `runsClient` prop，避免破坏既有 `HubClient` mock！推荐 `HubRunsView` 接收可选 `client?: HeadlessRunsClient` 默认走 `TabRpcClient`）。
3. 新建 `frontend/app/commontext/hub/hub-runs-view.tsx`：
   - 顶部工具条：统计胶囊（运行中 / 空闲 / 报错）+ 筛选（全部 / 运行中 / 空闲 / 已结束）+ 刷新按钮 + 「清理全部空闲」按钮（遍历 `state === "idle"` 调用 `closeRun`）；
   - 左栏列表（`overflow-y-auto overflow-x-hidden`）：按 `running (queued/sending/streaming) > error > idle > aborted/closed` 排序；展示状态圆点、标题、`source · model`、阶段（thinking/tool/reply）、`turnCount`；
   - 右栏详情（`overflow-y-auto overflow-x-hidden`）：展示 `runId`/`sessionId`/`cwd`/`logPath`、最近输出片段（自动拉 `getLogs(runId, 80)` + 展示 `lastAssistantText`/`error`）、4 按钮（中止 `abortRun` / 关闭释放 `closeRun` / 接管 TUI `resumeTui` 失败显错不静默新建 / 复制 RunID）。
4. 更新 `hub-views.tsx`：在顶栏渲染 `"runs"` 标签（有 `running > 0` 显示运行数角标），切换到 `"runs"` 时渲染 `<HubRunsView />`。
5. 补齐 `frontend/i18n/locales/{en,zh}/commontext.json` 全部新增双语键。
6. 在 `frontend/app/commontext/hub/hub-workspace.dom.test.tsx`（或新建 `hub-runs-view.dom.test.tsx`）补测：水合渲染列表、状态筛选、点击中止/关闭、点击「清理全部空闲」仅关闭 `idle`、点击「接管 TUI」抛错时显错不崩溃。

## 3. 验证命令（在 `E:\code\snorkeling-hr1` 执行）
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentrun/... ./cmd/wsh/cmd/"
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/agentrun/... ./cmd/wsh/cmd/..."
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go build -tags wshremote ./cmd/wsh"
npx vitest run frontend/app/store/headless-runs-store.test.ts frontend/app/commontext/hub/ frontend/app/view/aisessions/session-run-badge.test.tsx
npm run i18n:check
npx tsc --noEmit
NODE_OPTIONS=--max-old-space-size=4096 npx electron-vite build
git status --short
```

## 4. 交卷格式
1. `git status --short` 改动文件清单（确认全部在白名单内）；
2. 红证摘要；
3. 绿证精确数字（Go test / vet / wshremote build / vitest / i18n:check / 触及文件 tsc 0 错 / electron-vite build exit 0）；
4. 边界说明。
