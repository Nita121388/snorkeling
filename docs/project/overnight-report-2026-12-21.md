# 晨间验收总报（2026-12-21 07:00）— Hero Bot × CommonText 联邦中枢 & wsh 易用性收口 & v0.0.157 发版

> 执行分支：`feat/hero-bot-hub` → 合入 `origin/main` 并发布 `snorkeling-v0.14.6-beta.0-0.0.157`
> 关键文档：
> - 架构总纲：`design/plans/hero-bot-federated-hub-2026-12-20.md`
> - 下一阶段蓝图与创新规划：`design/plans/snorkeling-next-roadmap-2026-12-21.md`
> - INBOX 逐条对账审计与 `nblk.mjs` 补丁：`docs/project/inbox-triage-audit-2026-12-21.md`
> - 实施进度账本：`docs/project/hero-bot-hub-progress.md`

---

## 一、今晚全部交付清单（零破坏、全单测锁死）

### 1. Hero Bot 双模式 × CommonText 联邦数据驱动中枢（Phase 0–4 全闭环）
- **联邦中枢内核（`pkg/hub`）**：
  - 外部项目 `INBOX.md` / Hero 档案 / CommonText 三源统一查询，**外部文件永不迁移、永不接管**；
  - 乐观锁（`LineHash` + `Rev`）原子原地回写、保留 CRLF/LF、默认 `dry-run`、JSONL 审计日志；
  - 防乒乓调度器（`pkg/hub/trigger.go`）：`(RecordID, ActionKey, Rev)` 幂等去重 + 单 Hero 默认 `15s` 冷却窗；
  - **先审后挂扩展流（`pkg/hub/adapter_proposals.go`）**：`type=schema_mount` 提案队列，人批准后才写入 `settings.json["hub:sources"]`。
- **Hero Bot 常驻对话 + TUI 升格双模式（`pkg/hero/thread.go` + `wshserver/herobot.go` + `hero-bot-chat.tsx`）**：
  - 支持三段续接：热线程复用 → `LastSessionID` 冷唤醒 → `CHARTER` + 最近 6 轮摘要自动重建；
  - `HeroDetail` 内嵌无头 Bot 对话抽屉，支持实时 `Event_AgentRun` 流式输出、一键中断/重置，以及有会话时右上角 `🖥 续接到 TUI`（走 `AgentResumeCommand` 反双写接管终端块）；Hover 浮窗新增 `💬 Bot 常驻对话` 入口。
- **CommonText 多视图联邦中枢 UI（`frontend/app/commontext/hub/`）**：
  - 顶栏无缝切换 7 视图：`📝 常用文本`（完全保留原体验）/ `🃏 审批牌桌`（围桌 Hero 席位弧 + 拖拽盖印 + 高风险二次确认 + `🔌 扩展挂载` 标识）/ `⚖️ 审批列表`（低风险批量放行）/ `📥 跨项目 Inbox` / `📒 Note` / `🦸 角色总览` / `🔌 数据源`（含 **UI 一键提议挂载外部项目 INBOX 表单**）。
  - 顺手修复基线缺失的 `commontext:compose.pendingReview` / `status.approved` 等 8 个双语 i18n 键，清零 `commontext-pending-review.dom.test.tsx` 原有红灯与对应 TS2345 报错。

### 2. P0 `wsh` Agent 易用性体系升级（兑现 INBOX L31 / L32 / L53）
- **无头子进程自动注入最小权限 `wsh` Token（INBOX L31）**：
  - `pkg/wshrpc/wshserver/headless_auth.go` 为所有 `agentrun`（Hero Bot）和 `scheduler`（定时任务）无头子进程自动签发 `0600` 临时 `observe+data` 权限 token 文件（注入 `SNORKELING_AGENT_TOKEN_FILE`），进程退出时自动删文件并立即吊销 `jti`。
- **活跃大会话 O(尾部字节) 快读 `wsh session tail`（INBOX L32）**：
  - `pkg/aisessions/session_tail.go` 直接 `Seek` 扫描尾部窗口（默认 256 KiB），跳过全量 SQLite 重建，彻底消除活跃大会话 `EC-TIME`。
- **编排原语与诊断体检**：
  - `wsh session wait` 增量输出标准化 `outcome`（`done / matched / timed-out / cancelled`）与 `reason`（INBOX L53）；
  - 新增 `wsh agent run wait <runId> [--timeout ...]`，主控派完无头 Worker 一条命令阻塞收结果，告别轮询；
  - 新增 `wsh agent doctor [--json]`：一键检测 token 状态/过期/scopes（绝不打印密钥）、`agent-rpc-sock` 发现文件、RPC 连通性与本地 CLI harness，输出精确修复命令；
  - `E_FORBIDDEN`（缺 scope）与 `E_UNAUTHORIZED`（已吊销）错误文案补齐精确可复制的 `wsh auth grant` 指引；
  - `pkg/agentguide` 与内置 `snorkeling-control` skill 文档全量同步。

