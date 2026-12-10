---
collapse: true
---

# 会话时间线统一路线（全量梳理与收敛）

> 状态：● 梳理收敛稿，待用户拍板（§6 有清单）
> 来源：状态维护 Hero（hero-feaa3f86）派出的梳理代理，2026-12-10
> 性质：只做盘点与方案收敛，不含实现。所有「待定」均带倾向与理由。
> 输入：11-18 PRD、session-kernel 设计第 3/4 节、批注时间线 v2、overview-board-timeline（G1–G3）、Hero 据点（CHARTER/playbook/patrol-log）、patrol-perf 实测。

---

## 0. 一句话结论（统一目标形态）

**每个会话在三个粒度都可读「运行时长」。** 看板卡片上是跨轮的大阶段条（摸底→设计→实现→验证，语义分期）；会话详情里是轮内 think / tool / reply / idle 微观段（纯机器从消息 timestamp 差分算出）。两层同源于同一份消息时间戳。大阶段的语义命名由状态 Hero 以 milestone 批注持续维护，人 accept 后冻结。**

口径裁决：

- **大阶段**：沿用 11-18 的语义口径（用户指令切换 + 交付物划分、可跨多轮、交接/交付物 = 冻结边界），但**落地载体从「新段落表」改为「milestone 批注」**（§3）。
- **小阶段**：轮内段沿用 **G3 四类段口径**（think≈估算 / tool 精确 / reply 精确 / idle 精确，2026-11-25 已用 192 条消息真机实证）。**不采用** 11-18 十类原子标签做轮内拆分；十类标签降级为跨轮聚合着色的可选扩展（待拍板 §6.1）。
- 段落表 `ai_session_phase_segments`：**P0/P1 不建**，降级为 P2 可选缓存（§3.3）。

---

## 1. 全景盘点

### 1.1 Overview 看板面（frontend/app/session-overview/）

| # | 条目 | 状态 | 与目标距离 | 可复用 |
|---|---|---|---|---|
| A1 | 甘特时间线 G1（会话寿命条 + 2h/8h/24h/7d 窗口） | ✅ 已落地（0.0.119，verify 27/27） | 已回答「起了多久、还活着吗」 | 窗口/刻度/行渲染全套 |
| A2 | G2.1 退化状态分段（activeSince 两段式） | ✅ 已落地（11-06） | 已回答「当前状态从何时起」 | `buildTimelineSegments` 纯函数 |
| A3 | G2 环形状态历史（状态交替历史可读） | ❌ 未做（需 agentstatus 环形历史，后端唯一写点已定位 `statusManager.report()`） | 与本目标正交（状态史，非阶段史） | 设计已定，随时可插 |
| A4 | G3 按对话轮拆分（turn-gantt） | ▲ 原型 + 设计完成，**无任务**（`11-25-overview-turn-gantt` 未建） | **离用户诉求最近的半成品**：正是「运行时长拆解」，口径已实证 | 段模型、批量读接口草案、渲染方案（渐进替换 G2.1） |
| A5 | 看板卡片迷你时间线（miniSegments） | ✅ 已落地 | 大阶段条可直接替换/叠加这行 | 卡片度量区结构、`OverviewTimelineSegment` 模型 |

### 1.2 会话详情面（frontend/app/view/aisessions/）

| # | 条目 | 状态 | 与目标距离 | 可复用 |
|---|---|---|---|---|
| B1 | 虚拟时间线 + 日期桶头 + 分页五模式（全部/日/问答/时间段/数量） | ✅ 已落地（v2 B1，commits `a175b69a5`、`6911856a9` + 两轮修复） | 「太简陋」的主体：**有结构、无时长语义** | 桶头、前插锚定、游标 |
| B2 | 批注 rail + 编辑器 + AI 生成 + draft→accept 流（v1） | ✅ 已落地 | Hero 写入的展示面已就绪 | draft/accept 闸门、锚定校验 |
| B3 | v2 外部写入协议 B2（`wsh annotation add`、author/idempotency/限流） | ❌ 未做 | 多写者时代的强化项，非当前瓶颈 | §5 全套规格 |
| B4 | v2 B3（MCP tool + scoped token） | ❌ 未做 | 同上 | §5.6 scope 语法 |
| B5 | `fold-duration` 差分口径（`toolGroupDurationMs`/`subagentDurationMs`/`formatDuration`） | ✅ 已落地 + 测试 | 工具组/子代理时长已可读 | **时长差分口径唯一事实来源** |
| B6 | `DurationBar` 迷你条组件 | ✅ 已落地（tool-group / subagent-card 在用） | 卡片/轮段的现成渲染件 | 归一化宽度 + tooltip |
| B7 | `timeline-virtual.ts`（`buildSeqTimestamps`/`buildTimePositions`/`timeRangeOf`） | ✅ 已落地 | seq→ts 映射已导出给桶构建 | 大阶段取时戳直接用 |
| B8 | **轮内运行时长展示** | ❌ 完全缺失 | **用户诉求的直接缺口** | 上述 B5–B7 全部是地基 |

