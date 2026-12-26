# Alma / Herdr / Lody 深度源码对标 × Snorkeling 架构优化与功能演进方案（2026-12-25）

> 状态：▲ 设计活跃（待用户拍板方案后派工）
> 镜像源：`pkg/agenthook/workflow.go`, `pkg/agentrun/`, `pkg/agentplugin/`, `pkg/agentdispatch/`, `pkg/agentstatus/`, `pkg/hub/trigger.go`, `pkg/aisessions/chat/`, `pkg/hero/`
> 源码调研基线：`E:\primary\projects\alma`（yetone/alma）、`E:\primary\projects\herdr`、`E:\primary\projects\Lody`（LodyAI/Lody）、`E:\code\snorkeling`（含 Pack P5 `pkg/agentplugin`）
> 协作模式：Antigravity 主控架构设计 + Snorkeling Pi Worker（`r-cb01837f4594c49f`, `deepseek/deepseek-v4.1-flash`）源码级取证

---

## 0. 核心结论（先看这里）

1. **Snorkeling 的护城河不可动摇**：单一 Go 后端（`wavesrv`）+ 成熟 WaveTerm 终端栈 + 机械生成的 `wsh` RPC 契约 + 已有 `pkg/hub`/`pkg/hero`/`pkg/agentrun`/`pkg/agentplugin` 底座——**绝不**照搬 Alma 的 Go/Node 双后端并存税、Lody 的多人账本级 E2EE 全家桶、或 Herdr 自研终端渲染器。
2. **最值得立刻吸收的三大架构能力**：
   - **来自 Lody**：① **跨会话编排控制面 + 16-hop 链深预算 + 反向唤醒禁止（`REVERSE_CHAT_FORBIDDEN`）**；② **ACP Sidecar 16KiB 工具输出内联上限 + 磁盘溢出防爆流**；③ **Per-run Git Worktree 隔离生命周期**（首 turn 创建、归档保分支、失败不删未提交文件）；④ **基于 canonical SHA-256 的细粒度能力审批与撤销**。
   - **来自 Herdr**：① **检测/Hook 描述规则外置为 TOML manifest + 热更新**（不必每次 agent 改版都重编译发版）；② **可见屏幕证据（`visible_blocker`/`visible_working`）做弱来源兜底仲裁**，与现有高带宽 Hook 互补；③ **Prompt 生效超时窗（5s）**防挂起。
   - **来自 Alma**：① **会话漂移检测（`ChatSessionLeft` → `mirror_reset`）**修补本地镜像脱钩；② **独立轻量 Tool Model 路由**降低 Hero 摘要/蒸馏成本；③ **轻量化手机/通知远程审批闭环**（Webhook/Bot 出口先行，二期再做轻 E2EE Relay）。

---

## 1. 三家参考项目架构速览与对标矩阵

| 维度 | Alma + Herdr | Lody (`LodyAI/Lody`) | Snorkeling 现状 | 结论（做什么） |
|---|---|---|---|---|
| **后端与壳** | Go/MyGo + Node sidecar + Go port 渐进迁移（双后端桥接税重）+ Herdr Rust 单二进制 | TS monorepo + 统一 Rust `lody-app-server` + UniFFI 移动原生 | Electron + 单一 Go `wavesrv` + `wsh` RPC | **守住单一 Go 后端**，零双后端税 |
| **状态感知** | Herdr 22 家 TOML 屏幕尾部模式匹配 + `pane.report_agent` 多源仲裁 | ACP 原生结构化状态 + Effect L3 `AgentSessionRuntime` | 侵入式 5 家 Hook（高带宽：含 phase/model/usage）+ `agentdispatch` 服务端状态机 | **保留 Hook 为主源**，吸收 Herdr 外置 TOML + 屏幕弱证据兜底 |
| **终端→聊天** | Herdr 跑终端，Alma 350ms 增量读 transcript + `ChatSessionLeft` 漂移检测 | 全走 ACP + Loro Roost 只追加流 | 5 家 NDJSON 方言桥 + `transcript_mirror.go` + 刚落地的 `acp_sidecar.go` | **补齐漂移重置检测** + Sidecar 16KiB 输出封顶；远期将内置方言收敛到 ACP 规范 |
| **并行隔离与编排** | 多模型路由（主模型 + 轻量 Tool Model）+ sqlite-vec 语义记忆 | Per-session Git Worktree + MCP 跨会话工具面 + 16-hop 链深预算 + 反向聊天禁止 + `steer/queue` 三态回执 | `pkg/agentrun` 多并发共享同一工作目录；`pkg/hub/trigger.go` 仅 15s 冷却窗 | **补全编排承重墙**：链深预算 + 反向唤醒禁止 + Worktree 隔离 + 轻模型路由 |
| **安全审批与插件** | 插件 manifest + GitHub registry | `plugin-sdk` 硬限字节常量 + canonical SHA-256 机器主人执行审批（env 只报名不报值） | `pkg/agentplugin` Manifest v1 + manifest/entry 双 SHA-256 `trust_stale` | **升级信任粒度**：增加撤销态 + 能力勾选审批 + 16KiB 输出溢出落盘 |
| **远程与移动审批** | 轻 E2EE `alma-relay`（CF DO + HS256 门）+ APNs 4KiB 推送 Allow/Deny | ML-DSA-65 + X-Wing + Permission Ledger 账本级 E2EE + Iroh P2P | 仅 SSH 远端 `wshremote`，无手机/推送审批 | **拒绝账本级 E2EE**；先做 Webhook/飞书/TG 审批出口，二期做轻 Relay |

