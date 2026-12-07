# Agent Control Surface（ACS）契约

> 本项目「本地 Agent 受控读取/操作 Snorkeling」的唯一入口约定。
> 设计母文档：`design/plans/agent-control-surface.md`；实现说明：`docs/project/agent-control-surface.md`。
> 代码：`pkg/agentcontrol/`、`pkg/wshrpc/wshserver/{ui,block,tab,session}_commands.go`、`cmd/wsh/cmd/wshcmd-{ui,block,tab,session,agent-card}.go`。

---

## 1. 分层职责（谁可以做什么）

| 层 | 职责 | 禁止 |
|---|---|---|
| `pkg/agentcontrol` | 数据组装、脱敏、有界截断、错误码 | 发 wps 事件、写用户数据（`agentdata.ApplyPatch` 除外） |
| `pkg/wshrpc/wshserver/*_commands.go` | 薄转发；`BlockOpenCommand` 这类**编排**（解析 → 校验 → 调既有能力 → 富化结果） | 复制 `objectservice`/`wcore` 的参数处理 |
| `pkg/wcore` | 「DB 写 + 事件发」的组合、被 ACS 与 service 共用 | 依赖 `agentcontrol` |
| `cmd/wsh/cmd` | flag 解析、输出格式（`--json`）、退出码 | 业务判断、直接摸 DB |

**硬规则**

1. **ACS 不得在 wshserver 里复制 objectservice 的参数处理**，只做「参数解析 + 能力检查 + 调 wcore + 组装结果」。
2. **任何「DB 写 + 事件发」的组合必须留在 `wcore`**；ACS 不自己发 `wps` 事件（否则事件顺序会与 UI 路径漂移）。
3. **新增字段优先加在 `wcore` 函数签名上**，让 service 与 ACS 同时受益（例：`wcore.ListBlocksScoped`）。
4. **不得出现第二套写路径**：写用户数据只能翻译成 `agentdata.Patch` 并走 `agentdata.ApplyPatch`（备份 + 审计 + 前置条件）。

---

## 2. 遍历只有一个实现：`wcore.ListBlocksScoped`

`wsh blocks list` 与 `wsh ui state` **共用** `wcore.ListBlocksScoped`（`pkg/wcore/blockscope.go`）。

- 历史上 `BlocksListCommand` 自己走了一遍 window→workspace→tab→block；`ui state` 若再走一遍就会漂移
  （一处修了 block 过滤、另一处没修）。
- 新增「列出块」的需求，**只允许**给 `ListBlocksScoped` 加参数/字段，不允许另写一个 walk。
- 回归保护：`pkg/wcore/blockscope_test.go`。

---

## 3. 读取一律有界 + 脱敏

1. **block meta 只能经 `agentcontrol.RedactMeta` 出去**（白名单，非黑名单）。meta 里可能出现
   `cmd:env`、带 key 的 URL，黑名单必漏。
2. **内容读取必须有双上限**：行数（`--tail`，默认 80 / 硬上限 2000）与字节（`--max-bytes`，默认 64 KiB），
   并且回报 `truncated` 与截断前 `bytes`，让 Agent 能分辨「真的没有」与「被截断」。
3. **不可读不是错误**：前端路由不可达、远程文件、unknown view 一律降级为 `warnings` / `payload.error`，
   进程仍 exit 0。Agent 拿到结构化信息比拿到失败更有用。
   - 例外：block 不存在 → `E_NOT_FOUND`；参数矛盾 → `E_USAGE`。
4. **禁止 N 个会话 = N 次扫描**：读会话摘要只能走 `aisessions.Manager.ResolveSummaries`
   （见 `aisessions-scan-contract.md`），不得在循环里调 `Manager.Summary`。

---

## 4. 前端路由调用必须可注入，且只能从 agentcontrol 发

ACS 需要读前端真相（焦点块 `getfocusedblockdata`、终端回滚 `termgetscrollbacklines`、块截屏
`captureblockscreenshot`），走 `wshrpc.RpcOpts{Route: wshutil.MakeTabRouteId(tabId)}`。

**wshserver 不能 import wshclient**（wshclient 反向 import wshserver 的 `WshServer` 结构体，成环）：
凡是要路由到 electron/tab 的编排（如 `blockshot` 的 tab 路由）必须放 `pkg/agentcontrol`，
wshserver 只留一行转调（`block_commands.go` 先例）。

**`wshclient.GetBareRpcClient()` 在测试进程里会 panic**（`WshRouter` 未初始化），因此这类调用
必须收成包级变量以便替换：