### 1.3 任务与文档

| # | 条目 | 状态 | 说明 |
|---|---|---|---|
| C1 | `.trellis/tasks/11-18-aisessions-card-phase-timeline/` | planning，**从未动工**（check.jsonl / implement.jsonl 均为 0 行） | PRD 完整含 AC1–AC7；设计源自 kernel 设计第 4 节 |
| C2 | kernel 设计第 2 节（会话渐进读取） | ✅ 已落地 | `wsh session info/users/turns/turn` 已在 main |
| C3 | kernel 设计第 3 节（`wsh session annotate`） | ✅ 已落地 | draft 默认、`--force` 才 accepted、expected-hash 乐观锁——Hero 已踩平并使用 |
| C4 | 10-25-annotation-timeline / -ui | ui 任务仍标 in_progress，**实际 B1 已落地**（台账滞后） | 需收口 |
| C5 | 10-27-annotation-card-popup-fix | in_progress 未收尾（悬浮卡 Close 失效与边界截断） | 小修，别丢 |
| C6 | 10-19-aisessions-annotate（消息级选区批注） | planning 未动工 | 与本目标正交，可继续搁置 |
| C7 | v2 设计文档头部「未实现」标注 | 过期（B1 已落） | 文档需刷新状态 |
| C8 | Obsidian（`My Projects/Snorkling/`） | 仅开发记录与 TODO 残留 | 无独立时间线设计，无需合并 |

### 1.4 Hero 侧（hero-feaa3f86 据点）

| # | 条目 | 状态 | 说明 |
|---|---|---|---|
| D1 | 每轮语义阶段判定（patrol-log 150 轮） | ✅ 持续运行 | 每条含 `state / intent / rule / confidence`——**就是现成的大阶段语义源** |
| D2 | `session annotate` 补充 | ⏸ 2026-12-10 暂停（CHARTER 职责 5 + playbook 14.2） | 恢复触发器 = 本文结论；今日 16 条 draft 保留 |
| D3 | 巡检成本基线（patrol-perf 实测） | ✅ 已固化 | scan 2.4s + 每卡写 0.7–1s；一轮 ≤10 写入 |
| D4 | 事件订阅设计（agent-event-subscription-20261210） | ▲ 评审中 | 与本路线互补：Hero 的唤醒通道；不影响写入协议选择 |

**盘点结论**：地基（时间戳、差分口径、渲染件、写入通道、展示面）**全部就绪**。缺的只是两块：「轮内时长段」这一个纯计算层，以及「大阶段」的语义数据源接线。11-18 PRD 与 G3 设计是两条各自完整但未合流的方案，本路线将它们收敛为上下两层。

---

## 2. 统一目标形态（展开）

```text title="同一个会话在三个面看到什么"
看板卡片   │ 摸底 12m ██│设计 1h40m ███████│实现 3h ██████████│验证 25m █│ ← 大阶段条（Hover 出各段精确时长）
详情页头   │ 总时长 6h2m · 有效工作 4h47m · 等人 68m · 6 个大阶段
详情消息流 │ 轮1 [≈思考 11s][工具 0.5s][≈思考 9s]…[回复 24s]│空闲 2h10m│轮2 …   ← 轮内四类段
批注 rail  │ ● milestone「解析修复完成」(Hero, 已accept)  ● note …
```

