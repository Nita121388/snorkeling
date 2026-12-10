> **Confirmed: 2026-12-10 @nita**

# AISessions 会话详情：轮内运行时长段（think / tool / reply / idle）+ 头部时长三元组

## Goal

会话详情的时间线现在有结构没时长。本包给每一轮加**运行时长段**（思考 / 工具 / 回复 / 空闲），并在详情头给出**总时长 / 有效工作 / 等人**三元组，让「模型想了多久、工具跑了多久、你走开多久」一眼可读。

口径来源（已实证，不重新发明）：

- `design/plans/overview-board-timeline.md` §8.1/§8.2 —— 四类段公式 + 2026-11-25 用 192 条真实消息实测的中位数（tool 0.5s、think 9.5–12.4s、user 回合 135.5s）
- `design/plans/timeline-consolidation-20261210.md` §5 P0 —— 本包的收敛语境与分期边界

## 做什么

### 1. 纯函数模块 `frontend/app/view/aisessions/turn-segments.ts`（新）

```ts
export type TurnSegmentKind = "think" | "tool" | "reply" | "idle" | "merged";
export interface TurnSegment {
    kind: TurnSegmentKind;
    fromMs: number;
    toMs: number;
    seqStart: number;
    seqEnd: number;
    /** think 段为 true（模型往返口径，含网络/API 延迟，UI 必须标 ≈） */
    estimate: boolean;
}
export const IdleThresholdMs = 5 * 60_000;
export function buildTurnSegments(
    messages: ReadonlyArray<{ seq: number; role: string; text?: string; toolName?: string; timestamp?: number }>,
    opts?: { idleThresholdMs?: number }
): TurnSegment[];
```

段公式（逐条）：

| 段 | 计算 | 精度 |
|---|---|---|
| `tool` | `t(toolResult) − t(assistant+toolCall)` | 精确 |
| `think` | `t(assistant+toolCall) − t(上一条消息)` | **估算**，`estimate: true` |
| `reply` | `t(轮末 assistant 文本) − t(最后 toolResult)` | 精确 |
| `idle` | `t(下轮首条 user) − t(本轮末条)`，仅当 ≥ `IdleThresholdMs`（默认 5 分钟） | 精确 |
| `merged` | 单轮段数 > 60 时，把最窄的相邻段反复合并，直到 ≤60 | 合并段 |

规则：

- 轮边界 = `role=user` 消息；轮内无工具调用（纯问答）时输出 `think` + `reply`（或整轮一条 `merged`，由实现自定但测试要覆盖）。
- 缺失 `timestamp` 的消息**跳过并继续**，不抛错、不吞掉整轮（整轮都缺 → 返回 `[]`）。
- 段之间允许 1ms 以内的重叠容差归一（相邻段 `fromMs = 上一段 toMs`）。
- 复用 `buildSeqTimestamps`（`timeline-virtual.ts` 已有）建 seq→ts 映射；**不重写**该逻辑。
- 复用 `formatDuration`（`fold-duration.ts` 已有）做展示格式化；**不改** `fold-duration` 既有函数签名与行为。

### 2. 渲染组件 `frontend/app/view/aisessions/turn-duration-row.tsx`（新，可带同名 scss）

- 详情消息流**每轮轮头**（分页「按问答」的轮分隔处 / 全部模式下的 user 消息之前）渲染一条堆叠段条：
  - 段宽按时长比例归一化（本轮内归一，沿用 `durationBarFraction` 的最小可见宽度思路）
  - `think` 段浅色 + 前缀 `≈`；`tool` / `reply` / `idle` 用既有 token 色；`merged` 中性斜纹
  - hover（原生 `title`）：“思考 ≈11s · 工具 0.5s · 回复 24s · 空闲 2h10m”
- 段条本身不显示文字（窄面板会被挤爆），时长只在 title 与头部三元组里出现。

### 3. 详情头时长三元组

- `总时长` = 末条 − 首条 timestamp；`等人` = 所有 idle 段之和；`有效工作` = 总 − 等人。
- 挂载在详情头现有 chip/标题行附近，用 `formatDuration` 渲染成一行短文本。
- 无 timestamp 的会话整行不渲染（不显示 0 值误导）。