---

## 2. 对 Snorkeling 的三类改造清单（优化 / 新增 / 重构）

### 2.1 可以直接做的优化（现有功能提质）

| 编号 | 现状痛点 | 参考源码出处 | 改造方案 | 优先级 |
|---|---|---|---|---|
| **A1** | `pkg/agenthook/workflow.go:278` 的 `DispatchHero` 与规则校验已就位，但**真实事件源发射器与执行器未接线**（无生产调用方） | Lody `apps/cli/src/mcp/daemon-session-tools.ts` | 把 `pkg/agentrun`（TurnEnd/TurnFailed）、`pkg/agentstatus`（blocked/error）、`pkg/aisessions` 事件接到 `workflow.PreviewMatch`，先落地 `system-notify` 与 `hub-enqueue` / `hero-dispatch` 执行器 | **P0** |
| **A2** | `pkg/aisessions/chat/transcript_mirror.go` 遇进程异常退出、`/rewind`、`/clear` 或文件替换时与磁盘脱钩 | Alma `server-go/internal/herdr/chatstream.go:37`（`ChatSessionLeft` → `session_changed`） | Mirror 读取侧增加文件截断/inode 变更/sessionId 漂移检测，发射 `mirror_reset` 驱动前端无缝重载 | **P1** |
| **A3** | `pkg/agentdispatch` 回执止于「已送达」，不区分「排队」还是「插话转向」 | Lody `specs/session-orchestration.md:60-73`（`deliveryMode: queue\|steer` + `steered/queued/dispatched`） | `agentdispatch` 增 `deliveryMode` 与三态回执；前端仅在 `Capabilities.supportsSteer == true` 时暴露 Steer | **P1** |
| **A4** | Hero Bot 蒸馏/摘要/提案均用主对话大模型，成本高 | Alma `server-go/internal/toolmodel/toolmodel.go:24-31` + `calltimeout.go` | 为 `pkg/hero/distill.go` 与自动标题增加可选轻量 Tool Model 配置（默认继承主模型，可指派 flash 模型） | **P1** |
| **A5** | `pkg/agenthook/descriptors/*.go` 全部硬编码在 Go 二进制，agent 改版必须发版 | Herdr `src/detect/manifests/*.toml` + `manifest_update.rs` | 将描述符数据抽离为 `<WaveConfigDir>/agenthook/manifests/*.toml`，内置兜底 + SHA-256 校验 | **P2** |
| **A6** | `pkg/agentstatus` 在 Hook 漏装/失效时无屏幕兜底证据 | Herdr `src/detect/mod.rs:24-38`（`visible_blocker` 多源仲裁） | 增加低优先级 `SourceScreen` 弱来源（仅用于 gate 挂起与 `stale` 二次确认，rank 低于 Hook） | **P2** |

### 2.2 建议新增的高杠杆功能（新能力）

