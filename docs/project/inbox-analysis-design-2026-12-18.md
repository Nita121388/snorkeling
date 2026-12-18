# INBOX 全量分析设计 — 2026-12-18（32 条待分诊）

> 执行者：duty-relay（nita 指示：「把 Inbox 中的任务进行分析、设计，先做好方案」）
> 本文对 32 条待分诊逐条给出：现状核实 → 方案要点 → 建议处置 → 量级。处置建议**待 nita 批准后**执行 triage。
> 数据核实日期：2026-12-18（全部现场实测，非照抄原条目）

## 总览：处置建议一览

| 组 | 条目 | 建议 | 量级 |
|---|---|---|---|
| A. 台账收口（可立即做） | #6 #7 #22 #8 #10 | 5 条中 3 勾 1 drop 2 入库 | 小 |
| B. macOS 既有红（Windows 可修） | #11 #12 | 建包（修在 Windows、验证标 macOS 对照） | 中 |
| C. wsh/agent 通信小件 | #16 #17 #20 #29 | 建包（可合并 2 轮） | 小-中 |
| D. 查因+方案件（任务书已备） | #26 #27 #30 | 建包「查因出方案」（每件一轮，红线=只读+方案） | 小 |
| E. 设计大件 | #28 #14 #25 | 设计轮（P8 方案本文已出 §1） | 大 |
| F. 产品 UX 中件 | #18 #19 #13 #23 #15 | 各建包（#23 需 nita 先答「以往」指什么；#15 与 w3-2c 合流） | 中 |
| G. 引擎仓问题 | #2 #3 #4 #1(半) | 转引擎仓一轮（需 nita 授权 touch Primary/projects/loop） | 中 |
| H. 流程约定 | #32 | 沉淀 hero 层约定（不入 snorkeling 包） | 小 |
| I. 保留观察 | #9 #13③④ | 保留（性能窗口/未复现） | — |

---

## A. 台账收口组（建议立即执行）

**#8 i18n:check 基线红 → 已过时，建议勾掉。** 实测（2026-12-18）：`npm run i18n:check` → 「发现 90 条（**allowlist 外 0 条**）」「键 parity diff: 0」——11-23 报的 72 条/allowlist 外 14 已被 N7-1216 扫描闸门轮 + F-1203 系列 i18n 化收口完毕。**勾掉**。

**#22 loop map 过时 → 已完成大半，建议勾掉。** 第 49 轮（N48）已出报告+修 README+重建 map.html；残留数据补齐清单在 `loop-map-staleness-2026-12-18.md` §6 等 nita 批（与本条目原任务书一致）。**勾掉**（清单审批另算）。

**#10 F-1124 真机验证 → nita 已豁免，建议 drop。** 原文自带「@nita 2026-11-24：不需要真机验证」。**drop（理由：用户已豁免）**。

**#6 N-1117-tab-collapse-to-more 回填入库 → 建议立即 triage。** 代码 `f44ec0942` 已落、红证 `loop/red/N-1117-tab-collapse-to-more.txt` 与 item 文件均在（今日实测存在）。**triage --to-package**（我落 G1/G2/G5 门签+verify 补账，同 N26/N38/N39 模式）。

**#7 N-1117-commontext-send-background 待入库 → 同上 triage。** 代码+单测+真机台 34/34 全绿（verify-runs/20261117T15295）台账已写；其附带的「tsc 基线 47→55」已过时（现为 62 稳定多轮）。**triage --to-package** + 补账。

## B. macOS 既有红组（Windows 可修、macOS 验证）

**#11 compose-modal 3 例 macOS 必红。** 拆解：2 例=global-atoms/electron mock 漂移（isFullScreenChange/getZoomFactor/getUpdaterStatus undefined——**mock 面过窄，Windows 上可修**：补全 electron mock 三方法）；1 例=源码契约断言 `searchCommitTimerRef` 已随 11-19 重构消失（**Windows 可直接修**：断言对齐现实现）。**建包**：`fix-macos-compose-modal-tests`（修在 Windows，prove 用现有 jsdom；macOS 复跑标 ⏭ 对照）。

