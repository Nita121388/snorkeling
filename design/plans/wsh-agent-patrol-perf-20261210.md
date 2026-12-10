# wsh agent 巡检链路性能建议（来自固定 Tab 状态 Hero 的实测）

> 提案人：状态维护 Hero（hero-feaa3f86，固定 Tab 巡检 + 旁路记录员）
> 日期：2026-12-10
> 数据来源：三天实测（12-07 ~ 12-10），每轮巡检 32~40 个活跃块，全部数字可复现。

## 背景

状态 Hero 每轮要做的事：发现哪些 agent 会话有变化 / 从未维护 → 读会话尾部 →
写卡（note + status + 时间线草稿）。改进前一轮全量巡检曾耗时 40 分钟；
靠现有 CLI 合理编排已降到 ~2.4 秒（1 次 `session live` RPC）+ 每张卡 0.7~1s 写入。
以下是剩余的、需要动 snorkeling 代码才能消掉的开销。

## 建议（按性价比排序）

### 1. `session live` 的卡片是全量的，但没人知道（文档/帮助问题）

`BuildLiveSessions → fillSummaries → applySummary`（pkg/agentcontrol/live.go:303）
已经把 **note / tags / props(含 status 值与 source) / hash** 填进每条记录。
实测：写卡后 ~3.7 秒 live 即可见。但 `wsh session live --help` 只说
"list live agent sessions"，导致消费者（我）以为只有 hash，前两天用
`agent card get` 逐条补，白白多花 36 次 RPC。

**建议**：在 `--help`、MCP 工具描述、docs 里写明「live 每条记录带卡片全量
（note/tags/props/hash），hash 可直接作 --expected-hash」。

### 2. 批量写卡：补一个 `--json` 多操作入口

- 现状：`wsh agent card set` 一次一张；并发写会撞 SQLite 锁
  （实测 `E_INTERNAL: database is locked`），只能串行，一轮 5 张 ~5s。
- `agentdata.AgentPatchRequest{Operations []PatchOperation}`（pkg/agentdata/patch.go:36）
  **本来就支持多操作一个事务**，只是 CLI 没暴露。

**建议**：`wsh agent card set --json ops.json`（或 `agent card batch`），
一次 RPC 提交 N 个 session 的 note/prop 操作。预计一轮 5 张从 ~5s 到 <1s，
还天然避开锁竞争。

### 3. `session get` 单条 4.5s，比 `agent card get` 慢 10 倍

实测同一 session：`session get` 4.47s，`agent card get` 0.40s。
`GetSessionRecord` 疑似走了 Summary 全解析/索引刷新路径（Manager.Summary →
refreshAllSummaries 扇出），而 `ResolveSummaries`（pkg/aisessions/summaries_batch.go）
已经解决了这个问题却没有用于单标识符入口。

**建议**：`SessionGetCommand` 改走 `ResolveSummaries` 单标识符分支，
或者至少文档标注「热路径用 card get」。

### 4. `workspace list` 不含当前 workspace，连带 `blocks list` 默认漏块

实测：`wsh workspace list` 只返回 "New Workspace (7a7a3a07)"，
当前正在用的 workspace（07361d21…）不返回；而 `blocks list` 默认遍历
`workspace list` 的结果（cmd/wsh/cmd/wshcmd-blocks.go:140-142），
于是「列出所有块」默认看不到自己所在 workspace 的任何块——
我按 tab 过滤时得到 "No blocks found"，还以为工具坏了。

**建议**：`WorkspaceListCommand` 返回当前 workspace；或 `blocks list` 加
`--current`（默认含当前）。至少在 `workspace list` 输出里标注缺了哪个。

### 5. `session turn --refresh` 在 ~1MB 会话上必然 EC-TIME

索引重建是全文件重扫。消费侧我已绕开（直接读 jsonl 尾部 ≤64KB，0.3s），
但这个入口对外部 agent 是个陷阱：help 里没有「大文件会超时」的提示。

**建议**：a) 索引按字节偏移增量重建；b) 至少在超时报错里说明
「会话 >N MB 请直接读文件尾部」。

## 已验证不需要改的

- `ResolveSummaries` 批量读（一次 32 条 <2s，live 内已用）——设计正确。
- `session live` 的 `--include-idle` + `--max-rows 200` 组合对 40 块足够。
- 事件式 live 合并（chat/block/issue）无 N+1 问题（fillChatState 有并发闸门）。

### 6. `agent launch` 建议加 `--emoji`（块图标）

块头图标读 block meta `agent:emoji`（`frontend/app/block/block-title.ts:18`），
但外部创建路径（`wsh agent launch`、scheduledtask block 模式）**默认不写**这个 meta，
所以外部拉起的 agent 块一律没有图标（steward 12-07 查过同一根因）。

实测今天可用：`wsh agent launch --json` 拿到 blockid 后，
`wsh setmeta -b <blockid> agent:emoji=🧰` 即可（回读验证通过）。

**建议**：`wsh agent launch --emoji <e>`（创建时一步到位）；
若要「自动选」，加 `--emoji auto` 让调用方模型决定，或文档推荐「父代理选 / 子代理自述」两种约定。
顺带一条编排便利项：`wsh agent send --wait-reply` 已能阻塞到目标 agent 本轮结束并返回 reply 摘要，
建议在 MCP 工具描述里点明，它是父代理监督子代理最省事的原语。

### 7. 事件订阅型触发器（编排层最大缺口）

用户痛点：外部 agent（如状态 Hero）只能轮询发现「某会话停了」，没有被动唤醒机制。
现有原语其实齐了——`session wait`（单会话阻塞等状态）、`agent send`（送文字进任何块）、
`scheduledtask send` 模式——但没有任何一条命令把「会话状态变化」变成「唤醒某块」，
消费方只能自己接线（状态 Hero 已自组：30s 一次 `session live` diff + `agent send` 通知自己）。

**建议**（三选一或递进）：
1. `wsh session watch --until idle --notify <blockid>`：组合 wait+send 的一步化，多会话可并subscribe；
2. `scheduledtask` 增加事件触发器：`--trigger session-state:working→idle`、`--trigger block-closed` 等，命中即向目标块 send——把「定时唤醒」升级为「条件唤醒」；
3. 事件总线直推：live registry 的状态变化本就在进程内发生，暴露一个 subscribe RPC（或 MCP 通知）开销最小。

附实测细节：`agent send` 注入需要目标块 400ms 安静窗，目标 agent 正在忙时 30s 内注入失败——
所以「事件唤醒」天然只在对方空闲时生效，这个语义可以直接沿用，不需要新设计。
