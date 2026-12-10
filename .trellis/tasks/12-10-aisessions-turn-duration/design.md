# 设计：轮内运行时长段（turn-segments）

## 1. 边界与不做

- **纯派生计算**：输入是详情页已经加载的 `Message[]`（`seq/role/text/toolName/timestamp`），输出段数组。零存储、零 RPC、零后端。
- **不改虚拟列表行模型**：本包**不新增** `SessionFlowRow` 种类。`timeline-virtual.ts` 的行类型、`estimateTimelineRowHeight`、`timelineItemKey` 全部不动（加了新行类型就要动这三处 + 锚点映射，风险不成比例）。
- 大阶段 / 十类标签 / 看板卡片条：P1/P2，不做。

## 2. 模块

```
turn-segments.ts       纯函数：buildTurnSegments / IdleThresholdMs / TurnSegment
                       （无 react / DOM 依赖，可直接单测）
turn-duration-row.tsx  展示：堆叠段条 + title 浮层文本（无状态）
turn-duration-row.scss 样式（只用既有 token 色，用 --accent-color / text-secondary / bg-border 等）
session-detail.tsx     挂载：① 每轮 user 行 children 挂段条；② 头部时长三元组
```

## 3. 轮与段的定义

### 3.1 轮边界

`role === "user"` 的消息开始新轮；到下一个 `user` 之前（不含）都是本轮。

### 3.2 轮内消息形态（真实 jsonl 的形状）

```
user(ts_u)
assistant+toolCall(c1, ts_a1)  →  toolResult(r1, ts_r1)
assistant+toolCall(c2, ts_a2)  →  toolResult(r2, ts_r2)
assistant 文本(ts_an)          ← 轮末（模型收尾回复）
```

### 3.3 段公式

| 段 | 公式 | estimate |
|---|---|---|
| `think` | `ts(assistant 带工具调用) − ts(上一条消息)` | `true` |
| `tool` | `ts(toolResult) − ts(对应 assistant+toolCall)` | `false` |
| `reply` | `ts(轮末 assistant 文本) − ts(最后一条 toolResult)` | `false` |
| `idle` | `ts(下轮 user) − ts(本轮末条)`，仅 `≥ IdleThresholdMs` | `false` |

- 一轮**没有工具调用**（纯问答）：只有 `think`（`ts_u → ts_assistant`）+ 若轮末文本与首条 assistant 不同则无 `reply`（reply 依赖 toolResult，纯问答轮不产出 reply；轮内总时长仍由 think 覆盖）。实现时若轮内只有一条 assistant 文本，输出单段 `think`（estimate=true）即可。
- 轮内只有一条消息（如 user 后直接下轮）：不产出段。
- 所有段 `fromMs = toMs` 或负值 → 丢弃该段（防御脏数据）。
- **最后一个未收口的轮**（live / 正在生成）：只出到当前末条为止，不出 `idle`；下一轮 user 到达后自然补齐。
- 段数 >60：反复合并**最窄的相邻段**为 `merged`（合并后 `estimate = 任一子段 estimate`，`kind='merged'`），直到 ≤60。

### 3.4 缺失时间戳

- 单条缺 `timestamp` → 该消息不参与段计算（跳过），其相邻段在最近的两条有 ts 的消息之间合并计算；不抛错。
- 全轮都缺 ts → 该轮返回 `[]`。
- 三元组：首/末条有一缺 → 不渲染三元组（避免半真半假）。

### 3.5 头部三元组

```
总时长   = ts(末条) − ts(首条)
等人     = Σ idle 段
有效工作 = 总时长 − 等人
```

## 4. 挂载点（关键决策）

### 4.1 段条挂在 user 消息行内（不新增行）

`session-detail.tsx` 的 `renderRow` 里，`item.kind === "message" && item.message.role === "user"` 时，把 `<TurnDurationRow segments={...} />` 作为 `MessageCard` 的 children 传入（与 folded subagent 卡并列顺序：段条在前，子代理卡在后）。

理由：

- `MessageCard` 本身已是可变高度行，`measureElement` 会自适应，虚拟化与锚点零改动。
- 「按问答」分页模式下每页首行就是 user 消息，段条自然出现在页首，不需要额外挂载点。
- 全消息无 ts 时不渲染（`segments.length === 0` → `null`）。

### 4.2 段条视觉

- 单行 `flex h-1`（与 `DurationBar` 同高），段宽 = `durationMs / 本轮总时长`，`min-width: 2px`（极短段仍可见），段间 1px 缝。
- `think` 段用 `--accent-color` 低透明度 + `≈` 前缀（title 内）；`tool` 用中性色；`reply` 用 accent；`idle` 用斑马纹/斜纹（CSS repeating-linear-gradient，纯样式）。
- hover title：`思考 ≈11s · 工具 0.5s · 回复 24s · 空闲 2h10m`（i18n 模板）。
- `aria-label` 同 title；`aria-hidden` 的下划线不参与读屏的可选性：给整个条一个 `role="img"` + aria-label。

### 4.3 头部三元组

详情头现有 chip/标题行下方加一行 `text-[11px] text-secondary`：`总时长 6h2m · 有效工作 4h47m · 等人 68m`。文案走 i18n；值用 `formatDuration`。

## 5. 性能

- `buildTurnSegments` 一次 `O(消息数)`；`useMemo` 依赖 `(messages.length, lastTimestamp)`，流式增长时每帧重算一次完整列表——消息数上限通常 <2k，可接受；若过长会话出现回退，加 memo 到「每轮独立计算 + 按轮末 seq 缓存」即可（实现时先按简单版）。
- 不改变虚拟滚动路径：段条在既有行内渲染，不引入新测量节点层级。

## 6. 一致性

- 工具组时长仍走 `toolGroupDurationMs`（口径不变）。段条里的 `tool` 段与工具组折叠条可能同时对同一工具批次给出时长：工具组用 seq 区间差分（含组后首条消息），段条用 toolResult−call（单次工具）。两者**允许存在少量差异**（工具组是"批次"口径），UI 不做互相校正；verify 断言只锁"工具组口径未变"。
- `formatDuration` 直接复用，不复制格式化逻辑。

## 7. i18n key（`aisessions.json`）

```
turnDuration.think / tool / reply / idle / merged  段名
turnDuration.estimated  "≈"（前缀）
turnDuration.title      "{{think}} · {{tool}} ..." 模板
turnDuration.totalWork  "总时长 {{v}} · 有效工作 {{v}} · 等人 {{v}}"
```

## 8. 风险与回滚

| 风险 | 处置 |
|---|---|
| 缺 ts 的历史会话 | 整行不渲染，不报错（verify 第 8 断言） |
| 流式轮段条抖动 | 未收口轮不出 idle；依赖既有 re-render，不加动画（transition 只放宽度 150ms） |
| 段数过多挤成碎条 | ≤60 合并；min-width 2px |
| 越界改虚拟化 | 白名单不含 timeline-virtual.ts；需要它时队列要求 park:out-of-scope，不许擅自扩 |
| 回滚 | 单 commit revert：删两个新文件 + 还原 session-detail 两处挂载即回旧界面 |