**#12 pkg/agentcontrol 整包 macOS 必红（单跑绿/全包跑红）。** 同族先例：**第 28 轮在 Windows 修过完全相同的两用例**（TestBuildUIActiveSelfDistinct/FocusedUnavailableDegrades，withActiveWindow 残留 client 行污染）——macOS 表现的根因极可能同源（DB 残留/测试顺序），第 28 轮修法（cleanup 删行 + 快路径缓存失效）可能已覆盖或未完全覆盖 macOS 路径。**建包**：先在 Windows 复跑第 28 轮修法后的整包 `-count=5`（若绿）再核对 macOS 差异面（路径大小写/并发调度），修测试隔离。**前置已半消除——建包前先做 10 分钟实测**。

## C. wsh/agent 通信小件组

**#16 Windows 中文参数乱码 → 建包（小-中）。** 方案要点：`wsh agent send/launch` 与 `scheduledtask prompt` 增加 `--send-file <path>` / `--prompt-file <path>` 与 `-`（stdin）三入口；读文件按 UTF-8（显式 `[]byte`→string，不经 MSYS argv 转码）；判据=PowerShell/bash 各传一份含 CJK+emoji 的文件，落库后 `session get` 原文逐字节一致。风险低（新增入口零改动旧路径）。

**#17 session list --json 补时间戳/统一 key → 建包（小）。** 方案要点：`wsh session list --json` 每条补 `createdAt/updatedAt`（ISO 8601 带时区，与索引库 epoch 毫秒双轨：输出 ISO，保留 `sessionKey` 别名或文档化映射表）；判据=JSON 输出含两字段且与 sqlite 值一致。**与 #20 合并一轮**。

**#20 时间戳口径分裂（epoch ms vs ISO，ISO 前缀查 0 行）→ 与 #17 合并建包（中）。** 方案要点：CLI 输出层统一 ISO 8601；查询入口同时接受 ISO 与 epoch（解析前探测形态）；`docs/` 加「数据源时间单位表」；判据=按 ISO 前缀查 ai_sessions 返回与 epoch 等价行数（原实测 38 条查成 0 条的红证复现）。

**#29 wsh CLI 四点不便 → 建包（小，一包四点）。** ① `agentprofilelist` 补进 `pkg/agentscope` scope 白名单（file:line 已知）；② `wsh auth grant --help` 补 launch scope 文案；③ `session wait` 超时退出码 1→help 所写 3 对齐（或 help 改 1，二选一以实测为准）+ 上限 300000ms 提到可配；④ `setmeta` agentscope 白名单核对。四点全是白名单/文档/退出码层面，一包收。

## D. 查因+方案件（task-dispatcher 任务书已备，本轮按「只读+出方案」执行）

**#26 agent TUI redraw 按钮总变 start command → 查因方案轮。** 任务书：`snorkeling-agent-tui-redraw-button.md`。**#27 wsh token 严格度 → 查因+放宽方案轮**（与 E 组 #14 认证面联动）。**#30 webview Block icon/标题 → 查因+改法轮**（方案要点预估：块头 title 现取 webview meta，改监听 `document.title`/favicon 并回写块 meta——待查因确认）。三者均**建包**：产物=查因报告+方案（选项+推荐+验收标准），落 `docs/project/`，不改码——正好符合「先做好方案」纪律。

## E. 设计大件组

**#25/#24 P8 时间线配色 → 方向已拍板（A：working 拆思考/工具），方案本文直接给出（见 §P8 方案），批准即可转实现轮。**

**#28 wsh CLI 重命名 + agent 封装通信工具 → 专门设计轮（大）。** 与 #14/#27/#29/#15/#16 同域——**建议合并为「wsh/agent 通信体系设计」一个总设计**（现状盘点→token 放宽→封装形态→重命名迁移→验收），先设计后分批实现，避免四五个包各改一刀互相打架。任务书 `snorkeling-wsh-cli-rename-agent-tooling.md` 已有骨架。

**#14 headless agent 无凭据 → 并入上述总设计（认证面核心）。** 方案方向（供设计轮展开）：定时拉起时自动注入 scoped token（observe+data）或提供一次性 bootstrap 非交互获取路径；安全边界（token 落盘位置/过期/最小 scope）必须过 nita 评审。

## F. 产品 UX 中件组