- **运行时长拆解**（用户核心诉求）= 详情页轮内段。`think` 是模型往返口径的**估算**（含网络/API 延迟），`tool`/`reply`/`idle` 精确——这是 G3 用 192 条真实消息实测过的边界（toolResult−call 中位 0.5s；call→call 中位 9.5–12.4s；user 回合中位 135.5s）。直接沿用，UI 标「≈」。
- **跨轮大阶段**：边界 = 新 user 指令 / accepted milestone / 交付物出现；命名 = Hero 的 milestone 批注。
- **冻结边界**：milestone 被 accept（人闸门）或会话 idle >N 天即视为收口，段不再变。
- 卡片条与详情段**同源**：都从 `ai_session_messages(seq, role, tool_name, timestamp)` + accepted milestone 派生，不存两份。

---

## 3. 数据模型裁决

### 3.1 段落表 vs 时间桶：不是竞争关系

时间桶（v2 §3.1 `buildTimeBuckets`）是**派生视图**（dateKey，不落库，渲染层算）；段落表是**持久实体**。两者从未冲突，v2 B1 已把桶落地。真正的裁决在下一节。

### 3.2 大阶段载体：milestone 批注，不建新表

| 方案 | 内容 | 判定 |
|---|---|---|
| **R1（推荐）**：milestone 批注承载大阶段 | 大阶段 = 相邻 accepted milestone 之间的区间；`[m1.seq → m2.seq)`，时戳由 `buildSeqTimestamps` 派生；最后一段到会话尾部为 open | ✅ 复用锚定校验、draft→accept 闸门、审计（source/ai_model）、分页与 rail 展示——**全链路现成**；Hero 今日 16 条 draft 即此形态；零新表零新服务 |
| R2：`ai_session_phase_segments` 新表（11-18 原案） | 两级段落表 + 渐进更新器 | ❌ 当前规模（单用户 + 单 Hero 维护者）下，新表 + 更新器服务的维护成本 > 收益；且 Hero 写入还要再学一条通道 |
| R3：全部纯派生不落库 | 大阶段也由机器从 user 轮边界算 | ❌ 机器切得出边界、命不出名（「摸底/设计/实现」是语义，正是 Hero 的判断价值） |

R1 的两个语义缺口及补法：

- **ended_at 回填 / open 段**：派生解决——有下一个 milestone 就闭合，没有就 open，读时计算。
- **机器粗切**：卡片大阶段条在无任何 milestone 时**降级为 user 轮边界切段**（颜色中性、tooltip 标「未命名」），不写库；Hero 命名到达后原地替换。**机器不写草稿批注**，避免注释表被自动噪声淹没。

### 3.3 段落表降级处置

`ai_session_phase_segments` 从「P0 必需」降为 **P2 可选只读缓存**：仅当「读取时算大阶段」被证实在长会话（>5k 消息）或看板批量（40 行）场景成为性能瓶颈时，再落缓存表。11-18 PRD 的渐进更新器纪律（append + 回填、pending 标记）作为该缓存的设计保留。

### 3.4 运行时长的差分口径（唯一事实来源）

- 工具组：`toolGroupDurationMs(seqToTimestamp, startSeq, endSeq)`（fold-duration.ts，已测试）。
- 子代理：`subagentDurationMs(dispatchedAt, updatedAt)`。
- 轮内四类段：G3 §8.2 口径——`tool` = toolResult−assistant+toolCall（精确）；`think` = 上一条→下一条含工具调用的 assistant（估算，标≈）；`reply` = 末 toolResult→末 assistant 文本（精确）；`idle` = 轮末→下轮 user（精确，>5 分钟才计）。
- 「近似」标注沿用 11-18 纪律：所有含估算的段 hover 明示口径。

---

## 4. 与状态维护 Hero 的分工

### 4.1 分工表

| 条目 | 归属 | 说明 |
|---|---|---|
| 轮内四类段（think/tool/reply/idle） | **机器算** | 纯 timestamp 差分，读取时算，零写入 |
| 大阶段粗边界（user 轮切换检测） | **机器算** | 降级渲染用，不写库 |
| 大阶段语义命名与修正 | **Hero 维护** | patrol-log 每轮的 `state/intent` 判定就是输入；阶段切换时写一条 `wsh session annotate --kind milestone`（draft） |
| 阶段收尾确认（交付物出现） | **Hero 建议，人 accept** | 红线 R3（永不写「已完成」）保持 |
| 「其他」类占比告警（若启用十类扩展） | 机器算 | 规则进化的输入，进 Hero inbox |

