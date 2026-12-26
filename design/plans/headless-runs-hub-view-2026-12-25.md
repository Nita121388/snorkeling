# 无头运行监控视图（CommonText 审批中心内置 `⚙️ 后台运行` Tab）— 详细设计与开发交接（2026-12-25）

> 状态：▲ 设计活跃（方向已由用户确认：放入 CommonText 弹窗 / 审批中心处；待确认细节与判据后派工）
> 镜像源：`frontend/app/commontext/hub/hub-model.ts`, `frontend/app/commontext/hub/hub-views.tsx`, `frontend/app/commontext/commontext-compose-modal.tsx`, `frontend/app/view/aisessions/session-run-badge.tsx`, `frontend/app/workspace/widgets.tsx`, `pkg/agentrun/manager.go`, `cmd/wsh/cmd/wshcmd-agentrun.go`

---

## 1. 背景与源码取证（为什么现在看不见无头运行）

1. **后端能力已齐备**：`pkg/agentrun` 提供 `AgentRunListCommand` / `AgentRunGetCommand` / `AgentRunLogsCommand` / `AgentRunAbortCommand` / `AgentRunCloseCommand` 以及 `Event_AgentRun` WPS 实时推送。
2. **前端展示面严重缺位**：
   - `frontend/app/workspace/` 与 `frontend/app/session-overview/` 目前**零处调用** `AgentRunListCommand`；
   - 仅 `frontend/app/view/aisessions/session-run-badge.tsx:169-213` 在 AI Sessions 列表/详情内被动监听增量 `agentrun` WPS 事件，**未在挂载时拉取全量列表**，导致外部主控（如 Antigravity）或定时任务先拉起的无头 Worker 在主界面完全不可见。
3. **产品落点决策（已确认）**：放入 **CommonText 联邦中枢弹窗**（即当前「审批中心」顶栏），与 `🃏 审批牌桌` / `⚖️ 审批列表` / `🦸 角色总览` 并列为同一控制驾驶舱，**零新增主窗口 chrome、不占 Tab 栏与终端高度**。

---

## 2. UI 与信息架构设计

### 2.1 CommonText Hub 顶栏新增第 8 视图：`runs`（`⚙️ 后台运行`）
- 修改 `frontend/app/commontext/hub/hub-model.ts:15-46`：
  - `HubViewId` 新增 `"runs"`；
  - `HubViewDefs` 在 `"approval"` 后（或 `"studio"` 后）插入 `{ id: "runs", icon: "⚙️", labelKey: "commontext:hub.viewRuns", descKey: "commontext:hub.viewRunsDesc" }`；
  - 顶栏 Tab 上显示实时计数徽标：有 `queued/sending/streaming` 时亮蓝点+运行数（如 `2`），有 `error` 时亮红点；平时为 0 不显眼。
- **右侧 WidgetsBar CommonText 图标轻提示（可选增强）**：当全局存在运行中或报错的无头 `agentrun` 时，在 CommonText widget 按钮右上角叠加极细小状态点（蓝脉动=运行中、红=出错），提示用户点开审批中心查看。

### 2.2 `⚙️ 后台运行` 视图布局（Master-Detail 双栏，复用 CommonText 既有美学）
- **顶部汇总与快捷工具条**：
  - 统计胶囊：`运行中 N` / `空闲驻留 M` / `报错 K`（附 `并发配额 M+N / max` 提示）；
  - 筛选按钮：`全部` / `运行中` / `空闲` / `已结束`；
  - 一键操作：**「刷新」** + **「清理全部空闲进程」**（批量 `AgentRunCloseCommand` 释放 `StateIdle` 槽位，直接治本缓解 `E_CONCURRENCY_LIMIT`）。
- **左栏（Run 列表）**：
  - 按 `运行中 > 报错 > 空闲驻留 > 已关闭` 排序；
  - 每行展示：状态点 + 标题 + 来源/模型标签（如 `pi · deepseek-v4.1-flash`）+ 归属标签（`heroId` 或 `requester`）+ 实时阶段胶囊（`💭 thinking` / `🔧 bash` / `✍️ reply`）+ `轮数 · 耗时`。
