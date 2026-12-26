> **Confirmed: 2026-12-25 @nita**

# PRD — Pack HR-1：CommonText 审批中心新增 `⚙️ 后台运行` Tab + 共享水合 Store + `agentrun` 中文标题修复与 `--title`

- Loop ID：`N71-1226-hr1-headless-runs-hub`
- Trellis 任务目录：`.trellis/tasks/12-26-hr1-headless-runs-hub`
- 隔离 Worktree：`E:\code\snorkeling-hr1`（分支 `feat/pack-hr1`，基线 `20fe22d5d`）
- 关联总设计：`design/plans/headless-runs-hub-view-2026-12-25.md`（用户已确认放 CommonText 审批中心处）

## Goal

解决外部主控 / 定时任务 / Hero Bot 拉起无头 `agentrun` 时在 Snorkeling 主界面完全不可见、且中文标题截断乱码的问题：
1. **后端修复（`pkg/agentrun/` + `cmd/wsh/cmd/wshcmd-agent-run.go`）**：
   - 修复 `pkg/agentrun/manager.go:184` `runTitle()` 按字节切片 `normalized[:60]` 截坏 UTF-8 中文产生 `\uFFFD` 乱码 → 改为按 `[]rune` 截取（上限 48 rune + `…`）；
   - `cmd/wsh/cmd/wshcmd-agent-run.go` 为 `wsh agent run start` 新增 `--title` flag，透传至 `StartRequest.Title`。
2. **共享无头运行水合 Store（`frontend/app/store/headless-runs-store.ts`）**：
   - 首次订阅时主动调用 `RpcApi.AgentRunListCommand(TabRpcClient, { activeOnly: false })` 完成**全量冷启动水合**，同时订阅 `wps` `agentrun` 增量事件实时合并；
   - 提供 `useHeadlessRunsList()`、`useHeadlessRunsBySessionId()`、`refreshHeadlessRuns()` 与测试注入钩子；
   - 让 `frontend/app/view/aisessions/session-run-badge.tsx` 复用该共享 Store，消除重复订阅与冷启动空态。
3. **CommonText 审批中心新增 `⚙️ 后台运行` Tab（`frontend/app/commontext/hub/`）**：
   - `hub-model.ts`：`HubViewId` 新增 `"runs"`，`HubViewDefs` 在 `"approval"` 后加入 `{ id: "runs", icon: "⚙️", labelKey: "commontext:hub.viewRuns", descKey: "commontext:hub.viewRunsDesc" }`；
   - 新建 `hub-runs-view.tsx`（Master-Detail 双栏）：
     - 顶部汇总条：运行中 / 空闲驻留 / 报错计数 + 状态筛选（全部 / 运行中 / 空闲 / 已结束）+ **「刷新」** + **「清理全部空闲」**（批量 `AgentRunCloseCommand`）；
     - 左栏：按 `running > error > idle > closed` 排序的 Run 列表（标题、来源/模型、阶段、轮数、耗时）；
     - 右栏：选中 Run 详情（`runId` 复制、`sessionId`、`cwd`、`logPath`）+ 拉取 `AgentRunLogsCommand` 尾 80 行实时展示 + 4 个操作按钮（**中止** `AgentRunAbortCommand` / **关闭释放** `AgentRunCloseCommand` / **接管 TUI** `AgentResumeCommand` 禁止静默新建 / **复制 RunID**）；
   - `hub-views.tsx` 接入 `"runs"` 视图与顶栏运行数角标；
   - 补齐 `frontend/i18n/locales/{en,zh}/commontext.json` 双语键。

## 2. 明确不做（Non-Goals）
- 不新增主窗口底部状态栏或额外 WidgetsBar 独立图标（遵循用户决策集中在 CommonText 审批中心）；
- 不改 `pkg/hub/`、不碰 `frontend/app/tab/**`、不动 `loop/`、不执行 `git commit`。

## 3. `touch` 白名单
- `pkg/agentrun/**`
- `cmd/wsh/cmd/wshcmd-agent-run.go` + `cmd/wsh/cmd/wshcmd-agent-run_test.go`
- `frontend/app/store/headless-runs-store.ts` + `headless-runs-store.test.ts`（新建）
- `frontend/app/view/aisessions/session-run-badge.tsx` + `.test.tsx`
- `frontend/app/commontext/hub/**`（新建 `hub-runs-view.tsx`、更新 `hub-model.ts` / `hub-views.tsx` / `hub-workspace.dom.test.tsx`）
- `frontend/i18n/locales/{en,zh}/commontext.json`

## 4. 验收判据（必须出实测数字）
1. `go test ./pkg/agentrun/... ./cmd/wsh/cmd/` → 全绿（含 `TestRunTitleUTF8Safe` 80 字符中文+emoji 无 `\uFFFD` + `TestAgentRunStartTitleFlag`）。
2. `npx vitest run frontend/app/store/headless-runs-store.test.ts frontend/app/commontext/hub/ frontend/app/view/aisessions/session-run-badge.test.tsx` → 全绿（覆盖冷启动水合、顶栏运行数角标、中止/关闭 RPC、批量清闲仅关 `idle`、接管 TUI 失败显错不静默新建）。
3. `npm run i18n:check` → `allowlist 外 0 条` / `parity diff: 0`。
4. `go vet ./pkg/agentrun/... ./cmd/wsh/cmd/...` 0 行；`go build -tags wshremote ./cmd/wsh` exit 0；`electron-vite build` exit 0。
