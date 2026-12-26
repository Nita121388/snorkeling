# Snorkeling ADE 联邦工程控制面（三阶段详细设计与 Agent 开发交接书）

> 状态：◐ 落地中（Pack A1–A6 已在独立分支 `feat/ade-pack-a1` 全部实现并全绿自验，待合入 `main` 与 G7 真机验收）
> 镜像源：`pkg/hub/types.go`, `pkg/hub/hub.go`, `pkg/hub/trigger.go`, `pkg/hub/adapter_project.go`, `pkg/hub/adapter_proposals.go`, `pkg/wshrpc/wshserver/hub.go`, `pkg/wshrpc/wshserver/herobot.go`, `pkg/wconfig/settingsconfig.go`, `pkg/agenthook/workflow.go`, `pkg/sessionwatch/deliver.go`, `cmd/wsh/cmd/wshcmd-hub.go`, `frontend/app/commontext/hub/hub-model.ts`, `frontend/app/commontext/hub/hub-views.tsx`, `frontend/app/commontext/hub/hub-deck.tsx`, `frontend/app/commontext/commontext-compose-modal.tsx`
> 对应原型：`design/prototypes/ade-control-plane/index.html`（已就绪，零构建浏览器可交互）
> 关联契约：`.trellis/spec/guides/day-night-loop-contract.md`, `design/plans/snorkeling-next-roadmap-2026-12-21.md`, `loop/INBOX.md`（L39, L53, L67, L69）
> 创建日期：2026-12-26

本文档为 **ADE（Agentic Development Environment）联邦工程控制面** 的完整三阶段落地交接书，直接面向后续接手开发的 Agent。三个阶段拆分为 **6 个独立可取件的工作包（Pack A1–A6）**，每个包均包含：**精确代码锚点、Go/TS 数据契约、文件级 `touch` 白名单、红证构造法与可机器判定的 `prove` 验收命令**。

---

## 0. 背景与总架构（为什么做 & 边界在哪里）

### 0.1 现状取证（已实测 `loop/map.html` 真实数据）
对当前仓库 `loop/map.html`（256KB）与 `E:/primary/projects/loop/lib/map.mjs` 的实证盘点：
- **孤儿黑洞**：`207` 个工作项中 **`163` 个（78.7%）** 未填 `feature:`，全部堆入虚拟节点 `_orphan`；`157` 个真实功能点里仅 **`18` 个（11.5%）** 挂到了改动，其余 `139` 行是静态僵尸行。
- **双维失真**：`map.mjs:235-244` 将 `loop/items` 强行降维成旧 `pmap` 的 `BUGS`（只保留 `reported`/`fixed`），彻底丢弃 `gateState`（G1–G7 / `drift`）、`runState`（`parked:human-wall` / `green` / `running`）、`priority`、`touch` 与 `.trellis/` 规范引用。
- **三张皮分裂**：`loop/map.html`（静态海报）、`loop/board (:7799)`（独立进程看板）、Snorkeling 内的 **CommonText 联邦中枢**（`pkg/hub` + `hub-views.tsx` + `hub-deck.tsx`）三者互不相通。

### 0.2 四层 ADE 基础设施架构

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ 层 4 · 知识复利层（Stage 3 · Pack A5/A6）                                     │
│   CommonText 变量模板弹药库  ×  .trellis/spec (paths: 自动注入)  ×  G8 双提案  │
├──────────────────────────────────────────────────────────────────────────────┤
│ 层 3 · 数据驱动控制面（Stage 2 · Pack A3/A4）                                  │
│   settings["hub:views"]（先审后挂）→ 工程作战台 | 能力地形图 | 审批牌桌 | INBOX│
├──────────────────────────────────────────────────────────────────────────────┤
│ 层 2 · 联邦适配与事件总线（Stage 1 · Pack A1/A2 + Stage 3 · Pack A6）          │
│   pkg/hub（LoopAdapter + TrellisAdapter + ProjectInbox + CommonText + Hero） │
│   → TriggerDispatcher（幂等+15s冷却）→ workflow.go / sessionwatch DAG → Hero  │
├──────────────────────────────────────────────────────────────────────────────┤
│ 层 1 · 零锁定 Git 事实源（不可越界）                                           │
│   任意仓库放 loop/{items,gates,LEDGER,INBOX} + .trellis/{spec,tasks}          │
│   单一写者 · 正交双维状态 · sha256 哈希冻结 · Append-Only 审计台账             │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 0.3 既有代码锚点（接手 Agent 无需重查）

| 模块 | 精确文件与行号 | 当前已具备能力 / 缺口 |
|---|---|---|
| Hub 核心类型 | `pkg/hub/types.go:58-222` | `SourceAdapter` 接口、`Record`、`ApplyRequest{Confirm,ExpectedHash,ExpectedRev}`、`WritebackDiff`、`ActionsFor()`；缺 `work_item`/`approval`/`view_mount` 常量与结构化 `EngineeringMeta` |
| Hub 管理器 | `pkg/hub/hub.go:47-200` | 并行 `Sources()`/`List()`、乐观锁 `Apply()`、追加 `hub-audit.jsonl` |
| 反乒乓触发器 | `pkg/hub/trigger.go:35-144` | `TriggerDispatcher`（`DefaultTriggerCooldown=15s`、`(recordId,actionKey,rev)` 幂等、失败释放预约） |
| 扩展提案存储 | `pkg/hub/adapter_proposals.go:34-300` | `ProposalStore` 仅支持 `TypeSchemaMount`，待扩 `TypeViewMount`（Stage 2） |
| Hub RPC 接线 | `pkg/wshrpc/wshserver/hub.go:128-370` | `buildDefaultHubManager()` 只实例化 `project-inbox`/`project-md`（`:147` 过滤了其他 kind）；`HubActCommand`（`:309-332`）已接通 `HeroChatSendCommand` |
| 配置 Schema | `pkg/wconfig/settingsconfig.go:396,786-793` | 已有 `HubSources []HubSourceConfigType`；`Kind` 枚举待补 `loop-repo`/`trellis-repo`；待增 `HubViews []HubViewConfigType` |
| 工作流规则引擎 | `pkg/agenthook/workflow.go:19-250` | **P4 已落地规则校验、`PreviewMatch`、`DispatchHero`**；事件发射器与 `hub-enqueue` 投递器明确标为未接线（Stage 3 接通） |
| 会话监控 | `pkg/sessionwatch/deliver.go:28-250` | 具备 per-watch 有序队列、防抖合批、`!` 排除语法、自事件屏蔽；缺终态 DAG 触发器表 |
| 前端联邦中枢 | `frontend/app/commontext/hub/{hub-model.ts,hub-views.tsx,hub-deck.tsx}` | 已有 7 静态视图 + 拟物牌桌 + diff 预览；待接动态 `hub:views`、作战台与地形图 |
| CLI 对称面 | `cmd/wsh/cmd/wshcmd-hub.go:53-121` | 已有 `wsh hub sources/list/act/propose-mount`；待补 `views`/`propose-view`/`propose-sediment` |