| 编号 | 现状痛点 | 参考源码出处 | 新增能力设计 | 优先级 |
|---|---|---|---|---|
| **B1** | 外部 Agent / Hero 编排缺**链深预算与防互踢护栏**，且跨会话控制面（`create/chat/cancel/status_many`）分散 | Lody `apps/cli/src/mcp/lody-mcp-server.ts:317-342` + `specs/session-orchestration.md:8-53` | 为 `pkg/agentrun` + `pkg/hub/trigger.go` 补全：① **16-hop 链深预算**（depth ≥ 8 起回执带 `chainBudget`，超限不可重试 `E_CHAIN_DEPTH_EXCEEDED`，人类输入清零）；② **反向唤醒禁止**（`E_REVERSE_WAKE_FORBIDDEN`：A 驱动 B 的活跃 turn 期间禁止 B 反向唤醒 A）；③ `wsh agent run status-many` 批量查询（上限 50） | **P0** |
| **B2** | 并行无头 `agentrun` 共享同一 cwd，并发改代码互踩 | Lody `specs/session-worktree-lifecycle.md` + `apps/cli/src/session/worktree/` | `pkg/agentrun` 新增 opt-in `--worktree` 模式：首 turn 派发时自动 `git worktree add`（独立分支 `snk/run/<runId>`），结束保留分支供 `wsh agent run land` 合并/丢弃；清理严禁删未提交改动 | **P1** |
| **B3** | `pkg/hero/proposal.go` 提案审批与 CommonText `PendingReview` 分散，缺统一「Needs You」聚合与远程推送 | Alma `internal/herdr/alert.go:20-46` + Lody `specs/machine-owner-execution-approval.md` | Hub 新增 `approvals` 统一聚合视图；二期增加 Webhook / 飞书 / Telegram 推送出口，blocked / 高危审批支持带签回链批准 | **P1** |
| **B4** | CommonText / Hero 记忆积累后缺少语义检索 | Alma `server-go/internal/memories/memories.go:1-36`（`sqlite-vec`） | 可选本地向量索引扩展（先服务 CommonText + Hero distill 检索，不强绑每日固化） | **P2** |

### 2.3 建议重构/修改的既有实现（架构止债）

| 编号 | 现状痛点 | 参考源码出处 | 重构方案 | 优先级 |
|---|---|---|---|---|
| **C1** | `pkg/agentplugin/acp_sidecar.go` 工具输出无内联字节上限，大输出直接灌爆 `ChatEvent` / SSE / SQLite | Lody `packages/plugin-sdk/src/index.ts:9-33`（`MAX_INLINE_PLUGIN_TOOL_OUTPUT_BYTES = 16384`） | Sidecar `tool_*` 事件增加 **16KiB 内联封顶**，超限落 `<WaveDataDir>/plugin-artifacts/<toolCallId>.txt`，事件只传摘要 + 引用路径；`transcript_mirror` 同步识别 | **P0** |
| **C2** | `pkg/agentplugin/trust.go` 仅「文件版本信任」，缺撤销状态与按能力（shell/env/hook）披露审批 | Lody `specs/machine-owner-execution-approval.md`（canonical SHA-256 + env 只报名不报值） | `trust.go` 增 `revoked` 状态与分能力审批记录；UI 信任弹窗明确列出声明的环境变量名（绝不展示值）与执行权限 | **P1** |
| **C3** | `pkg/hub/trigger.go` 唤醒预约缺少生效超时，run 启动失败/卡死可能滞留冷却窗 | Herdr `src/api/wait.rs:15`（`AGENT_PROMPT_EFFECT_TIMEOUT_MS = 5s`） | 给 `TriggerDispatcher` 增加唤醒生效超时与失败自动释放预约的单元测试锁死 | **P1** |
| **C4** | 5 家内置 `chat/*adapter.go` 各自解析方言（codex/opencode 同构复制） | Lody `apps/cli/src/agent/drivers/`（谈判阀 + 共享编解码） | 远期（随 P6+）抽出共享 `turnCmdBridge` 并逐步向 ACP 内部帧规范收敛 | **P2** |

### 2.4 明确不抄的反模式（避坑清单）

1. **不抄 Lody 账本级 E2EE**（ML-DSA-65 / X-Wing / Permission Ledger）——单人工作台收益趋零、维护成本极高。
2. **不抄 Alma 的 Go/Node 双后端并存**——坚决守住 Snorkeling 单一 Go `wavesrv`。
3. **不抄 Herdr 自研终端渲染器**——继续复用 WaveTerm xterm/PTY 栈，只借其检测规则与协议语义。
4. **不抄 Lody 全量 CRDT 对话历史（Roost/Loro Streams）**——SQLite 索引 + JSONL 镜像已足够轻稳。
5. **不废除 Hook 改纯屏幕正则**——高带宽 Hook 为主，屏幕证据仅作弱兜底。

---

## 3. 分包实施计划与可机器判定验收判据（待用户确认后派 Pi Worker）

