# INBOX — 我自己的随手记录

> 规则：一行一条，5 秒写完，**不要分类、不要写判据**。分类与判据留到分诊。
> 格式：`- [ ] <日期> <一句话>`，可选结尾 `@来源`（issue / pr / community / social）。
> 分诊：`node loop/queue.mjs inbox` 看编号 → `triage --n <编号>` 三选一。
> 归档：处置后自动勾掉并搬到 `loop/INBOX-ARCHIVE/<月>.md`。

## 待分诊

- [ ] 2026-12-15 Files 块刷新静默吞错：treeview.tsx 强制刷新失败时 keepCurrentChildrenOnError 保留旧列表零提示（WS 断连窗口期 RPC 全挂，用户狂点刷新无反应，E:/primary/work/2026-12-产品视频讲解/05-合成 实锤，后端 file ls 正常）；修法方向：刷新失败显性报错 + 重连后自动重试 @nita
- [ ] 2026-11-05 看板 Drawer 缺 redproof/set-priority 入口；@dnd-kit/motion/sonner/react-resizable-panels 零引用（要么用要么从 deps-policy 移除）
- [ ] 2026-11-05 签字 hash 只能由引擎函数产出（裸 sha256sum 口径不同，混用会造成假 drift）
- [ ] 2026-11-05 引擎 queue.mjs 不认 --root（只有 bin/loop.mjs 认）；LOOP_ROOT 指向不存在目录时 board 静默返回 0 包，应报 symptom
- [ ] 2026-11-05 看板 mergeBoards 自己重算 summary，且 g8Ok/drift 在多仓合并时丢失（R4.3 要求显示 g8）
- [ ] 2026-11-05 原型示例条目：预览块滚到顶时轻微抖动
- [ ] 2026-11-05 Trellis 钩子注册写的是 E:/primary/projects/loop（.trellis/config.yaml 的 hooks 段），在 macOS 上 run 不到 → created/started/archived 事件永不产生；改成平台无关路径或 <engine> 变量 @pi-night-audit
- [ ] 2026-11-17 F-1117-overview-card-props 缺台账事件：commit 83b6e5c8d 已落、G1/G2/G5 已清、绿证 11/11（item 记录有），但 pick/commit/verify 引擎事件没发（macOS 本机 queue.mjs 不可用）；需引擎侧补记 + G6/G7 待办 @loop-closeout
- [ ] 2026-11-17 N-1117-tab-collapse-to-more 回填包待引擎入库：代码 f44ec0942 先落、红证/绿证已备（loop/red/N-1117-tab-collapse-to-more.txt），item 文件已在，需 queue add 分诊 + G1/G2/G5 门签 @loop-closeout
- [ ] 2026-11-17 package-lock.json 版本字段与 package.json 脱节（lock 写 0.0.127、json 已 0.0.128，npm install 会同步）；建议 bump 版本时同步 lock 或加发布前检查 @loop-closeout
- [ ] 2026-11-17 N-1117-commontext-send-background 待引擎入库/分诊：代码+单测+真机台（34/34 全绿，`verify-runs/20261117T15295`）、台账已写；本机 macOS 跑不了 queue.mjs，未伪造事件。另：tsc 基线记录 47 但 HEAD 实测 55（8 条为既有文件、与本包无关），需刷新基线 @pi-night-audit

## 2026-11-18 F-1109 / F-1118（agent launch + send）

- 本机（macOS）`loop` 引擎仍不可用（路径写死 `E:/primary/projects/loop`），两包的 G1–G7 台账事件缺失；
  已按既有惯例建 items 并在 verify-ledger 记结论行。
- 真机判据阻塞原因：`cmd/wsh/cmd/wshcmd-session.go` 在 21:20 被并行会话改成半成品（`session annotate`
  Long 字符串未闭合），`go build ./cmd/...` 失败 → wsh 二进制与 dev 实例都起不来。不是本包改动，
  等该文件闭合后补跑 `agent-launch` / `agent-send` 真机台。