**#18 CommonText agent 建卡入口（带人批闸门）→ 建包（中）。** 方案要点：`wsh data` 增 create 入口，闸门形态=默认落「待批准」态 + 人在 UI 确认后转正（先例：agent 权限闸门 F-1207）。
**#19 web 块刷新重读同 URL → 建包（小-中）。** 方案要点：`block refresh` 对 webview 类型走 renderer `location.reload()` 而非 setmeta 换 URL；判据=刷新后 blockId 不变、URL 不变、加载完成事件触发。
**#13 watch --list 补 lastdeliveredat/lasteid + 否定 selector → 建包（小）**；③④（domain socket 报错未复现/EC-TIME 抖动）**保留观察**。
**#23 恢复「选 Tab/Tab 化 Block」→ 需 nita 先回答**：详版 P6 列了三种「以往」候选（①选 Tab 落块 ②头栏按钮 ③New Agent GUI 的 Tab 选择）——**此条需你 30 秒回答，答案直接决定方案方向**。
**#15 活跃会话尾部快读 → 不单独做，并入 w3-2c（sidecar 元数据）**：sidecar 恰好提供「turn 元数据窄读」原语，是它的用户价值主张。

## G. 引擎仓组（需你授权 touch `Primary/projects/loop`）

**#2 签字 hash 口径**（文档补丁）、**#3 queue.mjs 不认 --root + LOOP_ROOT 静默 0 包**（与我第 49 轮实测的 `--root loop/` 静默失败同族，应报 symptom）、**#4 mergeBoards 丢 g8Ok/drift**、**#1 前半**（看板 Drawer 缺 redproof/set-priority 入口；后半 deps 零引用属本仓 deps-policy——单独一轮核对后要么用要么删）。**方案：一轮引擎仓修复包（约 4 点）+ 本仓 deps-policy 一轮。morning 发版阻断误报 bug（我 12-17 发现，8 vs 2）同仓可并入。**

## H. 流程约定组

**#32 跨 hero 并行移同一批原型文件无锁 → 不建 snorkeling 包。** 方案：沉淀为 hero 层协作约定（谁先声明路径谁拥有移交权，mv 前先 touch 同名 marker）——落 duty-relay MEMORY inbox 提议 + 通报 task-dispatcher/prototype-keeper 两个 hero。

## I. 保留观察组

**#9 overview-board/overview-ux 验证台复跑**：nita 已多次豁免真机（性能不足），保留——待性能恢复窗口（或换机器跑）。**#13③④**：未复现，留观察。

---

## §P8 方案草案：Overview 时间线「思考 vs 工具调用」细分配色（方向 A，已拍板）

**数据核实（本机 9,564 段实测）**：phase 分布 `tool 86.8% / thinking 8.8% / approval 14 段 / none 399`；状态分布 `working 95.7%`。**结论：数据已够用，thinking/tool 可分且对比显著；approval 段少但值得可视化（等待人批）。**

**设计要点**：
1. **渲染层**（`overview-timeline.tsx` 248 行）：`stateClass(state)` 扩展为 `segmentClass(state, phase)`——`working+thinking` → 新类 `working-thinking`、`working+tool` → 现行蓝、`working+shell-command` → 蓝偏青、`working+approval` → 黄系脉冲、`working+none/unknown` → 现行蓝。非 working 状态**不动**（done/idle/stale/error/unknown 六态语义保留）。
2. **图例**：现有 legend 增「思考 / 工具 / 命令 / 待批准」四项，与六态并列。
3. **后端零改动**：`AgentStatusSegment.Phase` 已落 `agentstatus-history.jsonl`（`agentstatus.go:64/79`），`NormalizePhase` 已归一（agentstatus.go:152）。
4. **兼容**：历史段 phase 可能为空（ring buffer 上线前）→ 空 phase 的 working 段回退现行蓝，视觉与今天一致（不出现「旧数据变色」）。
5. **验收判据**（机器可测）：① jsdom 契约——同 state 不同 phase 渲染类名不同、空 phase 回退；② 视觉快照（四主题）；③ 真机 G7：你打开 Overview 时间线，能一眼分辨哪些时段在思考、哪些在调工具。
6. **量级**：中（前端一轮：渲染层 + scss + legend + 契约 ≈ N40 族规模）。

---

## 建议的执行顺序（批准后）

1. **立即**（主链路）：#6/#7 入库补账；#8/#22 勾掉；#10 drop
2. **第 53 轮起**：P8 时间线实现（方案在本文 §P8）→ #26/#27/#30 查因方案轮（3 连）→ #17+#20 合并轮 → #29 轮 → #16 轮
3. **设计轮**：#28+#14 总设计（wsh 通信体系）
4. **建包排队**：#11/#12/#13①②/#18/#19；#23 等你回答「以往」
5. **授权后**：引擎仓 4+1 轮；#32 落 hero 约定