### 0.4 三阶段 6 包依赖 DAG

```
Stage 1（联邦底座 + 审批大一统）
  Pack A1（touch 自动归属 + TrellisAdapter）
     └──▶ Pack A2（LoopAdapter + CLI 回写 + 接入审批牌桌）
             │
             ├──▶ Stage 2（替代 map.html）
             │      Pack A3（hub:views 声明式注册表 + view_mount 先审后挂）
             │         └──▶ Pack A4（前端 工程作战台 + 能力地形图 + INBOX 分诊）
             │
             └──▶ Stage 3（ADE 飞轮贯通，A5 可与 A4 并行）
                    Pack A5（CommonText SOP 变量插值 + 上下文一键派发 Hero）
                    Pack A6（workflow.go 真接线 + sessionwatch DAG + G8 双提案 + 晨报）
```

---

## 1. 阶段一（Stage 1）：联邦底座与审批大一统

> **阶段目标**：零前端重造即可立竿见影——把任意仓库的 `loop/` + `.trellis/` 联邦挂载进 `pkg/hub`，用 `touch` 路径自动归属消灭 78.7% 孤儿，并让所有 `loop` H 门签字、`park:human-wall` 和 `green` 待 G7 验收直接出现在 Snorkeling 现有的 **审批中心 & 🃏 审批牌桌** 里，批准后自动经 `TriggerDispatcher` 唤醒 Hero。

---

### Pack A1（P0 · 纯后端基座）：`touch` 路径自动归属引擎 + `TrellisAdapter`

#### 1.1 目标与核心设计
1. **Path-First 子系统自动归属器（`pkg/hub/subsystem_mapper.go`）**：
   - 彻底取代人工手填 `feature:`。归属优先级（第一条命中即停）：
     1. 工作项显式 `feature:` 在 `loop/map/features/*.md` 中存在 → 使用其 `module`（`MappedBy = "explicit-feature"`）；
     2. 仓库存在可选映射表 `loop/map/subsystems.json`（格式 `[{id, name, emoji, paths: ["pkg/hub/**", ...]}]`）→ 按 `touch[]` 命中路径最长前缀匹配（`MappedBy = "touch:subsystems.json"`）；
     3. 扫描 `.trellis/spec/**/*.md` 的 `paths:` frontmatter → 按 `touch[]` 与 spec 路径交集归类到对应子目录/模块名（`MappedBy = "touch:trellis-spec"`）；
     4. 内置通用目录启发式（取 `touch[0]` 的前两段有效包名如 `pkg/<name>` / `frontend/app/<name>`，归一反斜杠为 `/`、大小写不敏感，复用 `pkg/agenthook/workflow.go:215` 的 glob 语义，`MappedBy = "touch:path-heuristic"`）；
     5. `touch` 为空 → 归入 `_unassigned`（仅限未分诊草稿，不再出现 78.7% 孤儿）。
   - **纯函数可测性**：`MapTouchToSubsystem(touch []string, rules []SubsystemRule) SubsystemMatch`，无 IO、无副作用。

2. **`TrellisAdapter` 只读索引（`pkg/hub/adapter_trellis.go`）**：
   - 挂载外部仓库 `<repoRoot>/.trellis/`（`Ownership: OwnershipExternal`, `Kind: SourceKindProjectFile`）。
   - 扫描 `.trellis/spec/**/*.md`：解析 YAML frontmatter 中的 `description`、`paths`（字符串列表），建立 `MatchSpecsForTouch(touch []string) []TrellisSpecRef`。
   - 扫描 `.trellis/tasks/<slug>/{task.json, prd.md}`：提取任务标题、状态、`Confirmed:` 签字行、以及 `prdHash`（**严格对齐 `.trellis/spec/guides/day-night-loop-contract.md` L-0001**：从 `## Goal` 起切到 `## G1 签字` 前，CRLF→LF 归一 + `TrimRight` + `sha256` 前 12 位 hex，**禁止**全文件裸 sha256）。
   - **性能缓存**：沿用 `adapter_project.go:107-116` 的 `stat (mtime+size)` 缓存策略，无改动时 `List()` 亚毫秒返回。
   - **只读原则**：`TrellisAdapter.Apply` 默认返回 `ErrInvalidAction`（任何对 `prd.md` 的 G1 签字写入必须走 `LoopAdapter` 调引擎 CLI，严禁双写者）。

3. **扩展 `pkg/hub/types.go` 增量字段（严格向后兼容 additive）**：
   ```go
   const (
       TypeWorkItem  = "work_item"  // loop 活跃/进行中工作项（供作战台与地形图消费）
       TypeApproval  = "approval"   // loop green 待 G7 人类验收
       TypeViewMount = "view_mount" // Stage 2 声明式视图挂载提案
   )

   // EngineeringMeta carries orthogonal loop + trellis metadata for ADE views
   // without flattening gateState x runState into a single status string.
   type EngineeringMeta struct {
       ItemID        string            `json:"itemId,omitempty"`
       ItemType      string            `json:"itemType,omitempty"`      // bug|fix-small|feature|redesign|new-surface|arch|docs|chore|question
       Priority      string            `json:"priority,omitempty"`      // P0..P3
       Severity      string            `json:"severity,omitempty"`      // S0..S3 (bug/fix-small only)
       Subsystem     string            `json:"subsystem,omitempty"`     // auto-mapped module id
       MappedBy      string            `json:"mappedBy,omitempty"`      // explicit-feature|touch:subsystems.json|touch:trellis-spec|touch:path-heuristic|unassigned
       GateState     string            `json:"gateState,omitempty"`     // clear | blocked:g1..g6
       RunState      string            `json:"runState,omitempty"`      // idle|queued|running|green|red|parked|committed|accepted|released|dropped
       ParkReason    string            `json:"parkReason,omitempty"`    // human-wall|gate-reopen|out-of-scope|budget|flaky
       Gates         map[string]string `json:"gates,omitempty"`         // g1..g7 -> pass|human|drift|auto|na
       Ask           string            `json:"ask,omitempty"`           // structured question on park:human-wall
       Options       []string          `json:"options,omitempty"`       // 2..4 actionable options
       Touch         []string          `json:"touch,omitempty"`         // path whitelist
       TrellisTask   string            `json:"trellisTask,omitempty"`   // .trellis/tasks/<slug>
       MatchedSpecs  []string          `json:"matchedSpecs,omitempty"`  // auto-matched .trellis/spec/** paths
       ProveEvidence string            `json:"proveEvidence,omitempty"` // latest prove summary
       PrdDrift      bool              `json:"prdDrift,omitempty"`
       ActiveBlockID string            `json:"activeBlockId,omitempty"` // live TUI block if any
   }
   ```
   在 `hub.Record` 与 `wshrpc.HubRecord` 各增加 `Engineering *EngineeringMeta \`json:"engineering,omitempty"\``（`omitempty` 保证现有所有测试与 JSON 输出零破坏）。

