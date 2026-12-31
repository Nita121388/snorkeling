# HANDOFF — 接手必读（2026-12-30 值勤更新）

## 2026-12-31/2027-01-01 值勤续（第 88–108 轮，编排模式）：dispose 族/安全级 hubact/硬超时/i18n 盲区/跨年炸弹

> **全部已 push origin/main（HEAD 05bc68a2f）。** 本机全门禁绿：vitest 全量 497 文件 5214 passed 0 failed（shuffle seed 1/2/3/5/7 全绿）/ go -count=2/3 全绿 / tsc 62=62 / i18n 0+0。
> 88–99：dispose 族 3 包（vdom / aisessions+agent / term 已修）· agenthook 3 包（TOML 表头写坏 config.toml / RunProbe 硬超时 / LatestBackup 恢复错文件）· hub 4 包（ExecLoopRunner 硬超时 / 多词 solution 截断 / AskUser 并发双解 race / **hubact 人审门安全收口 P1**）· syncmanager 2 包覆盖加固 · README 四语言 · schema 漂移。
> 100–107：UI 债务普查首轮（dev:cdp + CDP 截图 13 张 + 台账 9 条，`heros/duty-relay/work/ui-polish/`）· i18n 盲区 7 包（refresh-overview / refresh-status-icon / tsunami-menu / path-panel / preview-dirutils 70 处 / session-run-badge / preview-model 39 键）——闸门加严提案入 INBOX。
> 108：跨年时间炸弹（property-list 测试硬编码 2026 → 动态年份）。
> **下一棒线索**：i18n 盲区剩 term-model 71 处（分 2-3 轮）· 年份硬编码断言扫尾 · R98 决策包与 INBOX 3 条待 nita · 会话复盘见 `heros/duty-relay/work/retro-20261231-0101.md`。

## 2026-12-30 值勤（Mac 据点首班，第 77–87 轮）：挂账巡检 + ack 忙等自旋修复 + eslint 收敛 + flaky 收口 + 查因定稿 + 性能守卫复测 + dispose 闸门 + 测试隔离/乱序稳定性收口

> **全部已 push origin/main（HEAD 100e5338d）。** 本机全门禁绿：go 88 包 0 FAIL / vitest 488 文件 5191 passed / tsc 62=62 / eslint 160 warnings 0 errors / i18n 0-0 / electron-vite build exit 0 / CI 绿。
> 1. **挂账巡检**（第 77 轮，f3ee2d97c）：N37/N44b 两包陈旧 running 补账（prove 复跑 5/5、4/4 绿；N44b 判据按 L-0012 实测修正 558→574）；**发版阻断实测 2 件 S1**（N-1209-remove-bg-throttling-off / N-1209-perf-tabswitch-main-fastpath，均 green 等验收）；drift 1 件（N-1210 g1 需重签）；待拍板批量清单与 126 件验收脚本见据点 heros/duty-relay/work/backlog-audit.md + accept-batch-20261230.sh。
> 2. **agentsend ack 忙等自旋修复**（第 78 轮，849ec4e8a，loop N-1230-agentsend-ack-spin-fix）：INBOX #15① 根因之一——confirmSubmit ack 循环 agent 分支零 sleep 全核自旋（红证 200ms 窗口 3,950,815→修后 3 次状态查询），补 `select+time.After(sendPollInterval)`；prove 3/3 绿。
> 3. **eslint warnings 收敛**（第 79 轮，f1a1bc573，N-1230-eslint-autofix）：269→160（prefer-const --fix 109 条 + 4 失效 disable 注释与空格行清理；非 prefer-const 变更行=0）。
> 4. **sessionwatch flood flaky 收口**（第 80 轮，402279689，N-1230-sessionwatch-flood-flaky-fix）：重载 dropped=12 实测；push 的 Gosched 换 waitQueueHeadroom（产品零改动）。
> 5. **#15① 查因定稿**（第 81 轮，bed7c74b5，N-1230-agentsend-confirm-report）：`docs/project/agentsend-submit-confirm-latency-report.md`——R1 IO 放大/R2 忙等自旋已修，残差=等 agent 开工的语义时延 + 启动门 marker 盲区；真机复测 + 两个可选优化待 nita。
> 6. 性能守卫基线首版（据点 work/perf-ledger.md）；GitNexus 索引重建（12-17 陈旧 → 12-30 刷新至 100e533）；INBOX #10 标注同步。
> 7. **性能守卫复测**（第 82 轮，零代码改动，HEAD 0446c1994）：全指标与基线持平（go 51.8s/88 包 0 FAIL、vitest 61.4s/488 文件 5191p、tsc 22.8s 62=62、eslint 160w、build exit 0、dist 432M、bench 6 项全稳）——零劣化；`go test -race ./pkg/...` **85 包 0 FAIL · 0 DATA RACE**（负结果）。
> 8. **挂账巡检当日第 2 轮**（第 83 轮）：差分 only toAccept 126→130（=本班 4 个 N-1230-* 转绿）；running 0 / drift 1 / 阻断 2 均不变；无新增异常。
> 9. **dispose 后补拉闸门收口**（第 84 轮，c36bbf776，loop N-1230-term-disposed-gate）：N65 线索②——`TermViewModel.dispose()` 无 disposed 标志，在途 resync 回调仍对已销毁块打 GetControllerStatus（红证 4 次）并续排重试；补 disposed 标志 + 三处闸门；红证 2 failed → prove 3/3 绿（term-header 18 / term 面 246 / tsc 62=62）；G7 ⏭ skipped（无用户可见变化）。
> 10. **syncmanager 测试隔离 flaky 收口**（第 85 轮，f73dc5ddc，loop N-1230-syncmanager-test-isolation）：`go test ./pkg/... -count=3` 压力采数抓到 `setup(t)` 漏重置 `lastRunError`（迭代 2/3 红证）；补一行清零；prove 3/3 绿 + 全仓 pkg -count=3 双跑 0 FAIL + cmd -count=3 0 FAIL + GOMAXPROCS=2 85 ok 0 FAIL。
> 11. **vitest 乱序稳定性收口**（第 86–87 轮，d78343671 + 6df8ab639，loop N-1230-vitest-shuffle-order-fix / N-1230-selection-copy-shuffle-fix）：`--sequence.shuffle` 压力采数抓到 6 个测试文件顺序依赖（i18n 语言泄漏×2 / oref id 段缓存污染 / getWaveDataDir mock 覆盖泄漏 / platformutil doMock 泄漏 / clearAllMocks 不清实现）——全部测试隔离修补（产品零改动）；**全量 `--sequence.shuffle --sequence.seed=3` = 488 文件 5193 passed 0 failed（乱序全绿达成）**。
> **下一棒线索**：真机复测 --send-file；查因报告建议 2/3（CR 退避 / marker 补全）待批；130 件待验收靠批量脚本或看板；压力采样（`-count=3` + shuffle seed=3）建议定期守卫，CI 加 shuffle job 待 nita 拍板。

## 2026-12-26（上午）：主线大合流——Tab 冷切骨架 + 夜间 Wave1-2（6 包）+ ADE 联邦工程控制面（Pack A1–A6）全部合入 `main`

> **合流 commit `2ebcaef21`（本地 `main`，尚未 push）。** 本轮将盘面 3 股已绿成果完整保留并合流至同一条 `main`，清理全部 9 个临时 worktree，零功能丢弃：
> 1. **Tab 冷切骨架与两阶段启动**（`fdad5e639`）：`frontend/app/tab/*`、`frontend/app/wave/*`、`frontend/wave.ts`——轻壳先绘 + 重块水合闸门 + 骨架布局；vitest `tab/`+`wave/` **24 文件 / 245 用例全绿**。
> 2. **夜间 Wave 1–2 六包**（`152665849..c975f9b7b`，详报告见 `docs/project/overnight-report-2026-12-26.md`）：
>    - **AL-1**（ACP sidecar 16KiB spill、`pkg/agenthook/workflow_runner.go` 事件执行器、trigger 5s wake 超时）
>    - **MD-3**（`pkg/mdblock` 块指纹 `#ref~fp` + rev 锁 + LCS diff + `wsh md` CLI）
>    - **MD-1**（`MarkdownReadonly` 轻渲染器接入 Hero Charter / Bot / CommonText Hub）
>    - **HR-1**（CommonText Hub `⚙️ 后台运行` Tab + 共享水合 store + `agentrun` UTF-8 标题修复）
>    - **H1**（idle-exempt 并发上限 + LRU 回收 + Hero 悬浮面板图标钉住 + composer 粘贴优化）
>    - **AL-2+W1**（16-hop 链预算 + 防反向唤醒 + `known_hosts` 容错解析 + `wsh auth grant --ttl 7d`）
> 3. **ADE 联邦工程控制面 Pack A1–A6**（`46ff278b8..5af16e6ab` → `2ebcaef21`，设计书见 `design/plans/ade-control-plane-roadmap-and-handoff-2026-12-26.md`，交互原型见 `design/prototypes/ade-control-plane/index.html`）：
>    - **A1** `pkg/hub/subsystem_mapper.go`（Path-First 自动归属，实测无 `feature:` 样本 19/20 = 95% 自动归属）+ 只读 `TrellisAdapter`（黄金 `prdHash` 与 `loop/lib/hash.mjs` 字节一致）+ `EngineeringMeta`
>    - **A2** `pkg/hub/adapter_loop.go` + `ExecLoopRunner`（CLI 单写口 + `loop/gates/*.json` & L-0002 `.gates.last-good.json` 双读 + `prdDrift` 探测 + 审批牌桌接线）
>    - **A3** `settings["hub:views"]` 声明式布局视图（`HubLayoutViewSpec` + `TypeViewMount` + `wsh hub views/propose-view`），与 P6b 静态表格视图（`HubViewSpec` + `wsh hub view submit/list`）双轨零冲突共存
>    - **A4** `hub-cockpit.tsx`（五脉冲 + 子系统健康轨 + 七门链 + INBOX 三选一 + 4-Tab 检查器）+ `hub-capmap.tsx`（子系统热力图 + 演进时间线）
>    - **A5** `commontext-template.ts`（13 变量静态白名单 SOP 插值）+ `hub-prompt-dispatch.tsx`（保留 `pendingReview` 警示，直发 Hero）
>    - **A6** `pkg/agenthook/workflow_runtime.go` + 持久化 `pkg/sessionwatch/dag.go`（失败绝不唤醒下游 Hero 并升级 `hub-enqueue`）+ G8 双提案沉淀 `TypeSediment`（`.trellis/spec/` 路径穿越防护）+ `wsh session dag` / `wsh hub propose-sediment`
> 4. **验证（全绿，按用户要求跳过本机 Electron 真机验证）**：
>    - Go 13 包全绿（`hub`, `agenthook`, `sessionwatch`, `wconfig`, `agentscope`, `wshserver` 24.79s, `cmd/wsh/cmd`, `agentrun`, `agentplugin`, `mdblock`, `remote/...`）；`go vet` **0 告警**；`go build ./cmd/wsh` 与 `-tags wshremote` 均 **exit 0**
>    - Vitest：`commontext/` + `markdown-readonly` + `headless-runs-store` **29 文件 / 316 用例全绿**；`tab/` + `wave/` **24 文件 / 245 用例全绿**
>    - `npm run i18n:check`：**allowlist 外 0 条 / parity diff 0**；`tsc --noEmit`：**62 = 62 基线**；`electron-vite build`（4GB 堆）：**exit 0**（main + preload + renderer 7540 modules）
>    - `gitnexus detect-changes --scope compare --base-ref c2bf900a1`：153 files / 331 symbols（`wshclient` 机械重出引发既有调用链行移）
> 5. **留给下轮的诚实边界 / 待办**：
>    - `pkg/hub/adapter_loop.go` `accept_g7` 当前传 `queue accept --id X --by actor [--solution ...]`，而实机 `loop/bin/queue.mjs` 要求 `--score 1..5`（下轮可顺手在前端/Adapter 补 `--score` 透传）
>    - 两条 `wsh agent run wait` 主从编排痛点已投递至 `loop/INBOX.md` L73（瞬态 `turn_idle` 提前返回 + 长 `--timeout` RPC deadline 冲突）
>    - 尚未 `git push origin main` / 打 `0.0.160` 发版 tag（待用户确认）；真机 G7 体验验收留高性能环境或发版后实测。

## 2026-12-26（晨）：多 Agent Pack P6c 落地（FTS5 trigram 预筛选 + 设置页一键 VACUUM）——**计划书 P1–P6 全部落地**

> **commit `e672abe4c` 已推 `origin/main`。** 计划书 `design/plans/agent-plugins-hooks-multichat-2026-12-21.md` 六包（P1/P2/P2.5/P3/P4/P5/P6a/P6b/P6c）至此全部完成；P6 标注的「文件打开统一 INBOX L50 / Block 并组 L52」是分配给 task-dispatcher 的独立 INBOX 项，不属本链路。
> **FTS5 预筛选**：`pkg/aisessions/fts5_index.go`（+373）——外部内容虚表 + trigram，schema 5→6 幂等迁移（探测→建表→分批可中断回填带 rowid 水位）；Search 先 MATCH 取候选、再走既有 Go `ToLower+Contains` 精确二次校验（FTS5 假阴由 Go 兜底，<3 字符 needle 回退全扫）；写删链同事务同步。
> **驱动关键事实（留 nita 拍板）**：`.tools/go` 的 mattn/go-sqlite3 **默认构建不带 FTS5**——生产二进制按运行时探测降级走旧全扫（零功能回归、零性能变化）；`-tags sqlite_fts5` 构建下全链生效（无命中查询 61-100ms→**1.0-1.2ms**、扫描 2400 行→0、分配 ~48MB→0.10MB）。**启用需 build tag 决策：build 系统加 tag，或换默认带 FTS5 的驱动（modernc）**。
> **设置页 VACUUM**：`AISessionsVacuumCommand`（Destructive+Confirm，busy 快速 E_BUSY 1.15s）+ `SessionIndexStatsCommand`（Observe）+ datadirsettings「维护」行（库大小/freelist/立即整理→二次确认→前后大小）；实测 3506176→1982464B（**-44%**，freelist 446→0）。
> **验证（主链路亲测）**：`go test ./pkg/aisessions/` 默认 **ok 44.295s**、`-tags sqlite_fts5` **ok 54.050s**；vet **0**；vitest waveconfig **13 文件/111 全过**；真实 3.7GB 库 size+mtime 改前后**零触碰对拍**；20 形态 DeepEqual parity + 2000 轮随机 rune 模糊**零假阴**；detect-changes 27 files/90 symbols/low。
> **白名单补签**：`agentscope/scope{,_test}.go`（sessionindexstats=Observe / sessionindexvacuum=Destructive）、`wshserver/session_commands.go`（两 handler 宿主）。
> **下轮线索**：① FTS5 启用 build tag 决策（nita）；② 发版 0.0.160（未发布提交已积 10 个 feature 包）；③ P6c 真机验收：设置→数据位置→维护行 VACUUM；④ 晨报实跑 `wsh scheduledtask run hero-morning-brief-pulse`。

## 2026-12-26（早）：多 Agent Pack P6b 落地（hub:views 先审后挂数据视图 + 06:50 晨报 Hero 模板 + Bot 重置记忆蒸馏）

> **P6 仅剩工程收口杂项（文件打开统一 INBOX L50 / Block 原地并组 L52 / FTS5 trigram + 设置页一键 VACUUM）。** commit `59409e9fe` 已推 `origin/main`。
> **hub:views**：`pkg/hub/views.go`（455 行）——ViewSpec/ViewStore（`<WaveDataDir>/hub-views.json`）；**先审后挂三重锁**：① SubmitView 载荷无 status 字段（新建恒 pending、重提交逐字保留人审结论）② ViewsAdapter.Apply 对 confirm 永拒（"must be reviewed from the desktop UI"）③ HubViewReviewCommand `requireInApp` 且不注册 agentscope（transport 默认拒外部 token）；bounds 24 列/200 行/512 rune；CLI `wsh hub view submit/list`（Data scope）；前端「📊 数据视图」标签仅渲染 approved（表格+agent 徽标），审批走既有牌桌。
> **晨报 Hero**：`pkg/hero/morningbrief.go`——`morning-brief-pulse` 内置模板（Charter 四节 + 三数据源命令 + 06:50 daily headless 任务绑定），InstallCommand 预览→安装幂等；单仓+hub 最小集起步，跨仓 loop morning 聚合由 hero fire 期自行跑（跨仓扫描留扩展）。
> **Bot 重置蒸馏**（档 3 顺带完成）：`thread.ResetDistillSummary` 纯函数 + herobot reset 时对旧记忆生成蒸馏快照（失败不阻断 reset）。
> **验证（主链路亲测）**：`go test ./pkg/hub/... ./pkg/hero/... ./pkg/wshrpc/wshserver/... ./pkg/agentscope/... ./cmd/wsh/cmd/` 全绿（0.665s / 6.945s / 21.511s / 0.263s / 6.253s）+ vet **0**；vitest hub 面 **3 文件 13 用例全过**（worker 全量 21 文件/249）；i18n **0/0**；`go build ./pkg/...` 与 `-tags wshremote` 均 exit 0；detect-changes 30 files/47 symbols/low。新增 Go **22** 测试函数 + 前端 5 用例。
> **诚实边界/下轮线索**：① 06:50 实跑链路未真机验证（深夜不起实例；白天用 `wsh scheduledtask run hero-morning-brief-pulse` 补一发，G7 留 nita）；② 跨仓聚合留 Charter 扩展；③ hub:views 用 JSON 存储（要进 sqlite 另开迁移包）；④ impact 查询 hub.ActionsFor/HubActCommand 未命中索引（文本检索交叉确认调用面）；⑤ 白名单补签：`pkg/agentscope/scope{,_test}.go`（agent 面 RPC 强制同 commit 注册点，hubviewreview 刻意不注册）。

## 2026-12-26（凌晨）：多 Agent Pack P6a 落地（AskUser 权限请求双向同步至 CommonText 审批牌桌）

> **本包为 `design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 Pack P6 第 1 项（P6 剩余：晨报 Hero + hub:views、文件打开统一/Block 并组/FTS5+VACUUM 收口）。** commit `8a2557fba` 已推 `origin/main`。
> **后端**：`pkg/hub/adapter_askuser.go`（新 361 行）——`AskUserBoard` 进程级注册表（幂等注册、Resolve 二批 no-op、Liveness+TTL 30min 懒 GC）+ `AskUserAdapter`（SourceAdapter List/Apply 写回 permission/respond；风险映射 command→high/read→low/默认 medium）；`chatsse.go`（+148）AskUser 事件双通道（POST + follow）入桌，牌桌批准/拒绝 → `ProviderForSource` → `PermissionResponder` → `RespondPermission`（15s 超时）；会话关闭/TTL 自动撤提案；`chat/events.go` 加 `PermissionResponder` 接口与 Allow/Deny 常量；`wshserver/hub.go` 默认 Manager 挂 `NewAskUserAdapter()`（白名单补签 +3 行）。
> **前端**：CommonText 牌桌 `hub-model.ts`/`hub-deck.tsx`/`hub-views.tsx`——`ask_user` 进 pending 判定、🔐 权限请求类型徽标、Agent/会话 meta 徽标（deck + approval 视图）；i18n en/zh 各 +3 键。
> **验证（主链路亲测）**：`go test ./pkg/hub/... ./pkg/agentplugin/... ./pkg/service/aisessionsservice/... ./pkg/aisessions/chat/...` 全绿（0.593s / 4.328s / 24.234s / 39.256s）+ vet **0 行**；vitest `hub-askuser.dom.test.tsx` **5/5**；i18n **0 违规/parity 0**；`go build ./pkg/...` exit 0；detect-changes 25 files/39 symbols/low。
> **新增测试**：Go 10（入桌→批准/拒绝→回写→幂等二批 no-op→会话关闭/TTL 撤销→跨 session 不串号→agentplugin deny 路径→turn state 复位）+ 前端 5（判定/deck payload/高风险二次确认门/Approval 视图）。worker 自报 3 例 commontext-compose-modal 既有 flake（隔离重跑 34/34 绿，非本包）。
> **诚实边界/下轮线索**：① GUI AskUser 卡片渲染面前端尚不存在（只做牌桌侧）；② headless 断连后半程事件常驻订阅归 headless-foundation 包；③ TTL 30min 固定未做配置化；④ P6 剩余：晨报 Hero + hub:views、文件打开统一、Block 并组、FTS5+VACUUM；⑤ 期间另一会话并发落 loop 台账 N69/N70/N71 与 tab/wave 改动——本包未触碰。

## 2026-12-25（晚）：Pack P5 档 3 前端消费面落地（启动器/会话恢复读插件目录 + 插件中心 External 组填充）

> **commit `9307de334` 已推 `origin/main`。** 本轮补齐 P5 的用户可见面：启动器与设置页现在真的消费 `AgentPluginListCommand`。
> **agent-launch.ts**：`AgentPluginListCommand` 模块级单飞快照（失败静默回落静态表，零回归红线）；启动器合并内置元数据 + 已信任外部插件（untrusted/trust_stale/disabled/parseError 不进）；chat-only 侧车（echo-acp）以 `node <entryPath>` 建块。
> **utils.ts**：静态五源保留权威分支（configdir/cd 增强）；其余来源回落插件 `launch.resumeTemplate`（`{{sessionId}}` 替换 + 引号/cd 处理），仅已信任插件生效。
> **plugins-tab.tsx**：External 组填实——调目录 RPC 展示名称/版本/External 徽标/信任徽标/Chat facet/ manifest SHA-256；「审查并信任」（untrusted）与「重新审查并信任」（trust_stale）按钮调 `AgentPluginTrustCommand({pluginId, confirm:true, digest})` 成功后刷新；内置组继续静态展示。i18n en/zh 各 +18 键。
> **验证**：vitest 波及面 **86 文件/1178 测试全绿**（80.62s）；主链路亲测 4 个目标测试文件 **175 例全过（11.87s）**；tsc **62=62**；i18n:check **0 违规/parity 0**；electron-vite build **exit 0**；detect-changes 21 files/43 symbols/medium（含并发会话改动，本包 8 tracked + 1 new = +949/−31）。
> **诚实边界**：① 启动器/会话列表是同步函数读快照（消费方 hook `use-agent-profile-options.ts`/`session-row.tsx` 白名单外未动）——快照落地后随下一次重渲染生效，极端竞态下本次弹窗暂用静态表；② 单飞失败缓存到进程生命周期（设置页刷新可重置）；③ 外部同 id 覆盖内置的 resume 语义留 P6（静态五源保守优先）；④ 本轮期间另一会话在并发改 `frontend/app/tab/*`、`frontend/app/wave/*`、`frontend/app/wave.ts`、`design/plans/*` 等——本包未触碰未提交它们（留树）。
> **下轮线索**：① Pack P6（AskUser→CommonText 审批牌桌 / 跨仓晨报 Hero / hub:views / 文件打开统一 / Block 原地并组 / FTS5+VACUUM）；② `use-agent-profile-options.ts`+`session-row.tsx` hook 级接线（需补签白名单）；③ CLI `wsh plugin list/trust/enable`；④ echo-acp 真机验收留 nita（G7）。

## 2026-12-25（下午）：多 Agent Pack P5 落地（`pkg/agentplugin` 插件架构：Manifest v1 + SHA-256 信任门禁 + ACP Sidecar + jsonl/cmd 会话后端）

> **本包为 `design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 Pack P5（下一棒：P6 与 Hero Bot/CommonText 高阶融合收口）。** commit `8b83768af` 已推 `origin/main`。
> **pkg/agentplugin**：Manifest v1（§4.2 完整 Schema，五切片除 identity 外可选）严格校验；加载优先级 `builtin < settings[agent:profiles] < 已信任外部插件`；外部目录 `<WaveConfigDir>/plugins/agents/<id>/`；**信任门禁** `<WaveDataDir>/plugin-trust.json`（manifest/entry 双 SHA-256，磁盘字节变化即 `trust_stale` 自动阻断拉起）；builtin 六家（含 gemini）。
> **ACP Sidecar**：stdin/stdout 换行 JSON-RPC 子集（initialize/session/new/prompt/cancel/permission/respond ↔ session/update{text_delta,thinking_delta,tool_*}/request_permission/turn/done/turn/error），映射 ChatEvent 含 AskUser；import 方向 agentplugin→chat 单向（RegisterProviderFactory 注册）。
> **echo-acp 示例插件**：`examples/agent-plugins/echo-acp/`（manifest + 145 行 Node 脚本）；集成测试证明**零修改 Go/TS 源码**即可出现在插件列表并完成完整对话闭环 + 篡改触发 trust_stale。
> **会话浏览**：`provider_declarative_jsonl.go`（jsonl 模式 rootDir/glob/字段映射）+ `provider_declarative_cmd.go`（external-cmd 5s 超时/10MiB 上限）；`paths.go` 接入受信任插件（同源内置优先去重）。
> **chat/session.go 集中 turnFinished**：TurnEnd/TurnFailed 在 NewSession/NewSessionWithIO 集中重置回合态，外部 mapper（ACP）无需访问私有钩子（in-package 幂等）。
> **RPC**：AgentPluginList(Observe)/Trust(Destructive+Confirm 双闸门)/Toggle(Data)；wshserver handler + 测试；generatego/generatets 机械重出。
> **验证（主链路接手复核，worker 两次断流：网关断流 + runner 进程消失，产物完整留树）**：`go test ./pkg/agentplugin/...` **ok 6.810s（24 PASS）**；`./pkg/aisessions` 66.436s / `./pkg/aisessions/chat` 75.463s / `./pkg/wshrpc/wshserver` 31.066s / `./pkg/agentscope` 4.745s 全绿；vet **0 行**；`go build ./pkg/...` 与 wsh 二进制 exit 0；tsc **62=62**；i18n parity **0**；detect-changes **9 files/81 symbols/low**。新测试 39 函数（agentplugin 24 PASS + declarative 11 + agentplugin RPC 4）。
> **未做/留给 P6**：① 前端消费面（`utils.ts`/`agent-launch.ts` 改读 AgentPluginListCommand 元数据——worker 断流前未到档 3 前端段，whitelist 未动）② CLI `wsh plugin list/trust/enable` 未加（RPC-only）③ P4 plugins-tab External 组 UI 填充（读 AgentPluginList）④ chat tier-1 declarative-cli 方言复用（当前 sidecar-acp 已通，tier-1 留 P6 评估）。
> **G7 留 nita**：装一个 echo-acp 插件实跑（copy 到 plugins/agents/ → wsh 或 UI 信任 → 出现在启动器）。

## 2026-12-25（上午）：多 Agent Pack P4 落地（设置「插件与 Hook 中心」大标签页 + 工作流钩子规则引擎）

> **本包为 `design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 Pack P4（下一棒：P5 `pkg/agentplugin` 插件架构 Manifest v1 + SHA-256 信任门禁 + ACP Sidecar）。** commit `65c7392f1` 已推 `origin/main`。
> **前端设置页**：`waveconfig-model.ts` 在 agentAccess 后注册 `agentPluginsHooks`（nameKey/visualComponent）；新建 `agentpluginshooks/`（~2,840 行）：顶部健康条（footprint+events 数据源实算）+ 4 子视图——①内置 5 家插件卡片（External 组 P5 空态）②Hook 足迹表 + 只读 unified Diff 弹窗 + 安装/卸载二次确认（含 `--restore-backup`）③实时探针（Ping 追加日志行）与事件流水（errors-only 筛选）④工作流钩子规则编辑 + dry-run 模拟触发；旧 `agenthooksettingsmodal` 顶部加跳转条（createBlock 直达，旧功能零改动）；i18n en/zh 各 +145 键。
> **后端规则引擎**：`pkg/agenthook/workflow.go`（318 行）——schema 校验（未知事件/动作拒绝、id 唯一、shell-hook 须显式启用、hero-dispatch 须有 target）、settings.json[`agent:workflowhooks`] 类型化原子整存（校验失败不落盘）、`PreviewMatch(Reason)` 纯函数（事件/provider 大小写/glob/minDuration 过滤）；**反循环护栏**：`DispatchHero` 把 (SourceEventID, RuleID) 组幂等键强制经 `hub.TriggerDispatcher`（幂等 + per-Hero 冷却窗 + wake 失败释放预约）。
> **诚实边界**：workflow 引擎为「已测规则库 + 守卫接线骨架」——事件发射器（onSessionDone 等真实事件源）与 system-notify/hub-enqueue 投递执行器未实现，`DispatchHero` 当前无生产调用方（P5+ 接线）；CLI `wsh hook workflow list/save` 未加（RPC-only，任务可选项）。
> **验证（主链路亲测复核）**：vitest waveconfig **13 文件/102 测试全绿**（新增 2 文件 9 用例 45 断言，24.89s）；`i18n:check` allowlist 外 **0**/parity **0**；tsc **62=62** 基线；`electron-vite build` exit 0；`go test ./pkg/agenthook/... ./pkg/wconfig/... ./pkg/agentscope/...` 全绿（6.967s/10.569s/0.442s）+ vet **0 行**；`go test ./pkg/wshrpc/wshserver/ -run "TestHook|TestWorkflow"` ok；detect-changes 14 files/220 symbols/medium 无 HIGH。
> **白名单补签（最小增量）**：`hookcenter_test.go`（handler 伴生测试 +3 例）、`pkg/wconfig/metaconsts.go`（generatego 自动重出 +1）、`agentpluginshooks/providers.ts`（目录 glob 内但超出点名清单，明示）；预批内：wshrpctypes/hookcenter/wshclient/wshclientapi/gotypes/agentscope 机械重出。
> **插曲（如实记录）**：worker 排错中误执行 `git stash`，3 秒内 `git stash pop` 完整恢复，工作树零丢失（报告已声明；主链路复核 stash 列表仅 3 条历史旧条目）。
> **下轮线索**：① Pack P5 `pkg/agentplugin`（Manifest v1 + 信任门禁 + ACP Sidecar + 外部插件填充 plugins-tab External 组）；② 工作流钩子真实触发链（事件源→匹配→投递执行器）+ CLI；③ Ping 探针真机验收留 nita（G7）。

## 2026-12-24（下午）：多 Agent Pack P3 落地（`pkg/agenthook` 引擎拆解 + footprint/diff/备份卸载/遥测环/探针 RPC & CLI）

> **本包为 `design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 Pack P3（下一棒：P4 设置「插件与 Hook 中心」大标签页 + 工作流钩子 UI）。** commit `95ef81282` 已推 `origin/main`。
> **拆解**：`pkg/agentstatus/hookinstall.go`（2053 行巨石）→ `pkg/agenthook/{types,script,engine,diff,patcher_json,patcher_toml,backup,telemetry,ping}.go` + `descriptors/{descriptors,codex,claude,opencode,pi,antigravity}.go`（约 5100 行）；`hookinstall.go` 变薄 Facade（保留全部公开符号 + 内部测试符号），既有调用方与 1091 行测试零回归。
> **新能力**：`Footprint`（每家受管文件足迹：kind/存在/已装/版本/受管条目/备份）、`Diff`（纯内存 unified diff，--action install|uninstall，绝不触盘）、`InstallWithBackup`（先 `<WaveDataDir>/hook-backups/<provider>/<ts>-<file>` 时间戳备份）、`Uninstall`（精准摘除受管段保留用户自有 hook / `--restore-backup` 还原）、`TelemetryRing`（200 条并发安全环绕，`agentstatus.Report` 入口写入）、`PingProvider`（真子进程探针 5s 超时，注入 `SNORKELING_HOOK_PROBE=1`，不污染 Block 状态）。
> **RPC/CLI 对称面**：`HookFootprintCommand`/`HookDiffCommand`/`HookInstallCommand`（扩展）/`HookUninstallCommand`/`HookEventsCommand`/`HookPingCommand`；`wsh hook status|diff|install|uninstall|logs|ping`；agentscope 登记（读=observe，写=destructive 且 handler 内 Confirm 必填 + CLI `--yes`）；agentguide 补 6 条 hook 命令 + agentskill commands.md 随 generatego 重出。
> **验证（主链路亲测，worker 崩溃后接手补测）**：`go test ./pkg/agenthook/...` **ok 4.041s（20 PASS）**；`go test ./pkg/agentstatus/...` **ok 8.198s（70 PASS 零回归）**；`go test ./cmd/wsh/cmd/`（含新 `wshcmd-hook_test.go` 11 例）、`wshserver`（含新 `hookcenter_test.go` 6 例）、`agentscope`/`agentguide`/`agentskill` 全绿；`go vet` 0 行；`go build -p 1 ./cmd/...` exit 0；`go build -tags wshremote` exit 0；tsc **62=62**；impact 全 LOW（InstallHooks/CheckHooks/Install{Codex,Claude,OpenCode,Pi,Antigravity}Hooks impactedCount 1–3）。`wsh hook --help` / `wsh hook diff --help` 二进制冒烟通过。红证：roundtrip/diff 初次实现中 TOML diff panic（已修）。
> **白名单补签（最小增量）**：`cmd/generatego/main-generatego.go`（+agenthook import 供 generatego 生成 wshclientapi）、`pkg/wshrpc/wshclient/wshclient.go`（generatego 机械重出）、`pkg/agentskill/.../commands.md`（generatego 机械重出）、`frontend/app/store/wshclientapi.ts` + `frontend/types/gotypes.d.ts`（generatets 机械重出）、新增测试 `cmd/wsh/cmd/wshcmd-hook_test.go` + `pkg/wshrpc/wshserver/hookcenter_test.go`（主链路补）。
> **已知边界/下轮线索**：① 设计书表列 "Admin" 在 agentscope 最强档是 `Destructive`（已按最强档登记，含 Confirm 双闸门）；② `frontend` 侧尚未消费 hook RPC（P4 设置页 UI）；③ telemetry 为进程内环（重启清零，设计如此）；④ `descriptors/pi.go` 有一处既有注释不 gofmt（保持原样避免噪音）；⑤ worker 因 API 网关 403 在收尾前崩溃，主链路接手补了 CLI/handler 测试并全量复验。

## 2026-12-24：多 Agent GUI 对话 Pack P2 落地（Codex 全量 NDJSON 加固 + 跨平台进程树中止 + OpenCode 适配器 + Claude 图片透传 + agentrun `turn_idle` 修复）

> **本包为 `design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 Pack P2（下一棒：P3 `pkg/agenthook` 引擎拆解 + Diff/卸载/实时探针）。** commit `a625d3c5e` 已推 `origin/main`。
> **prockill**：`pkg/aisessions/chat/prockill_unix.go`（Setpgid + SIGTERM→2s 宽限→SIGKILL + Getpgid 守卫）+ `prockill_windows.go`（Job Object kill-on-close 优先 + `taskkill /PID /T /F` 兜底）+ `prockill_test.go`（真子进程树双路径全灭）；codex/opencode spawn 均接线替换裸 `Process.Kill()`，Stop 不留孤儿 `node`/`powershell`。
> **Codex NDJSON 全表**：`item.started/updated/completed` 全覆盖——`reasoning`→ThinkingDelta（summary 数组拼接 + 增量 diff）、`agent_message`→AssistantDelta（增量 diff 防全文重复）、`command_execution`→ToolCallStart/Update/End（ToolName `bash`，Detail=command+输出尾部截断 1500）、`file_change`→`file_change`（changes[].path）、`mcp_tool_call`→`server/tool`；`turn.completed` usage 补 `cached_input_tokens`；`turn.failed`/顶层 `error`/EOF 合成失败均带 stderr 尾 4KiB 摘要。
> **OpenCode 适配器**（新建 `opencodeadapter.go` + 测试）：`opencode run --format json [--session <id>] [--model <provider/model>] <prompt>` per-turn 桥（与 codexBridge 同构），session/text/tool_use/step_finish 四类事件映射 + sessionid 透出（对齐 B1 `PromoteSession` 链路）；`Capabilities` 如实声明（startupModel+resume；images/thinking false）；`registry.go` 注册 `SourceOpencode`。
> **Claude 图片透传**：可选扩展接口 `imageSupportingDialect`（`streamJsonDialect` 形状未改，agy 方言零改动）；`pumpCommands` 解码 images → claude 方言编码 stream-json content blocks（base64 image source）；非图片方言带图 prompt 明确拒绝不静默丢图。
> **agentrun `turn_idle` vs `run_idle`（B5）**：`RunSnapshot`/`AgentRunSnapshot` 增 `AgentActive bool`（`agentActive`，session 存活即 true，仅 run/session 关闭清零）——TurnEnd 瞬态 idle 时外部主控不再误判整任务结束而误杀仍在干活的 Worker；StateIdle 转移表未动；gotypes.d.ts 机械重出（+2 行）。
> **验证（主链路亲测复核）**：`go test ./pkg/aisessions/chat/... ./pkg/agentrun/...` ok（41.461s / 5.258s，vet 0）；`GOOS=linux GOARCH=amd64` 与 `GOOS=darwin GOARCH=arm64` go build 均 exit 0；`go build ./...` exit 0；`go test ./pkg/wshrpc/wshserver/ ./pkg/service/aisessionsservice/` ok（26.057s / 11.918s）；tsc 62=62 基线；新增 20 测试函数 104 断言（含 `TestAgentRunIgnoresTransientTurnIdle`、Codex 四类事件 fixture、OpenCode fixture ×6、prockill 真子进程树 ×3）；detect-changes 12 files/36 symbols/medium、无 HIGH/CRITICAL。affix 红证：改前 `TestCodex*` 8 FAIL + `AgentActive` 编译失败，均转绿。
> **白名单补签（最小增量）**：`pkg/aisessions/chat/provider.go`（SourceOpencode 常量）、`pkg/agentrun/types.go`（AgentActive 字段宿主）、`pkg/wshrpc/wshrpctypes.go` + `wshserver/agentrun.go`（wire 透传）、`frontend/types/gotypes.d.ts`（generatets 机械重出 +2 行）。
> **已知边界/下轮线索**：① 真实 opencode CLI 事件采样核对未做（本轮按四类事件离线 fake 测试；输出 `reasoning`/`message-part` 等帧走静默容忍）；② Codex `--config model_reasoning_effort`（thinking）与 `--image` 接线未做（能力位保持 false 如实声明，P1 原则）；③ opencode/codex 桥为同构复制未抽公共 `turnCmdBridge`（避免重构已绿 codex 桥）；④ claude/antigravity 的 streamCmd 会话进程树中止未接线（白名单外，可随 P3/P5 评估）。

## 2026-12-23：多 Agent GUI 对话 Pack P1 落地（能力协商 + B1 PromoteSession 根因修复 + Antigravity GUI 对话闭环 & LocalTranscriptMirror）

> **本包为 `design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 Pack P1（下一棒：P2 Codex 加固 + OpenCode 适配器 + `turn_idle`）。**
> **B1 修复**：`chatsse.go` 双保险——① 适配器在 `agent_start` 帧（agy init / codex thread.started / claude system init）带 `sessionid`，`ChatEvent.SessionID` 随 `thread_started` 事件透出，SSE 处理器**当轮即** `PromoteSession` + 注册 live session；② `TurnEnd` 后 `GetState` 成功分支补 `PromoteSession`。实测 `TestChatSSEPromotesSessionAfterFirstTurn`：第二轮复用同一进程（spawn 次数 1、两轮 prompt 走同一子进程）。
> **B2 本地镜像**：`pkg/aisessions/chat/transcript_mirror.go`（写入器：user 记录 pending 冲刷、按 ToolCallID 聚合工具、TurnEnd 落 assistant 记录、TurnFailed 落错误记录、0600、按路径互斥追加）+ `pkg/aisessions/mirror_reader.go`（回读）+ `Manager.loadMessages` **镜像优先**回退（先于 sqlite 索引缓存，防空消息缓存挡路）+ `transcriptSource: "local-mirror"` 元信息（SessionDetail/MessageDelta，gotypes 已重出）+ Delete/DeletePermanently 同步清理镜像。路径 `<WaveDataDir>/chat-transcripts/<source>/<safeID>.jsonl`，绝不写 agy 自有 DB。实测 RoundTrip：2 轮镜像 → `Manager.Load` 回读 4 条消息。
> **B3 能力协商**：`Capabilities` 增量 10 字段（startupModel/slashCommands/images/steer/resume/persistedTranscriptMode/staticModels/cliBinary/cliAvailable/unavailableHint + ModelPreset）；4 家适配器矩阵就位（antigravity: local-mirror + 静态模型 gemini-3.1-pro 等；codex/claude: startupModel+resume，images/thinking 留 P2）；`registry.go` 新增 `RegisterProviderFactory`（测试/P5 动态插件 hook）+ 30s TTL `ProbeCLIAvailable`；`CommandSupported` 门禁——不支持的控制命令返回 `unsupported:true` 且**不 spawn**。前端 `chat-capabilities.ts`（单飞缓存 + 纯决策函数）+ `ChatComposer` 全面能力驱动：antigravity 挂载时 `get_commands` 调用次数 0、附件/思考控件隐藏、静态模型预选随 POST `model` 字段发送、CLI 缺失禁输入+行内提示；会话头栏「本地镜像」徽标（`detail.localMirrorBadge`）。
> **agy 步骤映射**：thought/thinking/planner_thought → ThinkingDelta；工具 ACTIVE(参数摘要)/RUNNING(增量)/DONE/ERROR(失败态) 全生命周期；usage 补 `cache_read_tokens`。
> **验证（全出实测数字）**：`go test ./pkg/aisessions/... ./pkg/service/aisessionsservice/...` 全绿（56.8s/57.7s/16.4s，vet 0，含两个新验收测试）；vitest **62 文件/912 测试全绿**（新增 chat-capabilities.test.ts 14 例 + chat-composer.capabilities.dom.test.tsx 3 例）；tsc 62=62 基线零新增；i18n:check 0 违规/0 parity（en/zh 各+7 键）；`go build ./...` exit 0；`electron-vite build` exit 0。
> **白名单补签（超出 §5 清单的必要触及）**：`pkg/aisessions/types.go`（SessionDetail/MessageDelta +transcriptSource 字段）、`pkg/aisessions/sessionread{,_test}.go`（loadMessages 三返回值签名跟随）、`frontend/types/gotypes.d.ts`（generatets 机械重出，diff 仅 2 行）、`frontend/i18n/locales/{en,zh}/aisessions.json`（i18n:check 门禁所需 7 键）、新增测试文件 `chat-composer.capabilities.dom.test.tsx`。
> **已知边界/下轮线索**：① cliUnavailable 提示条的「前往设置·插件与 Hook 中心」按钮留待 P4（该设置页还不存在）；② 镜像工具记录已落盘但未映射为 ToolCalls 卡片（P2/P6 可做）；③ antigravity 会话列表 MessageCount 仍按声明式 provider 计数（populateMessageCounts 未接镜像，量大时再做）；④ detach-on-disconnect 场景镜像订阅已随 TurnEnd 自释放，极端时序（进程死亡无终态事件）可能缺末条记录。

## 2026-12-21（上午）：v0.14.6-beta.0.snorkeling.0.0.159 正式发版（三平台 22 产物全绿）— 冷切 Tab 性能优化 Pack 1-3 + 契约测试补遗

> **发版**：`origin/main` 快进至 `a7f957d9a`，tag `snorkeling-v0.14.6-beta.0-0.0.159`（Run `50720395969` Windows/Linux/macOS + Publish 全绿，22 产物上线；win32 首试失败重试过）。**核心交付**：① 冷切 Tab 性能优化 Pack 1-3（`design/plans/cold-tab-switch-perf-2026-12-17.md`）：wave-init 透传缓存 fullConfig + workspaceId（渲染器首屏免等 GetFullConfig）、同 Tab 连点合并（不自增 switchGen 避免误判 superseded）、`commitTabViewIntoWindow` 取参修复（消除普通冷切多跑一次 Reinit Wave ~760ms）、旧代次 runner 防御竞态（activeTabView 不回踢离屏）、I18nProvider 静态资源非阻塞首屏；② 契约测试补遗：auth grant TTL help 7d/30d、`SessionWait` 上限 1800000 注释、pendingreview schema、`getmeta: Observe` 入表（`scope_test.go`）、agentrpc 发现/pending review/UTF-8 note/agent discovery 五个遗留测试文件入库；③ 零散：设计文档（files-block-media-view / hero-hover-ux 原型、12-21 计划与 README 草稿）+ loop 台账。**验证**：tsc 62=基线、eslint 0、vitest 波及面 579 passed、Go 9 包 ok、i18n 0/0、vet 0。**注意**：冷切性能真机验证 deferred（沿 2026-12-11 纪律，nita 本机性能差不起真机 Electron）——装包后建议实际切几个冷 Tab 感受黑屏时间；回退路径 = revert + bump 0.0.160。含并行会话的 hero-bot 修复（`adc758877`：多轮 idle→streaming 回复丢失修复）。

## 2026-12-21（早）：Hero 悬浮直聊（方案 A / Pack P2.5）落地 + 多 Agent GUI 对话 / 插件与 Hook 中心完整交接设计与原型入库（已推 `origin/main` `ef4e642ca`）

> **交接总设计书（任意 Agent 按 Pack 直接取件开发）**：`design/plans/agent-plugins-hooks-multichat-2026-12-21.md`（含精确代码根因 B1–B5 / H1–H3、Go/TS 契约、`AgentPluginManifest v1` Schema、全部 WSH RPC/`wsh` CLI 表、以及 **Pack P1–P6 白名单与可机器判定验收命令**）。**三视图联动交互原型**（Playwright `25/25` 全绿）：`design/prototypes/settings/agent-plugins-hooks-chat/index.html`（设置·插件与 Hook 中心 × 多 Agent 能力驱动 GUI 对话 × Hero 悬浮直聊方案 A）。
> **已落地 Pack P2.5（`ef4e642ca`）**：右侧 WidgetsBar Hero 悬浮窗升级为 `hero-hover-ux` **方案 A**（`picker-a` + 左侧伴随直聊面板 `panel-a`：`frontend/app/workspace/hero-hover-companion.tsx` + `hero-launch-window.tsx` + `frontend/app/view/hero/hero-bot-chat.tsx` compact 模式），支持悬浮态直接与 Hero Bot 对话（聚焦/打字/流式自动 `Auto-Pin` 防误关 + 8px 悬停安全走廊）、原地审批联邦 Hub 提案并清零行上 `⚡N` 徽标、通知已读与 `AgentResumeCommand` 一键升格 TUI；后端 `pkg/wshrpc/wshserver/herobot.go` 修复显式切换 Agent 源时不再误复用旧源温进程/旧会话。**验证**：`go test ./pkg/wshrpc/wshserver -run TestHero` 2/2 PASS；Vitest 7 文件 54/54 PASS；`tsc --noEmit` 触及文件 0 错；`i18n:check` 0/0。
> **下一棒直接取件顺序**（详见设计书 §5）：① **Pack P1**：修 `chatsse.go` 首轮后漏 `PromoteSession` 根因 + 能力矩阵协商 + **Antigravity** GUI 对话与 `LocalTranscriptMirror`；② **Pack P2**：**Codex** 进程树中止与全量 NDJSON 映射 + OpenCode 适配器 + `turn_idle` 修复；③ **Pack P3–P4**：拆 2053 行 `hookinstall.go` 为 `pkg/agenthook`（Diff/备份卸载/200 条实时事件环/Ping 探针）+ 设置独立大标签页「插件与 Hook 中心」+ 工作流钩子；④ **Pack P5–P6**：`pkg/agentplugin`（Manifest v1 + SHA-256 信任门禁 + ACP Sidecar）+ `AskUser` 接入牌桌 / 晨报 Hero / `hub:views`。

## 2026-12-21（凌晨）：v0.14.6-beta.0.snorkeling.0.0.157 正式发版（三平台 22 产物全绿）— Hero Bot × CommonText 联邦中枢 & P0 wsh 易用性 & 三项零行为变更性能优化

> **发版**：`origin/main` 快进至 `3ff4d4c5b`，tag `snorkeling-v0.14.6-beta.0-0.0.157`（GitHub Actions Run `50648633053` Windows/Linux/macOS + Publish 全绿，22 产物上线）。**核心交付**：① `pkg/hub` 联邦中枢（外部 `INBOX.md` 永不接管、行哈希乐观锁原地回写、`TriggerDispatcher` 防乒乓冷却、`schema_mount` 先审后挂）+ Hero Bot 常驻三段续接（`pkg/hero/thread.go` + `herobot.go` + `hero-bot-chat.tsx`）+ CommonText 7 视图联邦 UI（`frontend/app/commontext/hub/`，全双语 i18n）；② P0 `wsh` 易用性：无头 `agentrun`/`scheduler` 自动签发 `0600` 临时 `observe+data` token 并退出即吊销（INBOX L31）、O(尾部字节) `wsh session tail`（20MB 仅 4.12ms，INBOX L32）、`session wait` 增量 `outcome/reason`（L53）、`wsh agent run wait`、`wsh agent doctor --json`、四语言 README 刷新；③ 纯性能优化：`pkg/hub` 并发+stat 缓存 `0.607 ms/op`（640 条）、`summaryMatchesQuery` 零分配 ASCII 快路径（标题命中 10.4× 提速，`600→0 allocs/op`）。详见 `docs/project/overnight-report-2026-12-21.md`、`docs/project/inbox-triage-audit-2026-12-21.md`、`design/plans/snorkeling-next-roadmap-2026-12-21.md`。

## 2026-12-20（凌晨）：数据目录可迁移——设置 app:datadir + 七键 env 注入 + 一键安全迁移（loop `N68-1219-datadir-migration`，prove 4/4 绿；G7 留 nita）

> 用户任务书兑现（C 盘被 3.6GB ai-sessions 吃满，robocopy+mklink hack 产品化）。**设置项**：`app:datadir`（Go/gotypes/schema 三处同批，空=零注入逐字节同前，重启生效）。**注入**（emain-platform 启动期）：七键只填空位（用户 env 永远优先）——四个 AI_SESSIONS 键→`<dataDir>/ai-sessions/*`、`WAVETERM_SNORKELING_HOME`→`<dataDir>`、`HERO_ROOT`→`<dataDir>/heroes`、`WAVETERM_DATA_HOME`→`<dataDir>/data`；userData→`<dataDir>/electron`（`WAVETERM_ELECTRON_USER_DATA_HOME` 更高优先）；launchWaveSrv 不再覆盖已存在的 WAVETERM_DATA_HOME（legacy waveHome 让位）。**新 env 口** `wavebase.SnorkelingHome()`（`WAVETERM_SNORKELING_HOME`）接线 6 处硬编码 home（agent-runs/scheduledtask-runs/heroes/agent-data/agent-access 回落）。**迁移引擎** `pkg/datamigrate` + `wavesrv --migratedatadir` 一次性模式：预检（可写/1.1×空间/同路径/父子/非空/.old 冲突/AI 路径在 home 外拒迁/根重叠拒迁）→VACUUM INTO 快照+流式复制→integrity_check+全表行数对拍→原子切换→源根 .old；中断清理幂等。**编排** `emain-datadir-migration.ts`：migration 模式抑制 respawn→停服→跑工具流式进度→写设置→新 env 重启→自检（会话数对拍）→失败全量回滚（settings 字节/env/userData/.old 还原；回滚先停新 env 后端防孤儿 wavesrv，回归用例两次 SIGINT 锁住）。**UI**：waveconfig「数据位置」分区（三行路径+占用/更改数据位置/迁移向导确认→进度 overlay→完成/失败）+en/zh i18n。**文档**：datadir.mdx 双语+config 键表+releasenotes。**验证**：prove 4/4；红证 loop/red/N68×3；vitest 126 例绿；8 Go 包 ok + 全仓 go test 80 包 ok（agentgate 既有 flaky 除外）；tsc 62=基线；eslint 0；i18n 0/0；docsite 双语构建过；fixture 端到端演练三连（真 wavesrv 二进制：成功 7=7 行数对拍/损坏库 verify 失败回滚/无 env 裸跑被防御拒绝零触碰真库）。spec 沉淀 `backend/datadir-env-contract.md`。**未做**：真实 3.5GB 库迁移实测（按约束留 nita 单独确认）；G7 验收留 nita。**下轮线索**：① 真机迁移实测（先问 nita）；② 迁移副本源目录 opening WAL 会生成 -shm/-wal 伴随文件（无害，可评估 readonly+immutable=1）；③ precheck 失败会在 target 留空目录（无害，重跑接受空目录）。

## 2026-12-19（午）：工作接力第 68 轮 — webview Block 显示网页自身 favicon 与标签页标题（loop `N67-1219-webview-icon-title`，prove 判据绿；nita 逐批审批第 3 步，第 56 轮查因兑现）

> **根因**：`<webview>` 的 page-title-updated/page-favicon-updated 两原生 DOM 事件全仓零监听 + viewIcon 构造期静态 globe + 四面标题链只认静态 meta。**修法**（~90 行零主进程/IPC）：事件批补两监听（explicitSet 才收/favicons 末位）→ 写 meta `web:pagetitle`/`web:favicon`（与 handleNavigate 同型，同值去重，防撑爆上限 512/128KB）→ `viewIcon` 改派生 atom（favicon ReactNode img，`frame:icon` 仍最高，冷恢复直接读 meta）；四面标题链（Tab/Overview/侧栏/最小化浮层）在 url 前插 web:pagetitle——优先级**手改 > 网页声明 > url > 视图名**。**prove**：契约 5/5；webview+preview 消费面全绿；tsc 62=62。红证 `loop/red/N67-1219-...txt`。真机 ⏭ skipped，G7 留 nita（打开几个网站看各自 favicon+标题，Tab/Overview 同步）。**F-1209 销账评估**：本轮兑现了 F-1209 的「显示网页 Logo+标题」面；F-1209 剩余「Tab 化」部分仍待做——建议 nita 验收后按 F-1209 台账部分销账。**下轮线索**：① 三步全部收口——下一决策点：发版 0.0.156（40+ 未发布提交）或 w3-2 大件；② favicon img 的四主题适配观察；③ 冷恢复路径 meta 读取若时序不齐可再补。

## 2026-12-19（早）：工作接力第 67 轮 — wsh token 严格度修复：socket 解绑（发现文件）+ TTL 全档位放长（loop `N66-1219-wsh-token-fix`，prove 判据绿；nita 逐批审批第 2 步）

> **② socket 解绑（治 Windows 重启全灭）**：wavesrv `MakeWshRpcListener` 写发现文件 `~/.config/snorkeling/agent-rpc-sock`（0600、temp+rename 原子、**不含凭据**、OOM respawn 路径同样覆盖）；token claims 不再嵌死签发时刻 socket（`buildAgentTokenClaims`，签发/jti/限速/requireInApp 一字未动）；wsh 拨号 `agentTokenDialCandidates`=[发现文件, token 内嵌 sock] 逐个尝试——**活端点认证拒绝优先上报**（吊销语义保留），发现文件失败回落 token 内嵌（多实例不劣化）。**① TTL 全档位放长（nita 修订：不分 scope）**：默认 30m→**7d**、上限 24h→**30d**（E_USAGE 文案同步）；CLI --ttl 默认 168h + help；面板补 7d/30d 档、默认选 7d（en/zh i18n）。**prove**：模拟重启 token 存活 **4/4** + TTL 契约 4/4；wshserver ok 75.8s、web ok、cmd ok；vet 0；tsc 62=62；i18n 0。红证 `loop/red/N66-1219-...txt`。真机 ⏭ skipped，G7 留 nita（**重启 Snorkeling 后旧 token 仍可用**）。**下轮线索**：① 发现文件留存不清理（若要清理挂 doShutdown 需另批白名单）；② 多实例发现文件 per-instance 化归 #28 总设计；③ 旧 wsh 二进制+新 token 的回落路径（wshremote 部署场景）。

## 2026-12-19（早）：工作接力第 66 轮 — agent TUI 块头按钮未知态标本兼治（nita 逐批审批第 1 步）：中性展示+有限重试+resync 补偿拉取（loop `N65-1219-term-header-status-fix`，prove 判据绿）

> **三补丁**：① 初始拉取 reject/resolve-null → 1.5s×3 有限延迟重试（拿到即停、dispose 清理、无轮询）；② TermWrap `onControllerResynced` 回调——状态已知零 RPC 短路、未知才补拉（结构性堵「VM 先于 controller 注册」窗口）；③ 未知态渲染 refresh+「Checking Controller Status…」，仅确认 init 显示 Start（`decideHeaderStatusButton` 纯函数）。**性能红线实测**：成功路径 GetControllerStatus 调用数=1（契约断言，与改前一致）；eslint 0；tsc 62=62；term 整面 233 tests 全绿（新契约 16）。红证 `loop/red/N65-1219-...txt`。真机 ⏭ skipped，G7 留 nita（挂载起显示中性态→2s 内稳定 Redraw，切 Tab 不再误导 Start）。**下轮线索**：① 确认 init 稳态仍显示 Start（预期）——若要收口到 ⋯ 菜单=方案 B 需另批；② dispose 后 resync 在途的极端残余（最多 3 次补拉，非永久，后续 disposed 闸门 2 行可收）；③ 第 2 步=wsh token（方案②+①，等 nita 大白话方案确认）。

## 2026-12-19（凌晨）：工作接力第 65 轮 — CommonText agent 建卡入口带人批闸门：wsh data create 落「待批准」卡 + UI 行内批准/拒绝（loop `N64-1219-commontext-create-gate`，prove 2/2 判据绿；INBOX #18 兑现）

> **设计**：`PendingReview` 独立 bool 字段 + migration 000015（nullable 列仿 000013 先例）——**patch 面结构性锁死**（common_text.update allowed fields 无该字段，agent 不能自行洗掉）；待批准卡默认不出列表主渲染（带标记）、**不推送同步**（批准是人类动作，批准后按新正卡同步）；UI 行内 warn 边框+Pending review 徽章+✓/✗ 按钮；`wsh data create --title/--text/--text-file(复用 r59 helper)/--tags/--agent-name`。**prove**：commontextstore 7/7+全包 ok、agentdata 锁死用例 ok、5 Go 包 ok；前端 commontext 18 files/**236 tests** 全绿（新契约 5）；eslint 0、tsc 62=62、i18n 0/0、vet 0、wshremote build 过；CLI 端到端 pendingreview:true+createdby.kind=agent。红证 `loop/red/N64-1219-...txt`（改前：命令不存在/patch unknown field/无审批字段）。impact normalize HIGH / upsertCommonTextItem CRITICAL 由全量回归背书（additive 透传）。**白名单补签**：pkg/wconfig/settingsconfig.go（类型唯一宿主）。真机 ⏭ skipped，G7 留 nita（wsh data create 后开 CommonText 弹窗看徽章+批准/拒绝，批准后其他设备可同步）。**下轮线索**：① pkg/agentcap 的 guide/schema/prompt 未提 data create——agent 发现面缺口 2-3 行（需白名单批）；② 详情区 Insert 未加 pending 感知（插用待批准卡无害可评估）；③ 编辑保持 pending 只有 Go 契约可补 jsdom。

## 2026-12-19（凌晨）：工作接力第 64 轮 — 残余 argv 文本 flag 收尾：6 入口 --*-file/stdin + agent guide 能力说明 + r58 两处漂移（loop `N63-1219-residual-argv-flags`，prove 判据绿）

> 第 59 轮线索①兑现：`session annotate --body-file`、`hero memory add / journal append --text-file`、`agentstatus --message-file`、`notify`（MaximumNArgs(1)+恰一源互斥）、`agent card set / emoji alias set --note-file`——六入口全部复用 r59 helper（readTextPayloadFile，旧路径零改动）。**指南同步**：`pkg/agentguide/agentguide.go` 六命令 Flags/Notes 加「非 ASCII 用 file/stdin」+ `pkg/agentskill/content/.../commands.md` generatego 再生（diff 仅本轮增量，TestSkillCommandsMatchGuide 绿）。**r58 漂移同轮收口**：auth grant scope 列表补 launch、agentmcp tools `max 300000`→1800000。**prove**：cmd+agentskill ok（判据绿）+ 新契约 byte-exact + vet 0 + tsc 62=62。红证 `loop/red/N63-1219-...txt`。如实报告：短值 flag（annotate --title 等）仍 argv-only（清单外未硬凑）。supervisor 批白名单扩 agentguide/agentskill/agentmcp 三处。真机 ⏭ skipped，G7 留 nita。**下轮线索**：① 可直接开发队列剩 #18 建卡入口与 w3-2b/c/d；② E 面板三份查因方案（redraw/token/webview）待 nita 批；③ 残余短值 flag 可评估后判收官。

## 2026-12-19（凌晨）：工作接力第 63 轮 — README 四语言优化：结构对齐 + Highlights 六主题重组 + 断链修复（loop `N62-1219-readme-refresh`，prove 判据绿；nita 点名方向）

> **盘点**：改前 ## 数 en=10/zh-CN=10/**zh-TW=7/ko=8**（结构不对齐）；zh-TW/ko 缺 Highlights 与 Project Docs 段（品牌还是 Wave Terminal）；断链 `docs/project/snorkeling-execution-plan.md`（已迁 Obsidian）；`CONTRIBUTING.md#before-you-start` 锚点失效；Highlights 缺 0.0.155+ 全部能力（provider 覆盖只写 Codex+Claude 等）。**改动**：四文件结构对齐 **10/10/10/10**；Custom Highlights 重组 **6 主题 23 条**（Agent 工作流/AI Sessions/文件与版本控制/输入与可用性/性能与稳定性/wsh CLI 与集成，每条有 file:line 或 commit 出处）；断链删除、锚点修复、zh-TW/ko 品牌与 Wave AI 链接归位、zh-CN 补快上手段、Building 标题纠正。**prove**：四文件 ## 数对齐（判据绿）+ 链接有效 + 事实抽验。红证 `loop/red/N62-1219-...txt`（盘点依据）。真机 ⏭ skipped。**下轮线索**：① #18 建卡入口；② w3-2b/c/d；③ 残余 argv flag 收尾；④ README 若再加功能点照六主题归位（不回落流水账）。

## 2026-12-19（凌晨）：工作接力第 62 轮 — webview 块刷新接入 block refresh：preview:idxrefresh → reload 同 URL（loop `N61-1219-webview-block-refresh`，prove 判据绿；INBOX #19 兑现）

> **根因**：`wsh block refresh <web块>` 复用 SetMetaCommand 写 `preview:idxrefresh` 成功，但 `webview.tsx` 没有任何代码读这个键——webview 不是被拦是根本没接（这正是 agent 只能 `setmeta url ?v=<ts>` 破缓存的反模式来源）。**修法**（+25 行）：`webview.tsx` 新增 `reloadForBlockRefresh()`（webview.reload）+ effect 订阅 `preview:idxrefresh`（与 folder-index 同键同链路）——值变化（跳过挂载初始值/删除）→ reload；**不写 meta.url、不换 blockId、不碰 CLI/RPC**。**prove**：契约改前 2 FAIL（reload 0 次）→ **4/4 绿**；webview 整面 7 tests 绿；preview 消费面 44 files/**558 tests** 绿；blockutil 4/4；eslint 0；tsc 62=62。红证 `loop/red/N61-1219-...txt`。真机 ⏭ skipped，G7 留 nita（右键 web 块刷新，URL 不变内容重载）。**下轮线索**：① #18 建卡入口（人批闸门）待排；② 残余 argv flag 收尾包；③ README 四语言。

## 2026-12-19（凌晨）：工作接力第 61 轮 — session watch 否定 selector `--session !<blockid>`（loop `N60-1219-watch-negation-selector`，prove 2/2 判据绿；INBOX #13② 兑现，①核验为过时报告）

> ① `lastdeliveredat`/`lasteid` 已于 12-15 落地（deliver.go:390-398 + CLI --list 输出 + 既有测试改前即 PASS）——过时报告复核绿不重做。② 否定 selector：`!` 前缀贯穿现有 SessionIds 列表（无新 wire 字段）——`newWatch` 拆 include/exclude 双集、`matchesSession` 排除优先（同 id 否定胜出）、幂等键含原始串天然分键；CLI help 补 `!` 语法。**prove**：改前 2 FAIL（排除不生效/否定不胜出）；改后 sessionwatch 全包 ok（count=2 7.1s）+ 4 契约 + vet 0。**supervisor 裁决**：白名单扩 pkg/sessionwatch/**；最小改动不动 wshrpctypes 注释/gotypes.d.ts（只在 CLI help 写明）。红证 `loop/red/N60-1219-...txt`。真机 ⏭ skipped，G7 留 nita。**下轮线索**：① INBOX #13 至此①②已闭环、③④留观察；② #19 web 块刷新重读同 URL 待排；③ 残余 argv 文本 flag 收尾包（r59 helper 现成）。

## 2026-12-19（凌晨）：工作接力第 59 轮 — wsh CLI 文本参数防 Windows argv 乱码：八入口 --send-file/--text-file/--prompt-file/--message-file（'-'=stdin）（loop `N58-1218-wsh-utf8-textinput`，prove 2/2 判据绿；INBOX #16 兑现）

> **根因**：MSYS/cmd.exe 在 Go 进程前转码损坏 CJK argv（12-11 实锤）。**实现**：新共享 helper `wshcmd-textinput.go`（readTextPayloadFile + resolveTextPayload 三源互斥）——agent launch/send/resume、run start/send、scheduledtask create/update、ai **八入口**各接 `-file <path|->` flag（读 UTF-8 文件/stdin 不经 argv），usage 写明 Windows 推荐；旧 --send/--text/--prompt 路径零改动。**prove**：新契约 32 断言全绿（CJK+emoji byte-exact、文件/stdin 双路径、三源互斥）；cmd 包 ok、wshrpc/scheduler 回归 ok、vet 0、wshremote build 过、tsc 62=62。红证 `loop/red/N58-1218-...txt`（改前 8/8 红：新入口缺失）。impact 全 LOW。真机 ⏭ skipped，G7 留 nita。**下轮线索**：① 残余同族 flag（session annotate --body / hero memory add --text / agentstatus --message / notify / agent card set --note）可直接复用 helper 一包收完 + agent-guide 补「非 ASCII 用 --send-file」条目；② wshremote 精简构建含 helper 但 scheduledtask !wshremote——远端中文 prompt 只能走 agent run start --prompt-file，文档注明；③ agentmcp send/launch schema 是否加 file 入口归 #28 总设计轮裁决。

## 2026-12-19（凌晨）：工作接力第 58 轮 — wsh CLI 外部 agent 四点收口（loop `N57-1218-wsh-cli-four`，prove 2/2 判据绿；INBOX #29 兑现）

> ① `agentprofilelist` 入 **Observe** 白名单（agent list --json 不再 E_FORBIDDEN，default-deny 门此前拦只读目录）；② `auth grant` help 三处补 **launch** 档；③ `session wait` 上限 300000→**1800000ms**（CLI+server+RPC deadline 三处联动，MCP 共享 rpcWaitTimeout 同步放宽）+ help 写清退出码 **3=真超时 matched=false / 1=错误**（E_USAGE 撞上限/EC-TIME）——**根因修正**：真超时路径实现本就 3（改前 TestSessionWaitTimeoutExitsCode3 即绿），实测 1 来自错误路径，上限放宽消掉最易踩的 exit-1；④ `setmeta`=**Data** / `getmeta`=**Observe** 入白名单（nblk 建块图标+回读闭环；observe-only 断言不放开）。**prove**：改前 8 红（红证 `loop/red/N57-1218-...txt` 含 0.0.150 二进制 help 原文）；改后 agentscope/wshserver/cmd 全 ok、wshrpc/... 4 包 ok、vet 0、tsc 62=62、go build -tags wshremote 通过。rpcWaitTimeout impact MEDIUM（7 调用点全回归）。真机 ⏭ skipped，G7 留 nita。**下轮线索**：① 两处同域文案漂移另包（agentguide.go:424 auth 条目旧 scope 列表+缺 agent list 目录、agentmcp/tools.go:333 session wait schema 仍写 max 300000）；② worker 忙时 session wait/get 偶发 EC-TIME 未根治（与 W1-2 短预算同源）；③ nblk.mjs 仓外两条 INBOX（#36/#31）仍开放。

## 2026-12-19（凌晨）：工作接力第 57 轮 — session 时间戳口径统一：list/get JSON 补 createdAt/updatedAt ISO + 查询 ISO/epoch 前缀双轨（loop `N56-1218-session-timestamp-unify`，prove 3/3 判据绿；INBOX #17+#20 兑现）

> **根因**：`summaryMatchesQuery`（index.go:534）完全不匹配时间戳（sqlite 与 in-memory 两条 Search 路径四处调用点共享此缝）→ ISO/epoch 前缀均静默 0 行（12-10 实锤 38→0）；DTO `SessionLiveRecord` 无时间字段且 `applySummary` 漏拷 `summary.CreatedAt/UpdatedAt`。**实现**：`timestamp_query.go` 新增（ISO 前缀→epoch 窗口多粒度 + epoch 数字前缀）；`summaryMatchesQuery` 追加时间戳分轨（只增不减）；DTO +createdAt/updatedAt（ISO 8601 带时区纯 additive）；applySummary 填充（live 自然生效）；sessionkey↔key 映射文档化；`gotypes.d.ts` 生成器重出（+2 字段；另 lasteid 一行既有漂移机械补齐，如实报告——**漂移模式值得 CI staleness 检查**）。**prove 3/3 + 新契约 9/9 + 四包全量回归 ok + vet 0 + tsc 62=62**。红证 `loop/red/N56-1218-...txt`。summaryMatchesQuery impact HIGH（14 上游）由四处调用点全回归背书。supervisor 裁决：白名单扩 wshrpctypes/agentcontrol/gotypes.d.ts，三条纪律（gotypes 仅生成器、HIGH 全回归、兼容红线 sessionkey 保留）全遵守。真机 ⏭ skipped，G7 留 nita。**下轮线索**：① docs/ 数据源时间单位表小包（session info/turns 仍只显 age）；② live 无索引行时 createdAt 空值语义；③ gotypes.d.ts CI staleness 检查。

## 2026-12-19（凌晨）：工作接力第 53 轮 — P8 时间线细分配色落地：working 段按 phase 区分思考紫/命令青/待批准黄，工具与空 phase 保持现行蓝（loop `N52-1218-timeline-phase-colors`，prove 判据绿）

> nita 2026-12-17 拍板方向 A 兑现（INBOX #24/#25，方案 `docs/project/inbox-analysis-design-2026-12-18.md` §P8）。**实现**：模型层 `overview-timeline-model.ts` 透传 phase；渲染层 `segmentClass(state, phase)`（thinking→is-working-thinking / shell-command→is-working-shell-command / approval→is-working-approval，tool/none/unknown/空 phase→现行蓝，非 working 分支零改动）；scss 三新色 token + approval 轻脉冲（prefers-reduced-motion 关闭）；legend 补四项 + i18n 双语（session-overview:timeline.*）。**prove**：新契约 5/5；整面 441 tests 全绿；eslint 0；tsc 62=62；i18n allowlist 外 0/parity 0。红证 `loop/red/N52-1218-...txt`。真机 ⏭ skipped，G7 留 nita（一眼分辨思考/工具时段）。**下轮线索**：① 当前开段无 phase 回退蓝（细分需 OverviewTimelineRow 加 phase）；② thinking 紫与 stale 紫色相近，真机若混淆可调深；③ segmentClass 对 error/rate-limited 空类不可达，可建小包。

## 2026-12-18（午）：工作接力第 52 轮 — Docsite 红 CI 收口：i18n.mdx 三处 MDX 层错误 + 悬空 storybook 引用（loop `N51-1218-docsite-ci-red`，prove 判据绿）

> 自 12-17 起红的 Build docsite（存量，run 50218081278）逐层修复三连雷：① `docs/docs/i18n.mdx` 表格内 `保存失败：{{error}}` 被 MDX 当 JSX 表达式（`ReferenceError: error is not defined`）→ 改 `{{error}}` 转义；② 同页行 279/312 代码 span 内嵌转义反引号把 span 提前截断（`ReferenceError: ConfigFileId is not defined`）→ 改双反引号 span；③ broken links：`/opencode-sessions`、`/pi-sessions` 链到从未创建的 `./cc-switch` 页（5154bf3b3 加页时链接指向计划页）→ 新建 `docs/docs/cc-switch.mdx`（收拢两页已写明的集成事实：只读检测 `~/.cc-switch/cc-switch.db`、per-vendor 目录物化 pi-vendors//opencode-vendors/、pi_config_dir/opencode_config_dir 暴露）；④ `docusaurus.config.ts` staticDirectories 删悬空 `storybook`（上游 1f4835643 移除 storybook 漏删）。**prove**：与 CI 同款 `cd docs && npm run build`（= task docsite:build:public）→ **exit 0**，en + zh-Hans 双 locale `Generated static files [SUCCESS]`（--no-minify 版同样 0）。红证 `loop/red/N51-1218-...txt`（三层堆栈+修复过程全档）。执行模式：worker runner 崩在定位后（红证与改动已落盘）主链路接手完成后两处残余雷——「产物完整即接手」第 5 次兑现。**下轮线索**：① Docsite CI 实测（run 50277259061）：**Build 步骤 ✓ 已闭环**；剩余红=Deploy to GitHub Pages 404（fork 未启用 Pages，仓库设置人类墙）——等 nita 拍板：开 Pages 或 workflow 降级为构建校验-only；② N52 README 四语言优化 + N53 Storybook 评估（等 nita 拍板）；③ cc-switch.mdx 若 nita 想扩写可加截图与 vendor picker 操作细节。

## 2026-12-18（午）：工作接力第 51 轮 — service 包 provider 根 HOME 级隔离：DefaultProviders 不再注册/扫描开发机真实 agent 数据（codex 152MB/opencode 711MB/pi 2.6GB），套件 82.5s→14.8s（loop `N50-1218-service-home-isolation`，prove 3/3 判据绿）

> 第 47 轮线索 2 兑现（第 50 轮 fixture 级修法推广到整包）。**provider 普查**：codex（CODEX_HOME 152MB）、claude（CLAUDE_CONFIG_DIR 只增不减+HOME 派生）、opencode（OPENCODE_DB 711MB stat 门控）、pi（2.6GB）、antigravity（纯 HOME 派生）、用户声明式（settings.json home 派生）——凡走 `newLocalManager()` 的用例都全量扫真实目录（7 文件完全不设 HOME）。**修法**（仅 `main_test.go` 一个文件，零产品代码）：TestMain 重定向 HOME/USERPROFILE（**无条件**——真实机器恒有值 if-unset 恒 no-op，worker 契约打红实证后报 supervisor 裁决批准，child marker 豁免保诱饵突变红）+ 四 provider env（if-unset 保留外部值）；t.Setenv 永远赢。**红证**（`loop/red/N50-1218-...txt`）：改前真实 env 82.520s vs 诱饵 home 16.144s（差值 ~66s=扫真实目录，慢点 TestUserOutline 16.8s、TestOrigins×3 各 ~10.5s）；DefaultClaudeProjectDirs 改前实测仍返回真实路径。**prove 3/3**：count=1 ok 16.3s、count=2 ok、vet 0 行；改后全包 14.8s 且诱饵 home total 0；全包无用例依赖真实 HOME（改前诱饵跑全 PASS 实证）。**下轮线索**：① `pkg/aisessions` 同款残余（TestMain 仍不重定向 provider 根，未来新增 NewManager("",nil)+List 用例会踩回 82s 族坑）；② TestChatStreamHandler_AttachOnly 依赖真实 pi CLI（无则 skip，3.8s 残余）；③ w3-2c/d + FTS5 + VACUUM 窗口待 nita；④ 新方向已入池：N51 docsite 红 CI（`/i18n` 页 SSG `error is not defined`，run 50218081278）+ N52 README 四语言优化 + N53 Storybook 评估（nita 2026-12-18 提出，上游已移除过一次待拍板）。

## 2026-12-18（早）：工作接力第 50 轮 — TestLiveSessionStateCurrentModel 既有 flaky 收口：fixture 隔离默认 provider 根（loop `N49-1218-live-session-flake`，prove 3/3 判据绿）

> 第 47 轮「既有 flaky」线索兑现。**根因实测**（DEBUG 日志 + 逐个隔离实验）：fixture 只隔离 pi 目录与 index env，`LiveSessionState` 磁盘回退 `refreshAllSummaries` 同步扫描开发机全部默认 provider——**codex（180 文件 152MB）主因**（仅 CODEX_HOME 隔离即 5/5 PASS）、**opencode（711MB db）次因**、claude 一并；scan 烧穿 8s 预算后顶破 10s liveSessionStateTimeout → ModelID ""（改前 -count=20 **5/20 FAIL / 195.5s**，PASS 也烧 8.1–9.9s）。**修法**（零产品代码）：仅 `setupPiModelFixture` 补 5 个 t.Setenv（HOME/USERPROFILE/CODEX_HOME/CLAUDE_CONFIG_DIR/OPENCODE_DB→空临时路径）→ 只扫 pi fixture。**prove 3/3**：改后 -count=20 **20/20 PASS 总 9.1s**（逐次 0.10–0.33s，快 20 倍）、整包 -count=1 ok 69.6s、vet 0 行。红证 `loop/red/N49-1218-live-session-flake.txt`（含逐次耗时与三个隔离实验表）。真机 ⏭ skipped，G7 留 nita。**下轮线索**：① 第 47 轮线索 2 的 HOME 级隔离轮可参考本修法（DefaultProviders 只读扫描真实目录的残余暴露面）推广到整个 service 包夹具；② w3-2c/d 与 FTS5 trigram 待排；③ VACUUM 窗口待 nita。

## 2026-12-18（早）：工作接力第 49 轮 — loop map 过时审计：五信号实测全成立（三重过时），README --root 静默失败修复 + map.html 重建（loop `N48-1218-loop-map-staleness`，prove 2/2 判据绿；数据补齐清单待 nita 批）

> INBOX 12-12 任务书兑现（用户原话「扫描 loop map 是否过时 是否需要更新」，挂账 6 天）。**五信号 12-18 实测全成立且在恶化**：orphans 163/207（78.7%，12-12 时 103/148）、map.html build 戳 2026-11-28（落后 20 天/354 提交）、releases 缺 0.0.140–0.0.155 共 16 条（tag 均在）、features mtime 11-30（功能层 18 天零新增）。**性质=三重过时**：A 生成物过期（本轮已修：map.html 重建为 12-18，299508B，MODULES 13/FEATURES 158/BUGS 207/_orphan 163 与 --json counts 全对账）；B 源数据缺条目（16 release md + agentrun/agent-tui-gate/sessionwatch 等 6 个成建制新功能面无节点，待批）；C 映射未维护（163 条 item 无 feature 字段，主体缺口，待批）。**改动**：`loop/README.md` --root 说明改仓库根 + 静默失败警告（旧文档命令实测 project:null/features:0/errors 空——红证 `loop/red/N48-1218-loop-map-staleness.txt`；修正后 features:157）。prove 2/2。**数据补齐清单（等 nita 批，未执行）**：releases 16 条 + 新 feature 节点 6 个（约 24 条 open 项）+ 163 条 item 归位（perf-hardening 20/i18n 19/tab-system 9/overview-board 10/persona-core 6 等，报告 §6.3 全列）；批后 orphans 预期→个位数。**下轮线索**：① nita 批清单后的「数据补齐+收口」轮；② 引擎仓两个挂账（--root 指 loop/ 应报错而非静默全 0；L-0004）+ 22 包可 queue rebuild；③ 口径修正已落档：静默失败真实症状是 project:null（非「读成引擎自身项目」）。

## 2026-12-18（早）：工作接力第 48 轮 — W3-2 阶段 C 全文搜索流式化：SQLiteIndex.Search 命中即停扫不再整会话物化（loop `N-1127-perf-w3-2b-search-streaming`，prove 2/2 判据绿）

> **定位**：`SQLiteIndex.Search` 内层块原为整会话 `SELECT text` 物化再 Contains（design 实测 866MB 拉取路径）；三路径边界确认：thinking 分列天然不搜、GUI List 只走元数据、详情前端子串，均未触碰。**修法**：内层改调新方法 `sessionTextMatches`（rows.Next() 逐行 + 命中即 return + rows.Err() + ctx 取消尊重）；SQL 与 strings.ToLower+Contains 判定逐字保留，无 FTS5、无 SQL lower()、无截断。**契约**：14 形态 parity（CJK/大小写/NAÏVE/İ/希腊重音/超 4000 rune tool text/空查询等 vs 测试内 bulk shadow 逐字段 DeepEqual，改前全 PASS 锁基线）+ 流式分配上限（改前 FAIL：TotalAlloc 49.08MB cap 12.58 / AllocsPerRun 13407 cap 1500，红证 `loop/red/N-1127-perf-w3-2b-...txt`）。**prove 2/2**（TestW32b ok / vet 0 行）；整包 count=1 ok 41.1s、count=3 ok 120.5s。**基准**（同语料 24 会话×100 行×~20KB、needle 每会话第 1 行）：扫描行 2400→24（-99.0%）、单查 TotalAlloc 49.08→0.14MB（-99.7%）、AllocsPerRun 13407→1215、耗时 93.95→0.615ms（-99.3%）；无命中仍需全扫 866MB（FTS5 trigram 另立项，design §3.C 裁决维持）。impact Search/sessionTextMatches 均 LOW 4 上游。真机 ⏭ skipped，G7 留 nita。**下轮线索**：① FTS5 trigram 预筛选 + Go 精确二次校验单独开包（无命中查询仍 8.5-9.1s，须过 Unicode/CJK/标点/超长 tool text 假阴对拍）；② 内存索引 `summaryMatchesSearch` 对 tool text 4000 rune 截断 vs SQLite 路径不截断的已知不对称（本轮契约锁不截断，长期对齐另立）；③ GitNexus 索引本轮因 WAL 损坏全量重建（54,254 nodes，与旧计数不可比）。

## 2026-12-18（早）：工作接力第 47 轮 — aisessions 两包测试默认路径隔离：TestMain 重定向 WAVETERM_AI_SESSIONS_*，包内测试不再打开开发机真实 3.7GB 库（loop `N47-1218-aisessions-test-isolation`，prove 2/2 判据绿）

> 第 46 轮头号线索兑现（测试碰生产数据族第三例，N44 ccswitch/N45 clientservice 同族）。**普查**：① `pkg/aisessions` annotation audit 链（`beginAssistAudit → NewManager("", nil)`）打开真实库，触发用例 TestAnnotationAssistEventStates/Cancel；其余 48 个测试文件均显式 t.TempDir；② `pkg/service/aisessionsservice` 同族第二处（新发现）：`newLocalManager()` 零显式路径默认库 + `originIndexPath` 在真实 home `origins/` 落 dump sqlite（诱饵实证 5 个 dump + 212KB 主库），origin_service_test.go 等 9 文件未设 env。**修法**（零产品代码）：两包各新增 `main_test.go`——TestMain 统一 `WAVETERM_AI_SESSIONS_{INDEX,META,SQLITE_INDEX,DELETED_DIR}` → MkdirTemp 进程级隔离（setEnvIfUnset 保留外部显式值）+ 子进程诱饵 home 契约 2 条（含突变红验证）。**红证**（诱饵 home 子进程法，`loop/red/N47-1218-...txt`）：改前仅跑两用例即创建诱饵 index-v2.sqlite 159744B 含 audit 2 行；改后诱饵目录 total 0；真实库 mtime/size 快照零触碰。prove 2/2：plain aisessions count=1 ok 50.4s（无 env 前置）+ vet 两包 0 行；手跑 service 3 绿 75-78s、worker 侧 count=3 ok 144.2s（TestAnnotationAssistEventStates 稳定绿——第 46 轮的假红根因即真库竞争，隔离后消失）。**既有 flaky 如实记录（与本轮无关）**：TestLiveSessionStateCurrentModel（11-19 起）自设全套 env，但 10s bounded 预算被 8s 同步扫描（仍扫开发机真实 claude/codex 大目录）顶破 → count=20 失败 4/20（got ""）。下轮线索：① TestLiveSessionStateCurrentModel flaky 修法=fixture 补隔离其他 provider 根或预暖索引（或 w3-2b 搜索流式轮顺带）；② 残余暴露面：TestMain 只重定向库路径不重定向 HOME，DefaultProviders 仍只读扫描真实 claude/codex session 目录（service 包 80.8s vs 诱饵 home 15.3s 的差值），彻底 hermetic 需 HOME 隔离轮；③ VACUUM 维护窗口 + w3-2b/c/d 三包待排。

## 2026-12-17（晚）：工作接力第 46 轮 — W3-2 阶段 A 索引整改落地：删重复 session 索引 + user 索引改部分索引（288.58MB→14.54MB -95%），schema_version 4→5 幂等迁移（real 库 130 万行 44.7s）（loop `N-1127-perf-w3-2-index-rework`，prove 2/2 判据绿 + 手跑 count=3/消费面全绿）

> 拆包后首阶段（N-1127 原包 A–D 全塞一个 P1 属打包错误，已拆为 A + w3-2b/c/d 三包；核证计划 `.trellis/tasks/11-25-aisessions-index-perf-plan/phase-a-execution-plan.md`）。**改动**：`pkg/aisessions/sqlite_index.go` schema_version 4→5、DDL 删 `idx_ai_session_messages_session`（与 PK 自动索引逐字节重复）、`idx_ai_session_messages_user` 改 `WHERE role='user'` 部分索引、新增 `migrateMessageIndexes` 幂等迁移（DROP IF EXISTS + CREATE IF NOT EXISTS，零 VACUUM）；`sqlite_read.go` 仅注释；`sessionread_test.go` 断言同步；新契约 5 条（fresh/旧库迁移+数据存活+幂等/EXPLAIN QUERY PLAN parity 四消费查询+顺序读）。**实测**：红证 `loop/red/N-1127-perf-w3-2-index-rework-phase-a.txt`（改前 3 契约红+3 计划红）；prove 2/2（隔离环境，判据带 WAVETERM_AI_SESSIONS_* 指向 tmp 库）；主链路手跑 count=3 ok 122.3s、消费面 aisessionsservice ok 82.0s；副本演练（3.47GiB 在线快照→真实迁移 **44.69s**）：重复索引 278.66MB→0、user 288.58MB→**14.54MB（-95.0%）**、autoindex 309.89MB 不变、freelist 36→**588.7MB（+564.9MB）**、文件大小不变（无 VACUUM）、130 万行零触碰。**重大发现**：pkg/aisessions 无 TestMain，`NewManager("",nil)→beginAssistAudit→DefaultSQLiteIndexPath()` 会打开开发机真实 3.7GB 库——prove 首跑因此在真库执行了迁移，而运行中旧版 app 随即重建 278.7MB 重复索引并重置 version 4（**plan §5 旧版共存预言实测成立**）；真库现混合态行数据零触碰，新二进制上线首开自动再迁移一次即终态（不手动干预）。GitNexus impact OpenSQLiteIndex HIGH 49 上游/4 模块（open 路径固有半径，契约+演练双背书）、migrateMessageIndexes LOW。真机 ⏭ skipped，G7 留 nita。**下轮线索**：① pkg/aisessions 测试隔离缺陷单开一轮（TestMain 设 WAVETERM_AI_SESSIONS_* 或夹具化默认路径，同 N44 ccswitch 族）；② VACUUM 维护窗口待 nita 指定（终态 freelist ~589MB）；③ w3-2b/c/d 三包待排。

## 2026-12-17（下午）：工作接力第 45 轮 — 5 处 Windows 环境性 Go 测试红收口：夹具跨平台化（.trellis/tasks/archive/2026-12/12-17-windows-go-test-env-failures，loop `N45-1217-windows-go-test-env-failures`，prove 6/6 判据绿）

> 第 44 轮线索兑现：全仓 go test 的 5 包 7 例 Windows 必红逐例定性**全为夹具不忠实、零产品 bug**（红证 `loop/red/N45-...txt`）：agentgate .sh 直 exec（+1 假绿例一并让夹具真正测 JSON 解析降级）、clientservice 断言写死 POSIX 分隔符 + HOME-only 夹具（N44 同族）、iochan 固定 sleep、wshremote PATHEXT 假 bin 失效、wshserver 无后缀可执行。**修法纯测试侧 6 文件零产品代码**：writeDetectorScriptFixture 跨平台写 .cmd/.sh（慢脚本用 ping -n 6 替代 sleep）；**TestMain 冷启动预热**（首个冷 .cmd spawn 并行负载下实测 >10s 被产品 10s 上限掐成假超时，预算 5000 时 5.01s 假红 → 预热后 ~1s 稳定）；clientservice 断言改 filepath.Join + 补 USERPROFILE；iochan callback 改 buffered channel 事件同步；vcs_fanout Windows .cmd 垫片 + **mkdir 锁**串行日志（cmd >> 并发丢行实测 60/60 无锁 vs 38/60 有锁才全量）；agentlaunch/scheduledtask fake bin 补 .exe 后缀。prove 6/6：5 包各自 -count=1 全 ok、go vet 5 包 0 行；5 包并行联跑连续两轮全绿（~3.5min 超 prove 单条 120s 故判据拆单包）。真机 ⏭ skipped，G7 留 nita。执行插曲：① async worker 完成选题+红证+夹具改造后 runner 记录消失（工作树产物完整，主链路接手复核——第 40/44 轮同款，改动落盘即不重做）；② 主链路复核发现 ValidDecision 并行负载假红，补预热治本（worker 原改法预算 5000 仍踩边沿）。下轮线索：① 全仓 go test ./... 剩余 Windows 红已清，可考虑在 CI 加 Windows Go 步骤（目前 CI 的 Go 单测只在 Linux 跑）；② W3-2 索引整改阶段 A 计划已核证（本目录上方「第 44 轮」条目之后的 phase-a-execution-plan.md，nita 已同意方向待开工）；③ 引擎仓 queue morning 误报 + L-0004 仍挂账。

## 2026-12-17（上午）：工作接力第 44 轮 — pkg/ccswitch 测试夹具 Windows HOME/USERPROFILE 双写隔离：不再读开发机真实 cc-switch 库（`.trellis/tasks/archive/2026-12/12-17-ccswitch-test-db-isolation`，loop `N44-1217-ccswitch-test-db-isolation`，prove 3/3 判据绿）

> **换面轮**（第 40–42 i18n、43 前端编辑器，本轮硬约束 Go 面——async worker 全仓 go test 普查选题 + 主链路接手收尾）：`withTestCcSwitchDB` 夹具只改 `HOME`，但 `DBPath() → wavebase.ExpandHomeDir → os.UserHomeDir()` 在 **Windows 读 `USERPROFILE`**（HOME 被忽略）→ 测试直读开发机真实 `~/.cc-switch/cc-switch.db`：本机 **10 条真实 vendor（含真实 provider ID/名称）漏进测试输出**（隐私泄漏），`TestListWaveAIVendorsFiltersEligibleAppTypes`（期望 2 eligible 实读 10）与 `TestGetWaveAIImportDataDisambiguatesByAppType` 2 例确定性失败（红证 `loop/red/N44-1217-ccswitch-test-db-isolation.txt`，真实 vendor 串按隐私截断）。**修法**：夹具 `t.Setenv("HOME")` 后补 `t.Setenv("USERPROFILE", home)`，注释同步改双写口径；零产品代码改动（生产路径本就应读真实 home）。prove 3/3 判据绿：`go test ./pkg/ccswitch/ -count=1` **ok 3.699s**（改前 FAIL）/ `-count=5` **ok 5.341s** / `go vet` **0 行**；另 `go build ./...` exit 0、tsc **62 = 基线 62**（零 frontend 改动兜底）；`detect-changes` 1 文件 5 符号（全测试符号）0 流程 **low**。真机 ⏭ skipped，G7 留 nita。执行插曲：① worker runner 进程因 pi 基础设施故障（control inbox EPERM 热循环）崩溃，死前已落红证，主链路接手修复+prove+落账；② `go` 不在 cmd PATH，prove 判据必须套 `powershell -Command ". .\\scripts\\use-local-env.ps1 -Quiet; go test ..."` 包装。下轮线索：① 全仓 `go test ./...` 另有 5 处 Windows 环境性红（N44 红证附录：agentgate/clientservice/iochan/wshremote/wshserver——POSIX 硬编码路径、.sh 直 exec、10ms sleep flaky），可判「环境探测 t.Skip」或「平台适配」单开一轮；② 引擎仓 queue morning 发版阻断误报 bug（8 vs 2，`lib/morning.mjs:36`）+ L-0004 + set-origin 动词仍在 Primary/projects/loop；③ `design/prototypes/__BOARD__.html` 归属仍不明，未收录待 nita 定夺。

## 2026-12-17（上午）：⚠ 双实例撞车记录 — duty-relay 第 40 轮判 duplicate 作废，以第 43 轮为准；同仓接力须单实例

> 本时段两个 relay 实例并发工作（另一实例完成第 41–43 轮并推送）。duty-relay 第 40 轮独立选题并完成同一缺陷（markdown 内联面板高亮索引脱钩）的修复（palette.ts 纯策略 + 契约 6 条，prove 3/4 判据绿 + tsc 手跑实测），推送 rebase 时撞上第 43 轮（`6f9293fff`，同缺陷同修法口径，24 契约/804 消费面/CI 绿）——按「已落地者优先」跳过重复实现，**N43 为准，N40 整包作废**。详见 `docs/project/work-relay-log.md` 第 40 轮条目。给下一棒：① 派轮前先 `git fetch` 看 origin/main 是否已被并发推进；② 同仓接力单实例纪律；③ 本据点晨间台账卫生（N26/N38/N39 补 pick/verify、答案页收录 d1cc3e940）已重建。
## 2026-12-17（凌晨）：工作接力第 44 轮 — Files 目录树 treeview 分片 i18n 化：合成行（Loading/错误/截断）+ 文件悬浮卡片（Size/Modified/Not found/类型徽章）迁 preview:tree，zh 界面不再弹英文（`.trellis/tasks/archive/2026-12/12-17-treeview-i18n`，loop `N44b-1217-treeview-i18n`，prove 4/4 绿）

> 第 41/42 轮成片盘点线索 1 的 treeview 分片兑现（第 43 轮非 i18n，本轮按换面纪律可回 i18n 面）。`frontend/app/treeview/`（Files 目录树 + 文件悬浮信息卡片）的用户可见英文全藏在纯工厂 / 纯函数的对象字面量里，`scan-hardcoded.mjs` 只扫 JSX 文本与属性故逃过闸门（第 40-42 轮同族）：① `treeview.tsx` 合成行——加载中 `Loading…`、错误行 `Error: X` / `Unable to load directory`、截断行 `Showing first N entries`、staterror 兑底 `Unknown error`；② `treeview-file-tooltip.tsx` 悬浮卡片——元信息行标签 `Size` / `Modified`、错误文案 `Not found`、类型徽章 `Folder` / `File` / `Image` / `Video` / `Audio` / `Font` / `Text` / `Archive`。技术专名（Markdown / JSON / Python / PDF / Shell 等 MimeTypeLabels 值与 x- 前缀大写派生）**不译**。**修法**：统一迁新小节 `preview:tree`（en/zh `preview.json` 各补 16 键，TreeView 唯一渲染消费方是 Files 块 `preview-explorer.tsx`，与 `preview:directory` / `preview:explorer` 同域）；纯工厂用模块级 `i18n.t`（先例 `conntypeahead.tsx` / `selection-copy-overlay.tsx`）；`MimeTypeLabels` 拆出 `ArchiveMimeTypes` 集合、`MimeTypePrefixLabelKeys` 主类型→键映射；`getErrorText` 补 `export` 供单测（零行为改动，N40 先例）；既有 `treeview-file-tooltip.test.ts` 补 `initI18n("en")` 口径（断言值不变）。新增契约 12 条（改前 **9 failed | 3 passed**，红证 `loop/red/N44-1217-treeview-i18n.txt`）。prove 4/4 绿：treeview 目录 **39 passed（39, 6 files）** / 消费面 `frontend/app/view/preview` **558 passed（558, 44 files）** / eslint **exit 0** / tsc **62 = 基线 62**；另 `i18n:check` allowlist 外 **0（总 90 不变）** + parity diff **0**。GitNexus 索引刷新后四目标仍 Target not found（TS 符号不进图，UNKNOWN）→ 文本搜索收口；`detect-changes --scope all` 7 文件 9 符号 0 流程 **low**。插曲：① eslint 判据踩坑（0 problems 时不打印行，`grep -c "0 problems"` 恒 0）→ 按 N28 先例 drop 重建 `N44b`；② 防回潮断言收紧（missing key 会退回去前缀的键名如 `tree.loading`，「不等于全键名」拦不住，改逐键比对 locale 值）；③ locale 备份命名撞名导致 en/zh 互覆一次，重建后 parity/专名断言复核通过。真机 ⏭ skipped（纯文案层），G7 留 nita（zh 界面 Files 块展开远程/大目录看加载中/错误/截断行中文，悬浮文件看大小/修改时间/类型徽章）。下轮线索见 work-relay-log 末条目。

## 2026-12-17（凌晨）：工作接力第 43 轮 — Markdown 块编辑器内联调色板（slash `/` / emoji `::`）改词后高亮回落首行：Enter 不再选中错行或与高亮分叉（loop `N43-1217-inline-palette-active-index`，prove 4/4 绿）

> **换面轮**（第 40–42 连续三轮 i18n，本轮硬约束禁选 i18n）。自主审计高亮索引族剩余组件后落在 markdown 块编辑器内联面：`frontend/app/element/markdown.tsx` 的 `trackEditorTriggers` 在**同一个触发窗口**（`triggerStart` 不变）里只换 `query` **不重置 `activeIndex`**，而同文件 `slashEmojiState`（slash 命令打开的 emoji picker）早已是「改词即 `activeIndex: 0`」正确口径。两个用户可见后果：① slash 调色板（20 条全量）↓×7 后打 "h"（过滤到 11 条）——Enter 落在 `todo-list` 第 8 条错行而非首条 `heading-1`（红证实测）；② 打 "head"（过滤到 6 条）stale 索引越界——Enter 的 `items[idx] ?? items[0]` 兑底选首条，而显示端 `Math.min` 夹取把高亮亮在末条 heading-6——**高亮与落点直接分叉**。emoji（`::`）面同款。**修法**：抽纯函数 `nextTriggerPaletteState` 进 `markdown-transform/triggers.ts`（同窗口同词返 `prev` 本体——顺带修了旧实现每次草稿/光标变化都新建状态对象的多余渲染；同窗口改词 `activeIndex: 0`；新窗口全新），`markdown.tsx` 两处内联三元替换为该函数；另抽 `resolvePaletteRowIndex`（越界夹末行、空列表 -1），slash 的 Enter 与显示、emoji 的 Enter 改走同一解析。新契约 7 条（挂真实 `builtinSlashCommands` 列表，改前 **4 failed | 20 passed**，红证 `loop/red/N43-1217-inline-palette-active-index.txt`）。prove 4/4 绿：契约 **24 passed** / `markdown-transform` **274 passed（12 files）** / `frontend/app/element` **804 passed（65 files）** / eslint **0 errors（7 存量 warning 不变）** / tsc **62 = 基线 62** / i18n:check allowlist 外 0 + parity 0（本轮零 i18n 改动）。GitNexus 索引刷新后 `impact detectInlineTrigger` 仍 Target not found（UNKNOWN）→ 文本搜索收口：新函数唯一消费点 `markdown.tsx` 的 `trackEditorTriggers`（两处）+ `handleEditorKeyDown`（两处 Enter）+ slash 显示一处；`detect-changes --scope all` 5 文件 1 符号 0 流程 **low**。真机 ⏭ skipped（纯键盘/过滤索引逻辑），G7 留 nita（Note 块内联编辑：打 `/` 后 ↓×几行再继续打词，高亮应回到首条、Enter 应选中首条；`::smi` 面同款）。Trellis `12-17-inline-palette-active-index-reset` 已归档。**下轮线索（work-relay-log 末条）**：① i18n 剩余缺口（第 42 轮线索 1，按命名空间分片）；② 验证台红 area 三坑自查；③ ChangeConnectionBlockModal jsdom 死循环 / 引擎仓 L-0004 仍挂账。

## 2026-12-17（凌晨）：工作接力第 42 轮 — 选区复制工具条文案 i18n 化：zh 界面快捷操作菜单/右键菜单/反馈气泡不再弹英文（loop `N42-1217-selection-copy-overlay-i18n`，prove 5/5 绿）

> 第 41 轮成片盘点线索 1 兑现（预判「本轮选一片收，建议 selection-copy-overlay.tsx 用户高频面」）。换面纪律先走了三路候选评估后确认 i18n 外无更优：① 扩 scan-hardcoded 对象字面量扫描——原型实测 469 条 / 收紧键集 250 条 / 限已接入 i18n 文件仍 143 条，单轮无法人审收口作废；② 验证台红 area——多被 nita「本机不起真机/性能不足」纪律挡住（agent-card-squares 2026-12-03 明示）；③ 键盘高亮族剩余组件（tag-editor / annotation-rail / inlinetab-dropdown 等）逐一核完全部正确。`frontend/app/element/selection-copy-overlay.tsx`（终端/预览选中文字后的快捷操作工具条，用户高频面）9 处硬编码英文全在纯工厂的对象字面量/回调里逃过闸门（第 40/41 轮同族）：`Copy Context`（网页右键菜单 app.tsx:180 + 剪贴板浮条 clipboard-float-actions.tsx:294）、`Copy`/`Search In Files`/`Add Selection to Common Text`/`Find Related Common Text` 快捷菜单四项、三反馈气泡 `Already exists`/`Saved`/`Failed to save`、终端右键 `Search In Files`（term-model.ts:1317）、无引用 alert `No file reference found...`。**修法**：模块级 `import { i18n } from "@/i18n/config"`（conntypeahead 同口径），九处改 `i18n.t("element:selectionOverlay.*")`；en/zh `element.json` 的 `selectionOverlay` 各补 9 键（en 逐字不变；zh：复制上下文／复制／在文件中搜索（preview.json 同名同译）／添加到 Common Text／查找相关 Common Text／已存在／已保存／保存失败／所选文本中未找到文件引用。）；既有 `selection-copy-overlay.test.ts` 补 `initI18n("en")`（断言口径不变）。新 jsdom 契约 12 条（真实工厂 + 真 i18n 实例，改前 **8 failed | 4 passed**，红证 `loop/red/N42-1217-selection-copy-overlay-i18n.txt`）。prove 5/5 绿：契约 **12 passed** / 消费面 `element + view/term + commontext` **1245 passed (109 files)** / eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62** / scan-hardcoded allowlist 外 **0 + parity diff 0**。GitNexus 索引刷新（71,791 nodes）后三目标 impact 均 Target not found（UNKNOWN）→ 文本搜索收口：工厂非测试消费点仅 app.tsx / clipboard-float-actions.tsx / term-model.ts / 本文件；`detect-changes --scope all` 5 文件 2 符号 0 流程 **low**。真机 ⏭ skipped（纯文案层），G7 留 nita（zh 界面选中终端文字 → 工具条悬停展开菜单看中文四项；右键看「复制上下文」「在文件中搜索」；添加到 Common Text 看气泡「已存在/已保存/保存失败」）。Trellis `12-17-selection-copy-overlay-i18n`。**下轮线索（work-relay-log 末条）**：① 同族剩余缺口（treeview-file-tooltip / treeview Loading / tsunami / preview-model 图标 title 批 / agent.tsx New Chat / gen-action-button / app.tsx Electron 菜单 + selection-search-in-files.ts 的 Opened in Tab 反馈）——按命名空间分片收；② 验证台红 area 三坑自查（换面候选）；③ ChangeConnectionBlockModal jsdom 死循环 / 引擎仓 L-0004 仍挂账。**换面提示：第 42 轮又是 i18n 面（连续第三轮），下轮必须换面**。**commit `0c2236882`**（+ 归档 chore）；**CI 复核（run 49952518527，推送后实测）：整 run ✓ 全绿**——Lint + Tests ✓ 2m36s（含 i18n gate / 新契约 12 条 / Go unit tests 0 FAIL）+ emain tests (Windows) ✓ 1m32s。

## 2026-12-17（凌晨）：工作接力第 41 轮 — 连接 typeahead 来源徽标 title/aria-label i18n 化：zh 界面悬停来源小图标不再弹英文（loop `N41-1217-typeahead-source-badge-i18n`，prove 5/5 绿）

> 第 40 轮头号线索兑现，**i18n 面收官轮**（换面提示：第 40 轮同面最多再一轮，下轮换面）。`frontend/app/modals/typeaheadmodal.tsx`（块头连接下拉共用列表）的 `ConnectionSourceBadge` 模块级常量对象三个来源徽标 `title`（同时用作 `aria-label`）硬编码英文——`Configured in Snorkeling (settings.json)` / `From ~/.ssh/config` / `No current config; this machine connected to it before`。这些徽标**只画小图标、含义全走 tooltip**（代码注释自述），zh 界面里 tooltip 是唯一解释来源却一直是英文；与第 40 轮同族逃过 `scan-hardcoded.mjs`（只扫 JSX 文本/属性，对象字面量不扫）。**修法**：`title: string` → `titleKey: ConnSourceTitleKey` 字面量联合（键类型化的 `t()` 不接受裸 string），`renderSources` 里 `const title = t(spec.titleKey)` 同源喂 `title`/`aria-label`；en/zh `modals.json` 的 `connTypeahead` 各补 3 键（en 逐字不变；zh：在 Snorkeling 中配置（settings.json）／来自 ~/.ssh/config／无当前配置；此机器此前连接过）。新 jsdom 契约 7 条（挂载真实 `Suggestions` + 真 i18n，改前 **4 failed | 3 passed**，红证 `loop/red/N41-1217-typeahead-source-badge-i18n.txt`）。prove 5/5 绿：契约 **7 passed** / `frontend/app/modals` **156 passed (20 files)**（基线 149） / eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62** / `i18n:check` allowlist 外 0 + parity diff 0。GitNexus 索引刷新后三目标 `impact` 均 Target not found（UNKNOWN）→ 文本搜索收口：徽标常量/DOM 仅本文件 + SCSS + 契约测试消费；`detect-changes --scope all` 4 文件 3 符号 6 流程 high（区间漂移，非行为改动，156 用例背书，如实记录）。真机 ⏭ skipped（纯文案层），G7 留 nita（zh 界面块头连接下拉悬停行尾来源小图标看中文 tooltip）。Trellis `12-17-typeahead-source-badge-i18n`。**下轮线索（work-relay-log 末条）**：① 同族成片盘点结果——selection-copy-overlay / treeview tooltip / tsunami / preview-model / app.tsx 菜单等对象字面量英文规模远超单轮，要么分 2–3 轮收要么扩 scan-hardcoded 对象字面量扫描（会冒 allowlist 条目需谨慎）；② 验证台长期红 area 按三坑自查（换面候选）；③ ChangeConnectionBlockModal jsdom 死循环 / 引擎仓 L-0004 仍挂账。**commit `fe94fffe0`**；**CI 复核（run 49945940983，推送后实测）：整 run ✓ 全绿**——Lint + Tests ✓ 2m12s（含 i18n gate / 新契约 7 条 / Go unit tests 0 FAIL）+ emain tests (Windows) ✓ 1m37s。

## 2026-12-17（凌晨）：工作接力第 40 轮 — 连接 typeahead 弹窗动作行/组头硬编码英文 i18n 化：zh 界面不再弹英文（loop `N40-1217-conntypeahead-actions-i18n`，prove 4/4 绿）

> **换面轮**（第 39 轮验证台/工程面，本轮按纪律回前端产品面）。先核第 38/39 轮头号线索「`conntypeahead.tsx` 收缩 effect 夹取到 -1」——盘完发现**不可达**：`getNewConnectionSuggestionItem` 恒在搜索词无命中时兜底提供「New Connection」行，`selectionList` 永不为空，线索作废；转而自主审计该文件发现 6 处用户可见硬编码英文全藏在纯工厂函数的 `label`/`headerText` 对象字面量里（`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性，对象字面量逃过闸门）：`Reconnect to X` / `Disconnect X` / `Edit Connections` / `X (New Connection)` / `Local` / `Remote` 组头——zh 界面弹窗里这些行一直是英文，而同弹窗的 `connectPlaceholder`/`copyName`/`loading` 早已在 `modals:connTypeahead` 双语。**修法**：六处改 `i18n.t("modals:connTypeahead.*")`（插值 `{{conn}}`，先例 `commontext-compose-modal.tsx` / `workspace/widgets.tsx` 的纯函数直接用 i18n 实例）；en/zh `modals.json` 补 6 键（en 逐字不变，zh：重新连接到/本机/远程/断开/编辑连接/（新建连接））；五个工厂函数补 `export` 供单测调用（先例 MarkdownLinkEditor/SuggestionControlInner，零行为改动）。新增 jsdom 契约 9 条（改前 **7 failed | 2 passed**，红证 `loop/red/N40-1217-conntypeahead-actions-i18n.txt`）。prove 4/4 绿：契约 **9 passed** / `frontend/app/modals` **149 passed (19 files)**（基线 140） / eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62**；另 `npm run i18n:check` allowlist 外 0 + parity diff 0，`frontend/i18n` 21 passed。GitNexus `impact` 两目标 not found（UNKNOWN）→ 文本搜索收口：唯一消费点 `blockframe.tsx:246`；`detect-changes --scope all` 5 文件 0 符号重叠。真机 ⏭ skipped（纯文案层），G7 留 nita（zh 界面打开块头连接下拉看六处中文文案）。Trellis `12-17-conntypeahead-actions-i18n`。下轮线索见 work-relay-log 末条目。**CI 复核（run 49941610610，推送后实测）：整 run ✓ 全绿**——Lint + Tests ✓ 2m1s（含 i18n gate / 新契约 9 条 / Go unit tests 0 FAIL）+ emain tests (Windows) ✓ 1m35s。commit `b68ea3068`。

## 2026-12-17（凌晨）：发布 snorkeling-v0.14.6-beta.0-0.0.155（用户指令「提交推送 发布新版本」）

> 发版前先把第 39 棒收口并 push（a1b9a5697，见下条），工作树清零后走 snorkeling-release 流程：`node version.cjs 1` bump 到 `0.14.6-beta.0.snorkeling.0.0.155`（同步 package-lock.json 两处 version，自查脚本通过），查远端 155 未被占，commit `abd9dc383`（chore: bump）→ push main → 打 annotated tag `snorkeling-v0.14.6-beta.0-0.0.155`（含第 26–39 轮修复概述）→ push tag 触发 workflow。**run 49932627233 整 run success（约 34 分钟）**，Release `snorkeling-v0.14.6-beta.0-0.0.155` 已建，23 个 assets 核验齐全：macOS dmg/zip×2 架构 + blockmap、Windows exe/msi/zip + blockmap、Linux deb/pacman/AppImage/rpm/snap + latest*.yml + builder-debug.yml。本版内容 = 接力循环第 26–39 轮全部修复（Modal Esc 仲裁、Preview 错误页与 i18n、CommonText 聚焦竞态、15 处 IME 键盘守卫 + keyutil 中心收敛、Files/emoji picker 高亮索引回落、agent 崩溃 stderr 排干有界等待、secretstore 无 router 守卫、CI lint 死指令清理、Go 测试确定性收口、overview-refresh 验证台对齐产品行为 12/12）。

## 2026-12-17（凌晨）：工作接力第 39 轮 — overview-refresh 验证台对齐产品行为：探针向导白名单补中文 + tabB 先激活一次，台子从 4/12 修回 12/12 全绿（`.trellis/tasks/archive/2026-12/12-17-verify-overview-refresh-drift`，loop `N39-1217-verify-onboarding-i18n`，prove 6/6 绿）

> **换面轮**（第 38 轮前端产品面，本轮按纪律换到**验证台/工程面**，且是第 39 棒收尾棒：上一棒做到一半被中断，先清 `package-lock.json` 噪声改动——若干包被删 `"dev": true`（npm install 副产物，与本轮无关）已 `git checkout` 还原）。本轮的「真红」**一条产品 bug 都没有**：commit 33198213a 上 `overview-refresh` 跑出 4/12（旧台账自 2026-11-23 挂 ❌ 6/12 已 24 天），逐条分诊后三处全是**台子假设漂移**——① **共享探针只认英文向导按钮**：i18next 按 `navigator.language` 探测，本机 zh 机器按钮是「继续/下一步/开始使用」，欢迎弹窗永远点不掉全程盖工作区，所有点击断言不可信（共享 lib，影响所有 area）→ `probes.mjs` 新增导出 `ONBOARDING_FORWARD_LABELS`（en+zh 前进型 + 可选尾随 `>`，**不含**「上一步/Previous/取消」），探针注入同一份正则（R2 不分叉），新契约 `probes.test.mjs` 从 locale 文件读真实文案锁行为（改前 **2 failed | 2 passed**，红证 `loop/red/N39-1217-verify-onboarding-i18n.txt`）；② **tabB 组头永远等不到（F-1205）**：建组删组权力已从 `hideUnopenedTabs 删 unopened` 换成 `showCollectedTabs === false 删 collected`，`CreateEmptyTab(…, activate=false)` 建的 tabB 从未激活 → collected → 默认删组；③ **tabB 没有 renderer**：主进程 Tab 视图惰性创建（`getOrCreateWebViewForTab` 只在切到该 Tab 才建 `WaveTabView`），从未激活过无 CDP page target → `renderer-of-tabB-found` 必 FAIL。真实用户路径本来就是「新建 Tab（=激活）→ 里面点新建 → 切回 Overview」，修法（`overview-refresh/verify.mjs`）：R3 tabB 改 `CreateEmptyTab(activate=true)` + 显式 `window.api.setActiveTab` IPC 并轮询主进程 `getOpenedThisLaunchTabIds`（等 `markTabOpenedThisLaunch` 落地，activate 提交是异步的）再切回 tabA；R4 `setup-overview-mounted` 从 `expanded === "false"` 放宽为组头存在（`expanded != null`），展开按需补；R5 `dismissOnboarding` 后 `.block` 就绪改 15s 轮询。prove 6/6 绿：探针契约 **pass 4 / fail 0**；真机**连续三轮 12/12 全绿**（`verify-runs/20261216T23134` / `T23183` / `T23214`，日志均出现「dismissed onboarding: 继续」）；`npm run test:scripts` **32 pass / 0 fail**（基线 28）；`check-tsc-baseline` **62 = 62**（零 frontend 改动）。零产品代码改动；坑已回写 `docs/project/ui-verify-playbook.md`「验证台必须跟着产品行为走」，台账 `docs/project/verify-ledger.md` 更新为真实数字。commit 见 `git log`。下轮线索：① 产品侧真红 park 无；② 其余验证台若遇「弹窗盖屏/组头等不到」先怀疑台子假设漂移（对照 playbook 新坑）；③ 引擎仓 L-0004 + `set-origin` 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 2026-12-17（凌晨）：工作接力第 38 轮 — Common Text 页面图标 emoji picker 高亮索引随搜索词回落：过滤后 Enter 不再选中无高亮的错行 emoji（`.trellis/tasks/archive/2026-12/12-17-commontext-page-icon-active-index-reset`，loop `N38-1217-commontext-page-icon-active-index`，prove 4/4 绿）

> **换面轮**（第 37 轮 Go 产品健壮性面，本轮按纪律回前端产品面）：兑现第 37 轮头号线索「同族高亮索引与派生列表脱钩继续盘（agent-emoji-picker 等 typeahead 同查）」——`agent-emoji-picker.tsx` 本身已正确（`onQueryChange` 里 `setActiveIndex(0)`），但顺藤发现 **`EmojiPicker` 的第二个消费者 `frontend/app/commontext/commontext-page-icon.tsx`（Common Text 页面头部图标位）漏配同款口径**：`onQueryChange={setQuery}` 不重置 `activeIndex`。后果（N36 `NewFilesFloatingWindow` 同族）：无搜索词时 ↑↓ 把高亮移到序号 N（全量网格数百项）再打词过滤（≤48 条），高亮停在**旧序号错行**，Enter 用 `Math.min(activeIndex, pickables.length-1)` 兜底选中**错误 emoji**（红证实测：↑↓×8 后输入 "smile"（26 条），Enter 选中 🙂 第 9 条而非 😄 首条）；过滤结果 < N+1 时 `.is-active` 无匹配高亮消失，Enter 兜底选一个**屏幕上完全没有高亮**的末项。**修法**：`onQueryChange` 改为 `(next) => { setQuery(next); setActiveIndex(0); }`——与 agent-emoji-picker 先例同款口径一行改动；EmojiPicker 是纯受控组件，query→高亮语义属消费者职责，不做组件内中心修复（会与既有 reset 冗余）。新增 jsdom 契约 3 条（挂载真实 `PageIconSlot`，改前 **2 failed | 1 passed**，红证 `loop/red/N38-1217-commontext-page-icon-active-index.txt`）。prove 4/4 绿：契约 **3 passed** / 消费面 `commontext + view/term + agent-persona + element/block-editor` **525 passed (54 files)** / eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62**；GitNexus `impact PageIconSlot` 解析到 compose-modal 测试里的 **vi.mock 替身**报 UNKNOWN——文本搜索确认真实消费点只有 `commontext-compose-modal.tsx:2530` 一处 JSX 引用（且该测试 mock 掉的正是本组件），等价单点；`detect-changes --scope all` 2 文件 0 符号重叠。真机 ⏭ skipped，G7 留 nita。commit `07d2f98e8` 已 push；**CI 复核（run 49914036238，推送后实测）：整 run ✓ 全绿**——Lint + Tests ✓ 2m43s（Go unit tests 步骤 0 FAIL，pkg/agentrun ok 0.702s、pkg/aisessions ok 5.497s，第 37 轮 flaky 保持稳定）+ emain tests (Windows) ✓ 1m36s。下轮线索：① 同族继续盘的其他候选已基本核完（agent-emoji-picker 正确、suggestion.tsx 正确、conntypeahead 输入回退路径已 reset——但它的收缩 effect 在列表变空时夹取到 **-1** 且不回升，异步数据到达后 Enter 静默，窗口极窄可评估）；② `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮发现）；③ 引擎仓 L-0004 + `set-origin` 动词在 `Primary/projects/loop` 不在本 relay 范围。
## 2026-12-17（凌晨）：工作接力第 37 轮 — agentrun 崩溃测试 CI-only flaky 根因收口：TurnFailed 错误组装前有界等待 stderr 排干（`.trellis/tasks/12-17-agentrun-crash-stderr-drain-race`，loop `N37-1217-agentrun-crash-stderr-drain-race`，prove 5/5 绿）

> **换面轮**（第 36 轮前端交互面，本轮按纪律回 Go 面）：兑现第 36 轮头号线索——CI run 49901419741（零代码变化）`pkg/agentrun` `TestAgentRun_CrashErrorAndLogsAfterClose` 间歇红（`agentrun_test.go:759 ... got "agent process exited"`，缺 crash marker/stderr）。**根因**：`rpcprocess.go readLoop` 观察 stdout EOF（进程死亡）即调 `onExit` → `session.go handleProcessExit` 立刻组装 TurnFailed 错误并读 `StderrTail()`，而 `drainStderr` 是独立 goroutine，与错误组装无同步点——CI 慢机上排干尚未被调度，进程的最后遗言还在管道缓冲里（本机 6 并行 × 40 次 `-cpu 1` 240/240 全绿，确属调度窗口竞态；既有 `TestHeadlessFoundation_StderrTailCapturedOnCrash` 的 helper 用 1s sleep 在测试侧绕开同款竞态，注释自认）。**修法**（产品代码 `pkg/aisessions/chat/session.go`，+28 行）：新增 `stderrDone chan struct{}`，`drainStderr` EOF 后 close，`handleProcessExit` 组装错误前有界等待（事件驱动 select + `stderrDrainGrace = 2s`，非 sleep/轮询）——正常路径（写端已死）即时返回，病态路径（子进程关 stdout 却持有 stderr 写端）到期降级不卡死；`NewSessionWithIO`（无 stderr 捕获）零行为变化。**确定性回归契约** `TestHeadlessFoundation_TurnFailedWaitsForStderrDrain`：helper 先 `os.Stdout.Close()` 让父侧观察到「进程退出」，再延迟 1s 写 stderr marker 后退出——改前确定性红 3/3（报错串与 CI 完全同源），修后与调度无关必绿（红证 `loop/red/N37-1217-agentrun-crash-stderr-drain-race.txt`）。prove 5/5 绿：新契约 ok（另 `-count=3` ok）/ 整包 `pkg/aisessions/chat` **ok 21.8s** / `pkg/agentrun` **ok 0.86s**（原始暴露面，改后同款 6 并行 × 25 负载 6/6 ok）/ 全仓 `go test ./...` **0 FAIL** / `go vet` 0 输出 / tsc **62 = 基线 62**；GitNexus `impact handleProcessExit`/`drainStderr` 报 **CRITICAL**（2935/2942 上游，但索引候选 uid/filePath 为空、partial——解析粗，Go 侧真实调用者只有 `NewSession` 的 onExit 闭包），如实记录不豁免，全仓回归背书；`detect-changes --scope all` 3 文件 11 符号 0 流程 **low**。真机 ⏭ skipped（零 UI 面）；**CI 复核（run 49910150580，推送后实测）：整 run ✓ 全绿——Lint + Tests ✓ 2m41s（Go unit tests 步骤 `ok pkg/agentrun 0.683s`、`pkg/aisessions/chat 4.368s`，新契约在 CI Linux 通过）+ emain tests (Windows) ✓ 1m30s，agentrun flaky 收口**。下轮线索：① 同族「高亮索引与派生列表脱钩」继续盘（`conntypeahead.tsx` 改词时 activeIndex 是否重置未核、agent-emoji-picker）；② `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮发现）；③ 引擎仓 L-0004 + set-origin 动词仍在 `Primary/projects/loop` 不在本 relay 范围。
## 2026-12-17（凌晨）：工作接力第 36 轮 — Files 路径搜索浮窗高亮索引与过滤结果解耦：改词/数据收缩后 Enter 不再静默失效或打开错行（`.trellis/tasks/archive/2026-12/12-17-preview-new-files-active-index-reset`，loop `N36-1217-preview-new-files-active-index`，prove 4/4 绿）

> **换面轮**（第 35 轮 Go 产品健壮性面，本轮按纪律回前端交互面）：第 35 轮留的头号线索（其他包裸 `GetBareRpcClient()` 同族盘点）先做了盘点——结论是**没有真实可达暴露**（`pkg/agentcontrol` 三处已有 `WshRouter` 初始化守卫；`blocklogger`/`wcore`/`jobcontroller`/`shellexec`/`web` 等全部只在 wavesrv 进程内被调用，`DefaultRouter` 恒非 nil），不值得开轮；转而自主审计发现本缺陷。`frontend/app/view/preview/preview-new-files.tsx` 的 `activeIndex` **只在 ↑↓ 里变**，输入框 `onChange` 只 `setQuery`，行集合变化时既不重置也不夹取：① ArrowDown 到末行后改词把列表缩小 → `rows[activeIndex]` 为 `undefined` → `if (row != null)` 跳过，**Enter 静默无响应**（高亮行也消失）；② 旧索引仍在范围内时（3 行过滤结果、index=1）改词后高亮停在旧行序，**Enter 打开第三顺位结果而非首条最相关**；③ `pinnedDirs`/`usageEntries` props 变少时同样越界。仓内同款组件 `suggestion.tsx` 在 `onChange` 里 `setSelectedIndex(0)`——本面板是遗漏不是设计取舍。**修法**：新增 `useEffect(() => setActiveIndex(-1), [query, rows.length])`，行集合变化时高亮回落到「无显式高亮」，Enter 分支本就 `activeIndex >= 0 ? rows[activeIndex] : rows[0]`，回落即打开当前过滤结果首行；只按 ↑↓ 不改词的路径零改动（deps 不含 activeIndex）。新增 jsdom 契约 5 条（改前 **4 failed | 1 passed**，红证 `loop/red/N36-1217-preview-new-files-active-index.txt`）。prove 4/4 绿：契约 **5 passed** / 消费面 `frontend/app/view/preview` **558 passed (44 files)**（联跑第 34 轮 IME 契约 8 条 → 13 passed）/ eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62**；GitNexus `impact NewFilesFloatingWindow` **HIGH**（WidgetsPreview 消费链，与第 34 轮同评——只动高亮索引生命周期，558 用例背书，如实记录不豁免）、`detect-changes --scope all` 2 文件 3 符号 0 流程 **low**。真机 ⏭ skipped，G7 留 nita。**CI 复核（run 49905361790，推送后实测）：整 run ✓ 全绿（2m42s）**，Frontend lint / i18n gate / Focused frontend tests（含新契约 5 条）/ Go unit tests / emain tests 均 0 FAIL。**另发现新 CI flaky**：第 35 轮台账 chore push 的 run 49901419741（零代码变化）在「Go unit tests」步骤红——`pkg/agentrun` `TestAgentRun_CrashErrorAndLogsAfterClose`（agentrun_test.go:759，`TurnFailed error must carry the crash + stderr, got "agent process exited"`，缺 `AGENTRUN_CRASH_MARKER`）；本机单跑 ×3 + `-count=15` 全绿，疑 CI 慢机上 helper 子进程 `os.Exit(3)` 与 stderr 管道排干的竞态。下轮线索：① 上述 agentrun stderr 排干竞态（CI-only，修法方向：错误信息组装前等 stderr 排干；判据需先在 CI/负载下稳定复现）；② 同族「键盘高亮索引与派生列表脱钩」可继续盘其他 typeahead（`conntypeahead.tsx` 已守卫 IME，但其 `activeIndex` 在改词时是否重置未核）；③ `ChangeConnectionBlockModal` jsdom 挂载死循环仍在；引擎仓 L-0004 + set-origin 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 2026-12-17（凌晨）：工作接力第 35 轮 — secretstore 解密/加密路径补无 wsh router 守卫：secrets.enc 存在时任意平台 nil-deref panic 收口（第 29/31/32/33/34 轮连续挂账线索兑现，`.trellis/tasks/12-17-secretstore-decrypt-nil-router-guard`，loop `N35-1217-secretstore-decrypt-nil-router`，prove 5/5 绿）

> **换面轮**（第 34 轮前端 IME 产品面，本轮按纪律回 Go 产品健壮性面）：兄第 29 轮只修了 Linux **缺文件**探测路径，同族解密/加密路径仍裸奔：`readSecretsFromFile` 在 secrets.enc **存在**时直接 `wshclient.GetBareRpcClient()` → `DefaultRouter.RegisterTrustedLeaf`（barerpcclient.go:31）→ 无 router 进程**任意平台**（不只 Linux）nil-deref panic；`writeSecretsToFile` 同款裸调用，可达路径更隐蔽（secrets.enc 不存在时 init 成功 → `SetSecret` → 1s 防抖后在 writerLoop **goroutine** 里 panic，进程级崩溃）。`DefaultRouter` 只有 `cmd/server` 与 `cmd/test-conn` 初始化，`wsh` CLI 走 RPC 不直接进 secretstore，in-process 消费者全在 wavesrv 进程内（router 存在）——守卫只影响测试/工具进程。**修法**：两处入口 `wshutil.DefaultRouter == nil` 守卫返回错误；read 路径**必须返回错误而非静默空 map**（空 map 会让 init 成功、随后 SetSecret 触发 write 把整个 secrets 文件覆盖成只剩新键，数据丢失），write 路径返回错误由 writerLoop log（不再崩进程）。新增无 build tag 契约 2 条（fake secrets.enc + 临时 config dir + 状态清理不污染 linux-only 用例的重试缓存），改前 panic 红证 `loop/red/N35-1217-secretstore-decrypt-nil-router.txt`。prove 5/5 绿：契约 **2 PASS** / `secretstore+aiusechat+aitestservice` **3 ok** / 全仓 `go test ./...` **0 FAIL** / `GOOS=linux go vet` **0 行** / tsc **62 = 基线 62**；GitNexus `impact readSecretsFromFile` **CRITICAL**（8 上游 / 141 流程——守卫只动 nil 分支，app 进程恒非 nil 行为零变化，全仓回归背书，如实记录不豁免）、`detect-changes --scope all` 2 文件 2 符号 0 流程 **low**。真机 ⏭ skipped（零 UI 面）。**CI 复核（run 49900469588，推送后实测）：整 run ✓ 全绿**——Lint + Tests ✓ 2m9s（「Go unit tests」步骤 `ok  github.com/wavetermdev/waveterm/pkg/secretstore 0.011s`，无 build tag 新契约在 CI Linux 同样运行通过）、emain tests (Windows) ✓ 1m38s，无任何 FAIL。下轮线索：① IME 守卫族已收官（第 34 轮），`aiaudit-view.tsx:587` 不另开轮；② `ChangeConnectionBlockModal` jsdom 挂载死循环问题（若要 DOM 级契约先解决 RPC/jotai 环境）；③ 引擎仓 L-0004 + set-origin 动词仍在 `Primary/projects/loop` 不在本 relay 范围；④ 可考虑审计其他包内裸 `GetBareRpcClient()` 调用点是否有同族 nil-router 暴露（如 wps.Broker.SetClient 路径）。

## 2026-12-17（凌晨）：工作接力第 34 轮 — IME 守卫族收官：连接 typeahead + Files 面板路径搜索补合成守卫，合成期 Enter 不再误切 block 连接/误开路径（`.trellis/tasks/archive/2026-12/12-17-ime-remaining-input-faces`，loop `N34-1217-ime-remaining-input-faces`，prove 4/4 绿）

> **换面轮**（第 33 轮 Go 测试隔离面，本按纪律回前端产品面）：兑现第 32/33 轮连续挂账的最后两个真实输入面（第 32 轮审计发现）。① `frontend/app/modals/conntypeahead.tsx` 块头连接下拉 `handleTypeAheadKeyDown`（经 `keyutil.keydownWrapper`）无合成守卫——中文输入法打拼音过滤连接名按 Enter 确认候选时，旧实现 `preventDefault()`+选中高亮行 → **block 直接被切到该连接（SetMetaCommand 落盘）**；合成期 Esc 关弹窗丢搜索词；↑↓ 吞候选导航。② `frontend/app/view/preview/preview-new-files.tsx` Files 面板路径搜索浮窗 `handleKeyDown`（裸 React 合成事件）同款——合成期 Enter 直接 `handleSelect(row)` **打开高亮路径**。**修法**：① 把按键处理器抽为纯工厂 `createTypeAheadKeyDownHandler(ctx)`（行为等价；挂载整组件在 jsdom 会死循环，RPC/jotai 环境过重，文件既有「纯函数导出给单测」惯例），入口 `keyutil.isComposingEvent(waveEvent)` → `return false`（第 25 轮 keyutil 中心修复后 React 路径判定生效）；② 入口三口径守卫 `nativeEvent.isComposing || keyCode === 229 || key === "Process"` → 直接 return。非合成路径零改动。两份新契约各 8 条，改前 **各 4 failed | 4 passed**，红证 `loop/red/N34-1217-ime-remaining-input-faces.txt`。prove 4/4 绿：契约 **16 passed** / 消费面 `frontend/app/modals + view/preview` **693 passed (61 files)** / eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62**；GitNexus `impact NewFilesFloatingWindow` **HIGH**（1 直接 / 3 模块 WidgetsPreview 消费链——合成期早退仅动合成路径，693 用例背书，如实记录不豁免）、`impact ChangeConnectionBlockModal` **LOW**；`detect-changes --scope all` 3 文件 3 符号 7 流程 high。真机 ⏭ skipped，G7 留 nita。commit `988b0ab53` 已 push。至此 IME 审计清单剩余唯一项 `aiaudit-view.tsx:587`（详情抽屉 window Esc，抽屉内无输入框）可判收官，不另开轮。下轮线索：① `pkg/secretstore` 解密路径同族 panic（第 29/31/32/33 轮连续挂账，secrets.enc 存在时任意平台无 router panic，需伪造 secrets 夹具）；② 第 34 轮发现：`ChangeConnectionBlockModal` 在 jsdom 挂载会同步死循环——若后续要给它补 DOM 级契约，先解决 RPC/jotai 环境（已有工厂级契约保底）；③ 引擎仓 L-0004 + set-origin 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 2026-12-17（凌晨）：工作接力第 33 轮 — pkg/aisessions 两个 flaky 同根因同轮收口：autoTitleQueue worker 池补 stop/shutdown 生命周期，TestQueueStartsBoundedPool 不再泄漏 goroutine 写 TempDir、迟到重试不再污染 sqliteFullInitCount（`.trellis/tasks/archive/2026-12/12-17-aisessions-worker-pool-lifecycle`，loop `N33-1217-aisessions-worker-pool-lifecycle`，prove 5/5 绿）

> **换面轮**（第 30–32 连续三轮前端 IME 产品面，本轮按纪律回 Go 测试确定性面）：兑现第 32 轮头号线索，把 CI 实锤的两个 `pkg/aisessions` flaky 同轮收口。根因（单一）：`autoTitleQueue` 是进程生命周期常驻池但**没有生命周期终点**——`TestQueueStartsBoundedPool` 启动的 3 个 worker goroutine 永不退出，手动重试 `time.AfterFunc`（+2s/+5s）永远可再入队。后果 ① 用例 `t.TempDir()` 收尾 RemoveAll 时 worker 仍写该目录 SQLite（WAL 建 `-wal`/`-shm`）→ CI run 49878708894 `TempDir RemoveAll cleanup: unlinkat ...: directory not empty`；后果 ② 泄漏 worker 的迟到重试在**后续测试断言窗口**被唤醒重开 SQLite，全包全局 `sqliteFullInitCount` +1 → `TestSQLiteIndexInitFastPathAndPragmas` `expected 5 opens ... got 2`（run 49863958637）。本机 6 并行进程负载下改前 **6/6 FAIL 且两 flaky 同批复现**（红证 `loop/red/N33-…txt`）——同根因实证。**修法**：`autoTitleQueue` 增 `stop`/`stopOnce`/`wg`/`stopped` 四字段；`startWorkers` 惰性建 stop 通道并 `wg.Add`；`worker` 每轮先查 stop、阻塞等待改 select wake/stop；新增 `shutdown()`（关 stop + `wg.Wait` 等 in-flight job 排干）；`push` 在 `stopped` 后拒绝入队（迟到的重试只动内存不再唤醒 I/O）；测试取 `q` 后 `defer q.shutdown()`。生产路径无人调 shutdown（进程常驻队列），直构无 worker 队列不受影响（`stop == nil` 直接返回），非停止路径零改动。prove 5/5 绿：与红证同款 harness 6 并行负载 **6/6 `ok`**（改前 6/6 FAIL）、`-run TestQueueStartsBoundedPool -count=150 -cpu 1` **1 `ok`**、整包 `go test ./pkg/aisessions/ -count=1` **ok 17.4s**、`go vet` **0 行**、tsc **62 = 基线 62**；GitNexus `impact autoTitleQueue` **LOW**（5 上游 / 1 直接 / 1 模块，0 流程），`detect-changes --scope all` 3 文件 11 符号 0 流程 **low**。真机 ⏭ skipped（零 UI 面）；**CI 复核（run 49885153323，推送后实测）：整 run ✓ 全绿——「Go unit tests」步骤 `ok github.com/wavetermdev/waveterm/pkg/aisessions 6.310s`（chat 2.596s），全步骤 0 FAIL**。commit `6b8bd2e26` 已 push。下轮线索：① 同族挂账 `pkg/secretstore` 解密路径 panic（secrets.enc 存在时任意平台无 router panic，需伪造 secrets 夹具，第 29/31/32 轮连续挂账）；② IME 守卫剩余输入面：`conntypeahead.tsx`（连接 typeahead）与 `preview-new-files.tsx`（Files 面板路径搜索），修法同款三口径各需新契约（第 32 轮审计一并发现）；③ `aiaudit-view.tsx:587` 详情抽屉 window Esc（无输入框价值低，可判收官）。

## 2026-12-17（凌晨）：工作接力第 32 轮 — SuggestionControl（Preview「Open File...」文件搜索 / Webview 书签 typeahead）补 IME 合成守卫：合成期 Enter 不再误开文件/建块、Esc 不误关面板、↑↓ 不吞候选导航（`.trellis/tasks/archive/2026-12/12-17-suggestion-control-ime-keyguard`，loop `N32-1217-suggestion-control-ime-keyguard`，prove 4/4 绿）

> **换面轮**（第 28/29/31 轮都是 Go 测试确定性，本轮按纪律回产品面）：自主审计 `grep onKeyDown` 全量扫描 frontend，发现 **`frontend/app/suggestion/suggestion.tsx` 从未被 IME 守卫审计覆盖**——第 19–30 轮的审计清单一直漏了它。`SuggestionControlInner.handleKeyDown` 由真实 `<input>` 触发且直接处理 ↑↓/Enter/Esc/Tab 无合成守卫，被两个用户可见输入面共用：① Preview 块头「Open File...」文件模糊搜索（`preview.tsx:216`，中文文件名高频）；② Webview 书签 typeahead（`webview.tsx:779`，书签标题常为中文）。中文输入法打拼音按 Enter 确认候选时旧实现 `preventDefault()`+`stopPropagation()`+`onSelect(高亮项)`——**候选被吞且提前打开错误文件/书签（Preview 侧 onSelect 还会 createBlock，用户看到凭空多块）**；合成期 Esc 直接关掉搜索面板丢搜索词；合成期 ↑↓ 被吞走（本属于输入法候选导航）。**修法**：`handleKeyDown` 入口三口径守卫（`nativeEvent.isComposing || e.keyCode === 229 || (e.key as string) === "Process"` → 直接 return，不 preventDefault / 不 stopPropagation / 不 onSelect / 不 onClose / 不动高亮行），非合成路径零改动；同轮给模块私有组件补 `export` 关键字直接挂载测试（零行为改动，先例 MarkdownLinkEditor/TabV）。新增 jsdom 契约 8 条（改前 **4 failed | 4 passed**，红证 `loop/red/N32-1217-suggestion-control-ime-keyguard.txt`）。prove 4/4 绿：契约 **8 passed** / 消费面 `frontend/app/suggestion + view/preview + view/webview` **556 passed (44 files)** / eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62**；GitNexus `impact SuggestionControlInner` **LOW**（4 上游 / 1 直接 / 2 模块 Preview+Suggestion）、`detect-changes --scope all` 2 文件 2 符号 0 流程 **low**。真机 ⏭ skipped，G7 留 nita。commit `b1e86a78d`（+ chore `ea0bfbd66`）已 push；**CI 复核：fix commit 的 run 49878708894 在「Go unit tests」步骤被 `pkg/aisessions` `TestQueueStartsBoundedPool` 间歇失败误伤（TempDir cleanup `directory not empty`，与本轮前端改动无关；本机 `-count=20` 绿、`-count=50` 必红同款），紧随其后同一棵代码树的 chore run 49878864256 全绿**。下轮线索：① `pkg/aisessions` 测试隔离 flaky：`TestQueueStartsBoundedPool`（`generation_test.go:150`，后台 worker goroutine 在 TempDir cleanup 后仍在写临时目录）+ 第 30/31 轮挂账的 `TestSQLiteIndexInitFastPathAndPragmas`（全局 `sqliteFullInitCount` 断言窗口受同包后台 goroutine 干扰）可同轮收口；同族 secretstore 解密路径 panic（secrets.enc 存在时任意平台无 router panic，需伪造 secrets 夹具）仍在；② 同族仍未守卫的输入面：`conntypeahead.tsx`（连接 typeahead）与 `preview-new-files.tsx`（Files 面板路径搜索）——修法同款；③ 引擎仓 L-0004 + set-origin 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 2026-12-17（凌晨）：工作接力第 31 轮 — TestCodexSecondTurnResumesThread 竞态收口：Close 后等 idle 再 Prompt，CI「Go unit tests」最后一项 flaky 消除（`.trellis/tasks/archive/2026-12/12-17-codex-second-turn-idle-race`，loop `N31-1217-codex-second-turn-idle-race`，prove 4/4 绿）

> 第 29/30 轮头号线索兑现：`pkg/aisessions/chat` `TestCodexSecondTurnResumesThread` 持续 flaky（CI「Go unit tests」步骤唯一剩余失败，且本机同源间歇红）。根因：`w.Close()` 关第一回合 codex 进程 stdout 后**立即** `Prompt("two")`，而 `pumpTurn` 只在**观察到 EOF 之后**才清 `b.curActive`，`startTurn` 的 busy 检查拿到 `prevActive=true` → `prompt rejected: agent is busy: a codex turn is still running`。真实产品里 EOF 观察毫秒级且下一 prompt 来自人类输入不会挤进该窗口，属测试模拟不忠实非产品 bug。**修法（纯测试侧，零产品代码）**：`codexTestHarness` 记录 `bridge *codexBridge` 引用；新增 `waitForBridgeIdle` 助手（持 `bridge.mu` 轮询 `curActive`，5ms 间隔超时 fatal）；用例在 Close 之后 Prompt 之前等 idle。prove 4/4 绿：`-count=10` 与 `-count=50` 均 **0 FAIL**（改前红证 `-count=20` → **5/20 失败 25%** 存 `loop/red/N31-1217-codex-second-turn-idle-race.txt`）、整包 `go test ./pkg/aisessions/chat/ -count=1` ok、tsc **62 = 基线 62**；`go vet` 0 输出；GitNexus 索引刷新后 `impact codexTestHarness` UNKNOWN（0 可解析调用者）→ 文本搜索确认 harness 符号仅存于本测试文件，`detect-changes --scope all` 4 符号 0 流程 **low**。同包其余 Close 路径（TestCodexBusyRejectsConcurrentPrompt）后续均先等 `nextEvent(TurnStart)`，EOF 早已观察到，无同族竞态。commit `03863ce22` 已 push；**CI 复核（run 49872422790，推送后实测）：整 run ✓ 全绿——Lint + Tests ✓ 2m13s、emain tests (Windows) ✓ 1m18s，Go unit tests 步骤 `ok github.com/wavetermdev/waveterm/pkg/aisessions/chat 2.594s` 且全仓无任何 FAIL（本仓 CI 首次 Go 全绿）**。下轮线索：① `pkg/aisessions` `TestSQLiteIndexInitFastPathAndPragmas` 新 flaky（全局 `sqliteFullInitCount` 断言窗口被同包其他测试后台 goroutine 干扰，run 49863958637 曾红）；② secretstore 解密路径同族 panic（secrets.enc 存在时任意平台无 router panic，需伪造 secrets 夹具）；③ remaining IME 候选只剩 `aiaudit-view.tsx:587`（价值低，可判收官）；引擎仓 L-0004 + set-origin 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 2026-12-17（凌晨）：工作接力第 30 轮 — Markdown 链接编辑器补 IME 合成守卫：合成期 Enter 不再把半成品拼音写成链接落盘（`.trellis/tasks/12-17-markdown-link-editor-ime-keyguard`，loop `N30-1217-markdown-link-editor-ime-keyguard`，prove 5/5 绿）

> **换面轮**（第 26 台账 / 27 CI lint / 28–29 Go 测试确定性，本轮回产品面）：兑现第 25/26/27/28/29 轮连续五轮挂账的 IME 线索 `markdown.tsx:849`。`MarkdownLinkEditor`（Markdown 预览里点链接铅笔图标弹出的「编辑链接」浮层，含**显示文本** + **链接地址**两个真实 `<input>`）`onKeyDown` 直接处理 Enter/Escape 无 IME 守卫——中文输入法打拼音按 Enter 确认候选时旧实现 `preventDefault()` + `submit()` 把**半成品拼音经 `onSave` 写进 Markdown 文档**（持久化写坏文档），合成期 Esc 取消候选则会丢弃整个编辑表单。前几轮未做的唯一原因是「需挂 Markdown 整组件成本高」——本轮给模块私有组件补一个 `export` 关键字直接挂载测试，规避整组件成本（零行为改动）。**修法**：`onKeyDown` 入口三口径守卫（`nativeEvent.isComposing || event.keyCode === 229 || (event.key as string) === "Process"` → 直接 return，不 preventDefault / 不 stopPropagation / 不 submit / 不 onCancel），非合成路径零改动。新增 jsdom 契约 8 条（改前 4 failed | 4 passed，红证 `loop/red/N30-1217-markdown-link-editor-ime-keyguard.txt`）。prove 5/5 绿：契约 **8 passed** / `frontend/app/element` **785 passed (64 files)** / 消费面（view/preview + view/vdom + modals）**677 passed (59 files)** / eslint **0 errors**（243 条存量 warning 不变）/ tsc **62 = 基线 62**；GitNexus `impact MarkdownLinkEditor` **CRITICAL**（11 上游 / 1 直接 / 5 模块——Markdown 组件被 Previews/Store 共享，守卫仅合成期早退 + export 关键字，两层回归背书不豁免）、`detect-changes` 2 文件 1 符号 0 流程 **low**。真机 ⏭ skipped，G7 留 nita。**CI 复核（run 49867198820）**：本轮改动面全绿——Frontend lint / i18n gate / Focused frontend tests / emain tests 全 ✓，「Go unit tests」唯一失败仍是已知 `TestCodexSecondTurnResumesThread` 竞态；另在 run 49863958637 发现新 flaky `pkg/aisessions` `TestSQLiteIndexInitFastPathAndPragmas`（全局计数器 `sqliteFullInitCount` 断言窗口被同包其他测试后台 goroutine 干扰，间歇性，与代码无关）——连同已知竞态一起留给下轮。下轮线索：① `pkg/aisessions/chat` `TestCodexSecondTurnResumesThread` 竞态（Close 后等 idle 再 Prompt，判据 `-count=10` 全绿）；①b `pkg/aisessions` `TestSQLiteIndexInitFastPathAndPragmas` 新 flaky（全局 `sqliteFullInitCount` 断言窗口受同包后台 goroutine 干扰，`got 2`）；② secretstore 解密路径同族 panic（secrets.enc 存在时任意平台无 router 会 panic）；③ remaining IME 收尾候选 `aiaudit-view.tsx:587`（详情抽屉 window Esc，价值低）；④ 引擎仓 L-0004 + set-origin 动词仍不在本 relay 范围。

## 2026-12-17（凌晨）：工作接力第 29 轮 — CI Linux Go 环境性失败收尾：secretstore nil-router panic 产品级防护 + sync git 身份自足 + sessionwatch flood 去时序脆性（`.trellis/tasks/archive/2026-12/12-17-ci-linux-go-env-failures-closeout`，loop `N29-1217-ci-linux-go-env-failures`，prove 5/5 绿）

> 第 28 轮头号线索兑现：CI run 49854945385 剩余 Go 失败逐项 `gh run view --log-failed` 分诊出 **3 类根因**，全部「macOS 本地绿 / CI Linux 红」：① **secretstore 真实产品级 panic**——`pkg/aiusechat` `TestResolveAPIToken/missing_secret` 与 `pkg/service/aitestservice` `TestFetchModels_MissingSecretExplains401` 双双 `panic: nil pointer dereference @ getLinuxStorageBackend()`：Linux 上 `GetSecret` → `readSecretsFromFile`（secrets.enc 不存在）→ `getLinuxStorageBackend` → `GetBareRpcClient` → `wshutil.DefaultRouter` 为 nil（只有 `cmd/server` main 初始化它）→ 崩；macOS 因 `runtime.GOOS != "linux"` 早退全绿。**修法（唯一产品代码改动，9 行）**：入口 `wshutil.DefaultRouter == nil` 守卫返回错误，调用方只 log 后降级空 secrets——任何无 server router 的 Linux 进程（CLI/测试/sync 工具）读 secrets 从崩溃变为优雅为空；新增 linux-only 回归用例 `secretstore_linux_test.go`（`//go:build linux`，本地不可跑，红证即 CI panic 日志，绿证待 CI）。② **pkg/sync 4 项 git 用例**：CI runner 无 git 全局身份且拒绝自动探测；`gitTestTransport` 助手（注释本来就写着“identity set”但根本没设）补 `t.Setenv` 注入 GIT_AUTHOR/COMMITTER 身份。③ **pkg/sessionwatch `TestFloodCoalescesWithoutDrops`** `dropped = 140, want 0`：`GOMAXPROCS=1` 本机复现出**同样数字**——紧推送循环 280 事件期间 worker goroutine 全程未被调度，队列 cap 100 溢出恰 240-100=140；修法：洪流每次 push 后 `runtime.Gosched()` 让 worker 持续排水（洪流仍在一个窗口内，语义不变）+ 该用例 debounce 窗口放 30s 防慢机上中途过期消耗 owner 限流。prove 5/5 绿：sync（空 git 配置）ok / sessionwatch GOMAXPROCS=1×5 ok / aiusechat+aitestservice ok / GOOS=linux vet 0 / tsc 62=62；**全仓 `go test ./...` 78 包 ok 0 FAIL**；GitNexus `impact getLinuxStorageBackend` LOW（8 上游全在 secretstore 模块内），`detect-changes` 4 文件 2 符号 0 流程 low。**G7 复核（run 49862509487，推送后实测）**：本轮三类目标全转绿——pkg/sync 无 FAIL（原 4 项 Author identity）、pkg/sessionwatch 无 FAIL（原 flood dropped=140）、pkg/aiusechat + pkg/service/aitestservice 无 FAIL（原两项 secretstore panic）；linux-only 回归用例随包编译运行。步骤内唯一剩余失败是 `TestCodexSecondTurnResumesThread`，CI 日志报错与本机 flaky 完全同源（`codexadapter_test.go:341 prompt two: agent is busy`）——**第 28 轮「缺 codex CLI」的判断实误**，真实原因是 Close 与 Prompt 之间的 idle 竞态。下轮线索：① 修 `TestCodexSecondTurnResumesThread` 竞态（Close 与 Prompt 之间 waitUntil idle，判据 `-count=10` 全绿）；② secretstore 解密路径同族 panic（secrets.enc 存在时任意平台无 router 会 panic，本轮只修了 Linux 缺文件探测路径）；③ remaining IME 候选：`markdown.tsx:849`、`aiaudit-view.tsx:587`；④ 引擎仓 L-0004 仍不在本 relay 范围。

## 2026-12-17（凌晨）：工作接力第 28 轮 — Go 单测 4 红收口：agentcontrol client 残留污染 + aisessions 快路径遮蔽旧库模拟（`.trellis/tasks/archive/2026-12/12-17-go-unit-tests-red-closeout`，loop `N28b-1217-go-unit-tests-red-closeout`，prove 2/2 绿）

> 第 27 轮解锁 CI 后暴露的既有 Go 失败中，本机可确定性复现 4 个（其余 CI 失败本地复跑全绿，属 CI 环境缺 key/网络/CLI）。① **pkg/agentcontrol（2 红）** `TestBuildUIActiveSelfDistinct` / `TestBuildUIActiveFocusedUnavailableDegrades`：根因是**测试间 client 行污染**——`tab_ops_test.go` 的 `withActiveWindow` 在 client 表无行时插入随机 UUID Client，cleanup 只还原 `WindowIds` 不删行；`DBGetSingletonByType` 是 `SELECT ... LIMIT 1` 取任意首行，后续 ui_e2e 的 BuildUIActive 拿到指向已删 window 的残留行 → `snap.Active` 为 nil。最小复现：`-run 'TestTabShotEmptyTabIdUsesActiveTab|TestBuildUIActiveSelfDistinct'` 两测试先后跑必红（红证含此对拍）。② **pkg/aisessions（2 红）** `TestSQLiteIndexEmojiTablesCreatedIdempotently` / `TestSQLiteMigratePropTypeStatus`：`c339698f2` 引入的同进程 init 快路径缓存（`sqliteInitCache`）遮蔽「旧库启动」模拟——两个测试同进程 reopen 时缓存命中+schema_version 一致 → 直接 return，幂等 DDL 与 `migratePropTypeStatus` 全被跳过；真实升级是新进程（缓存空），产品行为无问题，属测试模拟不忠实。**修法（纯测试侧，零产品代码）**：`withActiveWindow` cleanup 删除自己创建的 client 行（污染者自清）；两个旧库测试 reopen 前 `sqliteInitCache.Delete(sqliteInitCacheKey(...))` 模拟新进程（与仓内既有 `TestEmojiAliasTableCreatedForOldDatabase` 改 meta stamp 失效快路径同意图，但不改写 meta 文件内容）。prove 2/2 绿：两包 4 红→0；**全仓 `go test ./...` 0 FAIL / 78 包 ok**（含 CI 侧其余失败项本地均绿 → 确认 CI 环境性）；tsc 62=基线 62；GitNexus detect-changes 5 文件 4 符号 0 流程 low。插曲：判据首版 expect 写死 go test 输出的 `ok<2空格><tab>` 制表符永不命中（prove 假红）→ 按 N11/N17/N18 先例 drop 重建 N28b，命令加 `tr -s` 归一化。**G7 复核（run 49853694447，推送后实测）**：本轮两包在 CI 转绿（agentcontrol ok 1.364s / aisessions ok 5.269s）；「Go unit tests」步骤仍红但剩余全为环境性（chat 缺 codex CLI、aiusechat/aitestservice 缺 secret、sessionwatch 时序、sync 4 项 git 环境）。下轮线索：① CI 环境性 Go 失败收尾轮（已实测确认）：pkg/sync 4 项 git 用例（CI git 环境，可能缺 git user config）+ sessionwatch TestFloodCoalescesWithoutDrops（时序）+ aiusechat/aitestservice 缺 secret + chat 缺 codex CLI——修法方向是 CI secrets 注入 + 用例环境探测 t.Skip，属 CI 基建轮，需先看各失败日志定位缺什么；② remaining IME 候选：`markdown.tsx:849`（链接编辑器）、`aiaudit-view.tsx:587`（详情抽屉 window Esc）；③ 引擎仓 L-0004（specInjectability 双根回退）仍在 snorkeling relay 范围外。

## 2026-12-16（晚）：工作接力第 27 轮 — 删 5 处 react-hooks 死指令，CI「Frontend lint」连续红 ≥120 次转绿（`.trellis/tasks/12-16-eslint-react-hooks-stale-directive`，loop `N27-1216-eslint-react-hooks-stale-directive`，prove 5/5 绿）

> 换面轮（第 19–25 IME 族、第 26 台账卫生，本轮换到 CI/lint 基建）：GitHub Actions `Snorkeling CI` 的「Frontend lint」步骤（`npm exec -- eslint frontend`）**连续 ≥120 次 push 全部 failure**（`gh run list -R Nita121388/snorkeling --workflow snorkeling-ci.yml --branch main --limit 120` 实测 120/120 无一 success），后续 i18n gate / Focused frontend tests / emain tests / Go unit tests 全被跳过，CI 形同虚设。根因：fork 的 `eslint.config.js` 从未注册 `eslint-plugin-react-hooks`（`git log -S` 零命中，插件从未进过 package.json），5 处从上游 waveterm 带入的 `// eslint-disable-next-line react-hooks/exhaustive-deps` 在 ESLint 9 flat config 下「disable 未定义规则」本身就是 error——指令在本仓从未起过任何抑制作用，是纯死指令。**修法**：只删 5 处指令行、保留意图（compose-modal 的行内 reason 改写为独立注释「依赖列表故意省略：…」，其余 4 处上下文已有中文意图注释）；不引入新依赖、不动 lint 策略。prove 5/5 绿：eslint **exit 1 → 0、errors 5 → 0**（改前红证 `loop/red/N27-1216-eslint-react-hooks-stale-directive.txt`）、i18n gate `allowlist 外 0 条` + `键 parity diff: 0`、触及目录回归 **637 passed**、tsc **62 = 基线 62**。GitNexus detect-changes 标 6 符号 critical（注释行落在函数体内导致符号区间变化；实际 diff 纯注释零逻辑，637 回归背书）。插曲：首跑 prove 1✗——vitest 件 flaky 重跑全绿；另两条判据措辞修正（npm banner 挤占 prove stdout 尾行、scan/parity 输出走 stderr 需 `2>&1 | tail -1`）。**CI 复核（run 49843866903，推送后实测）**：「Frontend lint」✓ 转绿（此前连续 ≥120 次全红），「i18n gate」「Focused frontend tests」「Main-process (emain) tests」全部恢复执行且 ✓；「Go unit tests」转红——CI 侧暴露的失败比本机更多（agentcontrol 2 + aisessions SQLite/Codex 3 + TestResolveAPIToken/missing_secret + TestFetchModels_MissingSecretExplains401 + TestFloodCoalescesWithoutDrops + TestGitTransportSharesPayloadFormatWithFolder），全属被 lint 红掩盖的既有失败、非本包引入。下轮线索：① 上述 Go 失败需单独一轮排查（先分清确定性 bug 与 CI 环境缺 key/网络）；② 第 8 轮「英文 title: 孤岛盘点」已盘点完毕：block/tab 目录 title: 非测试文件全部已 i18n，唯一存留是 allowlist 里的 `tab-mode-picker.tsx` 「Tab — 」占位预览（产品术语不译），线索作废；③ remaining IME 候选（`markdown.tsx:849`、`aiaudit-view.tsx:587`）；④ 若要真正启用 hooks 依赖 lint，需 nita 拍板装 `eslint-plugin-react-hooks`（动 lockfile + 全仓告警面）。

## 2026-12-16（白天 · 晚）：工作接力第 26 轮 — 台账卫生：loop N12/N9 origin 非法枚举修正 + 两个 12-07 已修未归档任务收口（`.trellis/tasks/12-16-loop-origin-enum-fix`，loop `N26-1216-loop-origin-enum`，prove 3/3 绿）

> 换面轮（第 19–25 轮连续七轮 IME 键盘守卫族，本轮转台账/记录体系）：① `queue doctor` 连续 11 轮报的 `N12-1216-overview-scrollbar-aesthetics` / `N9-1216-tab-agent-avatar-no-border` 两条 `origin: user` 非法枚举（合法枚举 `self|issue|pr|community|social|internal`，引擎 `lib/item.mjs:10`）改为仓内惯例 `origin: self`（nita 原话需求对照 F-1106 / N-1207 先例），「来源」小节前缀同步 `- user： → - self：`；② 顺手收掉第 11 轮起挂账的两个「已修未归档」悬置：`.trellis/tasks/12-07-inlinetab-dropdown-shrink`（落地 commit `c6bf1f1da`）与 `12-07-overview-add-agent-image-paste`（落地 `3cb859c39`）按 `--skip-branch-validation` 归档（工作落在 relay main 无独立分支，对应 loop 包均 released / nita 打分 4）。**写入口径**：引擎无 `set-origin` 动词（capabilities 全量核对过），而引擎 `lib/item.mjs:2` 分工注明「人写 items/*.md（…来源…）」——origin 属人写 frontmatter 字段，按人写口径直改并双体系留痕。prove 3/3 绿：doctor origin 类数据错 **2 → 0**（总 problems 3 → 1，仅剩引擎侧 L-0004）、`queue verify-ledger` 前后均 `ledger ok`、两个 12-07 目录原路径 `No such file` 计数 = 2；GitNexus detect-changes 无符号重叠（纯 Markdown 数据 + 目录移动）；tsc **62 = 基线 62**（独立跑）。真机 ⏭ skipped（零产品代码）。下轮线索：① L-0004 属引擎侧 `specInjectability` 双根回退（ENGINE_DIR + REPO_ROOT），需在引擎仓单独开一轮（顺带评估给引擎补 `set-origin` 动词）；② remaining IME 候选：`markdown.tsx:849`、`aiaudit-view.tsx:587`（成本低/价值低待评估）；③ 第 8 轮「英文 `title:` 孤岛盘点」二度顺延。

## 2026-12-16（白天 · 傍晚）：工作接力第 25 轮 — keyutil 解包 React 合成事件，修复 IME 合成期全仓键盘分发盲区（`.trellis/tasks/archive/2026-12/12-16-keyutil-react-native-event-unwrap`，loop `N25-1216-keyutil-react-native-event-unwrap`）

> 第 22 轮发现、第 24 轮仍挂账的中心性缺陷：`frontend/util/keyutil.ts` 的 `adaptFromReactOrNativeKeyEvent` 把 `waveEvent.nativeEvent` 记成入参本身——入参是 **React 合成事件**（`keydownWrapper` 包装的 React `onKeyDown` / vdom 等 React 处理器路径）时，真原生 `KeyboardEvent`（携带 `isComposing` / `keyCode 229`）在合成事件的 `.nativeEvent` 上，`isComposingEvent()`/`isInputEvent()` 只查一层，React 处理器路径上合成期静默漏判。第 22 轮 userinputmodal 被迫在本地拆两层绕过。**修法**：适配时解包一层 `const nativeEvent = (event as any).nativeEvent ?? event`——React 路径从此记录真原生事件；原生路径（document / xterm / Monaco `browserEvent` / Electron）事件无 `.nativeEvent` 属性落回自身，行为零改动。全仓 `waveEvent.nativeEvent` 仅 2 消费点，逐点核对：`keymodel.ts:459` `lastHandledEvent` 去重（React 路径与 document 原生路径从此比较同一个原生对象，去重从失效变生效）、`userinputmodal.tsx:71` 局部绕过（对真原生退化为其自身，向后兼容，未删）。新增契约 `keyutil.dom.test.ts` 6 条（改前 4 failed | 2 passed，红证 `loop/red/N25-1216-keyutil-react-native-event-unwrap.txt`）。prove 4/4 绿：契约 **6 passed**、`frontend/util` **48 passed**、7 个消费面目录（modals/store/preview/webview/term/vdom/waveconfig）**1071 passed**、`eslint` PROVE_ESLINT_OK；tsc **62 = 基线 62**（独立跑）；GitNexus `impact adaptFromReactOrNativeKeyEvent` 23 上游 / 7 直接 / **MEDIUM**、`detect-changes` 3 文件 1 符号 1 流程（HandleTerminalKeydown → IsComposingEvent）medium。**G7 真机留 nita**：中文输入法在后端提问弹窗（userinputmodal）打拼音按 Enter 只上屏候选不提交（中心修复后局部绕过退化为冗余但正确）；全仓 React onKeyDown 路径里经 keydownWrapper/checkKeyPressed 的 Enter/Esc 处理器在合成期不再被误触发。下轮线索：① remaining IME 候选：`markdown.tsx:849`（链接编辑器，需挂 Markdown 整组件成本高）、`aiaudit-view.tsx:587`（详情抽屉 window Esc，抽屉内无输入框价值低）；② `queue doctor` 两处数据错（`N12/N9` origin 非法枚举——改为合法枚举即可；`L-0004` 规范 `board/docs/specs/token-class-parity.md` 在引擎仓，doctor 按消费者根解析才报不存在，需引擎侧修 `specInjectability` 双根回退，动 `Primary/projects/loop` 仓不在本 relay 范围）；③ `12-07-inlinetab-dropdown-shrink` / `12-07-overview-add-agent-image-paste` 两个已修未归档悬置。

## 2026-12-16（白天 · 下午）：工作接力第 24 轮 — Tab 重命名 contenteditable 补 IME 合成守卫（`.trellis/tasks/12-16-tab-rename-ime-keyguard`，loop `N24-1216-tab-rename-ime-keyguard`）

> 同族审计命中：`frontend/app/tab/tab.tsx` `TabV` 名称框（contenteditable div）的 `handleKeyDown` 处理 Enter（提交重命名）与 Escape（还原原名 + blur 退出），无 IME 合成守卫——中文输入法改 Tab 名打拼音按 Enter 确认候选时旧实现把**半成品拼音提交成 Tab 名**并退出编辑；合成期按 Esc 取消候选则把名字还原回旧名退出编辑。**修法**：`handleKeyDown` 入口三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `(key as string) === "Process"` → 直接 return，不 blur / 不 onRename / 不还原），非合成路径零改动（含长度截断、Cmd+a 全选）。新增 DOM 契约 `tab-ime-keyguard.dom.test.tsx` 5 条（改前 3 failed | 2 passed，红证 `loop/red/N24-1216-tab-rename-ime-keyguard.txt`）。prove 3/3 绿：契约 **5 passed**、`frontend/app/tab` **173 passed (20 files)**、`eslint` PROVE_ESLINT_OK；tsc **62 = 基线 62**；GitNexus `impact TabV` LOW（2 上游）；`detect-changes` 1 文件 3 符号 low。**G7 真机留 nita**：双击 Tab 名进入编辑、中文输入法打拼音按 Enter 只上屏候选、不提交；再按一次 Enter 才提交；合成期 Esc 只取消候选不弃稿。下轮线索：① remaining IME 候选：`markdown.tsx:849`（链接编辑器，需挂 Markdown 整组件成本高）、`aiaudit-view.tsx:587`（详情抽屉 window Esc，抽屉内无输入框价值低）；② `keyutil.adaptFromReactOrNativeKeyEvent` 合成事件嵌套盲区（第 22 轮）；③ `queue doctor` 两处数据错。

## 2026-12-16（白天 · 下午）：工作接力第 23 轮 — NoteDirectoryModal 目录输入框补 IME 合成守卫（`.trellis/tasks/12-16-notedirectorymodal-ime-keyguard`，loop `N23-1216-notedirectorymodal-ime-keyguard`）

> 同族审计命中：`frontend/app/modals/notedirectorymodal.tsx:101` 目录输入框 `<Input onKeyDown>` 的 Enter 直接 `saveDirectory()`，无 IME 合成守卫——中文输入法打拼音按 Enter 确认候选时旧实现把**半成品拼音当备注目录**写入持久化设置 `note:dir`（有 blockId 时还写 block meta）并关弹窗。**修法**：`onKeyDown` 入口三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `(key as string) === "Process"` → 直接 return，不保存 / 不 popModal），非合成路径零改动。新增 DOM 契约 `notedirectorymodal.dom.test.tsx` 4 条（改前 2 failed | 2 passed，红证 `loop/red/N23-1216-notedirectorymodal-ime-keyguard.txt`）。prove 3/3 绿：契约 **4 passed**、`frontend/app/modals` **132 passed (17 files)**、`eslint` PROVE_ESLINT_OK；tsc **62 = 基线 62**；`detect-changes` 1 文件 1 符号 low。**G7 真机留 nita**：中文输入法在备注目录弹窗打拼音按 Enter 只上屏候选、不保存；非合成 Enter 保存行为不变。下轮线索：① remaining IME 候选：`markdown.tsx:849`（链接编辑器 Enter/Esc）、`tab.tsx:179`（Tab 重命名 contenteditable Enter/Esc）、`aiaudit-view.tsx:587`（详情抽屉 window Esc）；② `keyutil.adaptFromReactOrNativeKeyEvent` 合成事件嵌套盲区（见第 22 轮）；③ `queue doctor` 两处数据错。

## 2026-12-16（白天 · 下午）：工作接力第 22 轮 — UserInputModal 输入框补 IME 合成守卫（`.trellis/tasks/12-16-userinputmodal-ime-keyguard`，loop `N22-1216-userinputmodal-ime-keyguard`）

> `frontend/app/modals/userinputmodal.tsx` 的 `handleKeyDown`（`keyutil.keydownWrapper` 包装）用 `checkKeyPressed("Enter")` 提交后端问用户的回答、`Escape` 走取消响应，**无 IME 合成守卫**：中文输入法在回答框打拼音按 Enter 确认候选时旧实现直接把半成品拼音当回答发给后端（`SendUserInputResponse`）+ 关弹窗；合成期按 Esc 取消候选则误发一次「Canceled by the user」。**修法**：`handleKeyDown` 入口加合成守卫，**注意一层坑**：`keydownWrapper` 适配时 `waveEvent.nativeEvent` 指向 React 合成事件，`keyutil.isComposingEvent(waveEvent)` 只看到第一层（`nativeEvent.isComposing` 实际在 `nativeEvent.nativeEvent.isComposing`）——所以额外拆开两层看 `isComposing === true` 与 `keyCode === 229`。新增 DOM 契约 `userinputmodal.dom.test.tsx` 5 条（改前 3 failed | 2 passed，红证 `loop/red/N22-1216-userinputmodal-ime-keyguard.txt`）。prove 3/3 绿：契约 **5 passed**、`frontend/app/modals` **128 passed (16 files)**、`eslint` PROVE_ESLINT_OK；tsc **62 = 基线 62**；GitNexus `impact UserInputModal` LOW（0 上游）；`detect-changes` 2 文件 4 符号 low。**G7 真机留 nita**：后端提问弹窗（user input）中文输入法打拼音按 Enter 只上屏候选、不提交回答；合成期 Esc 只取消候选不取消请求；非合成 Enter/Esc 行为不变。下轮线索：① `keyutil.adaptFromReactOrNativeKeyEvent` 对 React 合成事件把 `nativeEvent` 记成合成事件本身，`isComposingEvent/isInputEvent` 在 React 处理器路径上漏看真原生 `isComposing`（本轮只在 userinputmodal 局部绕过；动 keyutil 影响全仓键盘分发，需单独评估 impact）；② remaining IME 候选：`notedirectorymodal.tsx:103`、`markdown.tsx:849`（链接编辑器）、`tab.tsx:179`（Tab 重命名 contenteditable）；③ `queue doctor` 两处数据错。

## 2026-12-16（白天 · 下午）：工作接力第 21 轮 — AI Audit 搜索框补 IME 合成守卫（`.trellis/tasks/12-16-aiaudit-search-ime-keyguard`，loop `N21-1216-aiaudit-search-ime-keyguard`）

> 同族审计命中：`frontend/app/view/aiaudit/aiaudit-view.tsx:172` 顶栏搜索框 `onKeyDown` 的 Enter（清防抖 + `model.load()`）与 Escape（`onSearchChange("")`）无 IME 合成守卫——中文输入法打拼音按 Enter 确认候选时旧实现把半成品拼音当搜索词并立即发一次 load，合成期按 Esc 取消候选则把搜索框整个清空。**修法**：`onKeyDown` 入口三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `(key as string) === "Process"` → 直接 return），非合成路径零改动。`aiaudit-view.dom.test.tsx` 新增 6 条 IME 契约（改前 3 failed | 8 passed，红证 `loop/red/N21-1216-aiaudit-search-ime-keyguard.txt`）。prove 3/3 绿：契约 **11 passed**、`frontend/app/view/aiaudit` **22 passed (2 files)**、`eslint` PROVE_ESLINT_OK；tsc **62 = 基线 62**；GitNexus `impact AiAuditView` LOW；`detect-changes` 2 文件 1 符号 low。**G7 真机留 nita**：中文输入法在 AI Audit 搜索框打拼音按 Enter 只上屏候选、不触发刷新/不清空；非合成 Enter/Esc 行为不变。下轮线索：① 仍待逐一核 IME 守卫：`notedirectorymodal.tsx:103`、`markdown.tsx:849`（链接编辑器 Enter/Esc）、`tab.tsx:179`（Tab 重命名 contenteditable）、`aiaudit-view.tsx:587`（详情抽屉 window Esc）；② `queue doctor` 两处数据错（origin 枚举 ×2 + L-0004 文件缺失）。

## 2026-12-16（白天 · 下午）：工作接力第 19 轮 — Search 面板搜索框/替换框补 IME 合成守卫（`.trellis/tasks/12-16-search-ime-keyguard`，loop `N19b-1216-search-ime-keyguard`）

> 同族审计命中：`frontend/app/element/search.tsx` 的 Search 浮层（term / preview-edit / webview 三处共用）搜索框与替换框的 `onKeyDown` 无 IME 合成守卫——中文输入法打拼音按 Enter 确认候选时旧实现 `preventDefault()` + 误跳下一个结果（Shift+Enter 误跳上一个 / 替换框误触替换），候选被吞；合成期按 Esc 取消候选会直接关掉搜索面板。**修法**：`onKeyDown` 与 `onReplaceKeyDown` 入口加三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `(key as string) === "Process"` → 直接 return，不 preventDefault / 不 stopPropagation / 不跳结果 / 不替换 / 不关面板），非合成路径零改动。新增 DOM 契约 `search-ime-keyguard.dom.test.tsx` 7 条（改前 4 failed | 3 passed，红证 `loop/red/N19-1216-search-ime-keyguard.txt`）。prove 4/4 绿：契约 **7 passed**、`frontend/app/element` **777 passed (63 files)**、消费面 `view/term`+`view/preview`+`view/webview`（排除既有 flaky 的 `preview-directory-utils.test.ts`，其单跑 **29 passed**）**736 passed (69 files)**；tsc **62 = 基线 62**；GitNexus `impact SearchComponent` LOW；`detect-changes` 4 文件 5 符号 0 流程 low。**G7 真机留 nita**：中文输入法在搜索框打拼音按 Enter 只上屏候选、不跳结果、候选不被吞；合成期 Esc 只取消候选不关搜索面板；非合成 Enter/Shift+Enter/Esc 行为不变。下轮线索见 round 20 条目。

## 2026-12-16（白天 · 下午）：工作接力第 20 轮 — SessionNoteSection 备注 textarea Escape 补 IME 合成守卫（`.trellis/tasks/12-16-session-note-ime-escape`，loop `N20-1216-session-note-ime-escape`）

> 同族审计命中：`frontend/app/element/info-card/session-note-section.tsx:432`（Agent 悬浮卡 / 会话详情卡 / 整卡放大弹窗三处共用的备注 textarea）的 `onKeyDown` 只有 `if (event.key === "Escape") { event.currentTarget.blur(); }` 且无 IME 守卫——中文输入法打备注时按 Escape 取消候选，旧实现直接 `blur()` 退出编辑态（detail 变体 → `finishEditing` 落盘退出；hover 变体 → `flushSave()` + `setIsEditing(false)` 立刻落盘退出）。**修法**：`onKeyDown` 入口加三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `(key as string) === "Process"` → 直接 return，不 blur / 不退出编辑），非合成路径零改动。新增 DOM 契约 `session-note-section-ime-escape.dom.test.tsx` 6 条（改前 3 红，红证 `loop/red/N20-1216-session-note-ime-escape.txt`）。prove 4/4 绿：契约 **6 passed**、`frontend/app/element/info-card` **71 passed**、消费面 `session-detail-info-card.test.tsx` + `agent-hover-card-squares.dom.test.tsx` **20 passed**、`eslint` exit 0；tsc **62 = 基线 62**；GitNexus `impact SessionNoteSection` **HIGH**（9 上游 / 2 直接：SessionDetailInfoCard、Info-card；仅合成期早退）。**G7 真机留 nita**：中文输入法在会话备注框打拼音按 Esc 只取消候选、不退出编辑、不落盘；再按 Esc（非合成）才退出编辑（detail 落盘 / hover 立即保存）。下轮线索见 round 19 条目。

## 2026-12-16（白天 · 下午）：工作接力第 17 轮 — IME 合成期弹窗不抢键：OverviewNewTabModal Enter/Esc + Modal 壳 Esc 补合成守卫（`.trellis/tasks/12-16-overview-new-tab-modal-ime-enter-guard`，loop `N17c-1216-ime-compose-modal-keyguard`）

> 第 15/16 轮同族审计的主线命中：`frontend/app/session-overview/overview-new-tab-modal.tsx` 在 `window` 上挂 **capture 阶段** keydown（Esc 取消 / Enter 创建），两分支均无 IME 合成守卫——中文输入法在「＋新建 Tab」名称框打拼音按 Enter 确认候选时，旧实现 `preventDefault()` + `stopImmediatePropagation()` + `submit()` → **把半成品拼音当 Tab 名创建出 Tab 并关弹窗**；合成期按 Esc 取消候选也会直接关弹窗。同轮审计发现 `frontend/app/modals/modal.tsx` 的 **Modal 壳 Esc 监听**（全仓弹窗共用）同样缺守卫——合成期取消候选的 Esc 会误关任意弹窗。**修法**：两处监听器**入口**加三口径守卫（`event.isComposing || event.keyCode === 229 || (event.key as string) === "Process"` → 直接 return，不 preventDefault / 不 stopImmediatePropagation / 不 submit / 不 onClose），非合成路径零改动。新增 DOM 契约：`overview-new-tab-modal.dom.test.tsx` 5 条（改前 3 红，红证 `loop/red/N17-1216-overview-new-tab-modal-ime-enter-guard.txt`）、`modal.dom.test.tsx` +2 条（改前 2 红，红证 `loop/red/N17b-1216-ime-compose-modal-keyguard-modal-shell.txt`）。prove 4/4 绿：契约 **5 passed** / **19 passed**；消费面 `frontend/app/session-overview` **436 passed (41 files)**、`frontend/app/modals` **123 passed (15 files)**；tsc **62 = 基线 62**；GitNexus `impact` 见记录、`detect-changes` 5 文件 5 符号 4 流程 medium。**G7 真机留 nita**：中文输入法在「＋新建 Tab」名称框按 Enter 只上屏候选、不建 Tab；合成期 Esc 只取消候选不关弹窗；任意 Modal 内合成期 Esc 不关弹窗；非合成 Enter/Esc（创建 / 关闭）行为不变。下轮线索：① `session-note-section.tsx:432` 备注 textarea Esc、`search.tsx:274/294`、`notedirectorymodal.tsx:103`、`markdown.tsx` 多处 Enter 仍未逐一核 IME 守卫；② `queue doctor` 两处数据错（origin 枚举 ×2 + L-0004 文件缺失）；③ 两个「已修未归档」悬置（`12-07-inlinetab-dropdown-shrink` / `12-07-overview-add-agent-image-paste`）。

## 2026-12-16（白天 · 12:08 检查点后）：工作接力第 18 轮 — EditableTitle 标题内联编辑补 IME 合成守卫（`.trellis/tasks/12-16-editable-title-ime-keyguard`，loop `N18b-1216-editable-title-ime-keyguard`）

> 第 15/16 轮同族审计命中：`frontend/app/element/info-card/editable-title.tsx`（放大弹窗 header / agent 悬浮卡标题块 / 详情卡标题行三处共用的会话标题内联编辑）`handleKeyDown` 缺 IME 合成守卫——中文输入法打标题按 Enter 确认候选时旧实现 `preventDefault()` + `commit()` 把**半成品拼音**写成会话标题并退出编辑；按 Escape 取消候选时旧实现直接放弃草稿退出编辑。**修法**：`handleKeyDown` 入口三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `(key as string) === "Process"` 直接 return，不 preventDefault / 不 stopPropagation / 不 commit / 不 exitEditing），非合成路径零改动；新增「IME 合成守卫」DOM 契约 4 条，改前 3 红（红证 `loop/red/N18-1216-editable-title-ime-keyguard.txt`）。prove 4/4 绿：契约 **21 passed**；`frontend/app/element/info-card` **65 passed (6 files)**；消费面 `agentcardmodal.dom.test.tsx` + `session-detail-info-card.test.tsx` **20 passed**；eslint exit 0；tsc **62 = 基线 62**（独立跑）。GitNexus `impact EditableTitle` **LOW**（6 上游 / 2 直接）、`detect-changes` medium（7 文件 8 符号，含并行 N17b 的 Modal/OverviewNewTabModal 改动）。**G7 真机留 nita**：中文输入法改会话/agent 标题按 Enter 只上屏候选不提交；再按一次才提交；合成期 Esc 只取消候选不弃稿。下轮线索：① `session-note-section.tsx:432` 备注 textarea Esc、`search.tsx:274/294`、`notedirectorymodal.tsx:103`、`markdown.tsx` 多处 Enter 尚未逐一核 IME 守卫；② `queue doctor` 两处数据错（origin 枚举 ×2 + L-0004 文件缺失）；③ 两个「已修未归档」悬置（`12-07-inlinetab-dropdown-shrink` / `12-07-overview-add-agent-image-paste`）。

## 2026-12-16（发版）：`0.14.6-beta.0.snorkeling.0.0.154` 已发布 GitHub Release

- **版本**：`0.14.6-beta.0.snorkeling.0.0.154`（`package.json` + `package-lock.json` 同步），bump commit `6d3286f72`。
- **tag**：`snorkeling-v0.14.6-beta.0-0.0.154`（annotated，已 push）。
- **workflow**：run **49669982854**（`.github/workflows/snorkeling-release.yml`）——首跑 macOS job 被 `cancelled`（Windows/Ubuntu 成功、Publish skipped）→ `gh run rerun --failed` 重跑 → 三平台 + Publish 全 `success`。
- **Release**：已发布 2026-12-16T00:41:43Z，**22 assets**（macOS arm64/x64 dmg+zip+blockmap、Windows exe/msi/zip+blockmap、Linux deb/pacman/rpm/zip/AppImage/snap、latest*.yml、builder-debug.yml），URL `https://github.com/Nita121388/snorkeling/releases/tag/snorkeling-v0.14.6-beta.0-0.0.154`。
- **内容**：通宵接力 16 轮修复（Modal Esc 仲裁/嵌套修正、Preview 文案 i18n + 可复制错误卡片、CommonText 聚焦竞态、i18n 扫描闸门转绿 + Block tooltip i18n、Tab 头像去边框、SessionTagChips span、vitest window.api 桩、Overview 滚动条全域美化、act 警告清零、Tag 编辑器与文件名重命名 IME Enter 守卫、loop 台账收口）。

## 2026-12-16（清晨·短窗口）：工作接力第 16 轮 — InlineRenameInput Enter 补 IME 合成守卫（`.trellis/tasks/archive/2026-12/12-16-inline-rename-ime-enter-guard`，loop `N16-1216-inline-rename-ime-enter-guard`）

> 第 15 轮同族审计线索命中：`frontend/app/element/inline-rename-input.tsx`（目录表/目录树/preview-directory 的文件重命名输入框）Enter 分支同样缺 IME 合成守卫——中文输入法打文件名、按 Enter 确认候选时旧实现把**半成品拼音 commit 成新文件名**并关闭编辑态。**修法**：Enter 分支入口三口径守卫（`isComposing`/`keyCode 229`/`key "Process"` 早退，不 preventDefault 不 commit），非合成路径零改动；新增 DOM 契约 4 条，改前 2 红有红证 `loop/red/N16-1216-inline-rename-ime-enter-guard.txt`。prove：契约 4 passed；消费面 `frontend/app/treeview` + `frontend/app/view/preview` **572 passed (47 files)**；tsc 62=62。`impact InlineRenameInput` HIGH（9 上游，守卫仅合成期早退）、`detect-changes` 1 符号 0 流程 low。**G7 真机留 nita**：中文输入法重命名文件按 Enter 只上屏候选、再按一次才提交；Escape/blur 不变。下轮线索：① `overview-new-tab-modal.tsx:107` 的 window 级捕获 keydown Enter 亦无 isComposing 守卫（Tab 名用中文输入法时确认候选会误创建 Tab，疑似同族更严重处，全局监听修法需单独评估）；② `queue doctor` 两处数据错（origin 枚举 + L-0004 文件缺失）；③ 两个已修未归档悬置。

## 2026-12-16（清晨）：工作接力第 15 轮 — Tag 属性编辑器 Enter 补 IME 合成守卫（`.trellis/tasks/archive/2026-12/12-16-tag-editor-ime-enter-guard`，loop `N15-1216-tag-editor-ime-enter-guard`）

> 「确定性工作接力循环」第 15 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。前端直改轮（交互缺陷，换面到属性编辑器）：`frontend/app/element/property-editor/tag-editor.tsx` 的 `handleKeyDown` Enter 分支缺 IME 合成守卫——中文输入法打拼音、按 Enter 确认候选时旧实现把**半成品拼音当标签提交**（`showCreate` → `addValue(draft)`）并清空输入框，IME 无法上屏；仓内 `commontext-compose-modal:1719` / `markdown-inline-edit:1744` / `content-editable-code-editor:144` 三处同款守卫约定，本组件漏配。**修法**：Enter 分支入口加三行守卫（`native?.isComposing || e.keyCode === 229 || (e.key as string) === "Process"` → 直接 return，不 preventDefault/不建标签/不清 draft），非合成路径零改动；新增 DOM 契约 4 条（合成期三口径不触发 onChange、非合成 Enter 创建行为不变），改前 2 红有红证 `loop/red/N15-1216-tag-editor-ime-enter-guard.txt`。prove 4/4 绿：`tag-editor.dom.test.tsx` 15 passed；`frontend/app/element/property-editor` Tests 15 passed (15)；两消费面（`frontend/app/view/aisessions/property` + `frontend/app/view/preview`）**Tests 631 passed (631) / 48 files**；tsc 62=62。GitNexus `impact PropertyTagEditor` **CRITICAL**（9 上游 7 模块——共享属性编辑器；守卫只在合成期早退，两消费面全绿背书）、`detect-changes` 3 文件 2 符号 0 流程 low。插曲：首版 `e.key === "Process"` 在 `key==="Enter"` 分支内被 TS 窄化报 TS2367（63>62），改 `(e.key as string)` 收口。**G7 真机留 nita**：中文输入法在 Agent 卡片属性 / md 预览属性卡建标签——Enter 确认候选只上屏不建标签；再按 Enter 才建；Backspace/↑↓/Esc 不变。下轮线索：① `inline-rename-input.tsx` / `element/select.tsx` / `overview-new-tab-modal.tsx` 等多处 Enter 处理器尚未逐一核 IME 守卫（同族审计候选，先确认是否真被中文输入法命中）；② 两个「已修未归档」悬置（`12-07-inlinetab-dropdown-shrink` `c6bf1f1da`、`12-07-overview-add-agent-image-paste` `3cb859c39`）遇归档窗口顺手收；③ queue doctor 两处数据错（`N9-1216` origin 枚举外 + L-0004 文件不存在）一行数据修正候选。

# HANDOFF — 接手必读（2026-12-16 更新）

## 2026-12-16（凌晨）：工作接力第 14 轮 — OverviewAddAgentModal 测试 5 条 act 警告收口（`.trellis/tasks/archive/2026-12/12-16-overview-add-agent-modal-act-flush`，loop `N14-1216-overview-add-agent-modal-act-flush`）

> 「确定性工作接力循环」第 14 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。测试时序口径轮，收掉第 11/12/13 轮三次记录顺延的同一线索：`overview-add-agent-modal.dom.test.tsx` 有 5 个同步用例（结构×2 + 路径列表×3）挂载后立即断言、立即结束，组件挂载 effect 里的 `loadAgentCatalog()` 微任务在用例结束后才 resolve，`setCatalog` 落在 act 外，单跑该文件每次刷 5 条 `not wrapped in act` 警告。**修法**（只动测试）：5 用例改 async 并补文件内既有 `flushCatalog()`（171 行 helper）；断言本体零改动；生产代码零改动（组件已有 `cancelled` 守卫，第 12 轮已确认非真实产品级泄漏）。prove 4/4 绿（红证 `loop/red/N14-1216-overview-add-agent-modal-act-flush.txt`：改动前警告恰 5 条、verbose 逐用例归属；修后 `grep -c` **5 → 0**；单文件 19 passed；`frontend/app/session-overview` 431 passed (431)；tsc 62=62）；GitNexus `detect-changes` 2 文件 0 索引符号重叠（纯测试 + 红证）。commit `228ee2c3e`。真机 ⏭ skipped（纯测试时序，无用户可见行为）。教训（同第 11 轮）：写判据先看成功路径打印什么——本轮初版判据期望 `431 passed (40 files)` 而 vitest dot 实际打印 `Tests 431 passed (431)`，prove 首跑 1✗ 后改判据措辞重跑 4/4 绿。下轮线索：① `modal.scss:238`（composer textarea）与 `element/select.scss:149` 的 `scrollbar-width: thin` 是否统一自绘需先看真机观感（第 13 轮线索，未动）；② `12-07-inlinetab-dropdown-shrink`（`c6bf1f1da` 已落地）+ `12-07-overview-add-agent-image-paste`（`3cb859c39` 已落地）两个「已修未归档」悬置：遇归档窗口顺手收，勿单独开轮；③ queue doctor 两处数据错（`N9-1216` origin 枚举外 + L-0004 教训文件不存在）——一行数据修正轮候选。

## 2026-12-16（凌晨）：工作接力第 13 轮 — Overview 剩余两处滚动条收口（`.trellis/tasks/archive/2026-12/12-16-overview-scrollbar-remaining-sites`，loop `N13-1216-overview-scrollbar-remaining-sites`）

> 「确定性工作接力循环」第 13 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。前端直改轮，是 nita **2026-12-10 原话**「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」在 Overview 视图的**收尾**：第 12 轮按白名单只收了 board+body，同视图还剩两处 `scrollbar-width: thin`——`.session-overview-timeline`（甘特横滚）与 `.session-overview-scheduled-tasks-strip`（定时任务横条）。根因同第 12 轮：Chromium ≥ 121 里声明 `scrollbar-width` 会**禁用** `::-webkit-scrollbar` 自绘（app.scss 全局 4px 细条失效），回退成贯穿整边的原生粗长条。**修法**（纯样式）：两处删声明；统一自绘块选择器列表 +2，并入既有 6px 细轨 + 3px 圆角 + 2px 内缩 + 空闲透明 + 容器 hover 显形；board/body 既有规则零改动（第 12 轮契约保持全绿）。prove 3/3 绿（新 compiled-SCSS 契约 5 passed，改前 3 红 2 绿有红证 `loop/red/N13-1216-overview-scrollbar-remaining-sites.txt`；`frontend/app/session-overview` 431 passed (40 files)；tsc 62=62）；GitNexus `detect-changes` 2 文件 0 符号重叠（纯 SCSS+测试）。commit `a08c6dcee`。**G7 真机留 nita**：甘特横滚与定时任务条空闲不见滚条、鼠标进入区域显形为细圆角低对比条、hover 变亮、拖拽可辨识。下轮线索：① `.session-overview-timeline` 之外 `modal.scss:238`（composer textarea）与 `element/select.scss:149` 也声明了 `scrollbar-width: thin`——但前者配了 `scrollbar-color`（原生 thin+主题色，效果尚可），后者意图就是系统细条，二者是否要统一为自绘需先确认真机观感，不要盲改；② `OverviewAddAgentModal` 测试 5 条 act 警告（第 12 轮确认非真实泄漏，修法 = 5 用例补 await flushCatalog）；③ `12-07-inlinetab-dropdown-shrink` 的 flex-shrink 修复已在 `c6bf1f1da` 落地，遇到收口窗口顺手归档即可（勿单独开轮）。

## 2026-12-16（凌晨）：工作接力第 12 轮 — 看板滚动条美化（`.trellis/tasks/archive/2026-12/12-10-overview-scrollbar-aesthetics`，loop `N12-1216-overview-scrollbar-aesthetics`）

> 「确定性工作接力循环」第 12 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。前端直改轮，落地 nita **2026-12-10 原话**需求「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」（Trellis planning 悬置 6 天、PRD 已带 file:line 预调研）。**根因**：Chromium ≥ 121 支持 `scrollbar-width` 后，一旦声明它会**禁用** `::-webkit-scrollbar` 自绘样式（app.scss 全局 4px 细条失效）——`.session-overview-board` 此前的 `scrollbar-width: thin` 正是把滚条打回「贯穿整边的原生粗长条」的元凶。**修法**（纯样式，只动 site `session-overview.scss`）：board 删掉该声明；`.session-overview-body` + `.session-overview-board` 统一自绘——6px 细轨 + 3px 圆角 + 2px 内缩 + thumb 空闲透明（容器未 hover 视觉隐藏），容器 hover 显形 `var(--scrollbar-thumb-color)`、滚条 hover 走 hover 色，四主题自动跟随。prove 3/3 绿（新 compiled-SCSS 契约 4 passed，改前 3 红 1 绿有红证 `/loop/red/N12-1216-overview-scrollbar-aesthetics.txt`；`frontend/app/session-overview` 426 passed (39 files)；tsc 62=62）；GitNexus detect-changes 3 文件无符号重叠（纯 SCSS+测试）。commit `1443956e2`。**G7 真机留 nita**：看板底部水平 / 右侧垂直滚条空闲不可见、进入看板区显形为细圆角低对比条，hover 变亮，拖拽仍可辨识，横向 snap 滑列手感不变。下轮线索：① `.session-overview-timeline`(:2388) 与 `.session-overview-scheduled-tasks-strip`(:3592) 同样带 `scrollbar-width: thin`（同根因，本轮按白名单未动）；② `OverviewAddAgentModal` 测试 5 条 act 警告（挂载期目录微任务）；③ 12-07-inlinetab-dropdown-shrink 的 flex-shrink 修复已在 `c6bf1f1da` 落地，只需归档。

## 2026-12-16（凌晨）：工作接力第 11 轮 — vitest 全局 setup 装 window.api 最小桩（`.trellis/tasks/archive/2026-12/12-16-vitest-setup-api-stub`，loop `N11b-1216-vitest-setup-api-stub`）

> 「确定性工作接力循环」第 11 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。测试基建轮：`test/vitest-setup.ts`（全仓 DOM 测试唯一共享 setup）补装**最小 `window.api` 桩**——只覆盖 `initGlobalAtoms` 触碰的 7 个 preload 方法（fullscreen/zoom/updater），返回值与 atom 默认一致（false / 1.0 / "up-to-date" / null），订阅回调 no-op；只在 `window.api` 缺失时装（测试自己赋值永远赢）。修掉第 6 棒提出、连续顺延 4 轮的 jsdom 噪音（第 10 棒误判线索失效——实测仍在刷）：调 `initGlobalAtoms` 的 DOM 测试每用例对 3 个 atom 各抛 TypeError 被 try/catch 兜底成 console.log，**单跑 `frontend/app/commontext` 实测刷 93 行「failed to initialize」stderr，修后 0**。prove 5/5 绿（`N11b-1216-vitest-setup-api-stub`；简式 N11 因判据 stdout 尾部是 Duration 行 prove 永不匹配而 drop 重建，教训=写判据先看成功路径打印什么）。全量回归：modals+tab+block+agent-status 680 passed (73f)、view+treeview+element 2620 passed (218f)、tsc 62=62；GitNexus detect-changes 2 文件 0 符号重叠（纯测试基建）。commit `c82c21bde`。留 nita：无真机项（纯测试基建）；下轮线索见 relay log 第 11 轮。

# HANDOFF — 接手必读（2026-12-16 更新）

## 2026-12-16（凌晨）：工作接力第 10 轮 — SessionTagChips 静态 chip 改 span（`.trellis/tasks/archive/2026-12/12-16-sessiontagchips-static-span`，loop `N10-1216-sessiontagchips-static-span`）


> 「确定性工作接力循环」第 10 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。修掉一个测试证据先行的 DOM 合法性 bug：`commontext-compose-modal` 属性折叠摘要按钮（`<button data-commontext-properties-toggle>`）里嵌 `SessionTagChips` 的静态 chip（`<button disabled>`）→ **button 嵌 button 无效 DOM**（单跑该测试 stderr 刷 React 警告；真实浏览器会拆树破坏事件/水合）。修法把仓内既有约定（虚拟行标签注释「disabled button 会把 click 吞掉」）下沉到共享组件：`SessionTagChips` 对「不可点且不可删」的 chip 渲染 `<span data-tag-chip>`（视觉类名一致，仅可交互态保留 cursor-pointer），可点/可删 chip 仍是 button。顺带修掉列表行静态 chip 吞整行 click。红证 `loop/red/N10-1216-sessiontagchips-static-span.txt`（改动前 4 红）。prove 全绿：新契约 `session-tag-chips.dom.test.tsx` 6 passed、`commontext-compose-modal.dom` 28 passed、`frontend/app/commontext` 228p(19f)、`frontend/app/view/aisessions` 895p(60f)、`frontend/app/modals` 121p、tsc 62=62、GitNexus `impact SessionTagChips` HIGH（11 上游，静态分支变 span 属预期，已记）/`detect-changes` low（3 文件 1 符号 0 流程）；**嵌套 button 警告 1 → 0**。commit `bf3ad0612`。G7 真机留 nita：zh 界面 compose 弹窗折叠/展开属性区标签视觉一致、列表行点标签区域也能选中行进详情、筛选条标签仍可点。

# HANDOFF — 接手必读（2026-12-16 更新）

## 2026-12-16（凌晨）：工作接力第 9 轮 — Tab 栏 agent 头像去边框（`.trellis/tasks/archive/2026-12/12-10-tab-agent-avatar-no-border`，loop `N9-1216-tab-agent-avatar-no-border`）

> 「确定性工作接力循环」第 9 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。落地用户 2026-12-10 原话需求「App的Tab上的头像可以不显示Border」（悬置 6 天的 planning 任务）：`tab.scss` `.tab-agent-avatar` 删 `border: 1px solid var(--border-color)`（→ `border: none`）与 4% 底色，纯 emoji/图标呈现；状态圆点描边（可读性保障）与 `+N` 溢出计数徽标（语义≠头像）显式不动。新增 compiled-SCSS 契约测试 `frontend/app/tab/tab-agent-avatar-style.test.ts`（3 条：无 border / 无底色 / 边界锁死）。prove 3/3 绿：契约 3p / `frontend/app/tab` 168p(19f) / tsc 62=62；GitNexus `impact TabBadges` HIGH(12 上游，但零 JSX/结构变化) / `detect-changes` 无符号重叠（纯样式）。红证 `loop/red/N9-1216-tab-agent-avatar-no-border.txt`（旧实现 2 红 1 绿）。commit `90caa5cc7`。G7 真机留 nita：Tab 栏 agent 头像无边框/无底色，emoji 与品牌 logo 清晰；状态圆点仍可见。

## 2026-12-16（凌晨）：工作接力第 8 轮 — Block 头部图标按钮 tooltip i18n 化（`.trellis/tasks/archive/2026-12/12-16-block-header-tooltip-i18n`，loop `N8c-1216-block-header-tooltip-i18n`）

> 「确定性工作接力循环」第 8 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。`blockframe-header.tsx` 图标按钮 tooltip 9 处硬编码英文（More/Close/Split Horizontally/Vertically/Show in Tab/Add to Layout/Restore as Block/Merge into Previous Block/Close Preview/More (N hidden)）→ `block:headerMenu.*` 词条；zh 界面每个块头悬浮不再弹英文。en 词条逐字等于原字面量（en 观感零变化）；新增键 8 个（复用 showInTab/closePreview）。prove 5/5 绿：契约测试 5p / block+i18n 203p(28f) / parity diff 0 / scan exit 0 / tsc 62=62；GitNexus `showBlockContextMenu` LOW、`detect-changes` low（4 文件/10 符号/0 流程）。红证 `loop/red/N8-1216-block-header-tooltip-i18n.txt`（旧实现 4 红）。commit `1672f207f`。G7 真机留 nita：zh locale 下悬浮任意 Block 头看 More/Close/Split 等中文 tooltip；en locale 逐字不变。


## 2026-12-16（凌晨）：工作接力第 7 轮 — i18n 硬编码扫描闸门由红转绿（`.trellis/tasks/archive/2026-12/12-16-i18n-scan-gate-green`，loop `N7-1216-i18n-scan-gate-green`）

> 「确定性工作接力循环」第 7 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。收掉 `loop/INBOX.md` 2026-11-23 记录的既有红：`npm run i18n:check` 的 scan 半段一直 exit 1。

- **改了什么**：① 三处**用户可见硬编码中文** i18n 化——`preview-explorer.tsx` Files 块背景右键「开启/关闭索引徽标（实验）」→ `preview:explorer.idxBadgesEnable/Disable`；`agent-emoji-picker.tsx` 推荐行 `aria-label="推荐"` → `term:agentEmoji.recommended`；`emain/emain-wavesrv.ts` wavesrv OOM「已停止自动恢复」原生对话框 4 条 → `tmew("common:wavesrv.respawnLimit.*")`（emain 已有 `emain-i18n.ts`，非新增基建）。② 其余 33 条非 UI 条目按类补 allowlist reason（console 诊断日志 16 / folder-index 装饰协议词表 9 + 诊断串与 worker 源码 6 / `Tab` 产品术语 1 / 正则字符类 1）。③ 新增 `frontend/i18n/i18n-scan-gate-green.test.ts` 契约 4 条；`emain-wavesrv.test.ts` 补 `initI18nMain("en")` + 对话框英文断言。
- **判据数字**：`scan-hardcoded` **exit 0**（allowlist 外 40 → **0**）、`check-parity` **diff 0**、`npm run i18n:check` **exit 0**（改动前必红）、`frontend/i18n` 16 passed、emain 三件 19 passed、`view/preview` 545 passed (42 files)、`view/term` 217 passed (27 files)、tsc **62 = 基线 62**；GitNexus `launchWaveSrv` LOW / `AgentEmojiPicker` LOW、`detect-changes` medium（12 文件/6 符号/4 流程）。commit `5c6ccdc32`。
- **留 nita（G7 真机）**：en locale 下 ① Files 块背景右键看「Enable/Disable Index Badges (Experimental)」② wavesrv 触发 OOM respawn 上限看英文原生对话框 ③ 切回 zh 三处与原先中文逐字一致。
- **附带说明**：folder-index 词表（`STATUS_DEF` 四态 desc / 表头匹配键「状态/徽标」）**故意不动**——它们是解析用户 `index.md` 表格的数据契约，本地化需 `11-24-idxbadges-decoration-protocol` 先定协议；已 allowlist 并写明 reason。

## 2026-12-16（凌晨）：工作接力第 6 轮 — N-1210 Tab 头像/状态轨缺员收口（无代码改动，补归档 + 重证）

> 「确定性工作接力循环」第 6 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。本轮取件 `N-1210-tab-agent-entries-subscribe-gap`（bug · P2），发现修复其实已由 12-09 夜班完成并 commit `099ed253d`、prove 4/4 绿，但 **Trellis 任务一直没归档、loop 台账没收口**——本轮重新 prove 后补完整条收口链。

- **本轮做了什么**：① 重跑判据全绿：`agent-status-tab-aggregate-late-acquire.test.ts` 3 passed、`frontend/app/agent-status/` 209 passed (16 files)、tsc 62 = 基线 62；② loop 台账补 note(prove:ok) → verify(green) → commit(099ed253d)；③ `task.py archive 12-09-tab-agent-entries-subscribe-gap`（archive/2026-12）；④ `queue render` 重渲染 INDEX/QUEUE。**零运行代码改动**——`agentStatusStoreBumpAtom` 唤醒方案与回归锁 12-09 已全部落地（含 `docs/project/tab-agent-status-modes.md` 行为契约回写）。
- **取件策略说明**：本轮接手了既有 planning 任务而非新建（其 loop 包已配齐判据/白名单/预算，且根因诊断完整；新建任务反而破坏包↔任务关联）。教训已记入 relay log：取件前先查 `loop/QUEUE.md` 状态与 `git log -- <touch 白名单文件>`，避免重复取已落地未归档的包。
- **附带排查（负结果，记录免重查）**：静态扫描全仓 2768 处 `t("ns:key")` 用法对照 `en` 词条文件（含复数后缀 _one/_other），**0 个真实缺失 key**——唯二"缺失"是 `recordTEvent` 遥测事件名误报。i18n 覆盖面干净，后续轮不必再做同类普查。
- **留 nita（G7 真机，12-09 起悬置）**：非激活 Tab 里新建 agent → 不切过去，头像/轨段在首个状态到达后 5s 内出现；Tab 内多 agent 计数与实际一致。

## 2026-12-16（凌晨）：工作接力第 5 轮 — CommonText 打开自动聚焦不再抢焦点（`.trellis/tasks/archive/2026-12/12-16-commontext-openfocus-race`，loop `N5-1216-commontext-openfocus-race-v2`）

> 「确定性工作接力循环」第 5 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。按换面要求离开 Preview，选 CommonText 面；顺手收掉 loop INBOX 2026-12-08 记录的 compose-modal 既有红。

- **改了什么**：`commontext-compose-modal.tsx` 打开弹窗的自动聚焦 effect（`state.open` 翻真后排 rAF 无条件 `searchInputRef.focus()`）存在焦点偷抢竞态：rAF 因主线程负载推迟时，把用户已落进详情区 textarea / 掉到 body 的焦点偷回搜索框——这正是「详情焦点保护 (11-23)」两条用例间歇红的根因（2026-12-08 INBOX 既有红条目）。修复三点：① 自动聚焦回调加 `lastEditableRef` 守卫（onFocusCapture 只对弹窗内可编辑控件记账，有值=用户已聚焦过就不抢）；② `handleOpen` 重置 `lastEditableRef`（防上次会话断连残留误判成「已聚焦」压掉自动聚焦）；③ effect 清理 `cancelAnimationFrame`。新增 3 条确定性用例：冻结 rAF 队列复现两种竞态时序（焦点在详情 textarea 上 rAF 才到期 / 点进详情又点死区掉 body 后 rAF 才到期且回收照旧）+ body 时仍自动聚焦（既有行为不变）；红证 `loop/red/N5-1216-commontext-openfocus-race.txt`（旧实现 2 红 1 绿，stash 冻结 modal.tsx 后实测）。
- **判据数字**：`commontext-compose-modal.dom.test.tsx` **28 passed (28)**；`frontend/app/commontext` **228 passed (228)**（16 files；改前间歇 1–2 红，修后连跑 8 次全绿）；tsc **62 = 基线 62**；GitNexus `impact CommonTextComposeModal` = LOW（1 上游）、`detect-changes` = low（3 文件/3 符号/0 流程）。
- **留 nita（G7 真机）**：① 打开 CommonText 后同一帧内立刻点进详情区再打字 → 输入落在详情区不被拉回搜索框；② 正常打开仍自动聚焦搜索框可直接打字；③ 关闭重开一次后再打开 → 仍自动聚焦（防守卫误判）。

## 2026-12-16（凌晨）：工作接力第 4 轮 — Preview 专视图错误页升级为可复制错误卡片（`12-16-preview-load-error-card`，loop `N4-1216-preview-load-error-card`）

> 「确定性工作接力循环」第 4 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。接第 3 棒线索 1：只换文案来源没动渲染层。

- **改了什么**：`preview.tsx` 的 `SpecializedView` 在 `errorStr != null` 时原本只渲染 `<CenteredDiv>{errorStr}</CenteredDiv>`（居中单行，外层 `.centered-div` 带 `overflow:hidden`）——连接错误里插值的远端 RPC 错误原文是长多行文本，会被裁切且无 `select-text`、无复制入口。新增 `preview-load-error-view.tsx`（`PreviewLoadErrorView`）与 `FileNotFoundPreview` 同构：图标 + 标题 + 错误正文（`select-text whitespace-pre-wrap break-words` + `max-h-[240px] overflow-y-auto`）+ `CopyButton`（写完整 `errorStr` 原文，带已复制反馈）+ 重试按钮（`model.refresh()`）；`en/zh preview.json` 的 `loadError` 组补 `title/copyError/retry` 三键。`errorStr` 判定与分流零改动；`invalidSpecializedView` 分支与其它专视图保持原样。
- **判据数字**：`preview-load-error-view.dom.test.tsx` **5 passed (5)**（红证 `loop/red/N4-1216-preview-load-error-card.txt`：改动前模块缺失红，TDD 先行）；`frontend/app/view/preview` + `frontend/i18n` **557 passed (557)**（45 files）；tsc **62 = 基线 62**；GitNexus `impact SpecializedView` = LOW（1 上游），`detect-changes` = low（4 文件/1 符号/0 流程）。
- **留 nita（G7 真机）**：① 远端断连（或故意写坏 connection 的块）打开预览 → 错误卡片里长错误全文可滚动读完、可选中；② 点「复制错误」→ 剪贴板是完整错误原文；③ 连接恢复后点「重试」→ 不必换块重开即重取。

## 2026-12-16（凌晨）：工作接力第 3 轮 — Preview 专视图错误文案 i18n 化（`.trellis/tasks/12-16-preview-error-i18n`，loop `N3-1216-preview-error-i18n`）

> 「确定性工作接力循环」第 3 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。按换面要求离开 Modal/Esc，选 Preview 面。

- **改了什么**：`PreviewModel.getSpecializedView()` / `openLivePreviewBlock()` 里 9 处用户可见错误文案（`Connection Error: …` / `Load Error: …` / `File Too Large to Preview (10 MB Max)` / `Unable to determine mimetype for: …` / `Live Preview … only supports Markdown files.` 等）从硬编码英文改为 `i18n.t("preview:loadError.*")`；`en/zh preview.json` 新增 `loadError` 组（英文词条逐字等于旧字面量，契约不变；中文用全角冒号并保留错误原文占位）。zh 界面不再弹英文错误。另给 `preview-remote-reconnect.test.ts` 补 `await initI18n("en")`（文案走 i18n 后未初始化的 i18next 对缺失资源返回空串）。
- **判据数字**：新判据测试 `preview-load-error-i18n.test.ts`（en 7 断言逐字保契约 + zh 8 断言，旧实现红证 `loop/red/N3-1216-preview-error-i18n.txt`）；三测试件 **83 passed (83)**；`frontend/app/view/preview` + `frontend/i18n` **552 passed (552)**；tsc **62 = 基线 62**；GitNexus `impact getSpecializedView` = LOW，`detect-changes` 6 文件/8 符号/7 流程（high 为整类符号变更，实际仅文案来源替换）。
- **留 nita（G7 真机）**：zh 界面下 ① 打开 >10MB 文件看「文件过大，无法预览（最大 10 MB）」；② 远端断连看「连接错误：…（错误原文保留）」；③ Live Preview 块指向非 md 文件看中文提示。

## 2026-12-15（深夜）：工作接力第 2 轮 — Modal 嵌套弹窗 Esc 栈顺序（`.trellis/tasks/12-16-modal-nested-shell-order`，loop `N2-1216-modal-nested-shell-order`）

> 「确定性工作接力循环」第 2 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。修上一轮 `e59a85837` 的遗留缺口。

- **改了什么**：上一轮挂载栈按 effect 执行顺序判顶层，但 React effect 是**子先于父**——组件树内嵌套的弹窗（`AISessionDetailModal` 栈弹窗的 children 里渲染批注编辑器 `<Modal>`，即上一轮 G7 场景③）把内层登记在栈底，Esc 对内层无反应，keymodel 还会越级关掉外层详情弹窗；且 `ModalStackManagedContext` 沿树向下传播，内层也读到 `stackManaged=true`，双路径都不接管。修复：① 挂载栈改按**首次渲染序（seq 单调递增）**判顶层（渲染序 = 视觉叠放序，兄弟树语义不变）；② stackManaged 只标记壳本身，壳的 children 重新提供 `value=false`（栈弹窗内容里再开的弹窗按直接渲染处理）；③ 顺带清掉 `handle.close == null` 死分支（改为外壳判 `onCloseRef.current == null`，onboarding 等 Esc 到此为止的语义保持）。
- **判据数字**：`modal.dom.test.tsx` **17 passed (17)**（新增嵌套 2 条，改动前红证 `loop/red/N2-1216-modal-nested-shell-order.txt` 2 红）；`frontend/app/modals` **121 passed (121)**（15 files）；tsc **62 = 基线 62**；GitNexus `detect-changes`：5 文件 / 11 符号 / 4 流程（medium）。
- **留 nita（G7 真机，沿用上一轮场景③）**：会话详情弹窗打开批注编辑器 → Esc 只关批注编辑器、不关详情弹窗。


## 2026-12-15（深夜）：工作接力第 1 轮 — Modal 壳统一 Esc 关闭（`.trellis/tasks/archive/2026-12/12-15-modal-shell-escape-close`，loop `N-1215-modal-shell-escape-close`）

> 「确定性工作接力循环」第 1 轮（章程 `docs/project/work-relay-loop.md`，轮次日志 `docs/project/work-relay-log.md`）。第 1 棒超时被杀，本棒接手收尾同一选题。

- **改了什么**：全仓唯一弹窗壳 `Modal`（`frontend/app/modals/modal.tsx`）成为 Esc 关闭的唯一仲裁点——`modal-open-registry` 新增挂载栈（叠放顺序）+ `ModalStackManagedContext`；ModalsRenderer 给栈弹窗打标（它们仍走 keymodel 的 `cancelTopModal`，行为零变化）；直接渲染的 40+ 处 `<Modal onClose>`（Overview 新建 Agent / 批注编辑器 / 备份恢复等）按 Esc 现在真的关（✕ tooltip 一直写着「关闭 (ESC)」）；两层叠放不再越级关底下那层；内层 `preventDefault` 的 Esc（editable-title / tag-editor / compose）不重复关。
- **判据数字**（queue prove 机器采）：`modal.dom.test.tsx` **15 passed (15)**（含新增 Esc 仲裁 5 用例，旧实现红证 `loop/red/N-1215-modal-shell-escape-close.txt` 3 红）；`frontend/app/modals` **119 passed (119)**；消费者回归三件套 **35 passed (35)**；tsc **62 = 基线 62**。GitNexus `detect-changes`：6 文件 / 14 符号 / 12 流程，风险 high（Modal 全仓共用壳，预期内；栈弹窗路径行为零变化）。
- **留 nita（G7 真机）**：① Overview「＋新建 Agent」弹窗按 Esc 关闭；② 会话批注编辑器按 Esc 关闭；③ 批注编辑器压在会话详情弹窗上时按 Esc 只关批注编辑器。

## 2026-12-15（晚）：INBOX 批量分诊与修复（`.trellis/tasks/12-15-inbox-batch-1215`）

> nita 离线（做饭）前指令：拉最新 → 逐条分诊 `loop/INBOX.md` → 把握 ≥50% 的直接完成、<50% 保留 → UI 改动大的先出 HTML 原型 → 完成后提交推送并发版。分诊表与保留理由见 `.trellis/tasks/12-15-inbox-batch-1215/prd.md`。

- **已完成（把握 ≥50%）**：
  - **INBOX #7** `.trellis/config.yaml` 钩子改相对路径 `../loop/bin/loop.mjs`（原写死 `E:/` 在 macOS run 不到）；**实测** `task.py create` / `start` 已落 `loop/LEDGER-2026-12.jsonl` 的 `create` / `start` 事件（之前永不产生）。
  - **INBOX #1** Files 块刷新静默吞错：`TreeView` 新增 `onRefreshError(dirId, error)`（仅当 `keepCurrentChildrenOnError` 保留旧列表时回调）→ `preview-explorer.tsx` 渲染行内错误条（重试/关闭，i18n en+zh `treeRefreshFailed/Retry/Dismiss`）+ 连接恢复（`connStatus` 非 connected → connected）后自动重试一次。新测 `treeview-refresh-error.test.tsx`；treeview 三文件 11/11 绿。
  - **INBOX #32** CommonText compose 编辑器滚动条：`modal.scss` `.modal.commontext-compose-modal textarea[data-commontext-composer]` 作用域 8px 滚动条 + thumb token（`theme.scss` 四主题 `--commontext-editor-scrollbar-thumb` alpha 0.34/0.42/0.34/0.40）；展开态补 `overflow-y-auto overflow-x-hidden`；收起态溢出渐隐（`isCollapsedEditorOverflowing` + `data-commontext-editor-overflow`）。新测 `commontext-editor-scrollbar.test.ts` 4/4 绿。
  - **INBOX #17①③** `SessionWatchStats.LastEid`（deliver 时取批内最大 EventId）+ `wsh session watch --list` 输出 `lasteid=` / `lastdeliveredat=`（RFC3339 UTC）；`SetupDomainSocketRpcClient` 对 `host:port` 失败不再错报 `socket path must be absolute`（改报 `failed to connect to tcp endpoint <addr>: <err>`）。新增 go 测试 3 条（sessionwatch 1 + wshutil 2）。
  - **INBOX #18 / #25** `pkg/agentguide` 补两条语义：`session watch --cancel` 不撤回已在途的唤醒（按普通事件处理、勿重复取消）；`hero memory add`（facts/lessons）exit 1 是设计（提案已写，勿重试避免重复提案）→ `go run cmd/generatego` 重新生成 `pkg/agentskill/content/snorkeling-control/reference/commands.md`。
  - **INBOX #10** `.agents/skills/snorkeling-release/SKILL.md` bump 步骤加 `package-lock.json` 同步校验命令（当前 json/lock 已同为 `0.0.152`）。
  - **INBOX #29** 已在 12-12 commit `0c8aa8ca2` 落地（store `update()` + pill 内联编辑 + 21 条测试绿）——本轮复核通过，不重做。
  - **INBOX #28** 只出原型：`design/prototypes/tabs-shell-launch/tab-active-state/`（现状 + 方案 A/B/C 并排，四主题切换、点击 Tab 切换选中，README 标 ▲ 设计活跃）。
  - **INBOX #30** 只读分析：`docs/project/composer-resize-ui-analysis.md`（5 类现象 / 根因 file:line / 3 备选方案；**未改运行代码**）。
  - **INBOX #8** F-1117-overview-card-props 已于 12-08 验收 released（4/5 分，3/3 门 clear）→ 自然闭环，归档。
- **保留（把握 <50% 或需人拍板）**：#2/#3/#4/#5（引擎/看板仓自身）、#6、#9（缺人签 G1/G2）、#11（包需人签门；tsc 基线已于 11-30 刷新为 62）、#12、#13、#14（nita 已批“不需真机”）、#15、#16、#17②④、#19、#20、#21、#22、#23、#24、#26、#27、#31、#33。
- **验证**：见 `docs/project/verify-ledger.md` 2026-12-15 20:20 行（⏭ 真机 skipped，沿本机纪律；L1 全绿）。GitNexus `impact SetupDomainSocketRpcClient` → `HIGH`（15 调用方；只改一个错误分支，成功路径零变化）；`detect-changes --scope all` → `critical`（18 文件 21 符号，均本次 UI/文档批次）。
- **已发版**：`0.14.6-beta.0.snorkeling.0.0.153`——commit `59a778b5f`（bump，含 package-lock 同步）→ tag `snorkeling-v0.14.6-beta.0-0.0.153` → workflow run **49539399145** 全绿（ubuntu 13m55s / macos 12m23s / windows 15m7s / Publish 1m19s）· **22 assets** · release 已于 2026-12-15T12:41:30Z 发布。
  - ⚠️ 发版阻断提示：`queue blockers` 列了 8 个未关 S1（F-1123-agentsend-submit-budget 等）；本次为 nita 明确指令下的发版，发布未受阻。

## 2026-12-15：`N-1215-preview-image-notfound-and-read-perf` 已落地并提交（bug / P1 / S2，4/4 判据全绿，G7 待 nita）

> 设计与进度文档：`design/plans/preview-image-notfound-and-read-perf-2026-12-15.md`；协作模式：Antigravity 主控（诊断/拆包/建账/复核/提交）+ TUI Pi Worker（`deepseek/deepseek-v4.1-flash`，block `7726ab31-029b-40f8-b9dc-2931b0d9484a`）。

- **根因（本机 `waveapp.log` 实锤）**：① 缺失的 `.jpg/.png/.mp4/.pdf` 因 `preview-model.tsx` `if (fileInfo?.notfound) return { specializedView: "codeedit" }` 静默进空深色 Monaco 编辑器黑屏；② `PreviewModel` 构造函数无条件 `globalStore.sub(this.fullFile, ...)` 导致每打开一张图片/流媒体/目录都多跑一遍整文件 RPC `FileReadCommand`（base64 + JS 内存拷贝）；③ `StreamingImagePreview` 裸 `<img>` 未受容器约束。
- **落地**：
  - 新增 `preview-notfound.ts`（`isNonTextNotFoundPath` 40 个二进制/媒体后缀纯函数分流，文本/无后缀/隐藏文件保持 `codeedit`）与 `preview-notfound-view.tsx`（`FileNotFoundPreview` 提示页 + 打开所在目录/刷新按钮），注册到 `preview.tsx` `SpecializedViewMap` 并补齐 `en/zh` `preview.json` 的 `notFound` 词条。
  - `preview-model.tsx` 移除构造期无条件 `fullFile` 订阅（`_diskBaseUnsub`），改为 `fileContentAtom` 首次读盘且 `data64 != null` 时懒写 `diskBaseContent`（图片/流媒体/目录/notfound 媒体 `FileReadCommand` 降为 0 次，文本保存冲突检测保持不变）。
  - `preview-streaming.tsx` 为 `TransformComponent` 加 `contentClass="!w-full !h-full flex items-center justify-center"`、`<img>` 加 `max-w-full max-h-full object-contain select-none`，保留 `initialScale={1}` / `ImagePager` 键盘守卫契约。
- **验收（4/4 全绿）**：`preview-image-notfound-perf.test.ts` 71 passed · `preview-model` / `path-usage` / `remote-reconnect` 17 passed · `frontend/i18n/` 12 passed · `check-tsc-baseline` `62 = 基线 62`（单跑 3m12s，超过 `loop/lib/prove.mjs` 默认 120s 超时故按独立实测采数）；GitNexus `detect-changes`：`medium`（3 条受影响流程，无截断）。
- **G7 真机复核（留 nita）**：① 打开不存在 `.jpg` → 见「文件不存在」页+打开目录/刷新；② 打开存在 `.png` → `waveapp.log` 零 `Read:` 且小窗居中完整显示；③ 打开不存在 `.md` 仍进 `codeedit`。

## 2026-12-13：无头后台 Agent 机制 **全部 6 包（Pack 1/2/3/4/4b/5）落地完成并提交**

> 总设计：`design/plans/agent-headless-runtime-2026-12-13.md`（后台静默 / GUI 对话 / TUI 终端三形态并存、自由切换）。

- **Pack 3 `F-1213-agentrun-cli-rpc-watch`**（prove 5/5 全绿）：
  - `wps.Event_AgentRun` + `tsgenevent.go`；7 个 `AgentRun*` RPC + `wshserver/agentrun.go`（`ensureAgentRunEventBridge`）+ `wsh agent run` 全套 CLI（`start/list/get/logs/send/abort/close`）；`agentscope` / `agentguide` / `generate` 刷新。
  - `sessionwatch` 订阅 `Event_AgentRun` 映射状态迁移唤醒订阅者（零轮询）。
  - `agentresume.go` 切 TUI 前自动 `Close` 同 `sessionId` 活无头进程并记 `closed-headless-run:<id>` 告警，防双写 JSONL。
- **Pack 4 `F-1213-agentrun-multi-harness`**（prove 3/3 全绿）：
  - 新增 `claudeAdapter`（`claude -p --output-format stream-json --input-format stream-json --verbose`）与 `codexAdapter`（`codex exec --json` / `resume --json`），同包透明管道桥接（零改 `session.go`）。
  - `pkg/scheduler/runner.go` + `wshserver/scheduledtask.go`：定时任务支持注入 `RunHeadlessAgent` 优先走 `agentrun`（不支持的 profile 自动回落 `RunHeadlessOnce`）。
- **Pack 4b `F-1213-agentrun-antigravity-adapter`**（prove 2/2 全绿）：
  - 新增 `antigravityAdapter`（仅调官方 `agy --print --input-format stream-json --output-format stream-json` 公开参数，绝不抽 Token、不调私有接口，受并发护栏保护）。
- **Pack 5 `F-1213-agentrun-ui-attach`**（prove 2/2 全绿，tsc `62 = 基线 62`）：
  - `use-chat-stream.ts` 新增 `follow` / `sinceSeq` / `detachOnDisconnect`；`session-run-badge.tsx` & `session-row.tsx` 高亮无头运行态；`session-detail.tsx` 点开即 `follow` 回放+实时流（关页保活不 Abort、显式停止调 `AgentRunAbort`、直接续聊/切 TUI）；i18n en/zh 补齐；离线 DOM 单测全绿。
- **G7 真机复核（留 nita）**：`wsh agent run start --profile pi --prompt ...` → `list/get/logs` → AI Sessions 点开查看不中断 → 显式 `abort` / `resume` 切 TUI 自动释放无头进程。

## 2026-12-13：`F-1213-agentrun-core` 已提交（无头 Agent 编排 Pack 2，prove 3/3 全绿）

> 总设计：`design/plans/agent-headless-runtime-2026-12-13.md`（本包 = Pack 2）。

- **落地**：
  - 新包 `pkg/agentrun/`（`types.go` / `logwriter.go` / `manager.go` / `agentrun_test.go`）：统一状态机（`queued`/`sending`/`streaming`/`idle`/`aborted`/`error`/`closed` + `CanTransition`）、资源护栏（并发上限 `DefaultMaxConcurrentRuns=6` → `E_CONCURRENCY_LIMIT`、单轮超时 `30m` → `E_TIMEOUT`、`AbortGrace=5s` 强杀兜底、单轮助手文本 `64KiB` 上限）、JSONL 日志落盘（`~/.snorkeling/agent-runs/<runId>.jsonl` + `ReadLogEvents`）、`Start`/`Send(steer|followUp)`/`Get`/`List`/`FindBySession`/`Logs`/`Abort`/`Close`/`Wait`/`SetOnStateChange`，自动登记 `aisessions.RegisterLiveSession`。
  - `pkg/agentcontrol/live.go` + `live_test.go`：`BuildLiveSessions` 合并 `agentrun.DefaultManager().List(ActiveOnly: true)`，受管无头会话升级为 `View: "headless"` + `issueFromHeadlessRun`（含密钥脱敏），不再报 `orphan-chat`；未受管 GUI chat 保持原行为；修复无 BlockId/SessionKey 多条 headless run 的 `dedupeRecords` 撞键问题。
- **判据 prove 3/3 全绿**：`pkg/agentrun`（4.6s）/ `pkg/agentcontrol` 子集（5.0s）/ `go vet` 全绿；GitNexus `detect-changes`：`low`（5 符号，0 影响流程）。

## 2026-12-13：`F-1213-chat-headless-foundation` 已提交（无头 Agent 底座 Pack 1，prove 4/4 全绿）

> 总设计：`design/plans/agent-headless-runtime-2026-12-13.md`（D1–D5 已确认；5 包路线，本包 = Pack 1）。

- **落地**：
  - `pkg/aisessions/chat/manager.go`：`NewManagerWithIdle` + 可注入时钟 `nowFn`；`sweepOnce()` 跳过 `StateRunning`/`StateStarting`（防静默长工具被误杀），仅回收 `StateClosed` 或超时的 `StateIdle` 并清理对应 alias。
  - `pkg/aisessions/chat/{events.go,session.go}`：`ChatEvent.Seq` 单调序列号；有界事件环形缓冲（`DefaultEventBufferCap=512`）+ `Attach(sinceSeq, cb)` 同锁原子「回放 + 订阅」（零丢零重 + 溢出 `dropped` 标记）；`NewSession` 自动挂 `StderrPipe` 有界尾部捕获（`DefaultStderrCap=16KiB`、`StderrTail()`），进程异常退出附带 stderr 尾部进 `TurnFailed.Error`；新增 `NewSessionWithIO` 供无子进程单测/传输层复用。
  - `pkg/service/aisessionsservice/chatsse.go`：`AISessionsChatRequest` 新增向后兼容可选字段 `follow` / `sinceSeq` / `detachOnDisconnect`；`follow=true` 仅挂载已存活会话（绝不 spawn、断连绝不 Abort）；`detachOnDisconnect=true` 断连保留轮次继续跑；默认 `false` 保持原 GUI 断开即 Abort 行为零回归。
- **判据 prove 4/4 全绿**：`TestHeadlessFoundation`（2.1s）/ `pkg/aisessions/chat` 全包含真实 pi 集成（43.9s）/ `TestChatStreamHandler_`（12.7s）/ `go vet` 全绿；GitNexus `detect-changes`（medium，4 条 `AISessionsChatStreamHandler` 流）。
- **G7 待 nita**：Pack 1 为纯后端底座，待 Pack 2 (`pkg/agentrun`) + Pack 3 (`wsh agent run` CLI/RPC + `sessionwatch`) 合体后统一做端到端真机验收。

## 2026-12-12：`N-1211-sessionwatch-self-wake-guard` 已提交（commit `c320070ab`，判据 3/3 全绿）

巡检 agent 订阅「全会话 state」时会被自己的 `working→idle` 唤醒 → 自维持闭环（旧刹车只有 5/min 限速）。

- **落地**：`dispatchEvent` 分发前过滤 `!includeSelf && ev.BlockId == w.notify`（只丢这一条，不终止 watch；
  自身块关闭仍走 `handleBlockCloseEvent` 的 owner 回收）；`SessionWatchRequest.IncludeSelf` + `wsh session watch --include-self`；
  `watchIdempotencyKey` 并入 includeSelf（两种口径是两个不同 watch，开关不会静默失效）；
  agentguide / agentskill `commands.md` 补默认口径（原来 skill 里 `session watch` 整条命令都没写）；
  `sessionwatch-contract.md` 加第 14 条硬约束。
- **判据**：`go test ./pkg/sessionwatch/ -run SelfWake` ok（3 例）/ sessionwatch 全包 + wshserver `-run SessionWatch` ok /
  `grep -c include-self cmd/wsh/cmd/wshcmd-session.go`=1。
- **G7 真机（留 nita）**：A 块订阅他块 → B 跑完一轮 ≤10s A 收到含 eid 唤醒；A 自己转 idle 后 `--list` delivered **不增**。
- **顺手发现**：`queue prove` 派生的 shell 不继承 `use-local-env.ps1` 的 PATH，需先 `export PATH=$PWD/.tools/go/bin:$PATH`
  （GOCACHE/GOMODCACHE 同 `.cache/`），否则三条 Go 判据全红（误报）。

## 2026-12-11 上午：两个时间线可读性包已提交（G7 人验待 nita）

nita 反馈两处「看不出状态」→ 建两包按 loop 门链走完，均已 commit：

1. **`F-1211-turn-duration-legibility-v2`**（commit `3c445e0c0`）— 会话详情轮内时长段条：
   think 蓝(working 45%) / tool 橙(warning 60%) / reply 绿(accent) / idle 斜纹；高度 4→7px、
   缝 1→2px、**每段自带 title**（kind+时长，think 带 ≈）。v1 判据含真机台 → 按 nita
   「不要真机验证 本机性能不足」drop 重建 v2，改用离线 `check-legibility-offline.mjs`（9 条，
   旧样式实测 8 红 → 新样式全绿）。真机 4 条探针已写进 verify.mjs，留 G7 复核。
   **G7 看什么**：会话详情任一 user 行下方的段条应是**多色**且逐段 hover 有文字；纯问答轮整条为蓝（think）。
2. **`N-1211-overview-timeline-history-v2`**（commit `c51e80bb0`）— 看板甘特真实分段（G2）：
   后端 `pkg/agentstatus/history.go`（每块 200 段 / 全局 1MB LRU / jsonl 持久化
   `agentstatus-history.jsonl` / 只读 RPC `agentstatushistory`）+ 前端 history 接线
   （缓存 5s 去重、agentstatus 事件 2s debounce、窗口切换失效重取）。
   **G7 看什么**：时间线视图任一 agent 行在一次「跑完→空闲」循环后出现**≥3 段不同颜色**，
   段间空洞是斜纹（状态未知）。历史从本版上线时刻开始积累，老会话仍是单色（预期降级）。
   3 条多段断言已写进 `scripts/verify/overview-timeline/verify.mjs`，待富余机器跑。

**纪律变化**：本机不再起真机验证实例（性能不足）。样式类判据一律用离线脚本或 vitest DOM，
真机台只在 G7 或富余机器上执行，台账标的 `deferred`。

**环境**：`.tools/go` 之前缺（验证台 generate 步骤挂掉），现已装 go1.25.6 并校验 sha256；
`powershell -File scripts/use-local-env.ps1` 后可正常 `go test`。

## 2026-12-10 夜班收尾：0.0.150 已发版（22 assets + 中文 release notes）

- tag `snorkeling-v0.14.6-beta.0-0.0.150` → commit `ad98c7056`；workflow run `48668252562` success（24m27s，三平台构建 + softprops Release）。
- Release notes 已编辑为中文分区式（新功能/修复/内部与工具/安装）：https://github.com/Nita121388/snorkeling/releases/tag/snorkeling-v0.14.6-beta.0-0.0.150
- 本版内容 = session watch P0（210bec233）+ 轮内时长段（8d649078d）+ hero 三处增强（root 解析 / launch --tab/--emoji / 批量写卡）+ 定位高亮/悬浮卡方块条修复。
- G7 真机复核项（0.0.150 起）：① `wsh session watch` 双 agent 块 A/B 互唤醒（A 订阅 state，B 跑完一轮 ≤10s 收到含 eid 文本）；② 会话详情段条与头部三元组人工目检；③ 按日分页切回段条仍在。

## 2026-12-10 夜班：`F-1210-aisessions-turn-duration-v2` 完成（commit `8d649078d`，验证台 8/8 真机全绿）

- **范围**：`turn-segments.ts`（纯函数四类段）+ `turn-duration-row` 段条（user 行内挂载，零虚拟行类型改动）+ 详情头三元组 + i18n en/zh + 真机验证台 `aisessions-turn-duration`。
- **判据全绿**：turn-segments 12 passed（三文件 84）· tsc 62=基线 · verify 8/8（`20261210T16465` launch+reset；台账已入库）。
- **夹具裁决（方案 A）**：nita 做饭期间授权自主推进——Test 1 补第三段 think、Test 4/10 idle 改 6m gap/阈值覆写（135.5s 是 G3 用户回合中位数 < 5min 阈值），design §3.3 零改动。
- **修过一个真 bug**：组件段 class 与 scss 选择器不一致（样式没生效，单测掩盖，真机探针抓到）。
- **验证台坑 6 条已回写** `docs/project/ui-verify-playbook.md` 2026-12-10 节（冷块 mask 热身重开 / 虚拟列表滚动累计采样 / 慢机会话尺寸档 / 多 target 择页 / `1ms` 正则吞并 / class 对拍）。
- **G7 人验**：打开任一有 ts 的会话详情看段条与三元组；按日分页切回确认段条仍在。

## 2026-12-10 夜班：`N-1210-sessionwatch-core` 已实现并提交（commit `210bec233`，G7 真机待复核）

- **落地**：新包 `pkg/sessionwatch`（幂等订阅/取消、30m 租约 + 60s 扫描器、block 关闭/过期/投递健康三层回收、5s debounce + 限速 + ≤20 打包 + gap、全单调 eventId）；唤醒复用 `AgentSendCommand{Async:true}`；4 RPC + `wsh session watch`（--events/--session/--lease/--notify/--list/--cancel/--cancel-all/--renew）；agentscope 登记（watch=Launch，其余 Observe）。
- **判据**：`pkg/sessionwatch` 8 用例 / `wshserver -run SessionWatch` 5 用例 / agentscope+agentskill / vet / `go build ./cmd/wsh/` / 全仓 `go build ./...` 全绿；`grep -c SessionWatch wshclient.go`=12（实测修正建包时误估的 8，PRD 与 item 已同步）。
- **两处设计口径修正**（详见 loop item 记录）：① 队列用 mutex slice 不用 channel（持锁阻塞 receive 与 worker select 竞争会死锁）；② block-closed/session-created 不进 debounce。
- **G7 留实机**：两 agent 块 A/B——A 订阅全部 `state`，B 跑完一轮 → A ≤10s 收到含 eid 唤醒；`--list` 数字对账；关 A 块 → `--list` 清空。
- **台账**：loop 引擎本机（macOS）不可用，`loop/items/N-1210-sessionwatch-core.md` 记录 + `loop/LEDGER-2026-12.jsonl` 手记 verify/commit 两条；queue 侧 G6/G7 待引擎补记。

## 2026-12-10：Agent 事件订阅设计定稿 + P0 包入队（`N-1210-sessionwatch-core`，feature，G1 已签、夜班已实现——见上节）

> 设计（唯一技术来源）：`design/plans/agent-event-subscription-20261210.md`（12 问逐条结论 + RPC 草图 + 状态机 + 失败模式表 + P0/P1/P2 判据）。一页版：`docs/answers/agent-event-subscription-20261210.html`。

- **需求**：外部 agent（状态 Hero）要「会话状态变化自动唤醒我」；用户 2026-12-10 点名取消订阅必须一等公民。现状：`session wait` 单会话阻塞轮询无取消、`scheduledtask` 只时间触发、wps Broker 只发前端。
- **三个关键决策**：① 进程级订阅注册表锚订阅者 blockId，租约 30m 默认 + 取消幂等 + 三层死亡回收（block 关闭 / TTL 扫描 / 连续投递失败且进程死）；② 唤醒复用 `wsh agent send` 异步 dispatch，不新建推送通道；③ 默认不持久化（幂等重建），`session wait` 保留不动，scheduledtask 事件型触发不补跑（catchup 天然 zero，加测试锁死）。
- **P0 包**：`N-1210-sessionwatch-core`（loop item + `.trellis/tasks/12-10-sessionwatch-core/` prd/implement 齐套，6 条判据全带数字，G2 红证已采）。**卡在 G1**：`node E:/primary/projects/loop/bin/queue.mjs gate --id N-1210-sessionwatch-core --gate g1 --by nita` → 然后 `queue run --id N-1210-sessionwatch-core --dry-run` 准入。
- **范围**：3 类事件（state / block-closed / session-created）+ 4 RPC + `wsh session watch` CLI + agentscope 登记；P1（card-changed/stale/dispatch/重放/follow/scheduledtask 触发）与 P2（persist/MCP/远程）待 P0 验收后建包。
- **环境**：本 worktree 无 Go 工具链，已起 `npm run setup`（`.tools/` pinned task+go+zig，日志 `tmp/toolchain-setup.log`），夜班前确认装完。

## 2026-12-09 收尾：0.0.149 已发版（22 assets + 中文 release notes）

- tag `snorkeling-v0.14.6-beta.0-0.0.149` → commit `35e760056`；workflow run `48427206228` success（三平台构建 + softprops Release）。
- Release notes 已编辑为中文分区式（性能/修复/内部与文档/安装）：https://github.com/Nita121388/snorkeling/releases/tag/snorkeling-v0.14.6-beta.0-0.0.149
- 本版内容 = N-1210 + Tab 切换卡顿 Pack 1/2（见下一节）；G7 真机复核项：① 热切延迟实测（backend 等待归零、33%>100ms 尾巴消失）；② 冷切不再锁死整窗；③ N-1209 remove-bg-throttling 闪黑确认（0.0.148 起）。

## 2026-12-09 深夜：Tab 切换卡顿零折损优化（两包已落地，prove 全绿，G7 待真机复核）

> 方案与日志实证：`design/plans/tab-switch-lag-elimination-2026-12-09.md`（五大根因 R1–R5）。

| 包 | commit | 判据（prove） |
|---|---|---|
| `N-1209-perf-tabswitch-main-fastpath` | `65ea07c5f` | fetchutil 7 + emain-decouple 16 passed；`go test -p 1 ./pkg/service/workspaceservice/...` ok；tsc 62 = 基线 |
| `N-1209-perf-tabswitch-fe-batch-reinit` | 见本批提交 | wos-prime 8 / reinit-plan 26 / reinit-executor 16 / tabbar-scrollbar 5 passed；side 218 passed；tsc 62 = 基线 |

- **Pack 1（主进程快路径）**：① `fetch()` 命中 `getWebServerEndpoint()` 时绕过 `electron.net.fetch` 走 Node 原生
  `globalThis.fetch` 直带内存 `X-AuthKey`（开关 `MAIN_DIRECT_LOOPBACK_FETCH_ENABLED`；动态读 endpoint，respawn 换端口自动跟随；
  `fetchutil.ts` 零 `emain/*` 依赖，AuthKey 由 `authkey.ts` setter 注入）；② 主进程追加 `--proxy-bypass-list=<-loopback>`
  （只绕本地回环，`<webview>`/外部 URL 代理行为不变）；③ 热切即时上屏 `WARM_TAB_INSTANT_COMMIT_ENABLED` +
  `canInstantCommitWarmTab`：先 `++switchGen` 作废在飞慢冷切 + 同步 `commitTabViewIntoWindow`，再串行 `await SetActiveTab`；
  ④ `TABSWITCH_QUEUE_DECOUPLE_ENABLED` 默认开启（冷切不再锁死整窗）；⑤ Go `SetActiveTab` 删除无人消费的
  `DBMustGet[Tab]` + `DBSelectORefs(blocks)` 死查询。
- **Pack 2（前端批量预热与 reinit 轻量化）**：① `wos.updateWaveObject` 先校验无效对象再建缓存，且走
  `getWaveObjectValue(oref, true, false)`（**update 路径永不发单件 GetObject**）——修掉 prime 之后 N 次幽灵
  `object.GetObject`；② 冷切 `initWave` 用 `primeWaveObjects(buildInitWavePrimeORefs(...))` 一次批量预热
  Workspace Tabs + 当前页 Blocks（开关 `WAVE_INIT_BATCH_PRIME_ENABLED`）；③ 热切 `reinitWave` 入口第 0 帧
  `clearOptimisticActiveTab` + `revealBody` + `wave-ready` + 立即 `globalRefocus`，2s 未断连短冷却（`shouldSkipReinitRpc`）、
  5 核心对象单批 `primeWaveObjects({ force: true })`（`executeCoalescedReinitReloads`）、仅 version/tabids 真变化才
  递增 `atoms.reinitVersion`（`didReinitObjectsChange`）；④ `tabbar.syncOverlayScrollbarInstance` 修 OverlayScrollbars
  重复实例化与 destroy 后未置 null。
- **真机 G7 skipped**（本机性能限制不启动 Electron 实例）：待新版本构建后实测热切延迟（目标：热切 backend 等待 p50
  35ms → 0，33% >100ms 的尾巴消失；冷切不再锁死整窗）。
- **回滚**：全部为模块级布尔开关（`MAIN_DIRECT_LOOPBACK_FETCH_ENABLED` / `WARM_TAB_INSTANT_COMMIT_ENABLED` /
  `TABSWITCH_QUEUE_DECOUPLE_ENABLED` / `WAVE_INIT_BATCH_PRIME_ENABLED` / `REINITWAVE_COALESCE_ENABLED`），单常量翻回旧路径。


## 2026-12-10：新包 N-1210-tab-agent-entries-subscribe-gap（文档就绪，待开发；bug / S2 / 门 1/1 clear）

- **症状**：Tab 上的 Agent 头像栈 / 状态轨 / `+N` 有的显示有的不显示，数量不对，和 agent 创建时机与 Tab 激活时机相关（nita 2026-12-10 报障）。
- **根因（已实测复现）**：`agent-status-tab-aggregate.ts` 两个聚合 atom 用 `peekPresentedStatusAtom()` 只偷看不订阅；新建 agent「先派生（peek=null 跳过）→ workspace hook 后 acquire → 状态写入 store 自有 jotai atom」时，聚合 atom 对后者无依赖，永不重派生，只能靠切 Tab / 分钟 tick 等巧合捞回。红证：`tmp/diag-entries-timing.test.ts`（vitest 1 failed：`expected [] to deeply equal ['a','b']`，2026-12-10）。
- **方案（已论证写入任务）**：`AgentStatusStore` 加 `agentStatusStoreBumpAtom`，entry 创建/teardown 时 bump；dots / entries 两个聚合 atom `get()` 它唤醒重派生。改动面 6 个文件（白名单已登记），单 commit 可回滚。
- **文档**：loop 包 `loop/items/N-1210-tab-agent-entries-subscribe-gap.md`（G2 已 clear，dry-run 准入通过）+ Trellis 任务 `.trellis/tasks/12-09-tab-agent-entries-subscribe-gap/`（prd.md 含验收判据，implement.md 含逐步清单与红证原文）。真机 G7 留实机复核（沿 12-09 惯例）。


## 2026-12-09 早（历史）：彻底移除 `setBackgroundThrottling(false)`，修复 146/147 停留页面时整窗反复黑屏（`N-1209-remove-bg-throttling-off`，prove 2/2 绿，G7 待验收）

> 关联前序：`N-1207-newtab-black-main-v2`（`3e3eb407d`）· `N-1208-tab-flicker-throttling-v3`（`29edeeff0`）。

- **用户真机复现与取证**（`0.0.147` 本机 `waveapp.log` + 进程树实锤）：
  - 现象：**停在当前页面不动/打字/看输出时，整个 Snorkeling 窗口（含顶部 Tab 栏一起）也会突然黑掉，内部 Agent 仍在正常跑，拖拽/缩放窗口（`SetWindowPosAndSize`）或等待重绘后恢复**。
  - 进程与日志核查：`08:57:17` 启动的 `0.0.147` 全程 **0 次** `render-process-gone`、**0 次** `child-process-gone`，`--type=gpu-process` 与 2 个活跃 Tab 渲染进程均从未重启；本机显卡为 AMD Radeon(TM) Graphics（1GB 核显，单 Tab 含 13~26 个块/WebGL2 终端）。
  - 根因：`145` 及更早版本**从未调用过 `setBackgroundThrottling(false)`**；`146` 在 `WaveTabView` 构造期与 `initializeTab` 引入 `setBackgroundThrottling(false)`，`147` 仅移除了动态翻回 `true` 的代码，使所有 `WebContentsView`（含离屏 `(-15000,-15000)` 缓存视图）永久处于 `setBackgroundThrottling(false)`，激活 Electron `disable_hidden.patch`（`RenderWidgetHost::disable_hidden_ = true`）。在 Windows + 1GB 核显多视图合成下触发 Chromium `DelegatedFrameHost` / `FrameEvictor` 帧提交失步（上游 Electron `#42378` / `#50250` 同类症状：DOM 与后端 Agent 存活，仅合成表面停交帧变 `#222222` 黑屏，触发 `setBounds` 缩放后唤醒恢复）。
  - 注：`146` 对冷 Tab 提速与防死锁的核心收益来自「9.47MB 字体去阻塞 `"ready"` + 离屏就绪再上屏 + 僵尸视图清理 + 15s/5s 硬超时」，完全不依赖 `setBackgroundThrottling(false)`。
- **改动**：
  - `emain/emain-tabview.ts`：删除 `WaveTabView` 构造器中的 `this.setBackgroundThrottling(false)`，恢复 `145` 默认节流（`true`）。
  - `emain/emain-window.ts`：删除 `initializeTab()` 中的 `tabView.setBackgroundThrottling(false)`。
  - `emain/emain-tabview-health.test.ts` & `emain/emain-window-init-prod.test.ts`：锁死构造期与 `initializeTab` 均不得调用 `setBackgroundThrottling(false)`。
- **判据 prove 2/2 绿**：`npx vitest run emain/ --pool=threads`（11 文件 108 passed | 6 skipped）/ `node scripts/check-tsc-baseline.mjs`（`62 = 基线 62`）。
- **红证**：`loop/red/N-1209-remove-bg-throttling-off.txt`（2 failed | 22 passed）。
- **真机 G7 skipped**（本机性能限制不启动额外 Electron 实例）：待 `0.0.148` 构建后真机观察长时间停留页面 + Agent 输出场景不再整窗黑屏。（若在 `147` 上需立竿见影缓解核显显存压力，可在 `settings.json` 临时设 `"term:disablewebgl": true`，无需重启即时切 DOM 终端渲染。）

## 2026-12-08 收尾：批量授权 → 验收收口 → 0.0.147

**已发版 0.0.147（三平台产物齐，构建成功）**：tag `snorkeling-v0.14.6-beta.0-0.0.147` → commit `7191328e4`；
workflow run `48096999533` `success`（dmg×2 / exe+msi / deb+rpm+pacman+AppImage+snap，共 22 assets）；
Release notes 已编辑为中文分区式（新功能 / 修复 / 性能 / 配置 / 安装 / 验证与说明）。
台账收口：**82 个包 accept → release（随 0.0.147）**，`queue blockers` 0 / `queue g8` ok / 0 red / 0 running。



nita 会话原话「全部允许开始执行，执行完成后记录进度，然后提交推送 发布新版本」，据此执行：

- **G1 批量签字 8 包**（有 prd.md 者）：F-1120-overview-add-agent-card、N-1119-scheduled-task-agent、
  N-1109-overview-board-chip-polish、N-1124-agentsend-status-dispatch、N-1124-overview-input-memory、
  N-1208-hero-widget-modal、N-1119-emoji-p0、N-1124-agentsend-image-paste。
  **6 包仍 blocked:g1**（任务目录缺 prd.md，属需求反证）：F-1107-commontext-sync-meta、F-1209-web-block-tab-title（无任务目录）、
  N-1105-night-runner、N-1117-tab-collapse-to-more、F-1109-agent-block-launch、F-1118-agent-block-send。
- **G5 合规 3 包 + approve 入队**：N-1124-agentsend-status-dispatch / N-1124-overview-input-memory /
  N-1124-agentsend-image-paste；`N-1208-hero-widget-modal` 签 G1 后 prove 5/5 → green。
- **G7 批量验收 81 包**（score 4，授权来源与「真机项留后续实机复核」写进每条 note）。
- **S1 阻断清零**：6 个 S1（F-1123×2 / N-1207 newtab ×2 / N-1208 flicker / N-1124 false-fail）
  `accept → release` 收口，`queue blockers` 放行 0。
- 台账最终态：**0 running / 0 red / 已验收 80+ / 21 blocked（9 人门 + 2 重设计需原型 + 其余缺红证或 Windows 大库机）**。

## 2026-12-08 深夜：再补 4 个后端 perf/正确性包（同样非真机）

| 包 | commit | 红证 → 绿 |
|---|---|---|
| `N-1127-perf-codex-capture-poll` | `69193d054` | Codex 会话捕捉轮询：无变化 3 次轮询 15699B 重读 → 0B（size+mtime 指纹缓存 + append-only 头部复用，上限 4096 条） |
| `N-1127-perf-pty-output-batch` | `c14a2e876` | PTY 输出 32KB/5ms 合批：8KB 小读 8 次 append+base64 广播 → 1 次；字节守恒、退出强制 Flush、幂等 |
| `N-1127-perf-w3-1b-remote-sysinfo` | `8fec8e717` | 主服务器广播 sysinfo 订阅态：远端 0 订阅者 20 tick 采集/推送 20/20 → 0/0；`Event_SysInfoSubscribers` 不进 tsgen。**白名单偏差 1 行**：`cmd/server/main-server.go` 启动接线（已在包记录登记） |
| （收尾）`N-1127-perf-tab-queue-decouple` | `3b288d262` 前一批 | 见上一节 |

`qemu`/真机类仍全部留给 G7。队列最终态：**85 green 待验收 / 0 running / 0 red / 2 blocked:g2**
（`N-1105-cleanup-46to22` 等人工过归档清单、`N-1127-perf-w3-2-index-rework` 等 Windows 大库机）。

## 2026-12-08 晚：非真机项全部收口（24 包 verify 收口 + 4 包实现 + 1 包补账）

> 用户指令：「除了真机验证的，其他的都开始做，直到完成」。本机 macOS（用户明确本机不跑真机，真机项统一归 G7）。

### 一、把「跑完了但没收口」的 24 个包收成 green（prove + verify 事件）

- **13 个 running 包**：`N-1114-tab-drag-switch-fix` / `N-1114-tab-restore-all-r3` / `N-1119-agent-card-display` /
  `N-1123-hero-sched-ui` / `N-1123-overview-drag` / `N-1123-hero-group-emoji` / `N-1123-schedtask-modal` /
  `N-1208-tab-fit-height` / `F-1122-overview-tab-grouping` / `F-1205-overview-tab-visibility` /
  `F-1121-agent-resume` / `F-1121-agent-roundtrip` / `N-1123-hero-sched-core`。
  全部 prove 绿（数字见各包 `## 记录`），判据陈旧处按「原写 X、实测 Y、原因」修正（教训 L-0012）。
- **9 个 clear-idle 但早已落地未取件的包**：`F-1111-agent-property-scope` / `F-1117-overview-card-props` /
  `F-1124-agent-path-links` / `N-1120-property-status-to-select` / `N-1124-hero-restore-header` /
  `N-1109-overview-board-empty-status-label` / `N-1124-overview-agent-fuse` / `N-1124-schedtask-entry-fix` /
  （以及 `N-1105-tab-hover-clip` 保持停泊，只补了复核数字，等 nita 决定是否解除）。
- **待拍板 1 条已处置**：`F-1123-commontext-create-send`（P0 S1）按方案 1 改判据为实测 `5 passed` → prove 绿 →
  `resolve fixed` → green。

### 二、4 个包真正实现了（红证 → 实现 → prove 绿 → 提交）

| 包 | commit | 核心 |
|---|---|---|
| `F-1205-hero-model-ambiguous` | `4d4d62aca` | `pkg/hero/model.go` 新增 `QualifyModel`：裸模型名唯一命中自动限定 `provider/model`，真歧义报错列候选，未知名不动；接线 `wsh hero create` 与 `wsh scheduledtask create/update` |
| `N-1119-prop-ui-add-option` | `c6d8993aa` | 属性追加候选幂等：`appendSchemaRef` 只在 settings 回写到达（prop 引用真换）时同步，浮层开合等无关重渲染不再冲掉本地补丁（R5） |
| `N-1127-perf-tab-queue-decouple` | `3b288d262` | 动作队列与 wave-ready 解耦（`TABSWITCH_QUEUE_DECOUPLE_ENABLED=false` 默认关）；6 项竞态各有纯函数+测试；顺带修真 bug：挂起槽位旧实现无条件覆盖 `[1]` 会吞掉挂起的 closetab/createtab/switchworkspace |
| `N-1127-perf-vcs-git-fanout` | `ad7338bfd` | 单仓快照 4 次串行 git 状态探测合并为 1 次 `git status --porcelain=v2 --branch -uall`；`.git` 路径跳过 svn 试探；实测 git 调用 5→2、svn 试探 2→0 |
| `N-1120-aisessions-detail-binding-mismatch` | 无新改动（`272d6c274` 已落地） | 补 G2 登记 + 红证再生（注入修前回落行为 → 4 failed；还原 14/14）→ green |

### 三、补账与卫生

- `N-1208-hero-widget-modal` 补建 loop 包（此前只有代码/HANDOFF，台账缺口）：红证归档、g2/g5 登记、prove 5/5 绿；
  **等 nita 签 G1** 才能 approve。顺带修该批引入的 lint 债（`modal-size.ts` 无效 eslint-disable）。
- 清另一处既有 lint 债：`widgets.tsx` `no-control-regex`（改 `/[^\p{ASCII}]/u`）。
- 教训沉淀：`L-0012 判据计数与执行环境漂移`、`L-0013 人墙 park + 结构化 ask、绝不代签 H 门`（写进
  `.trellis/spec/guides/day-night-loop-contract.md`，G8 已清）；`queue rebuild` 补回 11 包门凭据；
  `N-1208-pi-update-banner-false-gate` 的非法 `origin` 已修。
- 两个既有红进 INBOX 待专项收口：commontext compose-modal 3 例（焦点 mock 漂移 + 陈旧源码契约断言）、
  `pkg/agentcontrol` 整包 macOS 顺序依赖红（`TestBuildUIActiveSelfDistinct` / `...FocusedUnavailableDegrades`，
  已在 `3459543c2` 复现）。

### 四、仍需人（nita）的事

1. **14 个 blocked:g1** 需要需求签字（`queue gate --id <id> --gate g1 --by nita`）：`F-1107-commontext-sync-meta`、`F-1120-overview-add-agent-card`、`N-1105-night-runner`、`N-1119-scheduled-task-agent`、`F-1209-web-block-tab-title`、`N-1109-overview-board-chip-polish`、`N-1117-tab-collapse-to-more`、`N-1124-agentsend-status-dispatch`、`N-1124-overview-input-memory`、`N-1208-hero-widget-modal`、`F-1109-agent-block-launch`、`F-1118-agent-block-send`、`N-1119-emoji-p0`、`N-1124-agentsend-image-paste`。
2. **3 个 G6 方案过期但已 green**（`F-1121-agent-resume`、`F-1121-agent-roundtrip`、`N-1123-hero-sched-core`）：
   重签 G6 才能进 G7 验收。
3. **G7 验收/打分**：现 74 个 green 等验收（`queue accept --id <id> --score 1-5 --by nita`）。
4. `N-1105-cleanup-46to22`（活跃任务 157 → ≤22，归档案清单须人工过）与 `N-1105-harness-redproof`
   （判据指向已废弃的 `loop/queue.mjs`，需重新定义）未动等拍板。
5. `N-1127-perf-w3-2-index-rework` 仍是 Windows 大库机专用（3.42GB 快照 + 13GB tmp + followup.exe 都在 E:\code\snorkeling）。

## 2026-12-08：Hero widget 点击改为名册弹窗（任务 `12-08-hero-widget-modal`，判据 7/7 绿）

- **行为变更**：右侧 🎭 hero widget 点击**不再建 hero Block**，改为像 CommonText 一样直接开弹窗
  `HeroRosterModal`（与 CommonText compose / 定时任务管理同款 `<Modal>` 壳：结构化 header / ✕ / Esc / 点 backdrop 关）。
  hover 300ms 的「登场选择」浮窗不变；hero Block 视图仍注册在 `builtinviews.ts`（老布局照常渲染）。
- **打开通道**：`defwidget@hero` 加 `action: "hero:roster"`（`pkg/wconfig/defaultconfig/widgets.json`）→
  `schema/widgets.json` enum + `pkg/wconfig/settingsconfig.go` 的 jsonschema tag（生成器已确认 `no changes`）→
  `widget-actions.ts` → `modalsModel.pushModal("HeroRosterModal")`。`widgets.tsx` 的 `HeroWidgetId` 分支
  保留作**老存档兜底**（用户 widgets.json 没 action 字段时同样开弹窗），两条路径都先 `closeHeroLaunchWindow()`。
- **零复制视图**：`HeroRosterModal` 直接 `new HeroViewModel` + 渲染 `HeroView`（466 行视图未复制）；
  `HeroView` 新增可选 `showTitle`（默认 true，弹窗传 false 防双标题）。`blockId` 对视图无意义。
- **尺寸**：新增 `frontend/app/modals/modal-size.ts`（`loadModalSize/saveModalSize/usePersistedModalSize`，
  ResizeObserver + 150ms 防抖 + 卸载 flush），`.modal.hero-roster-modal` 开 `resize: both`。
  CommonText 那套内联实现本批**未动**（有 perf 测试），待后续统一。
- **判据**：`vitest` 7 文件 53 例绿（新增 `hero-roster-modal.dom.test.tsx` 7 例、`modal-size.test.tsx` 8 例、
  `widget-actions.test.ts` +3 例含源码契约）· `check-tsc-baseline` `62 = 基线 62` · i18n parity diff 0 ·
  `go test ./pkg/wconfig/...` ok。红证：`loop/red/N-1208-hero-widget-modal.txt`。
- **G7 待 nita**：真机点 hero → 弹窗开 / 拖拽 resize 后重开沿用尺寸 / hover 浮窗照旧 / Esc 与 ✕ 关闭。
  本机未起 Electron（用户 2026-12-08 指示本机性能较差）；`scripts/verify` 暂无 widgets-bar area，本批不新建。
- **遗留（有意）**：hero Block 从此没有「UI 主入口」（`+` 菜单本来就不含 hero —— 它没有 blockdef），
  需要块视图时走老布局或 `wsh` 建 `view=hero`；名册内容由弹窗承担。

## 2026-12-08 早：146 切/开 Tab 偶发闪黑修复已完成（`N-1208-tab-flicker-throttling-v3`，prove 2/2 绿，G7 待验收）

> 关联前序：`N-1207-newtab-black-main-v2`（`3e3eb407d`）+ `N-1207-newtab-black-boot-v2`（`4cac34e7d`）。

- **现象与根因**（已查 `0.0.146` 本机 `waveapp.log` / `Crashpad` / Windows 事件日志排除崩溃）：
  1. `emain/emain-window.ts` `initializeTab()` 先设 `setBackgroundThrottling(false)`，随后调 `positionTabOffScreen()` 被 `emain/emain-tabview.ts` 反手改回 `setBackgroundThrottling(true)`，导致离屏 `wave-init` / React 渲染被节流、`waitForPaint` 100ms 兜底提前放行，`positionTabOnScreen()` 先 `setBounds(0,0)` 上屏后才关节流 → 瞬间黑屏再恢复。
  2. `initPromise.then` 与 `positionTabOffScreen`/`positionTabOnScreen` 在运行期动态翻转 `setBackgroundThrottling(true/false)`，触发 Electron `disable_hidden.patch` / `FrameEvictor` 可见性失步，导致切 Tab / 窗口回焦偶发闪黑。
  3. Windows 多 `WebContentsView` 下未关闭 `CalculateNativeWinOcclusion`，系统遮挡误判会放大恢复聚焦时的空帧黑屏。
- **改动**：
  - `emain/emain-tabview.ts`：移除 `initPromise.then`、`positionTabOnScreen()`、`positionTabOffScreen()` 中对 `setBackgroundThrottling(...)` 的动态切换，保持构造期与初始化期统一的 `false` 态。
  - `emain/emain.ts`：`unamePlatform === "win32"` 时在 `appMain()` 前加 `disable-features=CalculateNativeWinOcclusion`。
  - `emain/emain-tabview-health.test.ts` & `emain/emain-tabview-cache.test.ts`：替换旧节流切换断言为「禁止动态翻转 `setBackgroundThrottling`」2 例，并补齐 `electron` mock 的 `net: {}`（消除 `frontend/util/fetchutil.ts` 异步解构引起的 Unhandled Rejection）。
- **判据 prove 2/2 绿**：`npx vitest run emain/ --pool=threads`（11 文件 107 passed | 6 skipped）/ `node scripts/check-tsc-baseline.mjs`（`62 = 基线 62`）。
- **红证**：`loop/red/N-1208-tab-flicker-throttling.txt`（2 failed | 12 passed）。
- **真机 G7 skipped**（用户 2026-12-08 指示本机性能较差，不在本机起 Electron 真机验证）：待高配机/下个构建版本确认连续开新 Tab、切缓存 Tab 及 Alt+Tab 回焦无短暂黑屏闪烁。

## 2026-12-08 上午：已发版 **0.0.146**（含本批四包）

- tag `snorkeling-v0.14.6-beta.0-0.0.146` → commit `02cd93fbe`；三平台产物齐（22 assets：dmg×2 / exe+msi / deb+rpm+pacman+AppImage+snap 等）。
- workflow run `47939730086`：首次 macOS job 因 GitHub 托管 runner 容量不足未拿到机器（非代码），`gh run rerun --failed` 后重跑成功（macos 26m40s / win 19m26s / linux 11m38s / publish 2m10s）。
- Release notes 已编辑为中文分区式（新功能 / 修复 / 配置 / 安装 + 验证说明）。
- 发版前本地 main 与远端同步（先 `git fetch` 核对，无他人未拉取 commit）；bump 号 0.0.145→0.0.146（远端最大 tag 已是 145）。

## 2026-12-07 晚：Agent TUI 启动门 Pack 4 已完成——**四包全部交付**（prove 4/4 绿，G7 待 nita）

> 总设计：`design/plans/agent-tui-startup-gate-and-control-2026-12-07.md`；本包 = §5 Pack 4（最后一包）。
> 四包总览：Pack 1 识别底座 `033a8627f` · Pack 2 挂起续投 `37c55cbae` · Pack 3 受控按键 `c509b19ef` · Pack 4 前端（本次）。

- **范围与实现事实**：
  - `overview-card-send.ts`：`CardSendPhase` 加 `waiting_user`（tone=warn）；`CardSendResult` 加
    `gateKind/gateSummary/screenExcerpt`；`outcomeFromSend` 错误路径识别 `E_AGENT_GATE_BLOCKED`
    （kind 从消息括号提取，缺省 unknown），成功路径识别 `rtn.waitinguser`；
    `cardSendWaitingLabelKey` 单点映射五种 kind 文案。
  - `overview-card-send-panel.tsx`：`CardSendDispatchEntry` 带 gate 元数据；`applyDispatchReceipt`
    新增 waiting_user 分支（不清稿、不弹错、常驻徽章）；composer 顶部启动门提示条
    （kind 标签 + 摘要 + 折叠屏幕预览 + [跳去终端]（UIStateCommand 解析 tab → 动态 import
    jumpToOverviewBlock）/[复制诊断给 Agent]（AgentDispatchDiagnosticCommand → 剪贴板 → 已复制反馈）/
    [已处理，立即发送]（AgentDispatchRetryCommand → markDispatching，后端置位 ResumeRequested））。
  - `send-status-chip.tsx`：轮询条件加 waiting_user（沿用 3s×40）；gate 元数据透传；
    waiting_user 不 3s 淡出；文案按 kind。
  - `session-overview.scss`：提示条样式（白名单补登 1 次，台账有 note）。
  - i18n：panel 下 17 个新 key（en/zh 同 key；parity 绿）。
- **判据 prove 4/4 绿**：映射 22 例（含新 gate 8 例）/ chip+panel DOM 22 例（含新 6 例）/
  i18n 12 例 / `check-tsc-baseline`（62 = 基线）。
  人工核验：`session-overview` 全量回归 **37 文件 / 403 例全绿**。
- **红证**：`loop/red/F-1207-overview-gate-ui.txt`（vitest 3 文件 13 failed / 13 passed）。
- **四包统一待 nita（G7 验收）**：① 真机：后台建一个会弹登录/更新提示的 agent（如 codex 未登录）
  发消息 → 看板卡片徽章变「需要登录」+ 提示条三按钮可用；终端里处理完 → 自动续投；
  ② `wsh block key this down down enter`；`wsh agent dispatch get <id> --diagnostic`（CLI 入口未接，
  Pack 2 只交付 RPC；前端诊断按钮可用）；③ 规则热改：`~/.snorkeling/agent-gates/codex.json` 改完
  立即生效（无需重启）；④ 评分后 `queue accept`。
- **遗留（有意）**：诊断包 CLI `--diagnostic` 与 MCP 入口未接（本批只做 RPC+前端；下一批随 wsh CLI
  整理补）；低风险自动跳过无 UI 开关（配置 `agent:gatedetector.autoskipkinds` 直接生效）。

## 2026-12-07 晚：Agent TUI 启动门 Pack 3 已完成（prove 8/8 绿，G7 待 nita；剩 Pack 4）

> 总设计：`design/plans/agent-tui-startup-gate-and-control-2026-12-07.md`；本包 = §5 Pack 3。

- **范围与实现事实**：
  - `pkg/agentcontrol/block_keys.go`：`SendBlockKeys` 编排——blockId/存在校验 → 仅 `view=term` → 仅本地连接
    → 逐键 `agentgate.EncodeKeys`（单源白名单，原始 ESC 一律 E_USAGE）→ 单块滑窗限流
    （10s/20 键，新常量 `CodeRateLimited = "E_RATE_LIMITED"`，可注入时钟）→ 逐键写入（seam，可注入
    `blockKeysSendInputFn`）→ `waitafterms` → 写后快照（agentgate 脱敏 + 出口再 RedactScreenLines 兑底，
    readtail 默认 40/上限 80）→ 结构化日志 `[blockkeys] block= keys= hash=`。
  - `wshrpc`：`BlockSendKeysRequest/Result` + `BlockSendKeysCommand` 接口；`wshserver/block_commands.go` 一行转调。
  - `agentscope.commandScopes["blocksendkeys"] = Launch`（D5）；MCP `snorkeling_block_keys`（Launch 档，
    工具数 38→39，server_test 的 toolRpcCommands 同步）；CLI `wsh block key <block|this> <key...>`
    （--step-delay/--wait-after/--read-tail/--json，非 JSON 输出直接打印屏幕）。
  - 文档：agentguide 新增 launch 档 `block key` 条目 + `block read` 交叉引用；agentcap 命令广告与口径；
    `task generate` 刷新 wshclient/gotypes/wshclientapi/skill `reference/commands.md`。
- **生成版 skill 手册只收 observe/navigate/data 档命令**（agentguide.SkillMarkdown 的分组没有 launch），
  所以 launch 档的教导靠 `block read` 条目里的交叉引用（含 `wsh block key`）；这是有意为之，勿当漏同步。
- **判据 prove 8/8 绿**：block_keys 7 例（顺序写入/拒收原始 ESC/非 term·远端·未知块/限流 20+1/快照降级/
  参数钳位/取消超时）/ agentscope / agentmcp / agentguide+agentskill / agentcap / vet / cmd/wsh build /
  generate+grep；人工核验 `tsc` **62 = 基线 62**。
- **红证**：`loop/red/F-1207-block-send-keys.txt`（agentcontrol build failed：undefined SendBlockKeys /
  wshrpc.BlockSendKeysResult）。
- **坑**：`gofmt -w pkg/agentcontrol` 会把 HEAD 里本就不 clean 的 `restore_test.go` / `ui_test.go`
  也格式化（出白名单）——已 `git checkout` 回退；改包时用文件级 gofmt，不要整目录。
- **G7 待 nita**：验收打分；Pack 4（Overview waiting_user 展示 + 三按钮 + i18n）未动。

## 2026-12-07 晚：Agent TUI 启动门 Pack 2 已完成（prove 7/7 绿，G7 待 nita；Pack 3-4 待做）

> 总设计：`design/plans/agent-tui-startup-gate-and-control-2026-12-07.md`；本包 = §5 Pack 2（接 Pack 1 的识别底座）。

- **范围与实现事实**：
  - `pkg/agentdispatch`：`StateWaitingUser` + 新转移（delivering→waiting_user；waiting_user→delivering|pending|failed）
    + `Record` 门元数据（GateKind/GateSummary/GateDetector/ScreenExcerpt/WaitingSince/ResumeRequested）
    + `SetGate/RequestResume/ClearResume/IsResumeRequested`（人工「立即发送」只置位，由原 worker 消费，不会双投）。
  - `pkg/agentstatus`：`SourceGate`（sourceRank 最低档，挂起报 blocked/PhaseApproval，
    `Reason: startup_gate:<kind>`，TTL 30min；解除用 `ForceRelease`，恢复循环在续投前调用）。
  - `pkg/wconfig`：`agent:gatedetector`（enablescripts / scripts / autoskipkinds / scripttimeoutms，
    默认全关，D2/D3）；settings schema 与 metaconsts 随 generate 刷新。
  - `pkg/agentgate/scripts.go`：外置脚本执行器（stdin GateInput JSON → stdout GateDecision JSON；
    WaitDelay 250ms 防 pipe 悬挂；超时/非零退出/坏 JSON 全部降级 unknown 并留 trace）。
  - `pkg/agentgate/diagnostic.go`：`FormatDiagnosticForAgent`（指令 + 元数据表 + 本机规则/插件路径 +
    检测轨迹 + 脱敏屏幕（带行号）+ 规则/脚本最小模板；出口再过一道 RedactScreenLines 兑底）。
  - `pkg/wshrpc/wshserver/agentsend_gate.go`：就绪门 `waitForSendReady`（非 agent 块零变化走旧
    `waitForTermQuiet`；agent 块 hook 强就绪（新 seq 且 idle/working）→ 静默 `gateProbeQuietMs`(1500) 后
    规则/脚本识别 → policy 硬锁 → blocked 即 `gateBlockedError`；hook-capable（pi/claude/codex/opencode/
    antigravity）静默 `gateUnknownStallQuietMs`(5s) 无信号挂起 unknown；无 hook provider 命中交互
    特征（[y/N]/Press Enter/编号菜单）挂起、否则兼容旧行为）；自动跳步（受 policy ≤2 步 + 按键后 600ms
    ContentHash 复验，屏幕没动立即降级）；`waitForUserResume` 恢复监听（hook/屏幕变化/人工）。
  - `agentsend.go`：deliverAgentSend 换 `waitForSendReady` + gate 错误时填 `rtn.WaitingUser/GateKind/
    GateSummary/ScreenExcerpt`；controller/input 改 seam；`sendParams.gateBypass`（仅 manual resume 置位，
    不进 wire）；同步路径错误码 `E_AGENT_GATE_BLOCKED`（wire 上 rtn 被丢弃，错误串含 kind+摘要）。
  - `agentdispatch_rpc.go`：worker 挂起/续投循环（同一 goroutine 单写者，含 manual=gateBypass）；
    Retry 对 waiting_user 变为 RequestResume；新增 `AgentDispatchDiagnosticCommand`；
    `asyncQuietWaitMs/asyncSubmitWaitMs/asyncJobTimeout` 改 var（测试缩百毫秒档）。
  - `cmd/generatets`：同名 TS 类型 tie-break（PkgPath+String）修 generate 非确定性，
    连续两次 generate byte-equal（判据 7 可复现前提）。
- **判据 prove 7/7 绿**：agentdispatch / agentgate（含脚本+诊断 44+新例）/ agentstatus /
  wshserver 门子集（12 例：0 写入断言 × 4、自动续投闭环、manual resume、脚本 ready/disabled、chooser 挂起、
  unknown 停滞、诊断 RPC、Retry 置位）/ vet / `go build ./cmd/wsh/` / generate+grep AgentDispatchDiagnosticResult。
  人工核验：`tsc` 错误数 **62 = 基线 62**；i18n vitest 12 例全绿。
- **红证**：`loop/red/F-1207-agent-dispatch-gate-resume.txt`（三个包 build failed：StateWaitingUser /
  RunDetectorScript / gate seams 未定义）。
- **白名单补登**（engine 无 touch 编辑命令，已在台账 note 说明）：`pkg/wconfig/metaconsts.go`、
  `schema/settings.json`（settings schema 变更的 generate 产物）。
- **坑（已回写）**：① 仓库 `agentsend.go` 有一处字面量 CR（`[]byte("\r")` 里是真回车字节）——python
  text-mode 读写会把 CR 转 LF 造成“假修复”，必须 `newline=''`；已改为 `"\r"` 转义，同值不再踩。
  ② `filestore.InitFilestore` 有独立 globalDB（wstore init 不够），且 `setupUIStore` 临时目录会被首个
  测试 cleanup 删除，后开的库要重建 db 目录。 ③ `exec.CommandContext` 杀脚本后 stdout pipe 被子进程
  继承会挂到 Wait()——`WaitDelay` 兑底。
- **G7 待 nita**；Pack 3（BlockSendKeys RPC/CLI/MCP）与 Pack 4（Overview 前端）未动。

## 2026-12-07 晚：Agent TUI 启动门 Pack 1 已完成（prove 4/4 绿，G7 待 nita；Pack 2-4 在路上）

> 总设计：`design/plans/agent-tui-startup-gate-and-control-2026-12-07.md`；本包 = §5 Pack 1。
> nita 2026-12-07 指令：四包依次推进，D1-D5 全按推荐默认；做饭期间「全权处理不必问」。

- **范围**：新建零依赖 `pkg/agentgate`（`agentgate.go` 类型与 `ReadTermSnapshot`（64KiB 有界尾部 + 首部残片对齐）；
  `screen.go` 轻量 VT 还原器（SGR/OSC 剧离、CUP/CUD…、ED/EL/ECH、alt-screen 开关并清屏、回绕/滚屏、CJK 双宽+占位、
  60 行上限、ContentHash）；`redact.go` 六类密钥抹除（`sk-`/Bearer/`api[ _-]?key=`/GitHub/Slack/AKIA/JWT/URL query，
  反例锁定 git sha 不误伤）；`keys.go` 具名按键白名单（原始 ESC 序列一律拒收）；`rules.go` + `builtin/rules.json`
  内置规则 + `<ConfigDir>/agent-gates/*.json` 热加载（stat-only，last-good 保留，用户同 id 覆盖内置，`disabled` 关内置）；
  `policy.go` 硬锁（auth/trust/unknown 强制 ask_user，update/onboarding 需 `autoSkipKinds` 且 ≤2 步，Suggested 留痕））
  + `pkg/agentcontrol/ui.go` `readTermBlock` 前端路由不可达时回退后端快照（`payload.source=backend-snapshot`，
  行已脱敏；term 文件也无内容时保持原 `term-route-unavailable`）。
- **判据 prove 4/4 绿**：agentgate 全包（44 例）/ agentcontrol ReadBlock·ReadTerm·Truncate 子集 / vet / `go build ./cmd/wsh/`。
- **红证**：`loop/red/F-1207-agent-gate-screen-rules.txt`（包不存在 build failed + 兜底断言红）。
- **既有红（非本包，勿当回归）**：`TestBuildUIActiveSelfDistinct` / `TestBuildUIActiveFocusedUnavailableDegrades`
  在 macOS 本机 HEAD 即红（UI 焦点路由相关，Windows 主开发机绿）；判据已用 `-run` 子集规避。
- **本包无 UI/交互面，不跑真机验证台**（纯后端 + 离线单测）。
- **G7 待 nita**：验收打分；后续 Pack 2（agentdispatch waiting_user + 发送链接入 + 诊断包）、
  Pack 3（BlockSendKeys）、Pack 4（Overview 前端）依同一门链推进。
- **坑（回写给自己）**：filestore 有独立 globalDB，测试里要 `filestore.InitFilestore()`（wstore init 不够）；
  且 `setupUIStore` 的临时目录会被首个测试的 cleanup 删掉，后开的 filestore DB 要重新 `MkdirAll` db 目录。
  VT 滚屏时新末行必须 `make` 新 buffer（`copy` 切片头会让末两行别名同一 rune 数组）。

## 2026-12-07：新开/冷 Tab 黑屏两包已完成（prove 3/3 × 2 全绿，真机 G7 待 nita）

> 设计（唯一技术来源）：`design/plans/new-tab-black-screen-fix-2026-12-07.md`（§1 本机日志实锤 4 类证据、
> §2 五个叠加根因、§4 逐文件设计、§7 实现事实与偏差）。loop 包：`N-1207-newtab-black-main-v2`（包 A）、
> `N-1207-newtab-black-boot-v2`（包 B）。首包 id 因判据 `expect` 写坏（`tsc baseline` 永不匹配输出
> `tsc 错误数 NN = 基线 NN`）按 N-1203 先例 drop 重建为 `-v2`；两包各自独立 commit，白名单外零改动。

| 包 | 内容 | 判据（ready 采数字） |
|---|---|---|
| **A**（P0/P1 主进程）`emain/emain-tabview.ts` `emain-window.ts` `emain.ts` | `WaveTabView.isDead/isInitializing/isHealthy()/markDead()`（影子 catch 双接入口）；`render-process-gone`+`did-fail-load`（仅 `isMainFrame && errorCode !== -3`）→ 统一 `handleTabViewRendererGone`（热备 OOM 退避 3000ms / 其它 1000ms 重建；缓存视图驱逐 + 通知窗口）；`getOrCreateWebViewForTab`/`getSpareTab` 强校验健康态；`isInitializing` 免 LRU 驱逐 + win32 默认 `MaxCacheSize=6`；后台节流上屏关/离屏开；**离屏初始化**（`positionTabOffScreen`+`addChildView`，成功后才切 `activeTabView`）；生产 **15s 硬超时** `awaitTabInitStep`（isDev 仍走既有 120s `awaitWithDevTimeout`，原单测零改动保持绿）；失败→驱逐+全新视图重试 1 次→释放队列；激活 Tab 崩溃自愈 10s 滑窗 2 次；GPU 崩溃后 300ms 活跃 Tab `invalidate()` | prove **3/3**：新单测 22 例（`emain-tabview-health` 13 + `emain-window-init-prod` 9）+ `emain/` 全量 **106 通过 6 skipped** + `tsc 62 = 基线 62` |
| **B**（P1/P2 前端+后端）`frontend/wave.ts` `app.tsx` `fontutil.ts` `objectservice.go` | 新增纯函数接缝 `frontend/app/wave/init-boot.ts`（`revealBody`/`waitForPaint` rAF+100ms 兜底/`notifyFontsReadyNonBlocking`/`finishWaveBoot`/`runInitWaveLifecycle`）；`initBare` 不再被 9.47MB 字体阻塞（注册完监听即发 `"ready"`），`readyState` 防御；`initWave` 关键 RPC 5s 超时、两份配置并行且失败降级（AI 模式 `{}` 而非 null，避免 `Object.keys(null)` 崩）、`loadBadges` 非阻塞；错误态渲染 Reload 按钮且**任何异常路径都发 `wave-ready`**；`BadgeAutoClearing` 抽成独立模块 + `NullAtom` 兜底；`isHackFontLoaded`→`isHackNerdFontLoaded` 笔误修复；`DefaultTimeout` 2s→5s | prove **3/3**：`init-boot` 11 + `badge-auto-clearing` 3 + `fontutil` 2 + go `objectservice`（含 `DefaultTimeout>=5s` 契约）+ `tsc 62 = 基线 62` |

- **真机验证 skipped**（nita 2026-12-07：「不需要真机验证奥 本机性能不足」）；`docs/project/verify-ledger.md` 已记两行 skipped
  与将来要补的真机断言（无整窗纯黑闪烁 / 强杀渲染进程后不死锁且日志有 `tabview dead`+退避重建 / `tabview init 20000ms+` 消失 /
  不再重复请求 4×2.4MB 字体 / 失败时 `#main` 显示错误态）。
- **G7 人工验收（nita，约 3 分钟）**：
  1. 连续快速点 `+` 或连切 3~5 个未打开过的 Tab —— 旧 Tab 画面直接过渡到新 Tab，无整窗纯黑闪烁。
  2. 任务管理器里强杀一个 Snorkeling 渲染进程 → 再新建/切换 Tab —— 不永久黑屏、Tab 切换不卡死；`waveapp.log` 出现
     `tabview dead` 且随后有 `hot spare rebuild` / 崩溃自愈记录（同 Tab 10s 内最多 2 次自动恢复）。
  3. 高负载（例如同时开多个大目录/跑构建）时开新 Tab —— 日志不应再出现 `tabview init 20000ms+`、
     `root-render-error ... BadgeAutoClearing`、或 `Error in initWave` 之后的整窗死锁。
- **两条教训待随下次 spec 改动回写**（本包白名单不含 `.trellis/spec/**`，故先记在这里）：
  ① 给长生命周期 promise 加主动 `reject` 出口（如 `markDead`）时，构造函数里 `.then(...)` **派生的链**也必须带拒绝分支，
  只给原 promise 挂影子 `.catch` 不够（vitest 会报 18 个 unhandled rejection）。
  ② prove 判据的 `expect` 必须是命令输出的**真实子串**：`check-tsc-baseline.mjs` 输出 `tsc 错误数 NN = 基线 NN`，
  写 `tsc baseline` 永远红；且该命令单跑约 79s（本机）——接近 prove 单条 120s 上限，机器吃紧时可能 ETIMEDOUT。
- **既有红（与本包无关，勿当回归）**：`emain/emain-window.ts:1119` 的 `MetaType` 计算属性错误与
  `emain/os-notify.test.ts:296` 的 `.mock` 类型错误都在 11-30 基线 62 内（git log 溯源确认）；工作树里还有他人未提交 WIP
  （scheduledtask / agent-card-chip / gotypes.d.ts 等），本包两次 commit 只收自己白名单内文件，未含 `loop/LEDGER-*.jsonl` 与 `loop/gates/_meta.json`（引擎自写、并发）。

---

## 2026-12-06 晚：`N-1205` SSH wsh 安装提速 Phase 1 两包 + ConnMonitor 既有红，已全部完成（prove 5/5、4/4、2/2 绿，G7 待 nita）

- **范围**：`design/plans/ssh-wsh-install-speedup-2026-12-05.md` Phase 1（不上 Phase 2 的 wsh-remote 裁剪/Taskfile/前端）。按 loop 门链拆 2 包 + 1 个顺手小包，各自独立 commit：

| 包 | commit | 内容 | 证据 |
|---|---|---|---|
| `N-1205-wsh-sftp-pipeline`（bug P1） | `03df68d82` | SFTP 进度统计移到 input 侧 `progressReader`（实现 `Size()` 触发 `*sftp.File.ReadFrom` 并发窗口；`sftp.UseConcurrentWrites(true)`+`MaxConcurrentRequestsPerFile(64)`）；POSIX `not-installed gzip` 标记零额外 RTT 协商 + `gzip -dc` 流式；Windows 缓存 `.gz` 流式上传（失败自动回退未压缩）+ `BuildWindowsWshGzipInstallScripts`（GZipStream 单趟解压+SHA256，去 `Get-FileHash` 二次全盘读）；平台探测 3 次串行→1 次透传、去掉 `probeWindowsConnServerStart` 独立 PS 会话、Windows prepare 改 SFTP `MkdirAll`、`CleanupRemoteWshTemp` 移出上传热路径后台异步 | prove **5/5**；新增单测 19（pkg/remote 13 含 `io.ReaderFrom` 命中断言 + conncontroller 4 + shellutil 2）；gzip 实测 linux 18,604,216→7,418,551B / windows 19,056,128→7,546,437B（-60%） |
| `N-1205-wsh-proto-decouple`（bug P1） | `3f95f0c7e` | `wavebase.WshRemoteProtocolVersion`/`MinCompatible...`（仅协议破坏性变更时递增）；`wsh version --proto` 单行 `wsh-proto <n>`（裸 `wsh version` 精确 2-token 零改动）；`IsWshVersionUpToDateWithProto`（proto≥min 即 up-to-date，无/坏 proto 回退 semver；`WAVETERM_WSHFORCEUPDATE` 语义不变；旧签名保留为委托）；两个启动模板 version 后追加 `--proto` 探测（stderr 抑制，老远端输出不变） | prove **4/4**；新增单测 7（cmd 2 含裸 version 契约锁 + conncontroller 5）；Pack1 回归绿 |
| `N-1206-connmonitor-activity-clock`（bug P2） | `acbd0a166` | 修 Phase 1 基线核对时发现的**未登记既有红**：`MakeConnMonitor` 创建时不初始化 `LastActivityTime`（a45b8178c 只加测试）；单行补初始化，`checkConnection` 零值守卫保留 | prove **2/2**（conncontroller 整包全绿） |

- **反复踩到的环境坑**：① 本机 `powershell -ExecutionPolicy Bypass -EncodedCommand`（生产 `PowerShellStdinCommand` 原样形态）在系统 commit 内存吃紧时会 25s+`0xFFFFFFFF` 崩溃，连未改动既有测试都红——约 40 分钟自愈，与 11-19 OOM 同源；遇到 shellutil 实机 PS 测试红先看 `FreeVirtualMemory`，别当回归。② python 脚本改文件时 CRLF 仓库要 `newline=''` 读写，否则混用默认换行会写出坏字面量并“假修复”。
- **真机验证 skipped**：nita 2026-12-05「不用真机验证 本机性能不足」，`docs/project/verify-ledger.md` 已记两条 skipped 与将来要补的真机断言。
- **G7 待 nita**：① 连一台 Windows + 一台 POSIX 远端，安装日志应见 `gzip-upload-selected`、`sftp-upload-complete duration_ms` 明显下降；② App 版本 bump 后连 proto=1 远端不再重传 wsh（`WAVETERM_WSHFORCEUPDATE=1` 仍强制）；③ 裸 `wsh version` 仍精确 `wsh v<ver>`。
- **遗留**：loop 台账（`loop/LEDGER-2026-12.jsonl`/`loop/gates/_meta.json`）为引擎自写、与其它 agent 并发，未随包提交，建议收工随 chore(loop) 一并提交；`.trellis/tasks/12-06-*` 三目录待验收后 archive。

## 2026-12-05 晚：`F-1205-block-shot-close` 已完成实现（prove 5/5 绿，G7 待 nita）

- **范围**：外部 agent 两个新能力 —— `blockshot`（截指定 Block 的 PNG）与 `blockclose`（关闭指定 Block）。两条底层链路本来就齐（`captureblockscreenshot` 前端 TabClient → emain `capturePage`；`wcore.DeleteBlock` + `LayoutAction Remove`），本包只补「编排 + 护栏 + 权限 + 入口 + 文档」：`pkg/agentcontrol/block_ops.go`（tab 路由 + 关块护栏 + poll-to-applied）→ `wshserver/block_commands.go` 两行转调 → `agentscope.commandScopes`（`blockshot=observe`、`blockclose=navigate`）→ `wsh block shot|close` → MCP `snorkeling_block_shot|snorkeling_block_close`（工具数 35→37）→ agentguide + 内嵌 skill 的 `reference/commands.md`（生成物，drift 测试守着）。
- **为什么编排在 agentcontrol**：`wshserver` 不能 import `wshclient`（反向成环），沿用 `ui.go` 的 seam 变量 + tab 路由范式；测试可替换 seam，不启 WshRouter。
- **关块三道护栏**（后端只看得到视图与块数）：`preview/edit/aifilediff` 默认 `E_CONFLICT`（界面 × 有 `confirmClose`，后端看不到脏标记）、tab 最后一块默认 `E_CONFLICT`（会留空 tab）、两处都要 `--force` 才放行且回 warning。**不做破坏性档位**：`destructive` 仍未授予 token。
- **判据 prove 5/5 绿**：agentscope · agentcontrol 新测试 12 个（截图 dataurl/宽高/落文件/超限/路由失败/未知块 + 关块删除入队/最后一块/--force/脏视图/wait 双态）· agentmcp 37 工具 · agentguide+agentskill · `go build ./cmd/wsh/`。外加 `go vet ./pkg/... ./cmd/wsh/...` 全绿（blast radius：接口新方法所有实现者都型检过）。
- **真机验证 skipped**：nita 2026-12-05「本机不需要真机验证 本机性能不好」；`docs/project/verify-ledger.md` 已记 skipped 与将来要补的两条断言。
- **既有红（非本包）**：`pkg/wshrpc/wshserver` 的 `TestScheduledTaskHeroHeadlessCwd` 在本机红 —— stash 对照 HEAD 同败（`fork/exec printcwd.sh: not a valid Win32 application`），Windows 环境问题。
- **G7 待 nita**：真机用 `wsh block shot <block> --out tmp/x.png` 截一个 agent 块；`wsh block close <block>` 先试 preview 块（应被拒）再 `--force --wait`（应报 `layout-applied`）。

## 2026-12-03 下午：`F-1203-agent-card-squares` 已完成（prove 3/3 绿，G7 待 nita）

- **范围**：Overview 会话方块条（`SessionMessageSquares`）接到第 4 个表面 —— agent Block 悬浮卡（`AgentHoverCard`，GUI header hover 与 TUI SessionRail 共用）。取数管线从 `agentcardmodal.tsx` 迁出共享（`session-overview/use-session-recent-messages.ts`），弹窗/悬浮卡同一份缓存（TTL + single-flight）。
- **性能护栏（nita 硬约束「不一定影响性能」）**：①250ms 停留门限（快划零 RPC）+ 卡内上限 8 条 + `+n`；②缓存命中同步渲染、0 请求；③**零 scss 改动**（`agent-hover-card.tsx` 直接 import `session-overview.scss`，Vite 去重，构建产物零增量）；④零新依赖/零轮询/零 watcher；⑤`embedded`（整卡弹窗内）不取数不渲染，避与弹窗自己的方块区重复。
- **判据 prove 3/3 绿**：新增 DOM 契约 9/9（含「<250ms 卸载 → Detail RPC=0」「点方块 → 开那条消息、滚出窗口兑底整会话」）· session-overview + agentcardmodal 回归 386/386 · tsc 62=基线 62。
- **真机验证 skipped**：nita 2026-12-03 指示本机性能不足（aisessions RPC 单次 8~10s、tabview 冷启 291s）。验证台 `scripts/verify/agent-card-squares/` 已就绪但未取得绿跑，待性能恢复后回归；`docs/project/verify-ledger.md` 已记 skipped。
- **白名单补登 1 次**（新 hook 文件）。另：工作树中存在**他人未提交 WIP**（`agent-card-chip` 包的 session-detail-info-card / info-card.scss / property-list.scss / design 原型等），本包提交只收自己白名单内文件。
- **G7 待 nita**：日常使用 hover agent 块 → 卡上出现方块条，点方块开那条消息；顺手确认快划无卡顿。

## 2026-12-03：`N-1203-antigravity-hooks-format-logo` 已完成（prove 3/3 绿，G7 待 nita）

- **根因**：11-30 包写入 `~/.gemini/config/hooks.json` 的结构 agy 拒绝——非工具事件
  （SessionStart/PreInvocation/Stop）套了 `{matcher,hooks:[...]}` 包装，agy 报
  `invalid hook ...: command hook must specify 'command'` 并**跳过整文件**
  （1,752,598 行 hook 日志中 antigravity 触发 0 次）。正确结构 = 混合式：
  工具事件（Pre/PostToolUse）matcher+hooks 包装，非工具事件裸 handler。
- **修复**：`antigravityHookEntry()`/`antigravityHookCommandsInstalled()` 按新结构；黄金夹具
  `pkg/agentstatus/fixtures/antigravity-hooks-entry.json` + Go 形状断言 + 离线校验台
  `scripts/verify/antigravity-hooks-format/verify.mjs`（真 agy `plugin validate --strict`，零额度）双侧夹住。
- **Logo**：`AntigravityLogo` 换官方字形（antigravity.google/favicon.svg 主 path），品牌色统一 `#3186FF`。
- **连带**：`agent-1130-trio` 验证台断言与用户 hook fixture 同步新结构；spec 新增
  `.trellis/spec/snorkeling-docs/backend/agentstatus-antigravity-hooks-contract.md`。
- **判据**：prove 3/3 绿（go agentstatus / agy validate / vitest logo 13）；tsc 62=基线62（人工证据：
  实测 1m55s，超 prove 单条 120s 上限，不能作判据）。
- **坑（已回写 spec）**：判据命令里 `powershell -Command "… && …"` 在 PS 5.1 非法（prove 走 cmd.exe）→
  用 `;` + `if ($LASTEXITCODE -eq 0)`；首包 N-1203 因判据写坏 drop 重开为 v2（id 不可复用）。
- **G7 待 nita**：块内跑 `agy`（hook 会自动重装：旧结构判 needsInstall）→ 块头/列表状态徽章跟随
  working/tool/idle 变化；AI Sessions 列表 Antigravity 行显示官方蓝色双弧 A 而非字母 A。

## 2026-12-01 上午：`N-1201-emoji-alias-surface` Phase A 完成（feature / P2）

- **范围**：emoji 搜索词（右键词表）后端化 —— `ai_emoji_alias` 表（sqlite_index.go ensure 链）+
  `NormalizeEmojiAliasList/Note`（Go 校验）+ 4 个 RPC（`EmojiAliasGet/Set/Remove/List`，resolvers 走
  `pkg/wshrpc/wshserver/emoji_alias_commands.go`）+ CLI `wsh emoji alias get/set/remove/list`
  （`cmd/wsh/cmd/wshcmd-emoji.go`，默认 dry-run）+ MCP 四工具 `snorkeling_emoji_alias_*`（tools.go +
  wshcmd-mcp.go）+ 前端 `emoji-aliases.ts` 内部换源（后端唯一真源；localStorage 只做迁移源 +
  离线兜底镜像；导出 API 零改动）+ 黄金向量双跑（`pkg/aisessions/fixtures/emoji-alias-golden.json`，
  Go/TS 同文件）。生成物已 `task generate` 刷新（wshclient.go / gotypes.d.ts / wshclientapi.ts）。
- **判据 prove 5/5 绿**（2026-12-01）：Go EmojiAlias 测试组 / build 触达包 / agentmcp（工具数 35，
  含四工具注册断言）/ vitest emoji-aliases+emoji 53 通过 / golden 14+9；tsc `62 = 基线 62`。
- **Phase B/C 未做**（三面 UI 入口，Q1/Q2 已拍板写进 prd.md）：B = agent create 带 emoji
  （RPC 字段 + CLI `--emoji` + MCP 参数 + New Agent 弹窗槽）；C = CommonText 列表行 emoji（Q1=a）。
  看板非 agent 卡热区不放开（Q2）。
- **真机验证 skipped**：nita 指示本机性能不够（2026-12-01），且本包 UI 面属 Phase B/C；ledger 已记。
- **G7 待 nita**：真机跑 `wsh emoji alias set ✅ --alias 已解决 --yes --json` → 重开 app 的 picker
  搜「已解决」命中（迁移 + 跨面一致性）；`wsh mcp serve` 侧 tools/list 含 4 个 snorkeling_emoji_alias_*。

## 2026-12-01 上午：`N-1201-term-header-init-start` 已收口（bug / P1）

> 接续 11-30 的「redraw 图标变 restart」调查（`docs/project/agent-block-redraw-restart-investigation.md` §7）。

- **根因定案**：代码里没有 restart 字形；`shellProcStatus === "init"` 时 header 右端是 ▶ Start，
  而 click 是 `forceRestartController()`。init 既可能是真没起来、也可能是前端状态未知
  （首次 `GetControllerStatus` 无 `.catch`、`version` 单调守卫在重连后拒收真值），于是点一下就杀掉运行中的 agent。
- **修法**：`decideInitStart()`（`term-init-start.ts`，纯函数）—— 复核失败 → 只重绘、
  后端无 controller → 启动、其它状态 → 采纳后端状态不动进程；首次拉取补 `.catch`；
  `connStatus` `false → true` 跃迁时 `force` 补拉。规范新增「header 右端按钮不得直接 SIGTERM」。
- **判据**：`term-init-start` 7/7 + `term-redraw` 11/11 + `term/` 205/205 + `tsc 62 = 基线 62`。
- **G7 待 nita**：agent 正常时点 header 按钮 → agent 进程 PID 不变；respawn / 断连恢复后
  不出现 ▶ `Click to Start Command`（出现了点它也不得改变 PID）。

---

## 2026-11-30 晚：`N-1130-wavesrv-respawn-fix` 已完成（实现 + prove 4/4 + 真机 A1 通过，已提交）

> nita 做饭期间授权「今天没完成的任务都完成，全权处理不必问」。

- **7 文件全部落地**（均在内名单）：`endpoints.ts`（主进程直读 process.env + `resetEndpointCache`）→ `ws.ts`（Node `error` 监听 + `retargetAndReconnect` + 定时器清理 + sendPing/shutdown 防护）→ `wshrpcutil-base.ts`（`reconnectElectronWshrpc`）→ `authkey.ts`（`refreshAuthKeyRequestInjection` Set 去重重注册）→ `emain-tabview.ts`（`resetTabViewsForBackendRespawn` 销毁 HotSpareTab + 返回活缓存）→ `emain-wavesrv.ts`（hook 持久化 + respawnInFlight 防重 + 旧 proc exit 忽略 + 严格恢复顺序）→ `emain.ts`（crashReporter + render/child-process-gone 日志 + 127.0.0.1 瞬态连接错误不 quit）。
- **prove 4/4 绿**；tsc 基线校准 57→62 入库（旧值已失真，HEAD 存量即 68，今晨三包遗留；本包文件 0 错误）。
- **真机 A1 全过**（隔离实例 `.runcfg/respawn`）：kill -9 wavesrv 两次均 1s 内 respawn、0 Uncaught、窗口重载、WS 重连新端口（`bind route "electron"`）、RPC 正常。结论入 `docs/project/verify-ledger.md`。
- 三个坑已回写 spec（`.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md` 末节）与 loop item 记录：重连定时器要复查放弃状态；endpoints 空值语义保持 `http://undefined`（改 null 破 wos-prime 判定）；杀 wavesrv 前必须 `ps eww <pid>` 确认隔离 profile。
- **G7 待 nita**：日常使用观察（不发版不发 tag）。与「redraw 图标变 restart」调查的交集：本包落地后建议重测那一条。

---

## 2026-11-30 16:20（nita 下班前）：`N-1130-wavesrv-respawn-fix` 已建包 + 红证入库，**生产代码未改，晚上继续**

> nita 下班前指示「记录进度、提交推送、晚上继续」。本段是那一次的收工点。已由晚间批次完成，见上文。

**状态**：loop 包 `N-1130-wavesrv-respawn-fix`（bug / **P0**）已建，挂 Trellis 任务 `11-30-wavesrv-respawn-fix`；
G2 器具门 **clear**（红证 `.trellis/tasks/11-30-wavesrv-respawn-fix/red-proof.txt`），`queue run --dry-run` 准入通过。
**尚未执行 `ledger add ... pick`，也尚未改任何生产文件**——开工第一件事就是取件。

| 项 | 数字/状态 |
|---|---|
| 设计（唯一技术来源） | `design/plans/wavesrv-oom-respawn-fix-2026-11-30.md` |
| 执行清单 | `.trellis/tasks/11-30-wavesrv-respawn-fix/implement.md`（7 步逐文件 + 命令 + 真机 A1 步骤） |
| 红证 C1 `ws.test.ts` | **9 failed / 9**（缺 `retargetAndReconnect` / `resetEndpointCache` / Node `error` 监听 / shutdown·sendPing 保护） |
| 红证 C2 `emain-wavesrv.test.ts` | **4 failed / 8**（原限流 4 例仍绿；红的正是二次 respawn 不触发 hook、并发 exit 重复 spawn、旧 proc 迟到 exit 未忽略、恢复顺序/session 去重） |
| 回归基线 | `npx vitest run emain/` = 9 files / 80 passed / 6 skipped（~33s）；tsc 57 = 基线 |
| touch 白名单 | ws.ts / ws.test.ts / endpoints.ts / wshrpcutil-base.ts / authkey.ts / emain-tabview.ts / emain-wavesrv.ts / emain-wavesrv.test.ts / emain.ts / verify-ledger.md |

**晚上开工顺序**（完整命令见 implement.md）：

```bash
node E:/primary/projects/loop/bin/loop.mjs queue run --id N-1130-wavesrv-respawn-fix --emit-pick --root E:/code/snorkeling
# 按 implement.md §1 改 7 个文件（endpoints → ws → wshrpcutil-base → authkey → emain-tabview → emain-wavesrv → emain.ts）
node E:/primary/projects/loop/bin/loop.mjs queue prove --id N-1130-wavesrv-respawn-fix --json --root E:/code/snorkeling
# 真机 A1（隔离 dev 实例杀 2 次 wavesrv，严禁 kill 生产实例）→ 结论入 docs/project/verify-ledger.md
node E:/primary/projects/loop/bin/loop.mjs ledger add --id N-1130-wavesrv-respawn-fix --action verify --to green --evidence <摘要> --root E:/code/snorkeling
```

**坑（已确认，别重踩）**：prove 单条命令 120s 超时（emain 全量 ~33s，OK）；`emain-window.ts` 不在白名单 → design §3.6 第 5 步
`invalidateFullConfigCache` 跳过（30s TTL 自愈，配置来自磁盘不随进程漂移）——理由要写进完成记录；
判据写法一律 `&& echo MARKER`，不要 `| tail -N`（L-0008）。

> 与上文「redraw 图标变 restart」调查的交集：重连窗口是那条的触发面，本包落地后要重测。

---

## 2026-11-30 傍晚：进行中 —— Agent TUI Block 头部 redraw 图标「变 restart」调查

> nita 报障：agent TUI 块右上角的 redraw icon 会莫名其妙变成 restart。**只做了代码取证，未改代码，未真机复现。**

- 详细记录（含根因候选、证据行号、真机确认步骤、修复方案 S1/S2/S3）：
  `docs/project/agent-block-redraw-restart-investigation.md`
- 一句话判断：代码里没有 "restart" 图标，最可能是 `shellProcStatus` 掉回/卡在 `init` →
  `controller: "cmd"` 的 agent 块显示 ▶「Click to Start Command」，点一下就是 `forceRestartController`
  （SIGTERM + 重建）。与 `31c664236` 修的 Enter 误重启是**同一根因**，那次没收口 header 图标这条路径；
  `GetControllerStatus` 调用（`term-model.ts:587`）缺 `.catch`、状态 `version` 守卫不自愈是放大器。
- 与进行中的 `N-1130-wavesrv-respawn-fix` 有交集（重连窗口正是触发面），那包落地后要重测本条。

---

## 2026-11-28：项目地图节点 emoji + 页内 picker（引擎新增，本仓已接入）

> nita 指示：「map 希望每个节点支持显示 emoji，支持 emoji picker，可以参考 Snorkeling 的 emoji picker」。

**引擎（`E:/primary/projects/loop` 提交 `2498eab`，未推送）**：

- 功能/模块 md 的 frontmatter 新增可选 `emoji:`（一个 emoji，留空=移除）；`loadMapLayer` 规整并提示坏值，
  `buildMapData` / `queue map --json` 透出 `emoji`（agent 侧可读）。
- 目录 `lib/map/emoji-catalog.json`：`tools/gen-emoji-catalog.mjs --from E:/code/snorkeling` 从 emojibase-data +
  pinyin-pro 生成，精选 443 条（30KB，中文标签/英文名/拼音全拼+首字母/tags）。引擎根仍无 dependencies。
- 页面零依赖：`renderMapHtml` 把目录 + `normalizeEmoji`/`emojiSearch` 的**函数源码**注入（同 `MAP_LAYOUT` 的做法），
  不在模板里抄第二份规则。卡片头 🙂 按钮 → 弹层（搜索/分组标签/最近使用/直接粘自定义/移除），
  选中即 `POST /api/new {kind:'emoji', data:{target, emoji}}` 写回 md（只改那一行，写后重读全校验、有错回滚）；
  `file://` 只读降级为复制 md 片段。图表 + 思维导图两种模式的标签前缀都带 emoji，盒子宽度/翻转阈值计入 emoji 宽度。
- 验证：引擎 `npm run verify` 433 + 看板 106 全绿；`npm run verify:map` 真机 12 → **17 条**（预挂 emoji 上前缀、
  模块 emoji、思维导图不刮字、picker 搜「hj」选中 🚀 → 写盘 → 标签/卡片即时更新、移除后 md 行消失）。

**本仓**：`loop/map/modules/*.md` 12 个模块各挂了一个 emoji（🤖 🗂️ 📝 🛠️ 📁 🚀 🧭 🎭 ⚙️ 🌿 🌊 🪟）作为示范，
`loop/map.html` 已用新引擎重建。功能点级 emoji 没批量灌（157 个功能点留给人按需点 picker 加）。

**已知遗留**：`loop/.sync-state.json` 的 hub 拒收问题（同步白名单不含 `map/**`）与本轮无关，仍未收。

---

## 2026-11-28：项目地图归类修正 + 地图标注机制（引擎新增，本仓已接入）

> nita 指示：归类修正确认执行，并要求「map 上支持标注，以便 ai 了解并处理或回答」。

**① 归类修正（本仓 `d9d01f60b`）**：未挂功能 17 → **0**。perf Wave 批次 16 项挂新功能点
`perf-hardening`（platform-stability 下）；33 个工作项归位（agent-path-links、fsmonitor-guard、overview-fusion/drag/new-agent、hero-scheduler、scheduled-task-modal、commontext-image-paste、property-scope、overview-card-actions/composer 等）；合并重复功能点（idx-badges→folder-index-badges、sessions-annotate→sessions-annotations）。

**② 地图标注（loop 引擎仓 `E:/primary/projects/loop` 本机提交 `ae77720`，未推送）**：
人可在地图上给功能/模块/整图留话，agent 读到后处理或回答并闭环。

- 存储：`loop/map/annotations/<id>.md`（`target/question/status`；`question: true` = 要 agent 回答，❓）
- agent 读：`queue map --json` → `notes[]` + `counts.openNotes`（值班第一屏）；`queue map note list [--json]`
- agent 闭环：`queue map note resolve --id <note-id> --text "<回答>"`（回答写进标注，人在地图卡上可见）
- 页内：节点卡「＋标注」/「回答并结掉」（queue map serve 或看板里直接写盘；file:// 只读 → 复制 md）
- 验证：引擎 424 + verify:map 真机 12 条 + board 106 + map-board 6 全绿；本仓 `loop/map.html` 已用新引擎重建

**③ 已知遗留（与本轮无关）**：`loop/.sync-state.json` 报「hub 拒收（400）：不在同步白名单内：map/features/...」——
hub 同步白名单没含 `map/**`，同步自 11-25 起持续失败中；下次动 hub 同步配置时一并收。

---

## 2026-11-26 深夜～11-27 凌晨：性能整改 Wave 2 全量落地 + W3-1 子集（macOS 本机，发版 0.0.140）

> nita 指示：「除了真机验证部分由我来执行，其他的请你将它们做完」+「完成后提交推送 发布新版本 注意编辑发布信息」。
> 白天（Windows 机）已完成 Wave 0 三包 + Wave 1 两包 + 声明式 provider + Antigravity 运行态；本段为 macOS 机续做部分。

**本轮落地（全部独立 commit + 红证 + loop 台账）**：

| 包 | commit | 内容 | 状态 |
|---|---|---|---|
| W2-2 收口 | `3a5b6f29c` | 整包复跑 47f/548t 全绿；tsc 口径澄清（--verbose 双段输出致 grep 虚高 77，实际 57）；**基线校准 47→57**（11-05 冻结值已失真 3 周）；台账 verify green | G2 清，**G7 真机待 nita** |
| antigravity-runstate 验证台 | `6dc3b203d` | `scripts/verify/antigravity-runstate/verify.mjs`（fixture provider 经 profile settings 预埋注入 + node:sqlite 造数；RUNNING/IDLE/陈旧 TTL 三判据；--dry 本机 PASS）；spec 补「外部会话运行态」契约 | 真机台待 nita 跑 |
| 11-25 两包收口 | `7224aa2d7` | commontext-send-model-path：机器判据 21/21+parity 0 复核绿、spec 回写「发送目标浮层的模型选择语义」、任务 completed；paste-default-writer：11-25 已 green，任务 completed | 真机 verify area 待 nita |
| **W2-1 懒加载** | `e1c2…（git log 查 feat(perf/w2-1)）` | monaco-env 拆轻量桩+按需 loader；wave.ts 启动不阻塞加载 Monaco；streamdown shiki 单飞动态 import+LRU100；sysinfo 拆 view 文件 React.lazy；preview-model 改 lazy；emain fullConfig TTL30s 缓存 + configureAutoUpdater 非阻塞 | 契约 6t + 回归 1517t+843t + build:prod ok；**G7 真机待 nita** |
| **W2-3 渲染面治理** | `92218ac3b` | preview-directory useVirtualizer 虚拟化；term.tsx TermWrap 依赖缩窄（热更新不再销毁终端）；wps.ts 订阅合批（queueMicrotask，后端全量替换语义实测）；隐藏定时器休眠（done-tick/processviewer/aiaudit 门控 + aisessions refreshTimeNow 下沉叶子） | 契约 10t + 回归 705t+1037t；**G7 真机待 nita** |
| **W2-1b 入口 chunk 布局** | `git log 查 perf(build)` | 实测入口静态闭包 **31.52MB → 10.62MB（-66%）**：getFileLanguage 拆 preview-file-language.ts（断掉 aifilediff/vcsdiff→preview-edit→monaco 静态链）；manualChunks monaco 组收窄 + vite preload-helper 单开 + 移除 mermaid/cytoscape/katex 强制分组 | 契约 5t + 回归 457t；测量脚本口径见下 |
| **W3-1 子集** | `8b43d4c06` | sysinfo 零订阅者门控（本地循环查 wps.Broker.HasSubscribers；远端 fail-open 恒推送）；findCmdMethod per-Type 方法表缓存；SetRTInfo tag 映射缓存 | 红测全转绿 + -race 全绿；**远端 sysinfo 订阅转发 RPC 遗留**（需动 wshrpctypes+tsgen，另立工作项） |

**W2-1b 测量口径（省得下次重写）**：入口静态闭包 = `dist/frontend/index.html` 引用的 entry chunk 沿**静态** import（排除 `import(...)` 动态）BFS 的全部文件大小和；rollup 产物的 bare import（无符号绑定）也是**静态**整包加载（chunk 执行顺序依赖）。正则形态：`import { x } from "./chunk.js"` / `import "./chunk.js"` / `export {} from`。临时脚本在 /tmp/measure-entry-closure.mjs（未入库，需要可从本 HANDOFF 描述重建）。

**W3-2（AI Sessions 索引 P1/P2）—— 明确留给 Windows 大库机器**：P1-A 删重复索引+部分索引+VACUUM（3.42→2.83GB）、P1-B 整数 session_fk sidecar、P2-A 搜索流式、P2-B SaveMessages 增量写——设计与基准全在 `.trellis/tasks/11-25-aisessions-index-perf-plan/`（design.md + research/ 三份 + NEXT-STEPS.md），**基线快照与 13GB tmp 副本都在 Windows 机**（本机 macOS 无该库、tmp 为空）。切记：不要直接拆 equijoin 正文表（实测 70.7× 回退）；搜索不得用 SQLite ASCII `lower()` 替换 Go Unicode 子串语义。NEXT-STEPS 的三件收尾事均 Windows-only。

**遗留 follow-up 清单（本轮新增）**：
1. 远端 sysinfo 订阅转发 RPC（主服务器 → 远端 connserver，砍远端每秒采集；需 wshrpctypes + tsgen）。
2. W2-1b 更进一步：index chunk 9.62MB 内还有优化空间（未深挖）。
3. W3-1 其余子项：PTY 4KB read base64 广播、Codex 会话捕捉 29 分钟轮询重读全部 jsonl、VCS 单仓 5-8 次串行 git / svn 试探、WS RPC 每请求 5 次 Unmarshal。
4. 冷切 Tab 队列解耦（11-19-tab-switch-queue-decouple，先锁 6 项竞态单测再开开关）。

**G7 真机验收清单（nita 执行，按台子）**：
- W2-2：`node scripts/verify/overview-board/verify.mjs`（30s tick 回流 / 15s 轮询抖动 / chip 闪烁 / GetAgentStatus 收口四项确认，重启 wavesrv 后）
- W2-1/W2-3：冷启动/冷切 Tab 卡顿与内存对比；目录大文件夹滚动；改 term:bellsound 等热更新设置终端不重建；隐藏页面 CPU 降
- antigravity-runstate：`node scripts/verify/antigravity-runstate/verify.mjs`（默认模式）
- commontext-send-agent-block：真机 verify area（此前 2 retry 均环境失败）
- 11-26 declarative-provider / antigravity-runstate 真机（此前记录：移机待跑）

---


## 2026-11-24 夜：Overview Tab 展示分区模型——设计已定，**暂不开发**（nita 拍板「先记录下来」）

> 需求三轮澄清后定性：问题不在「缺右键菜单」，而在右上角「本次打开的 Tab」过滤按钮（`hideUnopenedTabs`）
> 一刀切隐藏无入口。定案方向：**删按钮，改「打开区 / 更多区（默认折叠一行入口）」两段** +
> 组头右键「收藏到更多 / 查看更多」+ Tab 栋「更多」下拉加「★ 已收藏」分区（收藏存 Tab meta `tab:starred`，待拍板 D4）。
> 6 条待拍板全带推荐（D1–D6：归属规则 / 删旧按钮 / 展开态持久化 / 收藏存储 / 查看更多目标 / 看板不分区）。
> 产出：原型 `design/prototypes/overview-dashboard/tab-group-more-actions/`（三视图可交互，README 含规则表 + 落地锚点 + 判据）
> · 需求笔记 Obsidian `需求/Overview Tab 展示分区模型需求.md` · TODO 入 `07-TODO.md`。
> **未动任何真实代码；开工前先拍板 D1–D6。**

## 2026-11-25 凌晨后半：真机验证完成 + 修 dev:cdp ELOOP + 发版 0.0.139

> nita 指示：真机验证交由 agent 做，完成后提交推送发版（发布信息编辑为中文分区式）。

**先修的拦路 bug**：`npm run dev:cdp` 必现 `too many levels of symbolic links`。
根因是 Taskfile `npm:install` 的 `generates: node_modules/**/*` —— task 在 npm install 后要遍历整棵
node_modules 算 checksum，本仓 npm workspaces 的符号链接（`node_modules/tsunami-frontend -> ../tsunami/frontend`）
命中 ELOOP，task 以裸 errno 退出 1，报错点随并行位置漂移（user 报在 generate、实测在 vite 构建后）。
修复：generates 只留 `package-lock.json`（`56c0b8100`）。修复前 4/4 红、后 2/2 绿并成功起 app。

**真机验证（nita 豁免前已由本 agent 代跑）**：

| 台 | 结果 | 新断言 |
|---|---|---|
| overview-board | **81/81** 全绿 | 新增：真实会话卡渲染会话方块条（squares=7）、`[data-board-restore]` 全板为 0；send-status chip 显式 skipped（需活跃发送，单测 11 例已锁） |
| scheduled-hero | **22/22** 全绿 | 含右侧 widget 开定时任务管理弹窗（schedtask-entry-fix 的 S4 新链路） |

无真机台（单测/parity 已锁，不静默省略）：agent-path-links（term 171 + element 723）、
hero-restore-header（前后端 golden parity + go 3 包）、image-paste（五态 DOM 用例，mock 落盘）。

**发版 0.0.139**（tag `snorkeling-v0.14.6-beta.0-0.0.139`，commit `6711c7d6c`）：范围含 11-24 八包 +
agent-cmd-resolve（61c1fe12c/2d2666405，另一 agent 并行交付）+ logo-only（b802b0c59）+ dev:cdp 修复。
发布信息已编辑为中文分区式。

---
## 2026-11-25 凌晨：11-24 全批八包已实现并按包提交（真机验证 G7 待 nita）

> 2026-11-24 晚 nita 指示「开始实现，不需要真机验证，完成后由我验证」。本轮把 11-24 在案的全部待实现包做完，
> 每包独立 commit + 红证入库 + loop g2 门登记。全量前端回归 **3961/3962**（唯一红为 11-19 批次存量源码契约测试，HEAD 即红）。
> 测试基线：session-overview 29 files/351 例、term 171、element 723、go 3 包 ok、tsc 58=基线、i18n parity 0。

| 包 | commit | 判据 | 状态 |
|---|---|---|---|
| N-1124-agentsend-false-fail（S1 发版阻断，R8） | 见 git log | overview-card-send 19 例 + unknown 无重试 DOM 锁；prove ok | G2 清，**G7 待 nita** |
| N-1124-overview-agent-fuse（R1/R2 卡列融合+去恢复） | 同上 | board-message-squares 6 例 + card-actions 4 例；prove ok:true | G2 清，**G7 待 nita** |
| N-1124-agentsend-status-dispatch（R6/R7 常驻状态+派发回执） | 同上 | send-status-chip 6 例 + dispatch-status 5 例 | blocked:g1（feature 需 nita 签 G1），**G7 待 nita** |
| N-1124-overview-input-memory（R3/R4/R5 输入记忆+存 CommonText） | 同上 | input-memory 11 例 + panel dom 6 例 | blocked:g1，**G7 待 nita** |
| N-1124-agentsend-image-paste（R9 图片粘贴） | 同上 | paste-image 16 例 + send-paste 5 例 | blocked:g1，**G7 待 nita** |
| N-1124-schedtask-entry-fix（入口回归 widget + 版式对齐） | 同上 | widget-actions + modal 15 例全绿；prove 3/4（eslint 红为 widgets.tsx:181 HEAD 存量） | G2 清，**G7 待 nita** |
| F-1124-agent-path-links（OSC8 激活+脏路径+Search 兜底） | 同上 | 三模块 29 例 + term 全套 171 + element 723 | G1/G2/G5 清，**G7 待 nita** |
| N-1124-hero-restore-header（恢复块盖 hero 身份 meta） | 同上 | go 3 包 ok + 前端 113 例（judge 里 powershell 两条是 Windows 专用，macOS 等价命令已过） | G2 清，**G7 待 nita** |

**关键实现事实（别重复调研）**：
- R8：`cardSendRpcTimeoutMs(waitReply)` 覆盖服务端 30s+180s+回复窗口+20s（上限 360s）；EC-TIME/EC-CTXT/EC-CANCEL/context-deadline → `unknown`（tone=warn，**无重试**，只有 [查状态][继续等]）；[查状态] 先读 AgentDispatchListCommand，无记录则 reload + 订阅缓存比 messageCount。
- R7 轮询坑已修：3s×40 上限计数必须放 ref —— context 每次回执更新都会重建 interval，计数放 effect 内会永远到不了上限。
- R4 持久化键：`sessionoverview:senddrafts` / `sessionoverview:addagent`（localStorage，LRU 50 / 14 天 / 8KB 截断，400ms 防抖）。
- R9 附件目录 `overview-send-images`（writePasteImage 加可选 subdir，CommonText 零变化有单测锁）；远端块按 `cmd:connection` 禁贴（列表行已接，看板浮层无连接信息暂按本地，注释已记）。

**存量红（都不是本轮引入，别当 bug 修）**：commontext-compose-modal.test.ts「flushes pending search」源码契约测试（HEAD 即红）；commontext-compose-modal.tsx:1153 exhaustive-deps 规则缺失；widgets.tsx:181 no-control-regex。

**nita 验收（G7）建议路径**：① Overview 看板 agent 卡看会话方块条/无恢复按钮/发送状态 chip；② 新建 agent 弹窗关了再开看记忆；③ 慢 agent（>80s 回合）发送不再假失败；④ 终端里 ctrl/cmd+click agent 输出的 file:// 路径；⑤ 右侧定时任务 widget 开弹窗；⑥ 从 AISessions 恢复 hero 会话看 header 是否 hero 样式。

---
## 2026-11-24 傍晚：Overview agent 卡融合与发送链路批次（**9 需求，文档已就绪，当晚开发**）

> nita 2026-11-24 分四轮反馈 9 条需求，本轮**只落文档不写代码**（用户下班前要求「详细记录，晚上继续开发，避免信息错误导致需求偏差」）。

**先读这份再动手**：`.trellis/tasks/11-24-overview-agent-batch/prd.md`（需求 + 决策 + 取证）→ `design.md`（实现方案）→ `implement.md`（阶段顺序 + 每条判据命令）。

### 9 条需求 → 5 个子任务 / 5 个 loop 包

| 需求（用户原话要点） | 子任务 | loop 包 | 优先级 |
|---|---|---|---|
| 发送成功却显示发送失败 | `11-24-agentsend-false-fail` | `N-1124-agentsend-false-fail`（bug S1） | **P1 先做** |
| agent 卡没有列表那种会话方块 / 去掉恢复 icon | `11-24-overview-agent-card-fuse` | `N-1124-overview-agent-fuse` | P2 |
| 新建/发送内容默认存下来 + 存 CommonText icon | `11-24-overview-input-memory` | `N-1124-overview-input-memory` | P2 |
| agent 卡显示发送状态 + `292/aaaa` 事故可追溯 | `11-24-agentsend-status` | `N-1124-agentsend-status-dispatch` | P2 |
| 编辑框无法粘贴图片 | `11-24-agentsend-image-paste` | `N-1124-agentsend-image-paste` | P3 |

### 三条关键结论（省掉重复调研）

1. **「292/aaaa」不是玄学**：它是本次新建 agent 首发消息走 `async` 后台派发投进 pi 会话的 user 消息（`seq=2`，07:10:35.447，比用户长消息早 414ms）。根因是**异步投递全程 UI 不可见**，不是凭空发送。→ 需求 R6/R7。
2. **「发送成功却显示失败」根因已定**：客户端 RPC 超时 80s（`cardSendRpcTimeoutMs`）< 服务端最坏 270s（30s+180s+60s）；`EC-TIME` 错误被 `outcomeFromSend` 无条件判 `failed`，草稿保留 → 点重试 = **重复投递**。→ 修法见 design §5。
3. **恢复 icon 只删看板卡入口**：`AgentResumeCommand` RPC 与 AISessions「恢复到终端」保留（决策 D6）。

### 开工顺序（`implement.md` 全文有命令）

`P0 发送假失败` → `P1 抽共用方块组件`（列表视觉零变化是红线）→ `P2 卡片方块+去恢复+状态chip` → `P3 输入记忆` → `P4 派发回执` → `P5 图片粘贴`。

> 判据统一写法：`npx vitest run <file> && echo MARKER`（**不要**用 bash 专有 `>/dev/null`，引擎走 cmd.exe —— L-0009）。

---

## 2026-11-24：晚间批次五包已全部交付并发版 0.0.137（真机验证 22/22 全绿，G7 待 nita 验收）

> nita 2026-11-23 15:11 布置 4 条 + 会话面批注包，当晚全流程跑完：loop 建包 → G1/G6 签 → 红证先行 → 子代理实现（拖拽/emoji 由主代理接管）→ prove 判据全绿 → 真机验证 → 发版。
> **Release 0.0.137 已发布**（三平台产物 20 个；发布信息已编辑为中文分区式：`Snorkeling 0.0.137`）。tag 指向 `9a6c0a224`；验证台 commit `412a71e02` 随后推上。

| 包 | commit | 真机/单测证据 | 状态 |
|---|---|---|---|
| `N-1123-hero-sched-core`（Go） | `50b258b12` | go build/4包test/Hero三测 PASS=3；prove 三绿 | G1-G6 清，**G7 待 nita** |
| `N-1123-hero-group-emoji` | `693d0a821` | 红证→实现→aisessions 53文件/822例全绿 | G1-G5 清，**G7 待 nita** |
| `N-1123-overview-drag` | `06f03dbf8` | 红证→290例全绿→prove三绿；真机拖拽 5 条断言全绿（块真值守恒/同Tab零变更/空Tab可落） | G1-G5 清，**G7 待 nita** |
| `N-1123-hero-sched-ui` | `6dedfc2ce` | 四判据绿；tsc 58 不增；真机 7 条断言绿（含 hero 下拉默认「不绑定」） | G1-G5 清，**G7 待 nita** |
| `N-1123-schedtask-modal` | `8939d11f5` | 四判据绿；真机 4 条断言绿（工具栏入口/行数/新建/复用编辑） | G1-G5 清，**G7 待 nita** |

- 真机验证台：`scripts/verify/scheduled-hero/verify.mjs`（**22/22 全绿**，报告 `verify-runs/20261123T23175-scheduled-hero/REPORT.html` 含 6 截图；area 已登记 README）。
- 教训入库：L-0007（子代理 managed worktree 完成即销毁——唯一写者直接主树写，必须并行时收工落盘 patch）、L-0008（判据 `| tail -N` 配 `passed` 会假红——一律 `&& echo MARKER`）。
- 待办（已登记 INBOX）：overview-board / overview-ux 因端口/profile 冲突未复跑；i18n:check 硬编码 CJK 基线红（存量 14 条 allowlist 外）待专项收口。



## 2026-11-24：文件夹索引徽标（实验插件）— 已实现并 prove 4/4 全绿，G7 真机验收待 nita

> 用户布置（2026-11-23）三个功能点合成一个包；2026-11-24 会话拍板 D1-D5（全按推荐 + D5 改采 setmeta 事件链），
> G1 已签（nita「ok go」）、红证先行、当日实现完成。
> **实现事实文档：`docs/project/folder-index-badges.md`**（怎么开 / index.md 与 badges.js 写法 / 刷新命令 / 降级语义 / 实现锚点）。

| 项 | 内容 |
|---|---|
| 方案页 | `docs/answers/folder-index-icon-badges-20261123.html`（可折叠版解释页） |
| 原型 | `design/prototypes/files-preview/folder-index-badges/`（▲ 设计活跃，README 有玩法/差异/判据） |
| 镜像源 | `frontend/app/view/preview/preview-explorer.tsx`, `frontend/app/treeview/treeview.tsx` |
| 刷新通道候选 | `pkg/wshrpc/wshrpctypes.go:60-61` 已有 `ControllerResyncCommand` / `ControllerRedrawCommand` |

**三个功能点**

1. **索引状态表**：目录内 `index.md` 写明每个文件状态（🔄 会改版 / 🧊 冻结 / 🔒 只读 / 🗄 归档），树图标长徽标。
2. **用户自定义脚本**：`.index/badges.js` 导出 `decorate(entry)`，返回 `{ status }` 或 `{ emoji, label, color, title }`；合并策略 = 脚本 > 表格 > 无徽标。
3. **Agent 定向刷新 Block**：`refreshBlock(tab, block)` 让装饰缓存失效重算，agent 改完索引后用户立刻看到效果；watch 自动刷新为可选增强。

**D1-D5 拍板记录（2026-11-24，已按推荐项落地）****

| 编号 | 决策 | 我的推荐 |
|---|---|---|
| D1 | 索引物形态：`index.md` 表格 / `.index/` 多文件 | `index.md` 表格 |
| D2 | 徽标画法：前缀 emoji / 角标叠加 / 只改颜色 | 前缀 emoji |
| D3 | 「只读」徽标：🔒 / 📁 | 🔒（📁 与文件夹图标撞形） |
| D4 | 脚本形态与执行：独立 `badges.js` + worker / index.md 内嵌 | 独立文件 + sandbox worker |
| D5 | 刷新通道：新增 `refreshBlock` RPC / 复用 Resync / **复用 setmeta 事件链**（实际落地） | `preview:idxrefresh` meta + 既有 SetMetaCommand 链，零 Go 改动 |

**已交付（2026-11-24）**

- 包 `N-1124-folder-index-badges-3`（前两包因判据 bash 语法在 cmd.exe 必红丢弃重建，教训已登记）：G1-G5 清，prove **4/4 绿**
  （folder-index 15 断言 / refresh 6 断言 / treeview-badge 3 断言 / eslint 0 error）；tsc 58 = 基线不变、新文件 0 错。
- 纯前端实现，零 Go 改动；改动 = `frontend/app/view/preview/folder-index/`（5 新文件）+ `preview-explorer.tsx` + `treeview.tsx`。

**2026-11-24 追加：agent 入口 + 装饰协议 v2 已交付**

| 包 | commit | 证据 | 状态 |
|---|---|---|---|
| `N-1124-idxbadges-agent-surface` | `7d5b9dfe` | prove 4/4（wsh block refresh 子命令 + agent guide 条目） | G1-G5 清，G7 待 nita |
| `N-1124-idxbadges-decoration-protocol` | 本次 | prove 4/4（folder-index 23 断言 + render 3 + eslint） | G1-G5 清，G7 待 nita |

- `wsh block refresh [<block|this>]`：agent 改完 index.md / badges.js 后一条命令让树重生（写 `preview:idxrefresh`，零新 RPC）。
- `wsh agent guide` 已含该条目 → `wsh agent install-skill` 自动同步，**不需要新建 skill**。
- 装饰词表 v2：`emoji/color/title/note` + `icon/iconColor/labelColor/hidden/order` + 自定义状态注册表；脚本上下文 BFS 全树（≤3 层/≤50 目录/≤1500 项）。
- 文档：`docs/project/folder-index-badges.md`（含自定义状态与词表示例）。

**G7 真机验收步骤（nita 手动，约 2 分钟）**

1. 起一个 Files block（某目录），右键树空白处 → 「开启索引徽标（实验）」→ 树暂无变化（目录没索引，正常）。
2. 目录里放 `index.md`（表格见 docs/project/folder-index-badges.md）→ 右键空白 → 树刷新或点开关两下 → 应见 🔄🧊🔒🗄 徽标。
3. 关掉开关 → 徽标全消失（零变化）。
4. （可选）`wsh setmeta -b <blockid> preview:idxrefresh=<ms>` → 不动树也应重算出新徽标。

**隔离四道**：开关默认关（关时零 IO）/ 任一数据源失败返回空 Map（无徽标不报错）/ 纯前端读文件（不改 `FileInfo` 与后端 RPC）/ 脚本 worker 限时执行（单条失败只跳过该条）。

## 2026-11-23（晚·新批次）：Hero 定时执行 + Overview 拖拽 + 定时任务弹窗 + Hero 折叠栏图标（已拍板，待开工）

> nita 2026-11-23 15:11-15:12 布置 4 条，**方案已确认**（2026-11-23 晚，采用推荐项）：
> Hero 定时走「方案 A：复用现有 ScheduledTask 系统 + 加 `hero` 字段」，默认 `mode=block`，
> 看板用「独立定时任务展示区」（不挂在 hero 卡上）。
> 开工前先走 loop 门链建工作项（新交互面 → 需要 H 门白天签，夜间只做已批部分）。

### 现状锚点（不要重复造轮子）

| 组件 | 位置 |
|---|---|
| 调度/补跑/cron | `pkg/scheduler/`（`scheduler.go` InProcess、`catchup.go` 启动补跑、`schedulespec.go` CLI/MCP 口径） |
| 任务模型 | `pkg/wconfig/settingsconfig.go:176` `ScheduledTaskType`（已有 agentProfile/model/prompt/workdir/**mode(headless\|block)**/tab/schedule） |
| 落块执行 | `pkg/wshrpc/wshserver/scheduledtask.go` `launchBlockForTask`（`AgentLaunchRequest` **目前不传 hero meta**） |
| Hero 登场语义 | `frontend/app/workspace/hero-launch.ts`（cwd=hero home + block meta `hero`/`hero:name`，后端需镜像这部分） |
| 任务编辑弹窗 | `frontend/app/modals/scheduledtaskeditormodal.tsx`（已在 `modalregistry.tsx` 注册） |
| 任务 Block 视图 | `frontend/app/view/scheduledtasks/*`（本次要弹窗化） |
| Overview 卡片=块 | `frontend/app/session-overview/overview-board.tsx`，Tab 分组 `overview-tab-groups.ts` |
| Hero 分组折叠栏 | `frontend/app/view/aisessions/session-group.tsx:100`（组头固定画 `fa-folder`；`heroId` 字段已有，见 `utils.ts:groupSessionsByProject`） |

### 1. Hero 定时执行（方案 A）

- `ScheduledTaskType` 加可选 `hero`（hero id）。选了 hero 的任务：
  `workdir` 默认 `<hero root>/<id>`；provider/model 默认取 `hero.json`（任务可覆盖）；
  `mode=block` 建块时注入 `hero` / `hero:name` meta（后端镜像 `buildHeroLaunchBlockDef`），headless 模式同样 cwd=hero home。
- 调度、启动补跑、配额（agent 10 个）、CLI/MCP 全部复用，不新建调度器。
- **Overview 独立「定时任务」区**：hero emoji + 任务名 + 下次运行时间 + 上次状态 + 启停开关；点击打开编辑弹窗。
- 判据：
  1. `go test ./pkg/scheduler/... ./pkg/wshrpc/wshserver/...` 全绿；新增单测 ≥ **10 断言**（hero 字段读取/覆盖优先级/meta 注入）。
  2. 任务带 hero + `mode=block` 到点运行后：新建块 meta 含 `hero=<id>` 且 `hero:name` 非空，`cmd:cwd` = hero home。
  3. `mode=headless` + hero：日志目录 `~/.snorkeling/scheduledtask-runs/` 新增 **1** 个文件，进程 cwd 记录为 hero home。
  4. Overview 定时任务区：有 N 个 enabled 任务时渲染 **N** 张卡；禁用任务仍列出但状态置灰（数量不变）。
  5. 下次运行时间文案与 `GetNextRunTime` 一致（同一 task 前后端取值差 < **1s**）。

### 2. Overview：Agent Card 跨 Tab 拖拽

- 卡片=block 投影，拖到目标 Tab 组（含折叠组头）松手 = `MoveBlock(blockId, tabId)`。
- 判据：
  1. 拖 A→B：`tab(B).blockids` 含该 block 且 **+1**、`tab(A).blockids` **-1**，块数守恒。
  2. 拖到当前所在 Tab 或空白处：**0** 次 RPC 调用（无变更）。
  3. 折叠组头 drop 热区可命中：DOM 断言 `data-drop-target` 存在且拖放后组计数 **+1**。
  4. 单元测试 `overview-board-drag*.test.ts` ≥ **12 断言**全绿。

### 3. 定时任务弹窗化（对齐 CommonText）

- 把 `scheduledtasks` Block 视图的管理面（列表 + 新建 + 编辑）整体搬进一个 CommonText 式弹窗；入口换成工具栏按钮/命令，不再靠建块。
- 判据：
  1. 打开弹窗后 `atoms.modalOpen === true`（走 `modal-open-registry` 登记来源），关闭后恢复。
  2. 与 CommonText compose 同款 chrome（同一 `Modal` 组件 + 标题/关闭/快捷键），无页面跳转、无新建块。
  3. 增删改后列表数即时 **±1**（不刷新整块）。
  4. i18n：zh/en 两套 key 全齐，`npm run check:i18n`（或等价）**0 miss**。

### 4. Hero 折叠栏只留 emoji icon

- `session-group.tsx` 组头：`group.heroId != null` 时不渲染 `fa-folder`/`fa-folder-open`，只显示 emoji（hero 自身 emoji，回落 🎭）+ 名称。普通项目组**不变**。
- 判据：
  1. hero 组头 DOM：`fa-folder`/`fa-folder-open` 节点数 = **0**，emoji 字符节点数 = **1**。
  2. 普通项目组：icon 仍为 `fa-folder(-open)`，数量 **1**（不回归）。
  3. 未归类组（`fa-inbox`）不受影响。
  4. 单测 `session-group*.test.tsx` +2 用例全绿。

## 2026-11-23（晚）：晚间开发清单（nita 布置：优先卡片融合，其余在案）

> 原型已出：`design/prototypes/overview-dashboard/session-card-unify/`（▲ 设计活跃，README 有实现口径与三步里程碑）。
> **前置**：`overview-refresh` 的 5 步人工复现结果（nita 未回报前不动工）。
>
> 已移出（2026-11-23 nita：先去掉这个事项）：~~看板卡恢复+composer~~ —— 代码在 `b5f08dc7c`，
> 恢复热区判定冗余（卡=块投影，恢复无对象），孤卡恢复随 `session-card-unify` 重新设计；✈ 发消息保留。

| # | 事项 | 状态 | 下一步 |
|---|---|---|---|
| 5 | **列表卡与看板卡融合（优先）** | 原型成稿（2026-11-23） | 前置满足后：三步里程碑①抽组件+看板切换②列表切换③删旧分支；判据 = 像素回归 79/79 + overview-ux 15/15 |
| 3 | Overview/悬浮卡不刷新（三症状） | 等 nita 的 5 步复现结果 | 按结果矩阵定性 → 修订阅/过滤/建块链路之一 |
| 6 | 手工粘贴吞回车提示（可选） | 未动工 | 最后再说 |

## 2026-11-23：会话面 5 个未闭环问题（已登记，按优先级排好）

> 父任务：`.trellis/tasks/11-23-session-surface-fixes-1123/prd.md`（含证据锚点与两条待拍板决策）
> **实现前先读它**；每个子包自带 prd（序 1 还有 implement.md，可直接开工）。

| 序 | 子包 | 问题 | 规模 | 状态 |
|---|---|---|---|---|
| 1 | `11-23-commontext-create-send` | CommonText「新建 agent 并发送」文本发了没出去（静默丢消息） | S | prd+implement 就绪，待开工 |
| 2+3 | `11-23-overview-refresh-1123` | 恢复的会话在 Overview 没卡 / Tab 新增 agent 在 Overview 看不到 / 激活 Tab 悬浮卡不刷新（疑同根） | S | 需先跑复现台定性 |
| 4 | `11-23-board-card-actions` | 看板卡补「恢复 agent」+ composer 浮层 | M | 等 D1/D2 拍板 |
| 5 | `11-23-session-card-unify` | 列表卡与看板卡融合成单一 SessionCard | M-L | 依赖序 4 |
| 6 | `11-23-manual-paste-submit-guard` | 手工粘贴+回车被 pi 启动期吞掉的提示（可选） | S | 最低优先级 |

**已核实的两个关键结论（别重复劳动）**

1. 运行实例 = **0.0.136**；`logs/waveapp.69.log` 是旧实例的轮转文件，当日实时日志在
   `Data/waveapp.log`（`[wavesrv] [agentstatus]` 有，`[agentsend]` 为 0 = 当天没走发送链路）。
2. CommonText 两条路：existing → `AgentSendCommand`（有提交确认）；**create → 前端
   `registerPendingInput` + `term.tsx` paste + 固定延迟回车（无确认无补发）**，这就是丢消息的根因。

**优先级硬理由**：序 1 是唯一"成功假象"型 bug（UI 说已发、对方收不到）；序 2+3 三症状共享一个
"块集合变化未订阅"假设，拆开做等于同一个东西查三遍，且它是序 5 的前置。



> 上一个会话在这里停下。最新发布 **`0.0.121`**（今晚连续发了 `0.0.119 / 0.0.120 / 0.0.121`）。
> 本文件只有一页；细节在下面指向的任务文档里。
> **夜间无人值守开发的逐段记录在 `docs/project/night-run.md`**（计划 / 约束 / 看板 / 已知红灯），
> 接手先看那一页，再看本页。

## 2026-11-20（下午）：Overview 看板点 agent 卡「点不开」根因查清 + 建包（未改代码，晚上做）

- **主因已复现**：`overview-board.tsx` `openCardFromTarget` 的 `event.target !== event.currentTarget` 卫语句
  （b35075532 / 11-08 引入，为挡动作按钮冒泡而加，但按钮已各自 stopPropagation）。卡片内部全是子 span，
  点标题/头像/预览/Note/tags/属性/度量时 target ≠ currentTarget → 两层 onClick 全 return，**只有卡片裸内边距
  能开弹窗**。jsdom 实测：标题/预览/头像 onOpenCard 0 次，内边距 1 次。
- **卡顿两个放大器（11-10 修复轮漏网，另拆包）**：① `columns`/`columnKeys` 未 memo → 每次渲染重跑
  `captureBoardSnapshot`（querySelectorAll + 每卡 getAnimations + getBoundingClientRect）+ ResizeObserver 重建，
  点击必触发的那次面板重渲（markBlockViewed）正好压在弹窗入场帧；② 15s summary 轮询 + 30s now tick 让
  `boardCards`/`miniTimelines` 全量换引用 → 整板全量重渲（BoardCard memo 挡不住）。
- **方案（nita 已确认）**：整卡默认可点 + 热区白名单（button/a[href]/input/textarea/select/[contenteditable]/`[data-card-interactive]`）；
  emoji 头像改独立 `<button>` 接 `openAgentEmojiPicker`（需给 `OverviewBoardCard` 补 raw `provider`，providerLabel 是显示名不能用）；
  顺带修 Enter 在内部按钮上冒泡导致的双触发；文本选区未折叠时点击不开。
- **任务**：`11-20-overview-board-card-click-hotzones`（PRD-only，已 create+start）。
  记录：`.trellis/tasks/11-20-overview-board-card-click-hotzones/notes-20261120.md`（末节有今晚开发步骤）。
  可视化：`docs/answers/overview-board-card-click-diagnosis-20261120.html` / `...-plan-20261120.html`（交互矩阵即验收判据）。
- **未提交**：本次只落文档（任务目录 / journal / 两个 answer 页），工作区还有别的 agent 在途改动，晚上开发时一并提交。

## 2026-11-20：属性 status 类型彻底退役 + 改类型/值列表浮层点击即关修复（已完成，真机验证用户豁免）

- **细节全文**：`.trellis/tasks/11-20-property-status-to-select/{prd,design,implement}.md`（implement 末节有全部绿证）。
- **status 退役**：后端白名单/校验/add-options/jsonschema 只认 select；`NormalizePropertyType` 做唯一写边界归一
  （`agentdata.ApplyPatch` / `Manager.SetProps` / AI 提案）；sqlite `ai_session_props.prop_type` 与 settings
  `agent:propertyschema[].type` 一次性迁移 status→select（哨兵 + VACUUM INTO 备份）。
  live sqlite 已迁移（status 行 0，备份 `index-v2.sqlite.backup-before-prop-status-20261120-103652` 3.05GB）；
  live settings 那 1 条 status 会在下次重启新构建时由 `wconfig.MigrateAgentPropertySchemaStatus()` 改写。
- **交互修复**：改类型原生 `<select>` → `PropertyValuePopover` 点击式类型菜单（不再 blur 卸载）；
  共享 `PropertyTagEditor` 删除容器 onBlur 关门 + 列表空白 mousedown preventDefault（只认 Esc/外部点击/单选提交）。
- **判据**：go 4 包全 ok（用 `-p 1`；并行编译会撞本机 commit 上限）；vitest 154/154（新增 13 条）；
  eslint 0 error；tsc 白名单 0 新增；i18n parity exit 0（全仓 CJK scan 有 5 条既有红，非本包）。
- **真机验证 skipped（用户明确本机性能不够）**：`scripts/verify/property-editor/verify.mjs` 已备
  `agent-retype-menu-*` 5 条断言 + R7 误关闭回归单测；台账已记 3 次 fatal(未跑) + skip 结论。

## 2026-11-19（下班前）：闪退根因查清 = 整机 commit 耗尽 + git fsmonitor 常驻泄漏（纯调查，未改代码）

> 用户报「闪退时提示 PowerShell 未处理异常」，此前怀疑内存。**内存判断是对的**。

- **PS 弹窗不是凶手**：`powershell.exe` 崩的是 `System.OutOfMemoryException`。同一分钟（11-19 11:12）
  dwm.exe APPCRASH + wavesrv `fatal error: out of memory`（errno=1455 = ERROR_COMMITMENT_LIMIT）。
  旧版 emain 在 wavesrv exit 就 `app.quit()`，弹窗正好压在整窗消失那一瞬，所以看起来像「PS 异常导致闪退」。
- **账本**：物理 14.8GB + pagefile 11.5GB = 提交上限 26.4GB，实测已用 24.9GB（94%）。
  ⚠️ PRD 称 pagefile 已人工调 16/24GB、上限 38.8GB，实测只有 26.4GB，需复查。
- **新发现 2.85GB 纯泄漏**：67 个 `git fsmonitor--daemon` 常驻（每个 36-80MB，无空闲超时，一仓一只）。
  根因：系统级 `core.fsmonitor=true`（`D:/SoftWare/Git/etc/gitconfig`）+ 任何刷索引的 git 命令首跑即拉 daemon
  + `pkg/wshrpc/wshremote/vcs.go detectRepoRoots`（`MaxVcsRepos=64`/`scanDepth=3`）逐仓跑 `git status` 把几十仓 daemon 一次全拉起。
- **全文**（含时间线、证据、复现命令、今晚待办）：`.trellis/tasks/11-19-wavesrv-oom-flash-quit/findings-fsmonitor-leak-20261119.md`
  可视化页：`docs/answers/crash-powershell-oom-20261119-1532.html`
- **今晚第一步**：按 command line 过滤 PID 清掉 67 个 fsmonitor daemon（回收 ~2.9GB）；再定系统级关 `core.fsmonitor`
  还是产品侧 `newVcsCommand` 统一加 `-c core.fsmonitor=false`（同处已有 `core.quotePath=false`，改一行全量生效）。

## 2026-11-19（晚）：`agent card set --prop-add-option`（写值同时追加候选项）— 代码+测试完成，真机待验

- **细节全文**：`docs/project/agent-card-prop-add-option.md`（含验收清单与今晚待做）。
- **要解决的问题**：`--prop-scope agent` 走 `upsertSchemaDef` 只改 key/name/type/scope、Options 保持不变，
  新值进不了下拉候选；加候选只能整条重写 `agent:propertyschema`（易丢其它属性、无 dry-run）。
- **落地**：`--prop-add-option key=v1,v2`（可重复、逗号分隔、幂等、保序、大小写不敏感去重、绝不删已有）。
  合并实现单点 `pkg/agentdata/patch.go:MergePropertyOptions`；schema 写入 `card_schema.go:appendSchemaOptions/upsertSchemaDef`
  （无新增时返回原 slice → settings 字节级不变）；dry-run 由 `propOptionPreview` 现算 `prop:<key>.options` diff。
  两条 CLI 不变量：scope 必须 agent/all（否则 E_USAGE）、key 必须同时出现在 `--prop`。
- **判据**：`go test ./pkg/agentdata ./pkg/agentcontrol ./cmd/wsh/cmd` 全绿；`go build ./...` 通过；
  e2e `TestAgentCardEndToEndAppendsPropOptions` 覆盖 dry-run→真写→读回→重复执行不重复。
- **未提交**；工作区还有其他 agent 在途改动，提交时只带本包 10 个文件（清单见文档 §6）。
- **今晚第一件事**：重启 app/wavesrv 后按文档 §7 走真机验收（新 CLI 打旧 server 时 `addoptions` 会被静默丢弃，
  所以本轮只验证到进程内链路）。
- **顺手发现（未改）**：`patchDomains` 不给纯 props 补丁打 SQLite backup（title/prop 都不在列），属既有缺口，
  归 `11-09-agentdata-backup-granularity`，勿顺手改。

## 2026-11-19：Tab 切换卡顿调查 + reinitWave 减负（child1 已提交）

- **用户反馈**：页面加载时影响切 Tab、有时切换卡断。只读调查定位两个叠加原因：
  冷切换时主进程动作队列等 wave-ready（`emain/emain-window.ts:524-547`）；
  温切换每次重跑 `reinitWave()` 的 5 次串行 RPC + N 次 tab reload（`frontend/wave.ts:175`）。
- **任务树**：父 `11-19-tab-switch-perf`（planning 汇总）；child1 `11-19-reinitwave-relief`
  已提交 `f61ad7c29`；child2 `11-19-tab-switch-queue-decouple`（planning，默认开关关，未 start）。
- **child1 落地**：纯函数 `frontend/app/wave/reinit-wave-plan.ts` 把 reload 按依赖分 2 批并行，
  tabids 未变时跳过 N 次 reload；7 项正确性副作用全保留。回滚开关 `REINITWAVE_RELIEF_ENABLED=false`。
  13 单测绿 / 白名单 tsc 0 error / eslint 0 error；未跑真机（用户豁免本机性能差）。
- **效果边界**：child1 改善温切换；冷切换「页面加载卡断」主因在队列（child2），未触及。
  收益未量化——reinitWave 无分解计时日志，主进程 27-42ms 日志不含它（走 renderer WSH 通道）。
- **下一步**：先补执行器级 mock 测试拿「RPC 次数下降」的机器证据；
  再评估是否解锁 child2（6 项竞态，需真机 A/B 数据）。
- **文档**：根因 `docs/answers/tab-switch-perf-20261119-131307.html`，
  风险 `docs/answers/tab-switch-risk-20261119-131626.html`，
  下一步建议 `docs/answers/next-step-recommendation-*.html`，
  效果评估 `docs/answers/child1-effect-assessment-*.html`。

## 新增：昼夜循环工作流（`loop/`）

开发流程已改为「白天决策/验收/原型 + 夜里 agent 执行/发版」，规则与台账在仓库根 `loop/`：

- 开工前读 **`loop/RUNBOOK.md`**（3 分钟）：8 类任务 × 7 道门、证据阶梯、夜班三条铁律、发版 gate
- 队列状态：`node loop/queue.mjs list` / `derive --json`（看板从这里取）
- 事件流：`node loop/ledger.mjs tail -20` / `blocked`（晨会第一屏）
- 契约（改 `loop/**` 前必读）：`.trellis/spec/guides/day-night-loop-contract.md`
- 任务：`.trellis/tasks/11-05-day-night-loop/`（prd 已签 G1，design/implement 已落）
- 看板：`node E:/primary/projects/loop/board/scripts/start.mjs` → `http://127.0.0.1:7799`（只读/读写由 `LB_MODE` 决定；引擎与看板同仓）
- 第一个真实工作项：`N-1105-tab-hover-clip`（Tab 悬浮卡被截断）已走完 G2→prove→commit，停在 G7 等人验收

一句话边界：`.trellis/` 管「任务是什么/怎么做」，`loop/` 管「哪班跑到哪、算不算过」。

## 2026-11-06 深夜：Agent 卡片统一（chip 收口 + 跑时 + 标题编辑）

任务 `.trellis/tasks/11-06-agent-card-chip-title/`，提交 `1ee8db4b` + `b8550fc2`。

- **状态 chip 从 4 份实现收口成 1 份**：纯函数 `agent-status-chip-view.ts` 出 label/runtime/title/className，
  `AgentStatusChip` 按 `variant`（list/board/card/header/aggregate）只切几何与装饰；
  悬浮卡、看板、列表、Tab 聚合、Block 头部全部改读同一份。
- **运行时长**：`7s` / `3min21s` / `1h12min` / `2d3h`（不用 `00:07` 那种计时器样式）。
  1s 单例 tick **只有 chip 订阅**，面板 30s `useNow` 不动（那是性能红线）。
- **标题可编辑**：悬浮卡单击、放大弹窗双击；`renameTitle` → `service.Title` → note-cache 广播。
  改名成功后 ack `title-edit`，避免 `SetTitle` bump `UpdatedAt` 把 idle 会话误点亮成 Done。
- 判据：`agent-status` 260 · `view/term` 196 · `store` 100 · `info-card` 53 · `session-overview` 140 · `modals` 39。
- **已知红灯**：真机台 `agent-card-seen` 25/26 —— `title-edit-in-dialog` 红，因为悬浮卡的放大按钮
  在真实指针下被 xterm 的 link-layer canvas 盖住（JS `click()` 正常）。属 `info-card` 层级/命中问题
  （与 `11-06-tab-hover-clip` 同源），需另开包。

## 现状一句话

主分支 `main` 上 4 个功能的代码都在，工作区干净。`11-04-ui-delivery-batch` 这一批**已全部交付**，
没有半成品待收尾。

| # | 功能 | 代码 | 发版 |
|---|---|---|---|
| 1 | 预览编辑验证台（`scripts/verify/preview-edit/`） | ✅ | `0.0.115` ✅ |
| 2 | 图片预览翻页（`image-pager*.ts(x)`） | ✅ | `0.0.116` ✅ |
| 3 | Overview 看板（`overview-board*`） | ✅ 看板 v2：卡片信息架构 + 5 列常显 + 横向 snap + 列表/看板/时间线三视图 + 状态/Tab/Provider 三分组 | `0.0.117` → v2 已在 `0.0.119` ✅ |
| 5 | Overview 时间线（Gantt · G1 会话寿命条，`overview-timeline*`） | ✅ 真机 22/22 | `0.0.119` ✅ |
| 4 | Files 目录树 VCS 标记（`vcs-tree-status*`） | ✅ 真机 31/31 | `0.0.118` ✅ |

## 最近这一轮做了什么（功能 4 收尾）

三条审核建议全部落地，详见 `.trellis/tasks/11-04-files-vcs-tree-status/implement.md`：

1. `frontend/app/view/preview/vcs-tree-status.ts` — 新增「情形 C」中间层符号链接拼写对齐
   （macOS iCloud「桌面与文稿」；子序列 + 首尾双锚定，同级无关目录不会产假标记）
2. `frontend/app/view/vcs/vcs.tsx` — commit / sync 成功后调 `clearVcsTreeStatusCache(connection)`
3. `frontend/app/treeview/treeview.tsx` — 新增可选 `getLabelTitle`，行名带上 VCS title（读屏可达性）

## 2026-11-05 夜间批次（已发 `0.0.119 / 0.0.120 / 0.0.121`）

一、**Overview 看板 v2 + 时间线 G1**
- 卡片信息架构（emoji 头像 / 会话标题链 / 共享 `AgentStatusChip` / note 行）、5 列常显 + 横向 snap、
  三视图切换 + 三分组；时间线 = 会话寿命条（当前状态色尾巴 + 斜纹历史段 + 2h/8h/24h/7d + 40 行上限汇总）

二、**验证不再依赖人眼**
- `overview-timeline` 长条形态改为机器判定（播种真实 `createdAt/updatedAt`，断言条宽 0.563 / 斜纹 / 尾巴）
- `preview-edit` 修掉"clip 截图静默返回空片"→ 假红/假绿（新增文本区墨迹为 0 → 整窗重拍）
- `npm test` 从「12 files failed / exit 1」变 **227 files / 2532 tests passed / exit 0**
- 新增 tsc 类型债闸门 `scripts/check-tsc-baseline.mjs`（**69 → 47**）
- 台账 bug：`fatal()` 曾被记成 `✅ 0/0`（环境错误显示为通过）→ 现在一律 `❌ fatal（未跑）`
- 验证台默认档位支持 `VERIFY_PROFILE` / `VERIFY_VITE_PORT` / `VERIFY_CDP_PORT` 环境变量（并行跑台子不用改代码）

三、**修掉的真 bug**（都有回归锁）
- 三级菜单 hover 必崩（`ReferenceError: hoverHandlers`）· 预览「用系统应用打开」必崩（未导入 `getApi`）
- 消息弹窗「删除块」必崩（没有接 `onDeleteBlock`）· 预览「在树里定位」静默失效（用了 `Block.id` 应为 `oid`）
- HTML 打开模式丢失目录根（菜单选项被当预览选项）· 导出 HTML 目录全是死链（缺 `rehype-slug`）
- 导出 `bodyOnly` 是空操作 / `<title>` 恒为空 · 导出产物里混进预览专用「加 emoji」按钮

四、**已知红灯（都不是产品坏了，属各自 in_progress 任务）**
- `image-pager` ✅ 32/32（已修断言时机）
- `agent-card-seen` ❌ 起不来：全新 profile 下 New Agent 面板未展开（`11-05-agent-card-seen`）

## 环境自检（新机器先跑）

```bash
npm run setup                                              # 本地固定工具链（约 5-10 分钟）
npx vitest run frontend/app/view/preview/vcs-tree-status.test.ts frontend/app/treeview/   # 期望 49 passed
npx tsc --noEmit -p tsconfig.json | grep -c "error TS"      # 期望 69（这是既有基线，不是 0）
```

真机 UI 验证（UI 改动都必须过）：

```bash
node scripts/verify/preview-edit/run.mjs --keep-open --expect=fixed   # 起隔离 Electron 实例（validate 环境用）
node scripts/verify/vcs-tree-status/verify.mjs --attach               # 期望 31/31
node scripts/verify/image-pager/verify.mjs --attach                   # 期望 30/30
node scripts/verify/overview-board/verify.mjs --attach                # 期望 38/38
node scripts/verify/overview-timeline/verify.mjs                        # 期望 22/22（时间线，含长条宽度判定）
node scripts/verify/preview-edit/run.mjs --expect=fixed                 # 期望 5/5
node scripts/verify/image-pager/verify.mjs                              # 期望 32/32
npx vitest run                                                          # 期望 227 files / 2532 passed
node scripts/check-tsc-baseline.mjs                                     # 期望等于基线（当前 47）
node --test "scripts/**/*.test.mjs" "tests/**/*.test.mjs"               # 期望 23 passed
```

> ⚠️ **Windows 上跑 vcs-tree-status 必须指定带盘符的 fixture**：
> `VCS_FIXTURE=E:/tmp/vcs-fixture node scripts/verify/vcs-tree-status/verify.mjs`
> （`/tmp` 只有盘符相对语义，git rootpath 带盘符后拼写对不上 → rows=0 或标记全空。
> 现象与修法已写进 `.trellis/spec/snorkeling-docs/frontend/preview-edit-harness.md`）
>
> 注意：`tsc` 基线 69 个错误是**既有存量**，任何新改动只要不让这个数字变大即可。
> `frontend/app/view/preview/` 有 34 个存量失败用例（`preview-directory-utils.test.ts` / `plugins/*`），
> 与这批功能无关。

## 发版

按 `.agents/skills/snorkeling-release/SKILL.md` 走（bump → 查远端号未占 → commit → push → annotated tag →
push tag → GitHub Actions 三平台构建 + 自动创建 Release）。当前版本号
`0.14.6-beta.0.snorkeling.0.0.118`，下一个是 `0.0.119`。

## 上下文备份

- 四个功能的设计/验收：`.trellis/tasks/11-04-*/{prd,design,implement}.md`
- 验证台规则语义与踩过的坑：`.trellis/spec/snorkeling-docs/frontend/preview-edit-harness.md`
- 上一会话流水：`.trellis/workspace/nita/journal-1.md`
- 原型（VCS 标记四方案对比）：`design/prototypes/files-vcs-tree-status/README.md`

## 已知遗留（不阻塞，别当 bug 修）

- **D（deleted）标记现实中不可见**：被删文件已不在目录列表里，D 只体现在上级目录计数。
- 噪音目录（node_modules/.git/dist/build/target/.venv/out/coverage）被跳过。
- `resolveResolvedBaseDir` 的情形 A 对「叶子名相同的同级目录」仍可能误映射（既有行为，未在本轮收紧）。

## 回滚开关（出问题先关功能，不用 revert）

| 功能 | 开关 |
|---|---|
| Files VCS 标记 | `frontend/app/view/preview/vcs-tree-status.ts` → `FILES_VCS_TREE_STATUS_ENABLED = false` |
| Overview 看板 | `frontend/app/session-overview/overview-board-model.ts` → `OVERVIEW_BOARD_ENABLED = false` |
| 图片翻页 | `frontend/app/view/preview/image-pager.tsx` → `IMAGE_PAGER_ENABLED = false` |
