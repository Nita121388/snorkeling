# Hero × CommonText 联邦数据驱动中枢 — 实施进度与交接账本

> 分支：`feat/hero-bot-hub`（worktree：`E:\code\snorkeling-hero-hub`）
> 设计总纲：[hero-bot-federated-hub-2026-12-20.md](file:///E:/code/snorkeling-hero-hub/design/plans/hero-bot-federated-hub-2026-12-20.md)
> 交互原型：[data-driven-hub](file:///E:/code/snorkeling-hero-hub/design/prototypes/commontext/data-driven-hub/index.html)

## 阶段总览

| 阶段 | 包 / 范围 | 状态 | 关键产出与验证 |
|---|---|---|---|
| 原型定型 | `design/prototypes/commontext/data-driven-hub/` | ✅ 完成 | 19/19 Playwright 断言全绿（含围桌牌桌拖拽盖印、联邦 Inbox、Bot+TUI 双模式、Agent 扩展视图） |
| **Phase 0** | `design/plans/hero-bot-federated-hub-2026-12-20.md` | ✅ 完成 | 锁定 Record Schema、SourceAdapter、Hero Thread 续接与防乒乓契约 |
| **Phase 1A** | `F-1220-hub-core` (`pkg/hub/**`) | ✅ 完成 | `pkg/hub` 联邦聚合、Markdown 原地回写（乐观锁）、Hero 档案桥接、CommonText 接口、JSONL 审计；`go test ./pkg/hub/...` 3/3 PASS、`go vet` 0 |
| **Phase 1B** | `F-1220-hub-cli-rpc` (`wsh hub`, RPC, Scope) | ✅ 完成 | `wconfig` `hub:sources`、`wshrpc`/`wshserver`、`wsh hub sources\|list\|act`（默认 dry-run / `--yes` 写回）、`agentscope`/`agentguide`/skill 文档与 TS 绑定生成；7 个 Go 包单测全绿 + `go vet` 0 + 双模式 `wsh` build 0 |
| **Phase 2** | Hero Bot + TUI 双模式 | ✅ 完成 | `pkg/hero/thread.go` + `pkg/agentrun` HeroID 过滤 + `wshserver/herobot.go` 三段续接 + `HeroBotChatPanel` 常驻对话 + `续接到 TUI`；Go 全套件与 5 个 Vitest 文件 41/41 全绿 |
| **Phase 3** | CommonText 多视图中枢 UI | ✅ 完成 | `frontend/app/commontext/hub/{hub-model,hub-deck,hub-views}`（围桌牌桌拖拽盖印、高风险二次确认、审批列表、跨项目 Inbox、Note、角色总览、数据源）+ 顶栏无缝切换；`hub-workspace.dom.test.tsx` + `commontext-compose-modal.dom.test.tsx` 31/31 PASS |
| **Phase 4** | 数据反驱 Hero + Agent 自建/挂载 | ✅ 完成 | `pkg/hub/trigger.go`（15s 冷却+幂等键防乒乓）、`pkg/hub/adapter_proposals.go`（`schema_mount` 提案队列→人批写入 `hub:sources`）、`wsh hub propose-mount` 与 RPC 联动；全部 9 个 Go 包 + `go vet` + 双模式 `wsh` build + Vitest 全绿 |

## 接手与验证记录

- 2026-12-20：在 `feat/hero-bot-hub` 启动实施；完成原型牌桌升级（19/19 probe 绿）与 Phase 0 定稿文档。接下来在独立分支落地 Phase 1A (`pkg/hub`)。
- 2026-12-20：Phase 1A (`pkg/hub`) 完成并提交（`22fbc1401`）；Phase 1B (`hub:sources` 配置、RPC、CLI `wsh hub`、`agentscope`/`agentguide`、codegen) 验证通过（`pkg/hub`, `pkg/wconfig`, `pkg/wshrpc/...`, `pkg/agentscope`, `pkg/agentguide`, `pkg/agentskill`, `cmd/wsh/cmd` 全绿；标准版与 `wshremote` 版 `cmd/wsh` 编译通过；`Hub*` 生成 TS 类型 0 报错）。下一步进入 **Phase 2（Hero Bot + TUI 双模式）**。
- 2026-12-20：Phase 2（Hero Bot + TUI 双模式）完成。后端新增 `pkg/hero/thread.go`（本地会话续接表）、`agentrun.ListFilter.HeroID`、`wshrpc` `HeroChat{Get,Send,Reset}` 与三段续接策略（热 run 复用 → `LastSessionID` 冷唤醒 → Charter + 近期 6 轮摘要重建），并通过 `TestHeroBotContinuationAndDigestFallback`；前端新增 `HeroBotChatPanel` 融入 `HeroDetail`、支持流式事件订阅与 `AgentResumeCommand` 一键升格 TUI、并在 Hover 浮窗增加 `💬 Bot 常驻对话` 入口，Vitest 5 文件 41/41 全绿。下一步进入 **Phase 3（CommonText 多视图联邦中枢 UI）**。
- 2026-12-20：Phase 3（CommonText 多视图中枢 UI）完成并提交。新增 `frontend/app/commontext/hub/` 三模块并在 `CommonTextComposeModal` 顶栏接入多视图切换器（常用文本 / 🃏 审批牌桌 / ⚖️ 审批列表 / 📥 跨项目 Inbox / 📒 Note / 🦸 角色总览 / 🔌 数据源）；保留 Round 65 CommonText UI 门禁，外部项目文件通过 `HubActCommand` 行 Hash 校验原地写回。`hub-workspace.dom.test.tsx` + `commontext-compose-modal.dom.test.tsx` 31/31 PASS。下一步进入 **Phase 4（数据反驱 Hero + `schema_mount` Agent 扩展审批流）**。
- 2026-12-20：Phase 4（数据反驱 Hero + `schema_mount` 审批门禁）完成。全流程（Phase 0–4）已在 `feat/hero-bot-hub`（`E:\code\snorkeling-hero-hub`）全面落地并通过 Go 单测、`go vet`、`wsh`（含 `wshremote`）双版本编译与 Vitest DOM 回归验证。
- 2026-12-21（夜间收口）：完成无头 scoped `wsh` token 自动注入（`3bc6a2745`）、`pkg/hub` 并发扫描与 `(mtime, size)` stat 缓存 + UI 一键提议挂载 + `commontext` `pendingReview` i18n 修复（`132c65732`）、P0 `wsh` Agent 易用性套件（`session tail`、`session wait` 终态、`agent run wait`、`agent doctor`、可操作鉴权提示）与四语言 README 刷新（`82c2809c6`）、`aisessions` `summaryMatchesQuery` 零分配快路径（10.4× 标题命中提速）以及蓝图/INBOX 审计/晨报（见 `docs/project/overnight-report-2026-12-21.md`）。即将完成全量验证、合并主线并发布 `0.0.157`。