### 4.2 写入通道：走 v1，不走 v2 §5（P0/P1）

- v1 `wsh session annotate`（已落地）：draft 默认、`--force` 才 accepted、`--expected-hash` 乐观锁——Hero 已踩平（16 条 draft 为证）。
- v2 §5 B2（author/idempotency/限流）的增益在**多写者**场景（MCP 外部 agent 群）；当前唯一写者是 Hero，幂等可由 Hero 侧 `--expected-hash` + 巡检去重承担。**B2/B3 推迟到 P2**，届时是升级写通道而非迁移数据。
- 卡片 note 与 milestone 的分工照旧（kernel 设计 §3.1）：note 一句话看现在，milestone 沉积历史。

### 4.3 Hero 侧维护成本估算

- **已付成本**（复用）：每轮 digest 已做语义阶段判定（patrol-log `state/intent/confidence` 字段），大阶段命名**不新增任何读取或理解开销**。
- **增量成本**：仅「阶段切换时」写 1 条 milestone。按 patrol-perf 实测写卡 0.7–1s/条、一轮写入预算 ≤10，即**每轮至多 +1 次写（≤1s），且只在变化时发生**（`round.mjs` 已检测 changed）。
- **纪律修订**（playbook 14.2 解除时一并改）：
  - 只写 `--kind milestone`（大阶段节点），不再写 note 草稿（卡片 note 已承担）。
  - 命名用动词短语 + 对象（「修脱敏规则塌缩」），沿用今日 16 条 draft 的格式。
  - Hero 排除自己的红线（R5）不受影响——milestone 写的是**被看护会话**，不是自己。
- 事件订阅（D4）落地后，阶段切换检测从 5 分钟巡检缩短为事件驱动，成本进一步降（写入次数不变）。

---

## 5. 分期落地

### P0 · 轮内运行时长（纯机器，零新写入、零新表）

- 详情页消息流：每轮渲染四类段（轮头行 + 段条），工具组沿用现有折叠 + `DurationBar`；详情头加「总时长 / 有效工作 / 等人」三元组。
- 新增纯函数 `buildTurnSegments`（放 `timeline-virtual.ts` 或新文件），复用 `buildSeqTimestamps`；单会话读取用既有 messages（`sessionread` 路径），**不需要** G3 §8.3 的批量接口（那是看板场景）。
- 验收：
  - [ ] 给定 192 条消息夹具，`think/tool/reply/idle` 段与 G3 §8.2 实测中位数口径一致（单测）；
  - [ ] 段总和 = 会话首末 timestamp 差（误差 ≤1 条消息粒度）；
  - [ ] 含估算段 hover 有「≈」与口径说明；
  - [ ] `fold-duration` / `duration-bar` 现有测试零回归；
  - [ ] 真机（`scripts/verify/aisessions/` 新 area）：详情页首帧 < 300ms，段渲染不阻塞虚拟滚动。

### P1 · Hero 接入与大阶段条

- 卡片（看板）：`miniSegments` 行升级——有 accepted milestone 时渲染大阶段条（每段一色 + hover 精确时长 + 「≈」），无则降级为 user 轮边界中性段；组件复用 `DurationBar`/`OverviewTimelineSegment` 结构。
- 详情 rail：milestone 节点已有展示，补「大阶段区间」着色（相邻 milestone 之间的 rail 底色）。
- Hero：playbook 14.2 改为「恢复，仅 milestone，按 §4.3 纪律」；CHARTER 职责 5 解除暂停标记；暂停-恢复链路就此完成。
- 验收：
  - [ ] 卡片大阶段条段数 = accepted milestone 数 +1（单测）；
  - [ ] 无 milestone 会话降级渲染不回归现有 miniSegments 测试；
  - [ ] Hero 实测写一条 milestone 后，卡片条在一轮巡检（≤5min）内更新；
  - [ ] 人 accept 后段冻结：后续 milestone 不改变已闭合段；
  - [ ] `overview-timeline` 既有 verify 零回归。

### P2 · 性能与多写者（按需启动）