```go
var focusedBlockDataFn = func(tabId string) (*wshrpc.FocusedBlockData, error) { ... }
var termScrollbackFn   = func(tabId string, data wshrpc.TermScrollbackData) (*..., error) { ... }
var captureBlockShotFn = func(tabId, blockId string) (string, error) { ... }
```

新增第 3 条前端路由调用时照此办理；不要在 `agentcontrol` 里直接硬调 `GetBareRpcClient()`。

---

## 5. `wsh ui active` 的 self / active 必须分开

`self`（调用者所在 tab/block，来自 `WAVETERM_TABID` / `WAVETERM_BLOCKID`）与
`active`（用户真正在看的 window/workspace/activeTab/focusedBlock）**必须是两个对象**。

合成一个对象就丢失了「用户在别处看别的块」这个 Agent 最需要的信号，且无法表达
「外部调用没有 self」。字段语义见 `wshrpc.UIActiveSnapshot`。

---

## 6. `--wait` 只看后端真相

- `tab create/activate --wait`：轮询 `Workspace.ActiveTabId == tabId`，不看前端声称。
- `block open --wait`：轮询 `wcore.LayoutAppliedToFrontend` = 布局动作队列排空 **且** `leaforder` 含该块。
  **不能用 `tab.BlockIds` 含该块作为判据**：后端写完行就成立，前端可能还没消费动作
  （2026-11-08 实测 `BlockIds=4` 而 `leaforder=1`）。
- `block close --wait`（F-1205）：关块方向的判据是 `agentcontrol.layoutRemoveApplied` =
  队列排空 **且** leaforder 与 `tab.BlockIds` 均已不含该块（`LayoutAppliedToFrontend` 在关块后
  必然为 false，不能复用）。
- **关块护栏（后端只看得到视图与块数）**：`preview/edit/aifilediff` 与「tab 最后一块」默认
  `E_CONFLICT`，都要 `--force` 放行并回 warning——界面 × 按钮的 `confirmClose` 后端看不到，
  宁可拒绝也不静默丢未保存内容。
- 三态：`db-only`（未 `--wait`）/ `layout-queued`（超时，写入成功但前端未应用，带 `layout-not-applied`）/
  `layout-applied`。把未渲染的情况报成 `layout-applied` 等于对 Agent 说谎。
- 超时进 `warnings`，**不报错**（写入已经成功）。

---

## 7. 错误码冻结

`pkg/agentcontrol/errors.go` 的 `Code*` 常量是 Agent 的分支依据，**只加不改**：
`E_USAGE` / `E_NOT_FOUND` / `E_CONFLICT` / `E_FORBIDDEN` / `E_UNSUPPORTED` / `E_NO_ROUTE` / `E_TIMEOUT` / `E_INTERNAL`。

CLI 必须把 `Code` 映射成稳定退出码，`--json` 时输出结构化错误（`code` / `message` / `hint`）。

---

## 8. 新增一个面（checklist）

1. DTO 加到 `pkg/wshrpc/wshrpctypes.go`（紧跟既有 `Session*` / `UI*` 分组），interface 加方法。
2. handler 放 `pkg/wshrpc/wshserver/<area>_commands.go`，薄转发；编排型（如 `BlockOpenCommand`）写清楚复用哪条既有能力。
3. CLI 放 `cmd/wsh/cmd/wshcmd-<area>.go`，`--json` + `--timeout` 与既有命令一致。
4. `node scripts/run-task.mjs generate` 刷新 `wshclient` / `gotypes.d.ts` / `wshclientapi.ts`
   （**只允许新增行**；出现删除说明手改了生成物或改坏了既有类型）。
5. 广告到 `pkg/agentcap`（`GuideText` / `ExternalAgentPrompt`）——不可发现的命令等于不存在；
   `agentcap_test.go` 的 `TestXxxCommandsAreDiscoverable` 系列守着（F-1205 补齐 block shot/close 时加的）。
6. 改动了线上形状 → 更新 `pkg/agentcontrol/testdata/*.golden.json`。
7. 纯逻辑单测 + DB fixture 测试（`ui_e2e_test.go` 的 `setupUIStore` 模式）+ 低成本 golden。

---

## 9. card 写入的备份粒度（数据安全）

`agent card set` 的真实写入走 `agentdata.ApplyPatch`，**备份成本必须与操作范围成正比**，
不能与数据库体积挂钩。