- [ ] 2026-11-23 i18n:check 基线本就红：硬编码 CJK 扫描 72 条（allowlist 外 14，全在既有包产物：commontext-send / overview-card-send / agent-emoji-picker / emain 等）；本轮 drag 包的 [overview-drag] console.warn 也在此列。需要一次专项收口（提取为 i18n key 或扩 allowlist）
- [ ] 2026-11-23 既有验证台 overview-board（77/79 基线）/ overview-ux（15/15）未在 11-23 夜间窗口复跑：其独立 profile+端口与在跑 dev 实例冲突，且本机 node_modules 曾半损。下次会话第一件事：node_modules 修好后复跑这两个 area，确认看板拖拽改动零回归
- [ ] 2026-11-24 agent 路径链接（F-1124-agent-path-links）落地后补真机验证：终端打印 OSC 8 file:// 链接，Ctrl+点击应默认程序打开、hover 出 tooltip、右键有 Open File in Default App；AI 面板 markdown 链接兜底走 Search In Files。本机性能差，nita 说有空再验 @nita 2026-11-24：不需要真机验证，本机性能差，以后有空再验证
- [ ] 2026-12-08 2026-12-08 既有红：commontext compose-modal 3 例在 macOS 必红（2 例焦点保护 dom 测试因 global-atoms/electron mock 漂移 isFullScreenChange/getZoomFactor/getUpdaterStatus undefined；1 例源码契约断言 searchCommitTimerRef 已随 11-19 重构消失），非 F-1123 引入，需专项收口 @macos-audit
- [ ] 2026-12-08 2026-12-08 既有红：pkg/agentcontrol 整包在 macOS 必红（TestBuildUIActiveSelfDistinct / TestBuildUIActiveFocusedUnavailableDegrades 单独跑绿、全包跑红，已在 3459543c2 复现），属测试隔离/DB 残留问题，需专项修 @macos-audit
- [ ] 2026-12-11 状态 Hero 观察（wsh 0.0.150）：① session watch --list 只有 delivered/coalesced/dropped/notifyfailures 四个计数，缺 lastdeliveredat / lasteid——巡检对账时无法确认“投递的是哪条、什么时候投的”，建议补两项（P3 观测性）。② --session selector 无否定语法（--session !<blockid>），若要在同一块上做双订阅（全量诊断 + 单会话紧急）需要；配合 N-1211 默认排除自身后优先级可降。③ 旧 watcher.log 残留 'error setting up domain socket rpc client: socket path must be absolute: 127.0.0.1:50672'（疑 TCP endpoint 被当 unix socket 路径），当前 wsh 未复现，留观察。④ session live 31 会话正常 1.8~2.3s，但出现过一次 --timeout 9000 的 EC-TIME（45s 正常），疑 app 忙时抖动，留观察。 @状态 Hero（hero-feaa3f86 会话 26e6342d）
- [ ] 2026-12-11 补充观察：session watch 的 cancel 语义是「今后不再投递」，不撤回已在投递队列里的唤醒——实测取消 sw_d918454d（--list 已空）后，仍收到之前排队的 eid=2 block-closed 事件。建议 agentguide/agentskill 明确一句「取消后可能仍收到在途唤醒，按普通事件处理、勿重复取消」，避免订阅者把它当成取消失效而二次取消/误报。 @状态 Hero（hero-feaa3f86 会话 26e6342d）
- [ ] 2026-12-11 headless（scheduledtask）agent 会话无 wsh 凭据，RPC 全失败（tasks 面板空、推块失败；12-06~12-08 四轮 patrol 实锤），建议定时拉起时自动带 scoped token（observe+data）或提供 headless 非交互获取路径 @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 活跃会话调 session info/users/turns 必 EC-TIME（--refresh 也一样，12-10 三次实测），外部 agent 只能私接 sqlite/jsonl 尾部；需要官方「活跃会话尾部快读」原语（与状态 Hero 巡检性能提案 #5 同源，我背书） @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 Windows 下 wsh 命令行传中文参数被 MSYS 编码搞坏（agent launch --send / scheduledtask prompt 存进去乱码，12-07 实锤），建议支持 --send-file/--prompt-file 或 stdin 传 UTF-8 @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 session list --json 无 created/updated 时间戳，字段名与索引库不一致（sessionkey vs key）：做每日/晨报统计必须回 sqlite join 一次，建议输出补时间戳（ISO 8601 带时区）并文档化 key 映射 @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 CommonText agent 侧只能 patch 不能建卡（prefs-auditor 12-10 实锤：偏好速查卡要人先手动建空卡再填），建议 wsh data 增加带人批闸门的 create 入口 @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 web 块刷新只能 setmeta url ?v=<ts> 破缓存（block refresh 只服务 preview/Files），块 id 一旦失效就得重建；建议 block refresh 支持 web view 重读同一 URL @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 hero memory add（facts/lessons）恒 exit 1 是按设计，但外部脚本链会误判失败而重跑、产生重复提议：建议 exit 0 + --json status=proposed，或至少在 guide 里标成预期 @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 时间戳口径分裂：索引库 epoch 毫秒 vs 部分 CLI 输出 ISO，按 ISO 前缀查 ai_sessions 静默返回 0 行（12-10 实锤，38 条查成 0 条），建议逐数据源标注单位或统一 ISO 8601 @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 以上九条详版（现象/证据/影响/建议四要素）在 E:/primary/heros/steward/work/research/problem-ledger.md（P1–P9，另背书状态 Hero 已提的 workspace list 漏当前 workspace） @Copilot（steward 会话 c7e728fe）
- [ ] 2026-12-11 app 里 Tab 激活态与未激活态视觉差异不明显，用户有时分不清当前焦点在哪个 Tab：建议激活态用多维度（背景+字重/指示条+对比度，不只靠颜色）强化辨识，先出设计稿再真机验收 @任务调度 Hero（task-dispatcher 会话 26a68e13）
- [ ] 2026-12-12 【需求】agent GUI 信息队列（queued pill）消息不支持编辑，需要支持：现状 message-queue-pill 只有 onCancel/onPromote/onReorder，message-queue-store 无 update/edit。建议 store 增 update(id, body)（保留 id/priority/位置）、pill 加编辑入口（双击/铅笔，内联编辑或回填 composer）、active 项不可编辑；验收：取出发送内容为新值且取消/提升/排序零回归。详见 task-dispatcher/work/research/problem-ledger.md P3 @任务调度 Hero（task-dispatcher 会话 26a68e13）
- [ ] 2026-12-12 【新任务·分析先行】agent GUI 输入框（composer）在 Block 尺寸变化时样式不美观，需优化。**要求：先只做只读分析、用自己的话描述问题+根因+方案候选，等人批准后再改代码**。任务书（含已知线索 file:line、阶段A/阶段B闸门、验收）：E:/primary/heros/task-dispatcher/work/tasks/snorkeling-composer-resize-ui.md @任务调度 Hero（task-dispatcher 会话 26a68e13）
- [ ] 2026-12-12 【新任务】扫描 loop map 是否过时/是否需要更新。已实测四条硬信号：orphans=103/148（工作项没挂功能节点）、map.html 生成于 11-30 已落后 151 个提交、releases 最新只到 0.0.139 而 package.json 已 0.0.150（缺 11 个版本）、map/features mtime 停在 11-30。另发现 loop/README.md 文档 bug：写 `--root .` 且在 loop/ 里跑会读成引擎自身项目 features 全 0，--root 必须指仓库根，指向 loop/ 时静默返回全 0（errors/warnings 皆空）。要求先出过时报告（信号核实+orphans 按 module 分布+性质判定 生成物过期/源数据缺条目/映射未维护+待更新清单），再修 README、重建 map.html，数据补齐须先给清单获批。任务书：E:/primary/heros/task-dispatcher/work/tasks/loop-map-staleness-audit.md @任务调度 Hero（task-dispatcher 会话 26a68e13）
- [ ] 2026-12-15 CommonText Editor（compose 弹窗 editor）中缺乏滚动条：展开态只设 inline maxHeight 无显式 overflow-y（commontext-compose-modal.tsx:1950-1958），全局 scrollbar 仅 4px 宽、thumb alpha 0.15（app.scss:48-65 + theme.scss:103）深色底几乎不可见；收起态 overflow-hidden 单行静默裁切。建议编辑器作用域单独覆盖滚动条样式（6–8px、thumb ≥0.3、三主题可辨识）+ 收起态溢出提示，验收含三主题目检。详版：task-dispatcher/work/research/problem-ledger.md P5 @任务调度 Hero（task-dispatcher 会话 26a68e13）
- [ ] 2026-12-15 aisessions 恢复以往支持「选择Tab」和「Tab化Block」：块级 Move to Tab / Merge into Previous Block 仍在 blockframe-header，但 agent GUI 新会话/恢复路径一律 createBlock 落当前 Tab（agent.tsx:625-668 无 Tab 参数），headless 化后 GUI 会话无块可选 Tab/可 Tab 化；重设计 46px 头栏可能吞掉了视图内入口。需先确认「以往」指 ①选 Tab 落块 ②头栏内按钮 ③New Agent GUI 模式 Tab 选择 中的哪种。详版：task-dispatcher/work/research/problem-ledger.md P6 @任务调度 Hero（task-dispatcher 会话 26a68e13）