### 3. 纯性能优化（严格零功能变更，附实测基准数据）
| 优化项 | 改造内容 | 实测基准（Windows amd64, Ryzen 7 5700U） |
|---|---|---|
| `pkg/hub` 多源查询 | `Manager.Sources/List` 并发扫描 + `ProjectMarkdownAdapter` `(mtime, size)` stat 缓存（`Apply` 立即失效） | 8 外部项目 × 80 条（共 640 条）缓存态 **`0.607 ms/op`**（6/6 正确性与失效测试全绿） |
| `pkg/aisessions` 尾部读取 | `ReadTailFromFile` `Seek` 尾部 256 KiB 窗口解析 | **20 MB 活跃 JSONL 仅 `4.12 ms/op`**（无需重建 SQLite） |
| `pkg/aisessions` 列表搜索 | `summaryMatchesQuery` 单词查询零分配 ASCII 快路径 + 精确 Unicode 回退（26 组 parity 用例逐一验证与原实现 100% 等价） | 200 会话未命中：**`332 µs → 174 µs`（-47.7%），分配 `600 → 0 allocs/op`（-100%）**；标题命中：**`278 µs → 26.7 µs`（10.4× 提速），分配 `600 → 0 allocs/op`** |

### 4. 主从编排协同实录（Antigravity 主控 + Snorkeling Pi Worker）
- 通过本机 `wsh agent run start --profile pi --model deepseek/deepseek-v4.1-flash` 实际调度了 Pi Worker：
  - **Pi Worker #2（`r-c54e746a2bf272dc`）** 独立完成四语言 README（`README.md` / `README.zh-CN.md` / `README.zh-TW.md` / `README.ko.md`）更新，精准保持 `10/10/10/10` 个 `##` 章节结构，一次过审。
  - **实战踩坑已沉淀进 INBOX 审计报告**：调度 Pi Worker #1（`r-8b829e0e459297e3`）时捕捉到 `wsh 0.0.155` 在多工具调用间隙会短暂报 `state: "idle"`（`turn_end`）随后立刻续跑的现象，已在 `docs/project/inbox-triage-audit-2026-12-21.md` §3 完整记录并提出 `turn_idle` vs `agent_idle` 修复建议。

### 5. 发版前全量验证门禁证据
| 门禁 | 执行命令 / 覆盖面 | 结果 |
|---|---|---|
| Go 全包单测 | `pkg/hub`, `pkg/hero`, `pkg/agentrun`, `pkg/scheduler`, `pkg/aisessions/...`, `pkg/agentcontrol`, `pkg/wshutil`, `pkg/wconfig`, `pkg/agentscope`, `pkg/agentguide`, `pkg/agentskill`, `cmd/wsh/cmd`, `pkg/wshrpc/wshserver` | **ALL PASS** |
| Go 三平台编译 | Windows (`cmd/server`, `cmd/wsh`, `wshremote`) + `GOOS=linux/amd64` + `GOOS=darwin/arm64` | **0 errors** |
| 前端 Vitest 套件 | Hub / CommonText / Hero 共 9 个测试文件 | **74/74 PASS** |
| 前端 TypeScript 检查 | `npx tsc --noEmit` 扫描全部触及前端模块（含 `hub/`、`hero/`、`commontext`、`wshrpcutil`） | **0 errors** |
| 前端生产构建 | `electron-vite build`（main + preload + 7521 modules renderer） | **EXIT 0** |
| i18n 双语门禁 | `npm run i18n:check`（672 文件扫描 + en/zh 键对齐） | **0 allowlist 外硬编码 / 0 parity diff** |

---

## 二、早起 3 步快速核验建议

1. **查看发版产物**：本次发布 `snorkeling-v0.14.6-beta.0-0.0.157` 已推送至 `origin/main` 并触发 GitHub Actions `snorkeling-release.yml` 三平台构建。
2. **本地主仓 `E:/code/snorkeling` 提醒**：你睡前在 `E:/code/snorkeling` 保留了约 30 个未提交工作区改动（含旧原型与调试文件），**我严格未触碰该目录一字节**。合并与发版均在独立干净 worktree 中基于 `origin/main` 快进完成；你起床后可自行决定 `E:/code/snorkeling` 的未提交改动是否 `git pull --rebase` 或保留。
3. **可选一键修复仓外脚本 `nblk.mjs`**：[inbox-triage-audit-2026-12-21.md](file:///E:/code/snorkeling-hero-hub/docs/project/inbox-triage-audit-2026-12-21.md) §4 已备好 `C:\Users\chemclin\bin\nblk.mjs` 的 15 行 fail-fast 补丁（解决 `--dry-run` 调 RPC 与鉴权失败静默回退 `active`）。