| 规则 | 原因 |
|---|---|
| 默认写 `kind=rows` 的行级快照（`*.rows.sqlite`），只含本 patch 能触及的行 | 整库 `VACUUM INTO` 在 2.8 GB 索引上必然超 `--timeout 15s`（2026-11-09 真机 `EC-TIME`），且要求等于索引体积的空闲磁盘 |
| 回滚只 `DELETE`+`INSERT` 快照内的 key | 整表快照回滚会抹掉其它会话在 patch 期间的并发写入 |
| `ai_session_props` 必须出现在恢复语句里 | 它和 note/title 一样会被 patch 写，漏了就是「付了保费却漏保」 |
| 影响行数 > `scopedBackupRowLimit`(5000) 或 `SNORKELING_AGENTDATA_BACKUP_MODE=full` → 退回整库备份 | `tag.rename` 可能命中全部会话；且必须留一条不改代码的降级路 |
| 无 `kind` 字段的历史备份继续走整表恢复 | 旧备份不能因为改粒度而失效 |

判据（改动此路径时必须重新采数）：单会话 note/标签写入 **< 2 s**、新增备份文件 **< 1 MB**、
`patch-audit.jsonl` 里 `success:true` 且 `operations` 非 null。

---

## 10. 属性定义 scope（会话 / 仅此 Agent / 全局）

自定义属性有**两个正交的东西**，改动时必须分开想：

|  | 值（`SessionSummary.Props[key]`） | 定义（`agent:propertyschema`） |
|---|---|---|
| 存哪 | per-session（SQLite / meta） | settings.json 全局模板 |
| 谁能改 | `agentdata` patch（`session_prop.update`） | `wconfig.SetBaseConfigValue`（命令层） |
| scope 影响 | 不影响（值永远只写目标会话） | 影响「哪些会话能看到这条定义」 |

- **两套编码**：API/CLI/MCP 用 `session | agent | all`（空 = session）；settings 里用
  `""`（全局）| `"agent:<source>"`。转换只允许发生在 `pkg/agentcontrol/card_schema.go`
  （`schemaScopeFor`），别在别处再写一份映射。
- **agent 的 source 取自会话 key 前缀**（`pi:...` → `agent:pi`），不是 `origin`
  （origin 是扫描来源/机器，见 `SessionSummary.Origin` 注释）。
- **模板写入只发生在命令层**（`agent card set` 成功 apply 之后），`agentdata` 保持数据域单写者；
  前端同理：值走 `setSessionProps`，模板走 `SetConfigCommand`。
- **不传 scope = 旧行为**（不写模板）——这是外部调用向后兼容的判据；改这段必须保证
  `--prop` 不带 `--prop-scope` 时 `settings.json` 一字不改。
- **非法 scope 必须报错**（`E_USAGE`），不允许静默降级成 session。
- 读取侧 `agent card get` 返回按会话 source 过滤后的 `schema`（含 scope 原值），
  别让外部 Agent 自己猜哪些定义适用。
- **删除 = 值 + 定义一起删**：只清会话值的话，agent/global scope 的定义会让属性行立刻以
  空值回来（2026-11-11 用户反馈「属性删不掉」）。UI 的 Delete 必须同时调
  `setSessionProperty(key, null)` 和 `removeSchemaDef`；纯模板行（本会话无值）只能靠删定义。
  两条删除都不可省。

---

## 11. Agent Block 建块 + 发送（P0.4，`agentlaunch` / `agentsend`）

### 建块：目录是唯一事实来源，调用方只能「选」

- `AgentLaunchCommand`（`pkg/wshrpc/wshserver/agentlaunch.go`）必须经 `agentcatalog.List()`
  校验 profile 与 model；**未知 profile 必须拒绝**（`E_PROFILE_UNKNOWN`）——
  `agentcatalog.Resolve` 对未知名字兜底成「跑同名二进制」，直接用等于开放任意进程执行。
- 校验失败**不得创建任何块**（判据：`db_block` 行数前后相等）。
- 建块只能走 `CreateBlockCommand`；meta 与 GUI `createAgentBlockDef`（frontend
  `agent-launch.ts`）逐字段对齐，两处漂移 = 同一个块长得不一样。
- **模型 provider 展开**：目录条目带 `provider` 时，裸 id 一律展开成 `provider/id`。
  实测依据：pi 拒绝跨已认证 provider 的裸 id（`Model "deepseek-v4.1-flash" is ambiguous
  across providers…`）；claude/codex 条目无 provider，裸名保持不变。
- scope：`launch`（`data < launch < destructive`），`agentlaunch`/`agentsend` 同级——
  能建块就能发话，不给更低门。

### 发送：PTY 只有一个写入口，且要容忍启动竞态