### Pack AL-1（P0 · 安全与契约止债：C1 Sidecar 16KiB 溢出 + A1 Workflow 事件源接线 + C3 唤醒超时）
- **目标**：补齐 P4/P5 落地后的两条关键生产缺口（规则引擎接真事件源、ACP Sidecar 防大输出爆流）与唤醒可靠性。
- **`touch` 白名单**：
  - `pkg/agentplugin/acp_sidecar.go` + `acp_sidecar_test.go` + `artifact_spill.go`（新建）
  - `pkg/agenthook/workflow.go` + `workflow_runner.go`（新建）+ `workflow_test.go`
  - `pkg/hub/trigger.go` + `trigger_test.go`
  - `pkg/wshrpc/wshserver/`（仅接线事件总线初始化，不改既有 RPC 签名）
- **可机器判定验收判据**：
  1. `go test ./pkg/agentplugin/... -run TestACPSidecarOutputSpill` → 模拟 64KiB 工具输出，断言 `ChatEvent.Detail` 字节数 `<= 16384`，且 `<WaveDataDir>/plugin-artifacts/<toolCallId>.txt` 存在并逐字节等于 64KiB 原文；
  2. `go test ./pkg/agenthook/... -run TestWorkflowRunner` → 模拟 `onSessionDone` / `onSessionError` 触发匹配规则，断言 `hub-enqueue` / `hero-dispatch` 实际执行次数 `== 1`、15s 冷却内重复事件被幂等拦截；
  3. `go test ./pkg/hub/... -run TestTriggerWakeTimeout` → 模拟唤醒 5s 无响应自动释放预约，后续重试放行；
  4. `go vet ./pkg/agentplugin/... ./pkg/agenthook/... ./pkg/hub/...` 输出 `0` 行。

### Pack AL-2（P0 · 多 Agent 编排承重墙：B1 16-hop 链深预算 + 反向唤醒禁止 + 批量状态查询）
- **目标**：让多 Agent 主从/接力编排具备防死循环、防互踢、预算可见三大硬护栏。
- **`touch` 白名单**：
  - `pkg/agentrun/types.go` + `manager.go` + `chain_budget.go`（新建）+ `chain_budget_test.go`
  - `pkg/hub/trigger.go` + `trigger_test.go`
  - `pkg/wshrpc/wshrpctypes.go` + `wshserver/agentrun.go` + `cmd/wsh/cmd/wshcmd-agentrun.go`
  - `pkg/agentscope/` + `frontend/types/gotypes.d.ts`（`generatets`）
- **可机器判定验收判据**：
  1. `go test ./pkg/agentrun/... -run "TestChainBudget|TestReverseWake"` → ① depth=7 不回传 `chainBudget`；② depth=8..15 回传 `{current, max:16, remaining}`；③ depth=16 启动返回 `E_CHAIN_DEPTH_EXCEEDED`；④ 人类输入后链深归 0；⑤ A 唤醒 B 活跃期间 B 唤醒 A 返回 `E_REVERSE_WAKE_FORBIDDEN`；
  2. `wsh agent run list --json` / 批量状态查询测试覆盖上限 50 校验；
  3. `go build -tags wshremote ./cmd/wsh` 退出码 `0`。

### Pack AL-3（P1 · 并行开发隔离：B2 Per-run Git Worktree 生命周期）
- **目标**：并行无头 Worker 各自在独立 Git Worktree 工作，互不覆盖工作树，结束后保留分支供审核合并。
- **`touch` 白名单**：
  - `pkg/agentrun/worktree.go`（新建）+ `worktree_test.go`
  - `pkg/agentrun/manager.go` + `types.go`
  - `cmd/wsh/cmd/wshcmd-agentrun.go`（新增 `--worktree` 与 `wsh agent run land`）
- **可机器判定验收判据**：
  1. `go test ./pkg/agentrun/... -run TestWorktreeLifecycle`（使用真实 `t.TempDir()` `git init` 仓库）→ 验证：① 两个并发 `--worktree` run 在独立目录修改同一文件互不冲突；② run 结束清理 worktree 目录但分支保留；③ 含未提交文件时强制清理拒绝误删并返回明确错误码；④ 非 git 仓库传 `--worktree` 返回 `E_USAGE`。

### Pack AL-4（P1 · 信任粒度 + 轻模型路由 + 镜像漂移恢复：C2 + A4 + A2）
- **目标**：升级插件信任门禁（撤销 + 能力披露）、Hero 蒸馏/摘要支持独立轻模型、本地镜像支持文件漂移重置。
- **验收判据**：`go test ./pkg/agentplugin/... ./pkg/hero/... ./pkg/aisessions/...` 覆盖 `revoked` 阻断、light model 覆盖生效与回退、镜像截断触发 `mirror_reset`。