#### 1.2 Pack A1 `touch` 白名单
- `pkg/hub/types.go`
- `pkg/hub/subsystem_mapper.go` + `pkg/hub/subsystem_mapper_test.go`（新建）
- `pkg/hub/adapter_trellis.go` + `pkg/hub/adapter_trellis_test.go`（新建）
- `pkg/wshrpc/wshrpctypes.go`（增 `HubEngineeringMeta` + `HubRecord.Engineering`）
- `pkg/wshrpc/wshserver/hub.go`（`hubRecordToRPC` 透传 `Engineering`）
- 机械重出：`frontend/types/gotypes.d.ts`（走 `generatets`，禁手改）

#### 1.3 Pack A1 红证与验收判据（`prove` 兼容）
- **G2 红证**：在 `subsystem_mapper_test.go` 用真实 Snorkeling 207 个 `loop/items/*.md` 夹具（或代表性 20 条无 `feature:` 样本）跑改前逻辑 → 孤儿率 `>75%` 红；接入 `MapTouchToSubsystem` 后自动归属率 `>=90%` 绿。
- **验收命令**：
  1. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -v ./pkg/hub/... -run 'TestSubsystemMapper|TestTrellisAdapter'"` → `PASS`
  2. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/hub/... ./pkg/wshrpc/wshserver/ -run TestHub"` → `ok`
  3. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/hub/... ./pkg/wshrpc/... && echo VET_OK"` → `VET_OK`
  4. `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` → 错误数 `<= 62`（零新增）

---

### Pack A2（P0 · 核心闭环）：`LoopAdapter`（联邦投影 + 引擎 CLI 安全回写）与审批牌桌接入

#### 2.1 目标与核心设计
1. **`LoopAdapter`（`pkg/hub/adapter_loop.go`）**：
   - **配置结构**：`LoopSourceConfig { ID, Name, Project, RepoRoot, LoopBin, DefaultHero }`。
   - **只读聚合（绝不修改源文件）**：
     - 读取 `<RepoRoot>/loop/items/*.md`：解析 frontmatter（`id, title, type, priority, severity, status, task, touch, feature, createdAt`）与 `## 背景` 首段。
     - 读取 `<RepoRoot>/loop/gates.json`：遵循 **L-0002 红线**——JSON 解析失败时**必须回退 `.gates.last-good.json` 并附带 warning 标记，严禁静默返回空 map**。
     - 读取 `<RepoRoot>/loop/LEDGER-*.jsonl`（按文件名升序）：用 Go 纯函数复刻 `E:/primary/projects/loop/lib/derive.mjs` 的 `deriveRunStates`（`idle|queued|running|green|red|parked|committed|accepted|released|dropped` + `parkReason` + `ask` + `options` + `evidence`），并计算当前 `Rev = int64(eventCount)` 与 `LineHash = shortHash(gatesJSON + lastEventLine)` 作为乐观锁凭据！
     - 调用 Pack A1 的 `TrellisAdapter` 与 `MapTouchToSubsystem` 补全 `Engineering.Subsystem`、`MappedBy`、`MatchedSpecs`、`PrdDrift`。
   - **向 `HubRecord` 的精准投影（让现有审批牌桌零改动直接消费！）**：
     - `blocked:g1|g3|g4|g6` 或 `PrdDrift == true` → `Type: TypeGate`, `Status: StatusPending`, `Risk: RiskMedium`, `Actions`:
       - `authorize`（Label: `"签字放行 " + blockedGate`, `Primary: true`, `TriggersHero: true`）
       - `reject`（Label: `"退回修改"`, `Danger: true`）
     - `runState == "parked" && parkReason == "human-wall"` → `Type: TypeProposal`, `Status: StatusPending`, `Risk: RiskHigh`（若 S0/S1）/`RiskMedium`, `Actions`:
       - `decide`（Label: `"拍板执行"`, `Primary: true`, `TriggersHero: true`；`EditText` 传选中的 option 序号 `"1".."N"`，默认 `"1"`）
       - `reject`（Label: `"暂缓"`, `Danger: true`）
     - `runState == "green"`（机器已绿待 G7 验收）→ `Type: TypeApproval`, `Status: StatusPending`, `Risk: RiskLow`, `Actions`:
       - `accept_g7`（Label: `"G7 验收通过"`, `Primary: true`, `TriggersHero: false`）
       - `reject_g7`（Label: `"打回重修"`, `Danger: true`, `TriggersHero: true`）
     - 其余活跃项（`running/queued/idle/red`）→ `Type: TypeWorkItem`, `Status: StatusDoing`（running）/ `StatusUnread`（queued/idle），`IsPendingApproval` 返回 `false`（不污染审批牌桌，专供 Stage 2 作战台）。
   - **单一写者安全回写（`LoopAdapter.Apply`）**：
     - **严禁 Go 直接编辑 `gates.json` 或追加 `LEDGER-*.jsonl`**！必须经由可注入的 `LoopRunner` 接口执行引擎 CLI：
       ```go
       type LoopRunner interface {
           Run(ctx context.Context, repoRoot string, args []string) (stdout, stderr string, err error)
       }
       ```
     - 默认实现 `ExecLoopRunner`：`exec.CommandContext(ctx, "node", append([]string{loopBin}, args...)...)`（**参数数组传参防命令注入**，Windows 设置 `SysProcAttr{HideWindow: true}` 防闪黑窗，超时 `15s`，环境变量透传 UTF-8）。
     - **Dry-Run 先行**：`!req.Confirm` 时**零执行 CLI**，直接构造精确的 `WritebackDiff{File, Before, After}`（写明即将执行的 `loop` CLI 命令、目标文件与状态迁移）。
     - **Confirm 提交**：校验 `ExpectedHash`/`ExpectedRev` → 映射 `ActionKey` 到合法 CLI 参数：
       - `authorize` → `["queue", "gate", "--id", itemID, "--gate", gateName, "--by", actor]`
       - `decide` → `["queue", "decide", "--id", itemID, "--pick", pickIdx, "--by", actor]`
       - `accept_g7` → `["queue", "accept", "--id", itemID, "--by", actor]`（bug 类若缺 solution 则在 `EditText` 校验或默认报错要求显式指定，不静默绕过！）
       - `reject_g7` → `["ledger", "add", "--id", itemID, "--action", "note", "--to", "running", "--verdict", reason]`
     - 提交后清空缓存；`Manager.Apply` 自动写 `hub-audit.jsonl` 并由 `wshserver/hub.go:309-332` 调 `TriggerDispatcher` 唤醒 `HeroID`（优先取项的 hero，空则回退 `HubSourceConfigType.DefaultHero`）！

