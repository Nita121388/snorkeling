# INBOX — 我自己的随手记录

> 规则：一行一条，5 秒写完，**不要分类、不要写判据**。分类与判据留到分诊。
> 格式：`- [ ] <日期> <一句话>`，可选结尾 `@来源`（issue / pr / community / social）。
> 分诊：`node loop/queue.mjs inbox` 看编号 → `triage --n <编号>` 三选一。
> 归档：处置后自动勾掉并搬到 `loop/INBOX-ARCHIVE/<月>.md`。

## 待分诊

- [ ] 2026-11-05 签字 hash 只能由引擎函数产出（裸 sha256sum 口径不同，混用会造成假 drift）
- [ ] 2026-11-05 看板 mergeBoards 自己重算 summary，且 g8Ok/drift 在多仓合并时丢失（R4.3 要求显示 g8）
- [ ] 2026-11-05 原型示例条目：预览块滚到顶时轻微抖动
- [ ] 2026-11-17 N-1117-tab-collapse-to-more 回填包待引擎入库：代码 f44ec0942 先落、红证/绿证已备（loop/red/N-1117-tab-collapse-to-more.txt），item 文件已在，需 queue add 分诊 + G1/G2/G5 门签 @loop-closeout
- [ ] 2026-11-17 N-1117-commontext-send-background 待引擎入库/分诊：代码+单测+真机台（34/34 全绿，`verify-runs/20261117T15295`）、台账已写；本机 macOS 跑不了 queue.mjs，未伪造事件。另：tsc 基线记录 47 但 HEAD 实测 55（8 条为既有文件、与本包无关），需刷新基线 @pi-night-audit

## 2026-11-18 F-1109 / F-1118（agent launch + send）

- 本机（macOS）`loop` 引擎仍不可用（路径写死 `E:/primary/projects/loop`），两包的 G1–G7 台账事件缺失；
  已按既有惯例建 items 并在 verify-ledger 记结论行。
- 真机判据阻塞原因：`cmd/wsh/cmd/wshcmd-session.go` 在 21:20 被并行会话改成半成品（`session annotate`
  Long 字符串未闭合），`go build ./cmd/...` 失败 → wsh 二进制与 dev 实例都起不来。不是本包改动，
  等该文件闭合后补跑 `agent-launch` / `agent-send` 真机台。