- 写 PTY **只允许** `blockcontroller.SendInput`；前后端两条链（前端 CommonText
  pending-input / 后端 AgentSendCommand）互不触碰对方的 pending 状态。
- **必须**：bracketed paste（`\x1b[200~` + text + `\x1b[201~`）一次写入，延时（默认
  150ms）后单独 `\r` 提交。只 paste 不回车 = agent 收不到（实测）。
- **`ShellController` 先报 `running`、后建 `ShellInputCh`**（`manageRunningShellProcess`
  才建 chan）：见 `no shell input chan` 必须限时重试（3s），不许当成硬失败。
- 就绪判定以**块 term 输出文件**（`filestore.WFS.Stat`）的 quiet 为准，不信前端挂载状态；
  controller 未运行时 `ResyncController` 起 pty（后台 Tab 未挂载也能发）。
- 文本清洗：剥 C0/ESC（保留 `\n`/`\t`）+ 64KB 上限（`E_USAGE`）——注入通道不得带进
  终端转义序列。

---

## 12. 定时任务 send 模式（`mode=send`，12-07 起）

> 代码：`pkg/wconfig/settingsconfig.go`（`Block`/`FallbackLaunch`）、`pkg/scheduler/runner.go`
> （`ResolveSendTarget` / `RunStatusSkipped` / `SendToBlock`）、`pkg/wshrpc/wshserver/scheduledtask.go`
> （`sendToBlockForTask` / `liveBlocksForSend`）、`cmd/wsh/cmd/wshcmd-scheduledtask.go`。

- **语义**：`send` 到点向**已存在的 agent block** 投递 Prompt（走 AgentSendCommand），
  **绝不新建块、不改目标块 meta、不动 hero**。5 分钟级高频巡检必须用它——`block` 模式
  每 fire 一次建一个块（一天 288 个）。
- **目标解析顺序**（`ResolveSendTarget` 纯函数，`LiveBlockInfo` 由 wshserver 从块表构造，
  保持 scheduler 不依赖 wstore）：显式 `block` > `tab`+`hero`（hero meta = `hero` /
  `hero:name`）> tab 内唯一 agent 块。显式 block 允许跨 hero（id 是显式选择，日志打 hero 名）；
  多候选**不猜**，`E_NOT_FOUND` 列出 blockid+标题。
- **`tab` 约束**：send 模式只接受显式 tabid；`new`/`current`/空一律 `E_USAGE`
  ——理由：`current` 会发到任意 tab 的块，`new` 语义等于建块，都违背 send 的纪律。
- **找不到目标 = `E_NOT_FOUND`，不偷偷 relaunch**。`fallbackLaunch` 是预留字段，
  v1 不实现；未来若做「自愈」，应优先续会话（`agentresume` 语义）而非裸 launch。
- **防重入**：守卫必须落在 `DefaultTaskRunner.RunTask`——定时器 `go s.runner.RunTask`
  与手动 `wsh scheduledtask run` 的唯一汇聚点。同 task 上一轮未结束 → 本轮记
  `RunStatusSkipped` + `previous run in flight`，不排队；skipped 同样入 Store 与
  task meta（RunCount+1、LastRunStatus=skipped），run/list 可见。
- **入口现状（两条路，务必分清）**：
  1. **MCP（外部 agent 的正路）**：`snorkeling_scheduledtask_list/create/run` 已存在
     （`pkg/agentmcp/tools.go`，scope 依次 observe/data/launch）。create 已接 send：
     `scheduledTaskCreateArgs` 带 `block`/`hero`，写入前调
     `scheduler.ValidateSendTargetSpec`（与 CLI 同一实现）；run 走同一个 `RunTask`。
     新增 send 入口时**只改参数与校验，不另写一份目标判定**。
  2. **wsh CLI + 外部 token（不是 agent 的主路径）**：`scheduledtask*` 已于
     2026-12-07 登记进 `pkg/agentscope/commandScopes`（list=observe、create=data、
     run=launch，包 `F-1207-agent-scope-mcp-surface`）；`wsh scheduledtask create/run`
     持对应 scope token 可用。`wshadapter` 同日起对未登记命令 default-deny
     （包 `N-1207-agent-scope-default-deny`）：外部 link 调表外命令一律
     `E_FORBIDDEN` + 审计，`wshactivity` 走豁免；app 内（`WAVETERM_JWT`）不受影响。
     新增任何外部可达命令必须同 commit 登记 scope，漏登会当场 `E_FORBIDDEN`
     （回归保护：`TestAgentSurfaceRegistrationComplete` + `TestEveryToolCommandIsScoped`）。