2. **配置与服务端接线**：
   - `pkg/wconfig/settingsconfig.go:786-793` `HubSourceConfigType` 增字段与枚举：
     - `Kind`: 补 `enum=loop-repo,enum=trellis-repo`
     - `DefaultHero string \`json:"defaultHero,omitempty"\``（同时兑现 `INBOX.md` L67 不 `@hero` 也能默认路由！）
     - `LoopBin string \`json:"loopBin,omitempty"\``（默认探测 `<repo>/loop/queue.mjs` 或 `LOOP_BIN` env）
   - `pkg/wshrpc/wshserver/hub.go:137-156` `buildDefaultHubManager()`：
     - 当 `kind == "loop-repo"` 时同时构造 `TrellisAdapter`（指向 `<path>/.trellis`）与 `LoopAdapter`（指向 `<path>`，注入 TrellisIndex）。
   - `pkg/hub/types.go:168-173` `IsPendingApproval` 纳入 `rec.Type == TypeApproval`。
   - `cmd/wsh/cmd/wshcmd-hub.go:109`：`propose-mount --kind` help 与校验支持 `loop-repo`。

#### 2.2 Pack A2 `touch` 白名单
- `pkg/hub/types.go`
- `pkg/hub/adapter_loop.go` + `pkg/hub/adapter_loop_test.go`（新建，用 `FakeLoopRunner` 离线全覆盖）
- `pkg/hub/runner_exec.go` + `pkg/hub/runner_exec_windows.go` + `pkg/hub/runner_exec_unix.go`（新建，封装 `HideWindow`）
- `pkg/wconfig/settingsconfig.go` + `pkg/wconfig/metaconsts.go`（generatego）
- `pkg/wshrpc/wshserver/hub.go` + `pkg/wshrpc/wshserver/hub_test.go`
- `cmd/wsh/cmd/wshcmd-hub.go` + `cmd/wsh/cmd/wshcmd-hub_test.go`
- `frontend/app/commontext/hub/hub-model.ts`（`primaryApproveActionKey` 兼容 `decide` / `accept_g7`）

#### 2.3 Pack A2 红证与验收判据
- **G2 红证**：在 `hub_test.go` 挂载一个 `kind: "loop-repo"` 的临时夹具仓（含 1 个 `blocked:g1`、1 个 `park:human-wall`、1 个 `green`），改前 `buildDefaultHubManager` 直接 `continue` 跳过（返回 0 条记录 → 红）；改后返回 3 条 `IsPendingApproval==true` 记录，且 `HubActCommand(Confirm:false)` 返回 diff 且 `FakeLoopRunner.Calls==0`，`Confirm:true` 精准触发 1 次 CLI 调用 + `TriggerDispatcher` 唤醒 `DefaultHero`！
- **验收命令**：
  1. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -v ./pkg/hub/... -run TestLoopAdapter"` → `PASS`
  2. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver/ -run TestHub && go test ./cmd/wsh/cmd/ -run TestHub"` → `ok`
  3. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go build -tags wshremote ./cmd/wsh && go vet ./pkg/hub/... ./pkg/wconfig/... ./pkg/wshrpc/... && echo A2_OK"` → `A2_OK`
  4. `npx vitest run frontend/app/commontext/hub/` → `passed`

---

## 2. 阶段二（Stage 2）：`hub:views` 声明式视图 + 工程作战台 & 能力地形图（退役 `map.html`）