- **右栏（选中 Run 的实时检视与控制面板）**：
  - **元信息区**：`runId`（一键复制）、`sessionId`、`cwd`、`logPath`（点「打开日志」在 Preview 块查看 JSONL）；
  - **实时输出/事件流区**：冷启动调用 `AgentRunLogsCommand({ runId, limit: 80 })` 拉尾段，同时订阅 `Event_AgentRun` 实时追加最新思考/工具调用/助手文本片段与错误摘要；
  - **操作按钮区**：
    1. **👁 在 AI Sessions 跟踪**（有 `sessionId` 时打开/定位详情实时 follow）
    2. **🖥 接管为 TUI 块**（有 `sessionId` 时调 `AgentResumeCommand`，禁止静默回退新建）
    3. **⏹ 中止当前轮**（运行中可用，`AgentRunAbortCommand`）
    4. **✕ 关闭释放进程**（非 closed 可用，`AgentRunCloseCommand`）

### 2.3 共享状态源改造（根治冷启动漏数据）
- 抽出共享 Store（`frontend/app/store/headless-runs-store.ts`，或升级 `session-run-badge.tsx`）：
  - 首次订阅时主动调用 `RpcApi.AgentRunListCommand(TabRpcClient, { activeOnly: false })` 完成**全量水合**，再叠加 `wps` `agentrun` 增量事件；
  - 同时服务 CommonText `⚙️ 后台运行` 视图、AI Sessions 徽标、以及 Hero 悬浮窗/详情页运行态（零重复订阅、零轮询风暴）。

### 2.4 关联后端顺手修（2 处实测 Bug）
- `pkg/agentrun/manager.go:184`：`runTitle()` 按字节切片 `normalized[:60]` 会把 UTF-8 中文截断成 `` 乱码 → 改为按 `[]rune` 截取（上限 48 rune + `…`）；
- `cmd/wsh/cmd/wshcmd-agentrun.go`：`wsh agent run start` 补 `--title` flag，便于主控显式传清晰任务名。

---

## 3. 分包白名单与可机器判定验收判据（Pack HR-1）

- **`touch` 白名单**：
  - `pkg/agentrun/manager.go` + `agentrun_test.go`（rune 截断修复）
  - `cmd/wsh/cmd/wshcmd-agentrun.go` + `wshcmd-agentrun_test.go`（`--title`）
  - `frontend/app/store/headless-runs-store.ts`（新建）+ `.test.ts`
  - `frontend/app/view/aisessions/session-run-badge.tsx`（复用共享 store）
  - `frontend/app/commontext/hub/hub-model.ts` + `hub-views.tsx` + `hub-runs-view.tsx`（新建）+ `hub-workspace.dom.test.tsx`
  - `frontend/i18n/locales/{en,zh}/commontext.json`
- **可机器判定验收判据**：
  1. `go test ./pkg/agentrun/... -run TestRunTitleUTF8Safe` → 传入 80 字符中文+emoji prompt，断言 `utf8.ValidString(title) == true` 且不含 `\uFFFD`；
  2. `go test ./cmd/wsh/cmd/... -run TestAgentRunStartTitleFlag` → `--title` 正确透传到 `StartRequest.Title`；
  3. `npx vitest run frontend/app/commontext/hub/ frontend/app/store/headless-runs-store.test.ts frontend/app/view/aisessions/session-run-badge.test.tsx` → 验证：① 冷启动调用 `AgentRunListCommand` 水合已有运行中任务；② 顶栏 `⚙️ 后台运行` 显示准确运行数；③ 点击中止/关闭调用对应 RPC；④ 批量「清理空闲」仅关闭 `state === "idle"` 条目；
  4. `npm run i18n:check` allowlist 外 0 / parity 0；`npx electron-vite build` exit 0。