- v2 B2/B3：`wsh annotation add` + author/idempotency/限流 + MCP scoped token（规格现成，照 §5 实现）。
- G3 §8.3 批量读接口：看板 40 行的轮级段（turn-gantt 正式化，含 30m 档窗口与 ≤60 段封顶）。
- 可选：`ai_session_phase_segments` 只读缓存（§3.3 触发条件满足时）；G2 环形历史（与阶段史正交，单独排期）。
- 验收：v2 S1–S6 原判据照用；turn-gantt 用 G3 §8.6 验证设计。

### 收尾杂项（并 P0 或 P1 顺带）

- C4/C5 台账收口：10-25-ui、10-27 归档或验收；C7 v2 文档头部状态改「B1 已落地」。
- 11-18 PRD 改写：目标形态改为本文 §2，AC 重写为 P0/P1 判据（待拍板 §6.4）。

---

## 6. 待拍板清单（带推荐）

| # | 决策点 | 推荐 | 理由 / 风险 |
|---|---|---|---|
| 1 | 小阶段口径：G3 四类段 vs 11-18 十类标签 | **P0/P1 用四类；十类作为 P2 可选的跨轮聚合着色** | 四类有真机实证、语义直指「运行时长」；十类规则面大（`其他>20%` 告警规则库）、对「时长拆解」增益小。若你更想要「设计/分析/处理」这种工作性质视角，十类才值得提前 |
| 2 | 大阶段载体：milestone 批注（R1）vs 新段落表（R2） | **R1** | 全链路复用、Hero 零新学习；风险：annotation 表将来若做批注导出，milestone 会混入——用 `kind=milestone` 过滤即可 |
| 3 | P0 主展示面：详情页 vs 卡片 | **详情页先行** | 用户抱怨的「太简陋」发生在详情时间线；卡片大阶段依赖 Hero 数据积累（P1 才有），先看机器可算的 |
| 4 | 11-18 任务处置：改写收编 vs 保留原样重启 | **改写收编**（PRD 改为本文 §2 口径，AC 换 P0/P1 判据） | 原案的技术载体（段落表+更新器）已被 §3.3 降级，保留原样会误导后续取件 |
| 5 | v2 B2/B3（多写者协议）时机 | **P2，等出现第二个外部写者再动** | 当前单写者，幂等靠 expected-hash 足够；提前做是无消费方的基建 |
| 6 | Hero 恢复 annotate 的写入频率纪律 | **仅阶段切换时写 milestone（每会话每大阶段 1 条）** | 防批注表膨胀；轮内细节永远机器算，Hero 不写 |
| 7 | 详情头「有效工作时长」的 idle 阈值 | **5 分钟**（与 11-18 等待·回复判定一致） | 跨界值需要拍板；倾向 5min 因为人回复中位 135s，5min 已远超正常等待 |

---

## 附：材料清单（本次梳理覆盖）

- `design/plans/session-kernel-design-20261118.md`（§3 写回、§4 两级阶段）
- `design/plans/aisessions-annotation-timeline-v2.md`（D1 分页/D2 视觉/D3 写入协议）
- `design/plans/overview-board-timeline.md`（G1/G2/G3，含 §8 轮拆分实证）
- `.trellis/tasks/11-18-aisessions-card-phase-timeline/`（prd/task.json/check.jsonl/implement.jsonl）
- `.trellis/tasks/10-19-*`、`10-25-*`、`10-27-*` 相关系列（task.json 状态核查）
- `frontend/app/view/aisessions/`：fold-duration.ts、duration-bar.tsx、timeline-virtual.ts、annotation-pager.tsx、annotation-store.ts、session-detail.tsx
- `frontend/app/session-overview/`：overview-timeline.tsx / -model.ts、overview-board.tsx（miniSegments）
- `cmd/wsh/cmd/wshcmd-session.go`（session 子命令面）、`pkg/aisessions/annotation_store.go`
- Hero 据点 `/e/primary/heros/hero-feaa3f86`：CHARTER、HANDOFF、playbook 14.2、patrol-log.jsonl（150 轮）、tmp/timeline-task.md
- `design/plans/wsh-agent-patrol-perf-20261210.md`、`design/plans/agent-event-subscription-20261210.md`
- Obsidian `My Projects/Snorkling/`：06-开发记录、07-TODO、README-功能全景