> **阶段目标**：将 [design/prototypes/ade-control-plane/index.html](file:///e:/code/snorkeling/design/prototypes/ade-control-plane/index.html) 中验证通过的「工程作战台（Cockpit）」与「能力地形图（Capability Map）」正式落地到 Snorkeling 联邦中枢，并实现 `settings.json["hub:views"]` 先审后挂动态视图，彻底取代低效的静态 `loop/map.html`。

---

### Pack A3（P1 · 声明式扩展机制）：`hub:views` Schema 注册表 + `view_mount` 先审后挂

#### 3.1 目标与核心设计
1. **配置 Schema（`pkg/wconfig/settingsconfig.go`）**：
   ```go
   // HubViewConfigType declares a data-driven view tab rendered inside CommonText Hub.
   type HubViewConfigType struct {
       ID      string            `json:"id"`
       Title   string            `json:"title"`
       Icon    string            `json:"icon,omitempty"`
       Layout  string            `json:"layout" jsonschema:"enum=cockpit,enum=capmap,enum=deck,enum=approval,enum=table,enum=inbox"`
       Project string            `json:"project,omitempty"`
       Filter  map[string]string `json:"filter,omitempty"` // e.g. {"type":"gate","status":"pending"}
       Order   int               `json:"order,omitempty"`
       Pinned  bool              `json:"pinned,omitempty"`
   }
   ```
   在 `SettingsType` 增 `HubViews []HubViewConfigType \`json:"hub:views,omitempty"\``（generatego 自动产出 `ConfigKey_HubViews = "hub:views"`）。
2. **`ProposalStore` 扩展支持 `view_mount`（`pkg/hub/adapter_proposals.go`）**：
   - `SchemaProposal` 增可选 `View *MountViewSpec \`json:"view,omitempty"\``，`Kind` 支持 `"schema_mount" | "view_mount"`。
   - 新增 `ProposeView(spec MountViewSpec, actor, heroID, reason string)`：校验 `id` slug 合法、`layout` 在白名单内，写入 `hub-proposals.json`（`status: pending`），**绝不直接改 `settings.json`**。
   - 人类在审批牌桌点「批准」→ 调 `onApproveView` 原子写入 `settings.json["hub:views"]` → 前端监听配置变更，CommonText 顶栏立刻动态多出该视图标签页！
3. **对称 RPC / CLI / AgentScope**：
   - RPC：`HubViewsCommand`（返回当前生效的 `[]HubViewConfigType`）、`HubProposeViewCommand`（提交 `view_mount` 提案）。
   - CLI：`wsh hub views [--json]`、`wsh hub propose-view --id <id> --title <t> --layout cockpit|capmap|deck|table [--project <p>] [--filter k=v] [--reason <r>]`。
   - `pkg/agentscope` 登记：`hubviews` → `Observe`，`hubproposeview` → `Data`（只入待审队列，不直接写配置，安全边界与 `hubproposemount` 一致）。

#### 3.2 Pack A3 `touch` 白名单
- `pkg/wconfig/settingsconfig.go` + `pkg/wconfig/metaconsts.go`
- `pkg/hub/types.go` + `pkg/hub/adapter_proposals.go` + `pkg/hub/proposals_test.go`
- `pkg/wshrpc/wshrpctypes.go` + `pkg/wshrpc/wshserver/hub.go` + `pkg/wshrpc/wshserver/hub_test.go`
- `pkg/agentscope/scope.go` + `pkg/agentscope/scope_test.go`
- `cmd/wsh/cmd/wshcmd-hub.go` + `cmd/wsh/cmd/wshcmd-hub_test.go`
- 机械重出：`pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/agentskill/.../commands.md`

#### 3.3 Pack A3 验收判据
1. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/hub/... ./pkg/wshrpc/wshserver/ -run 'TestProposal|TestHub' && go test ./pkg/agentscope/..."` → `ok`
2. 契约断言：`HubProposeViewCommand` 提交后 `settings["hub:views"]` 未变化且 `HubListCommand(PendingOnly:true)` 出现 1 条 `type=view_mount`；`HubActCommand(approve, Confirm:true)` 后 `HubViewsCommand` 返回该视图；非法 `layout` 直接报错拒绝。
3. `go vet ./pkg/... ./cmd/...` 0 告警；`tsc` 错误数 `<= 62`。

---

### Pack A4（P1 · 前端主交付，视觉参考原型）：工程作战台 + 能力地形图 + INBOX 原地分诊

#### 4.1 架构与组件拆解（严格对齐 `design/prototypes/ade-control-plane/index.html`）
新建组件全部收敛在 `frontend/app/commontext/hub/`，严禁另起孤立窗口或第二套状态库：

1. **`frontend/app/commontext/hub/hub-engineering-utils.ts`**（纯函数层，独立单测）：
   - `classifyEngineeringPulses(records)`：计算 5 张脉冲卡计数（`needsHuman` / `needsG7` / `running` / `blockers` / `inboxOpen`）。
   - `groupBySubsystem(records)`：聚合每个子系统的健康度（`danger` / `warn` / `info` / `ok`）、活跃包数、`touch` 自动归属覆盖率百分比。
   - `formatGateChain(gates)`：把 `Engineering.Gates` 转成固定 7 格 `G1..G7` 渲染模型（`pass|human|drift|auto|na`）。
   - `filterEngineeringRecords(records, { subsystem, pulse, statusFilter, query })`：支持 ID / 标题 / `touch` / `matchedSpecs` 联合秒搜。

2. **`frontend/app/commontext/hub/hub-cockpit.tsx`**（工程作战台主视图）：
   - **顶部 5 脉冲条**：点击任意卡高亮并过滤中栏；再点取消。
   - **三栏自适应布局**（对齐 `W3` 窄窗兼容原则）：
     - **左栏（子系统健康树，220–248px）**：健康彩点 + 子系统名 + 等我角标 + 底部 `touch` 自动归属率进度条。
     - **中栏（工作项 × 门链作战矩阵）**：搜索框（**必须带 IME 合成守卫** `isComposingEvent`，遵守 `N15–N34` 契约！）+ `活跃待办/全部/已验收` 分段 + 每行卡片呈现 `Priority/Severity` + `Type` + `7 道门胶囊链` + `RunState` + Hero/活跃 TUI Block 徽标。点击 `INBOX` 脉冲时切换为 **INBOX 三选一原地分诊列表**（`转 loop 包` / `交给 Hero` / `丢弃`）。
     - **右栏（固定四层穿透抽屉，360–400px）**：4 个 Tab（`门禁决策` / `Trellis` / `模板派发` / `台账`）；所有写动作默认支持 **Dry-Run Diff 预览** 后确认，批准即调用 `onAct(..., confirm:true)` 刷新全视图并同步清零牌桌徽标！

3. **`frontend/app/commontext/hub/hub-capmap.tsx`**（能力地形图，替代 `map.html`）：
   - 顶部切换：`热力地形网格（默认）` / `近 30 天活跃演进时间线`（过滤掉历史僵尸行，只渲染活跃或近 30 天变更项）。
   - 第一层按子系统卡片矩阵展示（成熟度进度条、活跃包、Spec 契约数、阻断灯）；点击任意子系统在右侧钻取抽屉展示其功能列表、路径规则与关联工作项，点「在作战台聚焦」一键跳回 `cockpit` 并锁定该子系统过滤。

4. **`hub-model.ts` & `hub-views.tsx` 接线**：
   - `HubViewId` 扩展支持内置 `"cockpit" | "capmap"` 与任意动态 `hub:views` ID（`string`）。
   - `HubViewSwitcherBar` 动态渲染：`内置视图 + settings["hub:views"] 启用视图`，当有挂载的 `loop-repo` 源时自动展示 `🎛️ 作战台` 与 `🗺️ 地形图` 入口（无 `loop-repo` 源时不强行挤占普通用户顶栏）。
   - 样式严格遵守 `.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md`：只用 CSS theme token，零硬编码 hex，数字用 `tabular-nums`，所有新增文案进 `frontend/i18n/locales/{en,zh}/commontext.json`。

5. **旧 `loop/map.html` 退役收口**：
   - 保留 `queue map --json`（Agent 机器消费接口不动）；
   - 在 `loop/RUNBOOK.md` 标注 `map.html` 为 legacy 静态导出，引导使用 Snorkeling `Hub → 工程作战台 / 能力地形图`。

#### 4.2 Pack A4 `touch` 白名单
- `frontend/app/commontext/hub/hub-engineering-utils.ts` + `.test.ts`（新建）
- `frontend/app/commontext/hub/hub-cockpit.tsx` + `.dom.test.tsx`（新建）
- `frontend/app/commontext/hub/hub-capmap.tsx` + `.dom.test.tsx`（新建）
- `frontend/app/commontext/hub/hub-model.ts`
- `frontend/app/commontext/hub/hub-views.tsx` + `hub-workspace.dom.test.tsx`
- `frontend/i18n/locales/en/commontext.json` + `frontend/i18n/locales/zh/commontext.json`

#### 4.3 Pack A4 红证与验收判据
- **G2 红证**：`hub-cockpit.dom.test.tsx` 断言 3 条核心行为：① 渲染 7 道门胶囊（含 `drift` 红态与 `human` 黄态）而非单点；② 点击「签 G1」先走 dry-run diff 预览，确认后调 `applyAction({confirm:true})`；③ 中文输入法 IME `isComposing=true` 时搜索框不触发误操作。
- **验收命令**：
  1. `npx vitest run frontend/app/commontext/hub/` → 全绿（含既有 `hub-workspace.dom.test.tsx` 零回归 + 新增 3 文件）
  2. `npm run i18n:check` → allowlist 外 `0` / parity `0`
  3. `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` → 错误数 `<= 62`
  4. `npm run build`（或 `npx electron-vite build`）→ `exit 0`

---

## 3. 阶段三（Stage 3）：ADE 知识复利与事件驱动飞轮

> **阶段目标**：把「常用文本」从静态剪贴板升级为 **ADE 上下文注入弹药库**，把 `pkg/agenthook/workflow.go`（P4 骨架）与 `pkg/sessionwatch` 真正接上活事件流，并打通 **G8 重复踩坑 → `.trellis/spec` + CommonText 双提案** 与 **06:50 跨仓晨报脉冲**，完成 ADE 自驱动闭环。

---

### Pack A5（P2 · 可与 A4 并行）：CommonText SOP 变量插值引擎 + 上下文一键派发 Hero

#### 5.1 目标与核心设计
1. **纯函数变量插值引擎（`frontend/app/commontext/commontext-template.ts`）**：
   - 安全设计：**绝不使用 `eval` / `new Function`**，只做白名单静态正则替换 `\{\{([a-zA-Z0-9_.]+)\}\}`。
   - 支持标准 ADE 上下文变量字典 `AdeTemplateContext`：
     - `item.id`, `item.title`, `item.type`, `item.priority`, `item.severity`, `item.subsystem`
     - `item.touch`（逗号拼接白名单路径）, `item.gateState`, `item.runState`, `item.proveEvidence`
     - `trellis.task`, `trellis.specs`（自动匹配到的 `.trellis/spec/**` 路径清单）
     - `project`
   - 未命中变量原样保留（如 `{{custom}}`），并返回 `missingVars: string[]` 供 UI 轻提示。
   - **智能阶段推荐**：`recommendTemplatesForRecord(rec, items)` 根据当前包的阶段自动置顶匹配标签的常用文本（`blocked:g2`/`idle` → `#g2`、`green` → `#g7`、`parked` → `#g8`、`review` → `#review`）。
2. **派发联动（双向打通 Hero Bot 与 CommonText `PendingReview` 闸门）**：
   - 在 `hub-cockpit.tsx` 检视抽屉的「模板派发」Tab 及 `commontext-compose-modal.tsx` 详情区增加「绑定工作项上下文」选择器 + 实时渲染预览 + **「🚀 注入并派发给 Hero」** 按钮：
     - 调用 `RpcApi.HeroChatSendCommand` 投递给目标 Hero（走无头常驻 Bot，并可一键打开伴随抽屉查看流式回复）；
     - 若需终端执行，支持调用 `AgentLaunchCommand`（遵循 R59 教训，非 ASCII 走文件/RPC 载荷，不经 Windows argv）。
   - **守住安全不变量**：`pendingReview === true` 的 Agent 建卡在列表中仍显式标「待审批」，允许预览但**必须经人类点击批准后才解除 `pendingReview` 并允许同步**（绝不破坏 `N64` 锁死契约）。

#### 5.2 Pack A5 `touch` 白名单
- `frontend/app/commontext/commontext-template.ts` + `frontend/app/commontext/commontext-template.test.ts`（新建）
- `frontend/app/commontext/hub/hub-cockpit.tsx`（接线「模板派发」Tab）
- `frontend/app/commontext/commontext-compose-modal.tsx`（详情区可选上下文预览条）
- `frontend/i18n/locales/{en,zh}/commontext.json`

#### 5.3 Pack A5 验收判据
1. `npx vitest run frontend/app/commontext/commontext-template.test.ts frontend/app/commontext/` → 全绿（覆盖全部 12 个标准变量替换、未知变量保留、阶段推荐排序、含 CJK/换行/特殊符号无破坏）
2. `npm run i18n:check` → `0 / 0`；`tsc` 错误数 `<= 62`

---

### Pack A6（P2 · ADE 自主飞轮）：`workflow.go` 真事件接线 + Session DAG + G8 双提案 + 晨报脉冲

#### 6.1 目标与核心设计
1. **接通 `pkg/agenthook/workflow.go` 真事件源与投递执行器**：
   - P4 已验证的 `PreviewMatch` 与 `DispatchHero`（`workflow.go:175-318`）目前无生产调用方。新建 `pkg/agenthook/workflow_runtime.go`：
     - **事件发射接入点**：在 `pkg/agentrun/manager.go` 的终态钩子（注意遵守 P2 的 `AgentActive` 语义：区分瞬态 `turn_idle` 与真正任务结束 `run_idle/closed/error`！）以及 `pkg/sessionwatch` 事件分发处，构造 `WorkflowSampleEvent` 异步送入 `EvaluateRules(ctx, sample)`。
     - **补齐 3 个执行器**：
       - `WorkflowActionHeroDispatch` → **强制经 `agenthook.DispatchHero` → `pkg/hub.TriggerDispatcher`**（严禁裸调 `HeroChatSendCommand`，确保 `(SourceEventID, RuleID)` 幂等 + 15s per-Hero 冷却，杜绝无限循环！）。
       - `WorkflowActionHubEnqueue` → 往 `hub.ProposalStore`（或新增 `HubAlertQueue`）落一条 `status: pending` 卡片（如：`onSessionDone` 且有 prove 产出 → 自动生成 G7 待验收提示卡；`onSessionError` → 自动生成 `risk: high` 告警卡进审批牌桌）。
       - `WorkflowActionSystemNotify` → 复用 `pkg/agentstatus` 既有 OS 通知通路（遵守 `.trellis/spec/snorkeling-docs/backend/agent-os-notify-contract.md`）。
2. **声明式 Session DAG 触发器（兑现 `INBOX.md` L53）**：
   - 新建 `pkg/sessionwatch/dag.go` + 持久化 `<WaveDataDir>/session-dags.json`：
     ```go
     type SessionDAGRule struct {
         ID              string `json:"id"`
         WaitSessionID   string `json:"waitSessionId"`   // sessionKey / blockId / runId
         WaitOutcome     string `json:"waitOutcome"`     // done | failed | any
         ThenAction      string `json:"thenAction"`      // hero-dispatch | hub-enqueue
         TargetHeroID    string `json:"targetHeroId,omitempty"`
         PromptTemplate  string `json:"promptTemplate,omitempty"`
         OnFailureAction string `json:"onFailureAction"` // 默认 hub-enqueue 高风险审批卡，绝不盲目执行下游！
         Status          string `json:"status"`          // armed | fired | failed_escalated | cancelled
         CreatedAt       string `json:"createdAt"`
     }
     ```
   - 托管在 `wavesrv` 进程内，**不依赖上游发起进程存活**；触发后必经 `TriggerDispatcher` 幂等保护；若上游以 `error/aborted/timed-out` 结束，自动走 `OnFailureAction` 生成高风险审批卡推给人类。
   - CLI：`wsh session dag create --wait <sessionId> --on-done hero:<id> --prompt-file <p>` / `list` / `cancel`。
3. **G8 重复踩坑双提案沉淀（`wsh hub propose-sediment`）**：
   - 扩展 `pkg/hub/adapter_proposals.go` 支持 `Kind: "sediment_dual"`：当 Agent 跑 `loop queue g8` 发现 90 天内同因复发，一次提交两份绑定草案进审批牌桌：
     1. `.trellis/spec/<target>.md` 追加规范段落（展示 unified diff，含 `paths:` frontmatter）；
     2. 可选同步生成一张 `CommonText` 纠偏 SOP 卡（经 `commontextstore` 落 `pendingReview: true`）。
   - 人类在牌桌点一次「批准」→ 规范补丁落盘 + CommonText 卡转正 + 调 `LoopRunner` 追加 `ledger note --verdict "sediment:..."` 解锁 G8 门禁！
4. **06:50 跨仓晨报脉冲模板（Ambient Multi-Repo Pulse）**：
   - 提供内建 Steward 晨报脚本模板与一键创建命令（复用 v0.0.157 已落地的无头 `scheduledtask` 自动签发 `0600` 临时 `observe+data` token 能力）：
     - 扫描所有已挂载 `loop-repo` / `project-inbox` 源 + `wsh session tail` 昨夜结束会话 → 汇总成 1 张 `Daily Briefing` 卡片推入审批牌桌。

#### 6.2 Pack A6 `touch` 白名单
- `pkg/agenthook/workflow_runtime.go` + `pkg/agenthook/workflow_runtime_test.go`（新建）
- `pkg/sessionwatch/dag.go` + `pkg/sessionwatch/dag_test.go`（新建）
- `pkg/hub/adapter_proposals.go` + `pkg/hub/proposals_test.go`
- `pkg/wshrpc/wshrpctypes.go` + `pkg/wshrpc/wshserver/hub.go` + `pkg/wshrpc/wshserver/sessionwatch.go`
- `cmd/wsh/cmd/wshcmd-hub.go` + `cmd/wsh/cmd/wshcmd-session.go`
- `pkg/agentscope/scope.go` + `scope_test.go`
- 机械重出：`wshclient.go`, `wshclientapi.ts`, `gotypes.d.ts`, `commands.md`

#### 6.3 Pack A6 红证与验收判据
- **G2 红证**：构造 3 组离线回归用例：① 同一 `SourceEventID` 连发 5 次 `onSessionDone` → `TriggerDispatcher` 保证下游 Hero 仅唤醒 **1 次**（防风暴）；② Session DAG 上游以 `failed` 结束 → 下游 `hero-dispatch` 调用次数必须为 **0**，且 `ProposalStore` 收到 **1 条 `risk=high` 审批卡**；③ `propose-sediment` 批准前目标 `.trellis/spec` 文件字节 **0 变化**，批准后精准追加且触发 G8 记账。
- **验收命令**：
  1. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -v ./pkg/agenthook/... ./pkg/sessionwatch/... ./pkg/hub/..."` → `PASS`
  2. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver/ -run 'TestHub|TestWorkflow|TestSessionWatch' && go vet ./pkg/... ./cmd/... && echo A6_OK"` → `A6_OK`
  3. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go build -tags wshremote ./cmd/wsh && go build ./cmd/... && echo BUILD_OK"` → `BUILD_OK`

---

## 4. 不可协商的 7 条安全红线与防踩坑指南（接手 Agent 必读）

1. **单一写者铁律**：`LoopAdapter` **永远不直接编辑** `loop/gates.json`、`loop/LEDGER-*.jsonl` 或 `.trellis/tasks/*/prd.md`；一切变更必须通过 `LoopRunner` 调用 `loop` 引擎 CLI，保留 hash 冻结与合法迁移校验。
2. **绝不接管外部原文件**：`loop-repo`、`trellis-repo`、`project-inbox`、`hero-memory` 一律标记 `Ownership: OwnershipExternal`，绝不把用户仓库文件复制到 `<WaveDataDir>` 当主库。
3. **Dry-Run 先行 + 乐观锁**：所有 `Apply` 写操作必须遵循 `Confirm: false` 返回精确 `WritebackDiff` 且零磁盘写入；`Confirm: true` 必须校验 `ExpectedHash`/`ExpectedRev`，冲突即返 `ErrConflict`（绝不覆盖他人/外部改动）。
4. **严禁绕过人类门禁与 `PendingReview`**：
   - Agent 永远不代签 G1/G3/G4/G6/G7，也不得绕过 `commontextstore` 的 `PendingReview` 单向锁（`wshserver/hub.go:64-72` 契约不可动摇）；
   - `propose-mount` / `propose-view` / `propose-sediment` 只准写待审提案，批准动作只能由人类触发。
5. **反乒乓与风暴护栏**：任何由审批、Hook、Session DAG 触发的 Hero 唤醒，**必须 100% 经由 `pkg/hub.TriggerDispatcher`**（强制幂等键 + 15s per-Hero 冷却），严禁直接调 `HeroChatSendCommand`。
6. **Windows 工程纪律（L-0005 / L-0006 / R59）**：
   - 跑 Go 测试前在子 PowerShell dot-source `. .\scripts\use-local-env.ps1 -Quiet`；
   - `ExecLoopRunner` 必须设 `HideWindow: true` 且用 argv 切片传参（禁拼接 `cmd /c` 字符串）；
   - 非 ASCII 长文本载荷优先走 `--*-file` 或 RPC JSON body，防止 MSYS/cmd argv 乱码；
   - `L-0002`：`gates.json` 解析失败必须回退 `.gates.last-good.json` 并显式报错，绝不静默返回空列表。
7. **机械生成与影响面门禁**：
   - 改动 `wshrpctypes.go` 或 `settingsconfig.go` 后，只通过 `generatego` / `generatets` 重出 `wshclient.go` / `wshclientapi.ts` / `gotypes.d.ts` / `metaconsts.go` / `commands.md`，禁手改；
   - 编辑既有核心符号前先跑 `node .gitnexus/run.cjs impact "<symbol>" --direction upstream --repo .`；提交前跑 `node .gitnexus/run.cjs detect-changes --scope all --repo .`。

---

## 5. 并发冲突矩阵与多 Agent 协同防撞车协议

当前仓库同时存在多条活跃开发线：**P5/P6**（插件前端收口与 `AskUser`）、**冷切 Tab 性能优化**（`frontend/app/tab/*`）、**Hero 套件 H1–H4**、**工作台 W1–W8**。如果不做路径隔离与所有权切分，多 Agent 并行开发 **一定会互相覆盖或重复造轮子**。接手任何 `Pack A1–A6` 前必须严格遵守下表。

### 5.1 功能重叠裁决表（谁拥有、谁复用，禁双写）

| 重叠点 | 涉及包 | 唯一所有权裁决 | 协同方式 |
|---|---|---|---|
| `hub:views` Schema 与动态视图挂载 | **Pack A3** vs **Pack P6** | **Pack A3 独占** | P6 专心收口 P5 前端消费面（`utils.ts`/`agent-launch.ts`/`plugins-tab.tsx`）与 `AskUser` 接牌桌；不再重复实现 `hub:views` |
| `HubSourceConfigType.DefaultHero` | **Pack A2** vs **Pack H4(A)** | **Pack A2 先落 1 字段** | H4 直接消费 A2 的 `DefaultHero`，专心做前端选择器与 `wsh hero send` |
| `workflow.go` 运行期事件接线 | **Pack A6** vs **Pack W7** | **Pack A6 拥有执行运行时** | A6 落 `workflow_runtime.go` + 会话事件源 + `hub-enqueue`/`hero-dispatch`；W7 只增独立 `filewatch` 事件源并调 A6 的 `EvaluateRules()` |
| 06:50 晨报 Hero 脉冲 | **Pack A6** vs **Pack P6** | **统一归 Pack A6** | 复用 A2 已接入的 `LoopAdapter` + v0.0.157 无头 scoped token，避免在 A2 之前写两份扫描脚本 |

### 5.2 文件级热区冲突矩阵

| 风险级别 | 共享热点文件 | 冲突包 | 强制规避策略 |
|---|---|---|---|
| 🔴 **高（必撞）** | `pkg/wshrpc/wshrpctypes.go`、`pkg/wconfig/settingsconfig.go` 及 5 份机械生成文件（`wshclient.go`、`wshclientapi.ts`、`gotypes.d.ts`、`metaconsts.go`、`commands.md`） | A1/A2/A3/A6、P6、H1/H2、W6 | **禁止手解生成文件冲突**；各并行分支只改源码结构，合入 `main` 后由主线**串行统一重跑** `generatego` + `generatets` |
| 🔴 **高（必撞）** | `pkg/agentrun/manager.go` | **Pack H1** vs **Pack A6** | **强制串行**：H1（修 6 并发上限）先合入，A6 再在其上挂终态事件钩子 |
| 🟠 **中（易撞）** | `frontend/app/commontext/commontext-compose-modal.tsx` | **Pack W3** vs **Pack A5** | **解耦开发**：A5 先独立写 `commontext-template.ts` 并挂入新建的 `hub-cockpit.tsx`；等 W3（左侧栏调宽）合入后再向 `compose-modal` 补 20 行预览条 |
| 🟠 **中（易撞）** | `frontend/i18n/locales/{en,zh}/commontext.json` | A4、A5、W3 | 按独立 key 前缀分块写入（`hub.cockpit.*` / `hub.capmap.*` / `template.*` / `sidebar.*`），合入后必跑 `npm run i18n:check` |
| 🟢 **零冲突（可立刻并行）** | `pkg/hub/{subsystem_mapper,adapter_trellis,adapter_loop,runner_exec*}.go`、`frontend/app/commontext/hub/{hub-engineering-utils,hub-cockpit,hub-capmap}.tsx` | **Pack A1 / A2 / A4 核心新文件** | 与当前工作树（`tab/*`、`agent-launch*`、`plugins-tab`）及 H1–H3、W1–W5 **物理隔离**，可优先独立推进 |

### 5.3 多 Agent 并行 4 条硬纪律（结合 L-0007 与 INBOX L49 教训）

1. **同一工作目录永远单写者**：主树若已有 Agent 在改 `tab/*` 或 `P6`，第二个 Agent **绝对禁止直接在主树写代码或 `git stash`**；必须开独立持久分支/worktree（`git worktree add ../snorkeling-ade-a1 -b feat/ade-pack-a1`）。若使用临时 managed worktree，收工前必须按 **L-0007** 把 `git diff` 落盘到仓外路径防销毁。
2. **台账 / `HANDOFF.md` / 生成物主控串行写**：所有并行子 Agent **不记 `loop/` 台账、不改 `HANDOFF.md`、不直接推 `main`**；只交付干净 diff + 单测结果，由主控 Agent 串行合并、统一重出 `generatego`/`generatets` 并落台账。
3. **热区文件“先占先得、后到 rebase”**：凡触及 `settingsconfig.go`、`wshrpctypes.go`、`pkg/agentrun/manager.go`、`commontext-compose-modal.tsx` 的包，开工前先 `git status` + `git fetch`，确认主树干净或已切独立 worktree。
4. **严格守白名单**：不顺手修白名单外的文件；每包提交前执行 `node .gitnexus/run.cjs detect-changes --scope all --repo .` 核验波及面。

---

## 6. 接手开发推荐节奏（如何按 `loop` 流程逐包开工）

1. **先建包再写代码**：按 `Pack A1 → A2 → A3 → A4 → A5 → A6` 顺序在 `loop/` 建包（A1/A2/A3 为 `arch/feature` 需人类签 G1；A4 为 `new-surface` 以 `design/prototypes/ade-control-plane/index.html` 作为 G3 原型输入；A5 可与 A4 并行）。
2. **安全并行窗口推荐**：
   - **现在就能无痛并行**：先在独立 worktree 启动 **Pack A1**（纯新增 `pkg/hub/subsystem_mapper.go` + `adapter_trellis.go`，几乎零碰热区文件），同时主树继续收尾 P6 / Tab 性能优化；
   - **主树清干净后合入**：A1 合入 → 顺势落 **A2**（顺便给 H4 铺好 `DefaultHero`）→ **A3 + A4** 替代 `map.html` → 等 H1 合入后落 **A6**。
3. **每包交付四件套**：
   - 红证落盘 `loop/red/<id>.txt`；
   - 单测 + 回归 + `vet` + `tsc`（基线 ≤62）+ `i18n:check`（0/0）全绿实测数字；
   - `gitnexus detect-changes` 影响面报告；
   - 更新仓库根目录 `HANDOFF.md` 顶部一条简洁交接记录，G7 验收留给人类实测。

---

## 7. 交付实测与合入接手清单（2026-12-26 主从编排落地记录）

- **隔离工作区**：`E:/code/snorkeling-ade-a1`（分支 `feat/ade-pack-a1`，基于 `20fe22d5d`，对主树 P6a / Tab 冷切改动零冲突）
- **原子提交栈（6 包齐全）**：
  1. `Pack A1` (`46ff278b8`)：`touch` 自动归属器（20 样本 95% 自动归属）+ 只读 `TrellisAdapter`（与 `loop/lib/hash.mjs` 字节级黄金哈希 `7bb60294f873` 对齐）+ `EngineeringMeta` RPC/gotypes 透传
  2. `Pack A2` (`33fc1a31f`)：`LoopAdapter`（同时兼容 `loop/gates/*.json` 与 `gates.json` + L-0002 回退）+ `ExecLoopRunner`（Windows `HideWindow`）+ `HubSourceConfigType.DefaultHero/LoopBin` + 审批牌桌接线
  3. `Pack A3` (`d4c8127e7`)：`settings["hub:views"]` 声明式视图注册表 + `view_mount` 先审后挂 + `wsh hub views/propose-view` + `agentscope` 登记
  4. `Pack A4` (`e32e120c2`)：前端 `hub-cockpit.tsx`（5 脉冲条 / 子系统健康栏 / 7 门胶囊链 / 固定 4 Tab 检视抽屉 / INBOX 分诊）+ `hub-capmap.tsx`（热力地形图 + 演进时间线）+ 动态 `hub:views` + EN/ZH i18n
  5. `Pack A5` (`3d337dcdd`)：`commontext-template.ts`（13 变量无 eval 白名单插值 + 阶段推荐）+ `hub-prompt-dispatch.tsx`（保留 `pendingReview` 警示，零碰 `commontext-compose-modal.tsx`）
  6. `Pack A6`（最新提交）：`workflow_runtime.go` 真执行器（经 `TriggerDispatcher` 防风暴/防乒乓）+ `sessionwatch/dag.go` 持久化会话 DAG（失败不盲跑下游、自动升格高风险审批卡）+ `TypeSediment` G8 双提案沉淀 + `wsh hub propose-sediment` / `wsh session dag create|list|cancel`
- **合入主线注意事项（两件必做）**：
  1. 合入 `main`（在 P6a `TypeAskUser` 落地之后）时，`pkg/hub/types.go` 的 `IsPendingApproval`/`ActionsFor` 需保留 `TypeAskUser` 与 `TypeApproval`/`TypeViewMount`/`TypeSediment` 共存，合入后在主线统一重跑一次 `go run ./cmd/generatego && go run ./cmd/generatets` 消除机械生成文件冲突。
  2. 已知后续小补丁：`E:/primary/projects/loop/bin/queue.mjs` 的 `cmdAccept` 现要求 `--score 1..5`（bug 类还需 `--solution`），可在 G7 真机验收时随 UI 评分控件一起在 `adapter_loop.go` 的 `accept_g7` 参数补齐 `--score`。