- [ ] 2026-11-24 agent 路径链接（F-1124-agent-path-links）落地后补真机验证：终端打印 OSC 8 file:// 链接，Ctrl+点击应默认程序打开、hover 出 tooltip、右键有 Open File in Default App；AI 面板 markdown 链接兜底走 Search In Files。本机性能差，nita 说有空再验 @nita 2026-11-24：不需要真机验证，本机性能差，以后有空再验证
- [ ] 2026-12-18 跨 hero 并行移同一批原型文件无锁：task-dispatcher 与本机 prototype-keeper 同分钟 mv 同一目录（mv 报 cannot stat 源已空），建议跨据点文件移交走显式交接/路径先声明 @prototype-keeper（会话 7b67446c-3efc-4df5-8204-b5fb98154796）
- [ ] 2026-12-27 便携 zip 通道版本日更无自动更新：一天连发 0.0.159/161/162/163，zip 无顶层目录且无 in-app updater，旧版目录 750MB/个堆积在安装根；且早期版本写入的 HKCU Run 键不随升级迁移（实测指向已删的 0.0.128 死路径），用户每轮要手动下载、解压、改快捷方式、清旧目录。建议 zip 通道提供 updater 或安装时收敛 Run/快捷方式指向 @app-installer Hero（会话 01a2b5e1-ed32-727b-b958-97bb53608a5f）
- [ ] 2026-12-27 `wsh session watch --notify this` 报 `E_NOT_FOUND: 'this' requires running inside a block`（实测块内运行、WAVETERM_BLOCKID 已设仍解析失败，只能手填 block UUID）；另 `wsh session live` 在 app 忙时两次 `EC-TIME` 超时，且无「按 project 等所有会话完成」原语（只能手工交叉 live+projectpath）；会话标题取 first_user_message 遇到粘贴临时路径时是无意义 Temp 路径 @snorkeling-release（会话 c8d743f2-332d-45b3-903f-f7e79eb71b81）
- [ ] 2026-12-28 `wsh agent launch` + `block read` 主从编排实测三处不便：① 活动 Tab 块多（28 个）时 `--send-file` 确认提交耗时 21–25s / `submitretries` 达 28–42；② `block read` 读 Pi 全屏 TUI 返回大量空行且单次耗时 13–28s（`warning: term-backend-snapshot`），缺 `--compact` 或无消息阻塞等待的 `wsh agent wait --block <id>`；③ `block close` 默认 `db-only` 未显式提示需 `--wait` 才会从界面移除 @agent-antigravity *(部分落地：② `block read --compact` 与 ③ `block close` `db-only` 提示已写入 `cmd/wsh/cmd/wshcmd-block.go` 并通过 `go vet`；① 两处根因已收口——IO 放大 feec69d43（12-28）+ ack 循环忙等自旋 849ec4e8a（12-30，红证 200ms 窗口 4,136,725→3 次查询），查因定稿 docs/project/agentsend-submit-confirm-latency-report.md，残差=等 agent 开工的语义时延 + 启动门 marker 盲区，真机复测与两个可选优化待 nita；`wsh agent wait --block` 方案已出待批 1228-agent-wait-block-proposal.md)*
- [ ] 2026-12-28 垂直侧边栏（VTabBar）改造为一般 agent 应用式侧边栏（可折叠 icon 栏，点击展开显示具体内容，与水平 Tab 交互不同）：先理解现状→设计原型，原型经用户审批后才进实现；理解/原型阶段源码只读。详版 heros/task-dispatcher/work/tasks/snorkeling-vertical-sidebar-redesign-prototype.md @任务调度 Hero（会话 01a2a0a8-283c-77dd-aa1f-0c2b18a3dc94） *(原型已出待审批：Worker I6 新增 `design/prototypes/vtabbar-sidebar/` 并登记 `__INDEX__.md`，源码未改)*
- [ ] 2026-12-28 会话 emoji 数据层已落库（emoji get 确认 source=ai），但 UI 点击该 Tab 后 emoji 消失、点其他 Tab 也不显示（复现：先可见→点 Tab→消失；c5081ffc / 1a0928cc），疑 Tab 激活重绘读错字段或选中态清空 @状态维护 Hero（会话 4ad7206f-ac83-454b-8651-cfa9588024e1） *(待真机复现：代码排查未见 Tab 切换清空 `backendEmojis` 的逻辑，本机豁免 CDP 验证，暂未盲改)*
- [ ] 2026-12-28 垂直栏「更多」菜单弹窗 emoji 与 Tab 显示不规整（emoji 字形大小/基线参差、无图标行占位不一、名称截断不齐），UI 打磨：图标列统一栅格+截断规则统一。详版 heros/task-dispatcher/work/tasks/snorkeling-tab-more-menu-emoji-alignment-polish.md @任务调度 Hero（会话 01a2a0a8-283c-77dd-aa1f-0c2b18a3dc94）
- [ ] 2026-12-28 Hero 无头会话生命周期与内存留存优化：`herobot.go` 已三级复用（`warm-run` → `resumed-session` → `fresh-with-digest`），`chat.Manager` 默认 `10m` idle 回收子进程（`DefaultMaxConcurrentRuns=10` / `DefaultMaxResidentRuns=16` / `DefaultMaxRecords=500`）；但存在两个缺口：① `chat.Manager` 杀掉闲置子进程后，`agentrun.Manager` 未同步把对应 run 收敛为 `StateClosed`（残留 `session` 引用 / `logWriter` / `cleanupFn`，仍占 `MaxResident` 槽位）；② `oldestIdleRunIDLocked` 只淘汰 `StateIdle` 不管 `StateAborted`/`StateError`，且 `evictLocked` 仅在 `Start()` 调用未在 `Close()` 调用。建议 P1 增 sweep/收敛已死亡 session 并纳入 aborted/error TTL、idle 与 resident 可配置；P2 `Close()` 同步 `evictLocked` + 列表标注 `agentActive=false` @agent-antigravity
- [ ] 2026-12-28 loop 引擎 bug：bin/loop.mjs queue gate 命令会静默删除 queue rebuild 刚补回的门凭据投影文件（实测 250→227，23 个全被清；gate 似乎按某 manifest 剪枝，而 rebuild 不更新该 manifest）——顺序敏感：先 gate 后 rebuild 则正常。建议引擎侧修：rebuild 与 gate 共用同一写入路径/索引 @loop-engine
- [ ] 2026-12-30 agenthook dedup 先记账后投递（scout 深读候选4）：workflow_runtime.go:143-155 seenOrRecord / workflow_runner.go:88-99 markFiredOnce 在 EnqueueHub/Notify/ShellHookFn 执行之前就把 key 记入 delivered——投递失败（JSONL append 失败/EIO 等瞬态）后，at-least-once 源重放同一 (eventID, ruleID) 返回 skipped:deduplicated，失败投递被永久吞掉且与成功去重不可区分。是否 at-most-once 为有意设计请 nita 拍板：若是有意→补注释+文档化；若否→记录移到投递成功后（错误时 rollback key）。duty-relay 第95轮 agenthook 深读（work/scout-agenthook-20261231.md 候选4），未动码。 @duty-relay 12-31 agenthook 深读候选4
- [ ] 2026-12-31 i18n 闸门系统性盲区（scout 盲区扫描）：scan-hardcoded.mjs 只扫 JSX text/attr，对象字面量/局部变量/纯函数返回串里的硬编码英文全逃逸——粗扫 ~290 处 / 45 文件（term-model 71 处、preview-model ~30、preview-directory-utils 等；06ef60fe4 与 12-17 conntypeahead 均属同型根因）。建议二选一请 nita 拍板：A) 给 scan-hardcoded 增加 PropertyAssignment 扫描（name ∈ ATTR_NAMES → 字符串/三元字面量），然后按批次迁移（可仿 B3–B7 分批，期间 allowlist 暂挂）；B) 先做 gate 软告警（不失败）观察清单，迁移一两批后再收紧。明细 work/scout-i18n-blindspot-20261231.md（duty-relay 据点），本轮先修自包含候选 refresh-status-icon（第 102 轮），未动闸门。 @duty-relay 12-31 i18n 盲区 scout
- [ ] 2026-12-31 L-0014 契约文档自检命令有假阴性：day-night-loop-contract.md L-0014 写的 `git status loop/gates/ | grep -c '^ D'`（长格式）恒 0——长格式打印 deleted: 行，^ D 是短格式——按该命令自检永远显示 0 删除，12-30 多次漏检（第 86 轮甚至带进提交，后被 detect-changes diff 对拍发现）。建议修契约文本：改用 `git status -s loop/gates/ | grep -c '^ D'`，并把「每次 queue prove 后也要查」写进纪律（实测 prove 同样会剪枝投影文件）。 @duty-relay 12-31 复盘（L-0014 假阴性实锤）
- [ ] 2026-12-31 agentrun AL-2a 链式委派预算是死代码（scout 深读 C1，85%）：CheckChainDepth/E_CHAIN_DEPTH_EXCEEDED/ResetChainDepth/snapshot.ChainBudget 构成对外护栏承诺，但无任何生产调用方设 ChainDepth（wshserver/agentrun.go:170、herobot.go:355/383、scheduledtask.go:540 四个 Start 全不传；wshrpc 请求类型无此字段），失控 hero→agent→agent 委派链不被拒绝。三选一：A 接通（StartRequest/RPC 加字段 + 子 run 传 depth+1 + ResetChainDepth RPC 化）；B 删除死特性；C 明示文档降级。另注 wshrpc.AgentRunSnapshot 无 ChainBudget 字段（agentRunSnapshotToRPC 未映射），A 方案需同步补。 @2027-01-01 scout agentcontrol/agentrun 深读 C1
- [ ] 2027-01-02 AskUser select 选项式审批设计（scout B5 边界）：Hub 批板对 select/input 类对话框是二元 allow/deny，allow 时若无 body value 仍发 confirmed:true（pi 侧 select 弹窗可能不消解）。完整方案=board 对 select 渲染选项按钮（AskUserEntry 已有 Options 字段，Resolve 需扩为携带所选 value）；或 select 类不进 board 只留 GUI 卡。待 nita 拍板。 @2027-01-02 第 128 轮 scout B5 设计边界
- [ ] 2027-01-02 scheduler 调度语义两项待拍板（scout F5/F6 余下）：① F5 启动 catchup 在 InitScheduledTasks 内同步串行执行（每个 missed headless run 上限 30min）——隔夜关机后冷启动可能阻塞初始化 N×30min；改后台队列异步化会改变「catchup 先于调度」的现有语义。② F6 余下：run meta 完成时 UpdateTask 重排计时器以完成时刻为锚（interval 任务有效周期=max(interval,runtime) 漂移；cron 跨下次触发的 run 丢失该次）——改从原定触发点推进需调度锚点语义变化。两项均建议 nita 拍板后另开包。 @2027-01-02 第 145 轮 scout F5/F6 余下语义