### 4. i18n

- 新 key 进 `frontend/i18n/locales/en/aisessions.json` 与 `frontend/i18n/locales/zh/aisessions.json`（段名、三元组标签、title 模板）。

## 不做什么

- ❌ 不做 11-18 十类原子标签（设计/分析/处理/验证……）与两级大阶段——那是 P1/P2，见 `timeline-consolidation-20261210.md` §5
- ❌ 不做 milestone 渲染、不碰批注 rail / 分页 / 虚拟滚动既有逻辑（只挂载新行）
- ❌ 不做看板卡片条、不做 Overview turn-gantt（P2 批量接口）
- ❌ 不改后端、不建表、不新增 RPC、不加埋点
- ❌ 不做设置项 / 段色配置 / hover 弹窗
- ❌ 不改 `fold-duration.ts` 既有导出行为（只新增可不加）

## 验收判据（queue prove 采数字，不接受自述）

- [ ] `npx vitest run frontend/app/view/aisessions/turn-segments.test.ts` → `12 passed`
  必须覆盖的 12 例：四类段各 1（tool/think/reply/idle）；idle 阈值边界 2（4m59s 不分段、5m01s 分段）；段数 >60 合并为 merged；缺失 timestamp 跳过不抛错；跨轮 idle 只归属前一轮；纯问答轮（无工具）；`think` 的 `estimate === true`；G3 中位样本一致性（0.5s / 9.5s / 135.5s 三个相邻差输入）；`buildSeqTimestamps` 复用契约（含缺 ts 的 seq 不出现）
- [ ] `npx vitest run frontend/app/view/aisessions/fold-duration.test.ts` → `13 passed`（基线不降）
- [ ] `npx vitest run frontend/app/view/aisessions/timeline-virtual.test.ts` → `59 passed`（基线不降）
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`
- [ ] `node scripts/verify/aisessions-turn-duration/verify.mjs` → `8/8`
  8 个断言：① 长会话详情每轮有段条；② 单轮段数 ≤60；③ think 段带 ≈ 标注；④ 详情头三元组三值与夹具期望一致；⑤ 工具组时长与改动前一致（fold-duration 回归探针）；⑥ 切「按日」分页后段条仍随轮出现；⑦ 首帧渲染 <300ms（不阻塞虚拟滚动）；⑧ 全消息无 timestamp 的会话不渲染三元组、不报错

## 落地顺序建议（夜班）

1. `npm run setup`（首次必跑，装本地工具链；`node_modules` 现在不存在）
2. 写 `turn-segments.test.ts` 的 12 例 → 红 → `queue gate --gate g2` 登记红证（判据编号写清楚）
3. 实现 `turn-segments.ts` → 12 例转绿
4. 写 `turn-duration-row.tsx` + 挂载 + 三元组 + i18n
5. 建 `scripts/verify/aisessions-turn-duration/`（照 `_template`，能力只从 `scripts/verify/lib/` 拿）
6. 跑全部判据 → `loop/queue.mjs prove` 采数 → 台账一行进 `docs/project/verify-ledger.md`

## Notes

- 相关代码：`timeline-virtual.ts`（`buildSeqTimestamps`）、`fold-duration.ts`（`formatDuration`/`durationBarFraction`）、`duration-bar.tsx`（视觉参考）、`session-detail.tsx`（挂载点）、`annotation-pager.tsx`（分页模式与轮分隔语义参考）
- 数据源：详情页已加载的 `Message[]`（`seq/role/text/toolName/timestamp`），**不需要**新的读取接口；不要改用 `ReadTurns`（`sessionread.go:333`，每页 ≤10 轮 + 每轮 3 次 SQL，本场景会爆炸）
- 夹具建议：直接照 G3 实测样本形状造（assistant+toolCall → toolResult 0.5s；toolResult → assistant+toolCall 9.5s；assistant 末条 → user 135.5s…），断言用真实数字，不用魔法数
- 「其他」/未知段：本包不产出，别为了兼容加兜底段
