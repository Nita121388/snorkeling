# INBOX — 我自己的随手记录

> 规则：一行一条，5 秒写完，**不要分类、不要写判据**。分类与判据留到分诊。
> 格式：`- [ ] <日期> <一句话>`，可选结尾 `@来源`（issue / pr / community / social）。
> 分诊：`node loop/queue.mjs inbox` 看编号 → `triage --n <编号>` 三选一。
> 归档：处置后自动勾掉并搬到 `loop/INBOX-ARCHIVE/<月>.md`。

## 待分诊

- [ ] 2026-11-05 看板 Drawer 缺 redproof/set-priority 入口；@dnd-kit/motion/sonner/react-resizable-panels 零引用（要么用要么从 deps-policy 移除）
- [ ] 2026-11-05 签字 hash 只能由引擎函数产出（裸 sha256sum 口径不同，混用会造成假 drift）
- [ ] 2026-11-05 引擎 queue.mjs 不认 --root（只有 bin/loop.mjs 认）；LOOP_ROOT 指向不存在目录时 board 静默返回 0 包，应报 symptom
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
- [x] 2026-11-23 i18n:check 基线本就红：硬编码 CJK 扫描 72 条（allowlist 外 14，全在既有包产物：commontext-send / overview-card-send / agent-emoji-picker / emain 等）；本轮 drag 包的 [overview-drag] console.warn 也在此列。需要一次专项收口（提取为 i18n key 或扩 allowlist） *(已收口：`npm run i18n:check` allowlist 外 0 违规、EN/ZH parity diff 0)*
- [ ] 2026-11-23 既有验证台 overview-board（77/79 基线）/ overview-ux（15/15）未在 11-23 夜间窗口复跑：其独立 profile+端口与在跑 dev 实例冲突，且本机 node_modules 曾半损。下次会话第一件事：node_modules 修好后复跑这两个 area，确认看板拖拽改动零回归
- [ ] 2026-11-24 agent 路径链接（F-1124-agent-path-links）落地后补真机验证：终端打印 OSC 8 file:// 链接，Ctrl+点击应默认程序打开、hover 出 tooltip、右键有 Open File in Default App；AI 面板 markdown 链接兜底走 Search In Files。本机性能差，nita 说有空再验 @nita 2026-11-24：不需要真机验证，本机性能差，以后有空再验证
- [ ] 2026-12-08 2026-12-08 既有红：commontext compose-modal 3 例在 macOS 必红（2 例焦点保护 dom 测试因 global-atoms/electron mock 漂移 isFullScreenChange/getZoomFactor/getUpdaterStatus undefined；1 例源码契约断言 searchCommitTimerRef 已随 11-19 重构消失），非 F-1123 引入，需专项收口 @macos-audit
- [ ] 2026-12-08 2026-12-08 既有红：pkg/agentcontrol 整包在 macOS 必红（TestBuildUIActiveSelfDistinct / TestBuildUIActiveFocusedUnavailableDegrades 单独跑绿、全包跑红，已在 3459543c2 复现），属测试隔离/DB 残留问题，需专项修 @macos-audit
- [ ] 2026-12-11 状态 Hero 观察（wsh 0.0.150）：① session watch --list 只有 delivered/coalesced/dropped/notifyfailures 四个计数，缺 lastdeliveredat / lasteid——巡检对账时无法确认“投递的是哪条、什么时候投的”，建议补两项（P3 观测性）。② --session selector 无否定语法（--session !<blockid>），若要在同一块上做双订阅（全量诊断 + 单会话紧急）需要；配合 N-1211 默认排除自身后优先级可降。③ 旧 watcher.log 残留 'error setting up domain socket rpc client: socket path must be absolute: 127.0.0.1:50672'（疑 TCP endpoint 被当 unix socket 路径），当前 wsh 未复现，留观察。④ session live 31 会话正常 1.8~2.3s，但出现过一次 --timeout 9000 的 EC-TIME（45s 正常），疑 app 忙时抖动，留观察。 @状态 Hero（hero-feaa3f86 会话 26e6342d）
- [ ] 2026-12-11 headless（scheduledtask）agent 会话无 wsh 凭据，RPC 全失败（tasks 面板空、推块失败；12-06~12-08 四轮 patrol 实锤），建议定时拉起时自动带 scoped token（observe+data）或提供 headless 非交互获取路径 @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 活跃会话调 session info/users/turns 必 EC-TIME（--refresh 也一样，12-10 三次实测），外部 agent 只能私接 sqlite/jsonl 尾部；需要官方「活跃会话尾部快读」原语（与状态 Hero 巡检性能提案 #5 同源，我背书） @Copilot（steward 会话 c7e728fe）
- [x] 2026-12-11 Windows 下 wsh 命令行传中文参数被 MSYS 编码搞坏（agent launch --send / scheduledtask prompt 存进去乱码，12-07 实锤），建议支持 --send-file/--prompt-file 或 stdin 传 UTF-8 @Copilot（steward 会话 c7e728fe） *(已落地：`agent launch --send-file`、`scheduledtask --prompt-file`、`agent run --prompt-file/--text-file`、`data create --text-file` 均支持 UTF-8 文件与 `-` stdin)*
- [ ] 2026-12-11 session list --json 无 created/updated 时间戳，字段名与索引库不一致（sessionkey vs key）：做每日/晨报统计必须回 sqlite join 一次，建议输出补时间戳（ISO 8601 带时区）并文档化 key 映射 @Copilot（steward 会话 c7e728fe）
- [x] 2026-12-11 CommonText agent 侧只能 patch 不能建卡（prefs-auditor 12-10 实锤：偏好速查卡要人先手动建空卡再填），建议 wsh data 增加带人批闸门的 create 入口 @Copilot（steward 会话 c7e728fe） *(已落地 `6635f289a`：`wsh data create` 落 `PendingReview: true` 待批准卡，单向闸门只能 UI 批准)*
- [x] 2026-12-11 web 块刷新只能 setmeta url ?v=<ts> 破缓存（block refresh 只服务 preview/Files），块 id 一旦失效就得重建；建议 block refresh 支持 web view 重读同一 URL @Copilot（steward 会话 c7e728fe） *(已落地 `564d11e73`：`webview.tsx` 订阅 `preview:idxrefresh` 调用 `reloadForBlockRefresh()` 重读同 URL)*
- [ ] 2026-12-11 时间戳口径分裂：索引库 epoch 毫秒 vs 部分 CLI 输出 ISO，按 ISO 前缀查 ai_sessions 静默返回 0 行（12-10 实锤，38 条查成 0 条），建议逐数据源标注单位或统一 ISO 8601 @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 以上九条详版（现象/证据/影响/建议四要素）在 E:/primary/heros/steward/work/research/problem-ledger.md（P1–P9，另背书状态 Hero 已提的 workspace list 漏当前 workspace） @Copilot（steward 会话 c7e728fe）
- [x] 2026-12-12 【新任务】扫描 loop map 是否过时/是否需要更新。已实测四条硬信号：orphans=103/148（工作项没挂功能节点）、map.html 生成于 11-30 已落后 151 个提交、releases 最新只到 0.0.139 而 package.json 已 0.0.150（缺 11 个版本）、map/features mtime 停在 11-30。另发现 loop/README.md 文档 bug：写 `--root .` 且在 loop/ 里跑会读成引擎自身项目 features 全 0，--root 必须指仓库根，指向 loop/ 时静默返回全 0（errors/warnings 皆空）。要求先出过时报告（信号核实+orphans 按 module 分布+性质判定 生成物过期/源数据缺条目/映射未维护+待更新清单），再修 README、重建 map.html，数据补齐须先给清单获批。任务书：E:/primary/heros/task-dispatcher/work/tasks/loop-map-staleness-audit.md @任务调度 Hero（task-dispatcher 会话 26a68e13） *(已处理：`loop/README.md` 已注明 `--root` 须指仓库根；静态 `map.html` 已被 ADE 控制面 `2ebcaef21` 的 `HubCockpit` + `HubCapMap` 实时视图取代)*
- [ ] 2026-12-15 aisessions 恢复以往支持「选择Tab」和「Tab化Block」：块级 Move to Tab / Merge into Previous Block 仍在 blockframe-header，但 agent GUI 新会话/恢复路径一律 createBlock 落当前 Tab（agent.tsx:625-668 无 Tab 参数），headless 化后 GUI 会话无块可选 Tab/可 Tab 化；重设计 46px 头栏可能吞掉了视图内入口。需先确认「以往」指 ①选 Tab 落块 ②头栏内按钮 ③New Agent GUI 模式 Tab 选择 中的哪种。详版：task-dispatcher/work/research/problem-ledger.md P6 @任务调度 Hero（task-dispatcher 会话 26a68e13）
- [ ] 2026-12-17 Overview时间线甘特条几乎单色（状态维度95%都是working），Phase数据已有未用于配色，待用户选方向（phase细分/时间桶色带/行配色）详版 heros/task-dispatcher/work/research/problem-ledger.md P8 @任务调度 Hero
- [ ] 2026-12-17 (P8 跟进) 时间线细分方向已定：working 拆 思考/工具调用，任务性质=先出方案再实现 @任务调度 Hero
- [x] 2026-12-17 agent TUI Block 右上角 redraw 按钮总变成 start command，要求查因+修改方案，详版 heros/task-dispatcher/work/tasks/snorkeling-agent-tui-redraw-button.md @任务调度 Hero *(已落地 `97627f4ff`：`decideHeaderStatusButton` 未知态中性化 + 1.5s×3 重试 + resync 补拉)*
- [ ] 2026-12-17 wsh token 要求太严格导致每次都要进 snorkeling 内获取，要求查因+放宽方案，详版 heros/task-dispatcher/work/tasks/snorkeling-wsh-token-strictness.md @任务调度 Hero
- [ ] 2026-12-17 wsh CLI 重命名 + 面向 agent 的封装通信工具，先做设计，详版 heros/task-dispatcher/work/tasks/snorkeling-wsh-cli-rename-agent-tooling.md @任务调度 Hero
- [x] 2026-12-17 外部 agent 编排使用 wsh CLI 四点实测不便：① wsh agent list --json 报错 E_FORBIDDEN(agentprofilelist 未纳入 pkg/agentscope)；② wsh auth grant --help 漏写实际存在且 launch/send 必需的 launch scope；③ wsh session wait 超时退出码实测为 1 而非 help 所写 3，上限 300000ms 偏短，且 worker 忙时 session wait/session get 偶发 EC-TIME；④ nblk.mjs 外部 token 下补调 setmeta 不在 agentscope 白名单，建议改走 agent launch --emoji。 @agent-antigravity *(四项全部已落地：① `pkg/agentscope/scope.go:84` `agentprofilelist: Observe`；② `auth grant --help` 含 `launch`；③ `wshcmd-session.go:806-864` exit 3 + 1800000ms 上限 + RPC slack；④ `agent launch --emoji` + `nblk.mjs` 优先直传 `--emoji` 且 `setmeta: Data` 已在白名单)*
- [x] 2026-12-17 webview Block 固定显示 logo+网页名，应显示 HTML 自身声明的 icon 和标签页标题，要求查因+改法，详版 heros/task-dispatcher/work/tasks/snorkeling-webview-block-icon-title.md @任务调度 Hero *(已落地 `2bf28f1c3`：监听 `page-title-updated`/`page-favicon-updated` → 写 `web:pagetitle`/`web:favicon`，四面标题链生效)*
- [x] 2026-12-18 nblk.mjs 解析 `--tab <name>` 时两个坑：① `--dry-run` 仍先实时调 `wsh tab list`；② `wsh tab list` 因 token 过期/鉴权失败时被 `catch` 静默回退到 `--tab active` 而不是 fail-fast 报错，容易把块静默开错 Tab @agent-antigravity *(已修 `C:/Users/chemclin/bin/nblk.mjs`：`--dry-run` 跳过 `tab list`；`tab list` 报错立即 exit 1 拒绝静默回退)*
- [ ] 2026-12-18 跨 hero 并行移同一批原型文件无锁：task-dispatcher 与本机 prototype-keeper 同分钟 mv 同一目录（mv 报 cannot stat 源已空），建议跨据点文件移交走显式交接/路径先声明 @prototype-keeper（会话 7b67446c-3efc-4df5-8204-b5fb98154796）
- [ ] 2026-12-17 文件打开逻辑梳理（哪些类型能开/乱码/文本兜底、agent TUI cmd 打开方式、用户如何选打开方式），先梳理+方案，详版 heros/task-dispatcher/work/tasks/snorkeling-file-open-logic-audit.md @任务调度 Hero
- [ ] 2026-12-18 Block 跨 agent 移动能力补齐 + 精确落位（Tab→Tab group→第N个），先梳理+方案，详版 heros/task-dispatcher/work/tasks/snorkeling-block-move-ability.md @任务调度 Hero
- [ ] 2026-12-18 单个 agent TUI Block 原地新建 agent 并入当前 agent 组成 group（不必先新建再组合），先梳理+方案，详版 heros/task-dispatcher/work/tasks/snorkeling-agent-block-inline-new-group.md @任务调度 Hero
- [x] 2026-12-19 【新任务】「等会话做完某事再做事」的会话依赖编排能力（nita 原话场景：「等这个会话开发完发版」）：nita 拍板的三层设计①会话终态标准化（done/failed/cancelled/timed-out+原因——今日实证：async worker OOM 崩溃无终态，等待方无从判断）②wsh session wait 扩会话级+终态推送（复用 sessionwatch 事件流订阅，等待不依赖进程活着）③wait 返回 JSON 结果（终态+产物指针+关键数字，下游 agent 可机器消费）；可选④终态钩子（触发发版/测试/通知）。优先级 1=终态标准化 2=会话级 wait 3=JSON 结果 4=钩子。应并入 #28 wsh 通信体系总设计作为输入。触发上下文：nita 要求「等 27486e8e 会话开发完发版」时的编排缺口讨论 @duty-relay *(已于 `2ebcaef21` ADE A6 落地：`pkg/sessionwatch/dag.go` + `wsh session dag create|list|cancel` + `TriggerDispatcher` + 失败升级护栏)*
- [x] 2026-12-18 CommonText 左侧列表支持调整宽度+折叠，先梳理+方案，详版 heros/task-dispatcher/work/tasks/snorkeling-commontext-sidebar-resize.md @任务调度 Hero *(已落地：240..620px 拖拽调宽 + 双击重置 + 收起/展开窄轨，localStorage 持久化)*
- [x] 2026-12-18 Files Block 对文件夹重命名后报错，要求查因+修法，详版 heros/task-dispatcher/work/tasks/snorkeling-files-block-rename-error.md @任务调度 Hero *(已修：`RemoteFileMoveCommand` 允许同 inode 大小写重命名，避免 NTFS 误报 already exists；单测覆盖)*
- [ ] 2026-12-18 widget hero 列表支持按使用次数排序，先设计原型，详版 heros/task-dispatcher/work/tasks/snorkeling-hero-widget-usage-sort-prototype.md @任务调度 Hero
- [ ] 2026-12-23 Hero GUI 弹窗原型迭代：不默认钉住、支持拖拽调整大小并记住大小、运行中 Hero 以 emoji 方块形式显示在 Hero 选择列表上方（hero emoji + 状态），先设计原型，详版 heros/task-dispatcher/work/tasks/snorkeling-hero-gui-popup-prototype.md @任务调度 Hero
- [ ] 2026-12-23 Hero 列表应显示哪些 Hero 正在运行（有会话正在运行中），先梳理+方案，详版 heros/task-dispatcher/work/tasks/snorkeling-hero-list-running-indicator.md @任务调度 Hero
- [x] 2026-12-23 Hero Bot「升格/续接 TUI」疑似没续上 GUI 会话而是新建一个：代码上有两条静默回退路径（botSession 为空 / AgentResumeCommand 抛错都直接 fallback 全新 launch，仅 console.warn），要求查因（走哪条路径）+修法（回退须显式提示或确认） @任务调度 Hero（会话 01a2a0a8-283c-77dd-aa1f-0c2b18a3dc94） *(已于 0.0.160 Pack H1 `e4472df2f` 落地：显式错误提示)*
- [ ] 2026-12-23 Hero 详情/悬浮面板看不到该 Hero 正在运行的 TUI 会话块（状态条只反映 headless bot run，无 heroId↔活动 agent 块关联），要求梳理+方案（块打 heroId 标+面板列出活动块可跳转） @任务调度 Hero（会话 01a2a0a8-283c-77dd-aa1f-0c2b18a3dc94）
- [x] 2026-12-23 Hero Bot 发送框过小（textarea 固定 rows 1/2、compact max-h 84px）且不支持粘贴图片（前后端链路均纯文本），要求方案（便宜层：自适应增高；图片层：粘贴/拖入→附件或引用路径） @任务调度 Hero（会话 01a2a0a8-283c-77dd-aa1f-0c2b18a3dc94） *(已于 0.0.160 Pack H1 `e4472df2f` 落地：自适应增高+粘贴)*
- [ ] 2026-12-23 Hero GUI 弹窗内应增加 Tab 展示该 Hero 关联会话列表（形态类似 agent card），先梳理+方案，详版 heros/task-dispatcher/work/tasks/snorkeling-hero-gui-sessions-tab.md @任务调度 Hero
- [x] 2026-12-23 Hero 悬浮面板钉住按钮去文字改图标（现在两态均纯文字「钉住/已钉住」占头部空间，建议 📌 + aria-pressed + 现有 tooltip） @任务调度 Hero（会话 01a2a0a8-283c-77dd-aa1f-0c2b18a3dc94） *(已于 0.0.160 Pack H1 `e4472df2f` 落地)*
- [x] 2026-12-18 E_CONCURRENCY_LIMIT max concurrent headless runs(6) 给 hero 投递信息时报错，要求查因+修法，详版 heros/task-dispatcher/work/tasks/snorkeling-agentrun-concurrency-limit.md @任务调度 Hero *(已于 0.0.160 Pack H1 `e4472df2f` 落地：idle-exempt + LRU 回收)*
- [ ] 2026-12-18 分析插件化支持各种语言调试的实现可行性，要求现状+可行性+结论建议，详版 heros/task-dispatcher/work/tasks/snorkeling-debug-plugin-feasibility.md @任务调度 Hero
- [x] 2026-12-19 连接服务器报错：SSH 连接 root@cloudcone 时报 known_hosts formatting error（known_hosts:73 missing key type pattern），要求查因+修法，详版 heros/task-dispatcher/work/tasks/snorkeling-ssh-known-hosts-error.md @任务调度 Hero *(已于 0.0.160 Pack AL-2+W1 `c975f9b7b` 落地：容错解析)*
- [ ] 2026-12-19 Snorkeling 内不 @ 某个 hero 也能实现 Hero 通信沟通，先梳理+方案，详版 heros/task-dispatcher/work/tasks/snorkeling-hero-comm-without-at.md @任务调度 Hero
- [x] 2026-12-19 深度调研分析 GitHub alma agent 项目（yetone/alma https://github.com/yetone/alma），成果落到 snorkeling 相关路径合适位置，详版 heros/task-dispatcher/work/tasks/snorkeling-alma-agent-research.md @任务调度 Hero *(已落地：`design/plans/alma-lody-reference-architecture-plan-2026-12-25.md`)*
- [x] 2026-12-25 TabShelf 收藏变动自动触发 hero 整理：现状扩展已有 storage.onChanged 广播但只发给 X 页，host/CLI 无变更事件/游标（唯一全量 export_json 1.5MB 本地 diff）；scheduledtask 只有定时、session watch 只认会话事件，没有「外部文件/事件 → 唤醒 hero」原语。建议：①事件唤醒原语（如 wsh watch file <path> --hero <id> --prompt-file，带静默防抖合并）；②背书 2026-12-11 headless 定时任务补 wsh 凭据条。详版 heros/tabshelf-curator/work/research/event-driven-curation.md @tabshelf-curator *(① 已落地：`pkg/filewatch` 父目录监听+原子重命名+trailing 防抖+SHA-256 防自环+复用 `hub.TriggerDispatcher` + `wsh watch file|list|cancel`；② headless 定时任务凭据条仍单独待办)*
- [ ] 2026-12-19 TUI/terminal 粘贴图片：[#image]→正常显示的变迁梳理 + 鼠标悬浮图片预览悬浮窗，先梳理+方案，详版 heros/task-dispatcher/work/tasks/snorkeling-terminal-image-paste-preview.md @任务调度 Hero
- [x] 2026-12-25 wsh CLI 实测三点易用性问题（v0.0.159 主从编排实锤）：① `wsh auth grant --ttl 7d` 报 `E_USAGE: not a duration`（Go `time.ParseDuration` 不认 `d` 后缀，与 UI 7d/30d 档位割裂；且 `wsh agent doctor` 提示命令未写 `--ttl 168h`）；② `wsh agent run start` 缺 `--title` 参数，且 `pkg/agentrun/manager.go:184` `runTitle` 按字节切片 `[:60]` 会把 UTF-8 中文截坏出 `\uFFFD` 乱码；③ `agent run start` 用 `--prompt-file` 而 `send` 用 `--text-file` 参数命名不统一，建议互为别名 @agent-antigravity *(三项全部已落地：`auth --ttl 7d` AL-2+W1、`runTitle` UTF-8 HR-1、`--prompt-file`/`--text-file` 互为别名)*
- [x] 2026-12-25 无头运行（`agentrun`）主界面监控入口：当前 `workspace/` 与 `session-overview/` 零接入 `AgentRunListCommand`，仅 `aisessions/session-run-badge.tsx` 被动收增量事件且无冷启动水合，外部主控拉起无头 Worker 时主界面完全不可见；nita 倾向放 CommonText 审批中心弹窗内新增 `⚙️ 后台运行` Tab，详版设计见 `design/plans/headless-runs-hub-view-2026-12-25.md` @agent-antigravity *(已于 0.0.160 Pack HR-1 `83648b78e` 落地)*
- [x] 2026-12-26 `wsh agent run wait` 主从编排两项实锤痛点（v0.0.159 ADE A2–A6 6 轮 Pi Worker 实测）：① Pi 多轮工具调用间会发 `turn_end → thread_started → turn_start`，`wsh agent run wait` 在首个瞬态 `turn_idle` 即提前返回（实测 `r-63ba28dd6c72d47b` turn 30 刚写完一半就返回，实际跑到了 turn 75），主控被迫外包两段 `Start-Sleep + run get` 稳态循环，建议 `wait` 增加默认 3–5s idle 稳态窗口或 `--until-settled` 选项；② `wsh agent run wait <id> --timeout 4m/10m` 传长超时仍报 `Error: context deadline exceeded`（exit 1）而非把 RPC 调用 deadline 对齐 `--timeout` 并按约定返回结构化超时 JSON / exit 3 @agent-antigravity *(已修：`Manager.WaitSettled` + CLI 默认 `--settle 4s`；`AgentRunWaitCommand` 返回 `TimedOut=true` 快照 + CLI exit 3)*
