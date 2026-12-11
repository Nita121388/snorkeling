> **Confirmed: 2026-12-11 @nita**

# Overview 甘特分段失真：后端 per-block 状态环形历史 + 前端 history 接线（G2）

## Goal

看板「时间线」视图现在每条 bar 是**一个色块**：看不出 agent 什么时候在跑、什么时候空闲、什么时候等人。本包让每条 bar 真正分段——用 `design/plans/overview-board-timeline.md` §4 已经定好的 G2 方案（后端 per-block 状态环形历史 + 前端 `buildTimelineSegments(history)` 接线），把「只有当前态」升级为「整段过程可读」。

## 现状证据（像素实测，2026-12-11 09:5x）

nita 截图（看板时间线，2h 窗口）逐行取样：

- `y=193`：整条纯绿 `(72,144,0)`，x=223→1848 占宽 **88%**，内部**零分段**
- `y=235`：整条纯蓝 `(48,120,240)`，占宽 **57%**，内部**零分段**
- `y=319`：整条纯绿，占宽 **86%**，内部**零分段**
- 图例承诺 4 种语义（运行 / 空闲 / 完成点 / 状态未知），实际每条只出现 1 种颜色

根因（代码事实，非推测）：

1. `frontend/app/session-overview/overview-timeline-model.ts:262 buildTimelineSegments` 在 **没有 history** 时最多切两段：`[startedAt—activeSince)` unknown 斜纹 + `[activeSince—endedAt]` 当前态；若 `activeSince` ≤ 窗口起点（2h 窗口下几乎必然），直接 `return [{state: currentState, from, to}]` → **单段单色**。
2. `overview-timeline-model.ts` 的 `history` 参数**没有任何调用方传值**（`overview-timeline.tsx:102` 与 `session-overview.tsx:3060` 两处都只传 `{nowMs, windowMs}`）。
3. 后端 `pkg/agentstatus` 只保留**当前态**（`AgentStatus` 结构 + `blockState`），没有任何历史记录点。`design/plans/overview-board-timeline.md` §4 的环形历史从未实现。

## 做什么

### 1. 后端：`pkg/agentstatus` 状态环形历史

- 新类型 `AgentStatusSegment { fromMs, toMs, state, phase }`（**关闭段**；当前开段仍由 `activeSince` + `state` 表达，不重复存）。
- `statusManager.blockState` 增加 `history []AgentStatusSegment`：
  - 写点**唯一**：`report()` / `release()` 里 `willEmit == true` 时（即"呈现态真的变了"），把上一段关闭并 append 新段；同 state 的重报**不 append**（`sameStatus()` 已排除 UpdatedAt/ActiveSince，直接复用 `willEmit`）。
  - 每块 cap **200 段**（约 8KB）；全局 cap **1MB**，超限按「最久未活动块」LRU 淘汰整块历史。
  - `release` 把前一段按其状态在关块时刻**收口**（bar 右端明确；不另画 release 色——整段重涂灰会抹掉最后的运行色，违反「什么时候在跑」的本包目标）。
- 持久化：`<waveDataDir>/agentstatus-history.jsonl`，**append-only 行**（`{blockId, fromMs, toMs, state, phase}`），单写点 + 互斥；启动时加载并按「每块 200 段 / 30 天」压缩重写一次。理由：无持久化则每次重启后 8h/24h/7d 窗口全部退回单色，等于没修。

### 2. 后端：只读查询面

- 新 RPC `AgentStatusHistoryCommand(blockIds []string) map[string][]AgentStatusSegment`（只读、无推送、无广播）。
- **不给 `AgentStatus` 加 History 字段**：`publishAgentStatus` 每次状态变化都会广播整个结构，携 200 段等于每事件几十 KB 无效流量。

### 3. 前端：接线 + 取数

- `frontend/app/agent-status/agent-status-store.ts` 旁新增历史缓存（按 blockId，`Map` + 5s 去重），提供 `ensureAgentStatusHistory(blockIds)`。
- `session-overview.tsx`：时间线视图可见时按当前可见行 blockIds 调该查询；`agentstatus` 事件后 debounce 2s 刷新一次；窗口（2h/8h/24h/7d）切换时刷新。
- `overview-timeline.tsx:102` 与 `session-overview.tsx:3060`（卡片迷你时间线）两处都改为把 `history[blockId]` 传进 `buildTimelineSegments` / `buildTimelineBar` 的 `history` 参数 —— **模型层与组件结构不改**（§4 早已预留）。
- 无历史（老块、加载前）自动退回 G2.1 两段，行为与今天一致（可回滚语义）。

### 4. 验证（离线可判定 + 真机后置）

- `scripts/verify/overview-timeline/` 扩展 ≥3 条断言（多段渲染 / unknown 斜纹 / 段色对应）——**已写进 verify.mjs 但不在本包判据内**（nita 2026-12-11：本机性能不足，不起真机实例；留待有富余机器或 G7 复核时跑）。
- 离线替代：历史缓存单元测试 `frontend/app/agent-status/agent-status-history-cache.test.ts`（去重 / peek / 失败降级 / 失效重取）。

## 不做什么

- 不改 `AgentStatus` 结构的现有字段语义、不改 `sameStatus()` 判定、不动 SourceGate。
- 不做「按对话轮拆分（G3）」，不做历史回填（历史从本包上线时刻开始积累）。
- 不做 `wsh` CLI 入口（P0 只要前端可读；CLI 留给后续需要时再加）。

## 验收判据

- [x] `go test ./pkg/agentstatus/ -count=1 && echo AGENTSTATUS_HIST_OK` → `AGENTSTATUS_HIST_OK` ✅ 2026-12-11（8 新例：append 条件 / 同态不 append / 200 cap / LRU 淘汰 / jsonl 重载 / release 收口 / 拷贝 / 多块查询）
- [x] `npx vitest run frontend/app/session-overview/overview-timeline-model.test.ts && echo OTM_HIST_OK` → `OTM_HIST_OK` ✅ 2026-12-11（37/37，新增 7 例：窗口裁剪 / 补 unknown / 尾部接当前态 / 零宽丢弃 / 释放块无尾段 / 退化两段 / 多段 pct）
- [x] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62` ✅ 2026-12-11
- [x] `npx vitest run frontend/app/agent-status/agent-status-history-cache.test.ts && echo ASHC_OK` → `ASHC_OK` ✅ 2026-12-11（6/6）
      （≥4 例：5s 去重 / peek 只读快照 / 失败静默降级 / 失效后重取；真机台按 nita 2026-12-11 指示不跑，留 G7）

## 回滚

历史字段全部 additive optional；前端不传 `history` 即退回 G2.1 两段（今天的行为）。单 commit revert 恢复到无历史；jsonl 文件可留可删（不影响读路径）。无数据迁移。

## 上游 / 参考

- `design/plans/overview-board-timeline.md` §3 / §4 / §4.5（G2 设计 + G2.1 已落地退化实现 + 后端记录点结论）
- `pkg/agentstatus/agentstatus.go:376 report()` / `:456 willEmit`
- `frontend/app/session-overview/overview-timeline-model.ts:262 buildTimelineSegments`
