# 设计：Overview 甘特状态历史（G2）

> 上游 PRD：`.trellis/tasks/12-11-overview-timeline-history/prd.md`
> 设计依据：`design/plans/overview-board-timeline.md` §4（环形历史）、§4.5（G2.1 已落地 + 后端记录点结论）

## 1. 边界与数据流

```
                    ┌───────────── pkg/agentstatus ─────────────┐
status report ─────▶ report()/release()  ── willEmit ──▶ appendSegment()
(hook/agentscope)   │   blockState{ history []Segment }           │
                    └──────────────────┬───────────────────────────┘
                                       │ ① 内存 ring（每块 200 段 / 全局 1MB LRU）
                                       │ ② jsonl 追加（<waveDataDir>/agentstatus-history.jsonl）
                                       ▼
                    AgentStatusHistoryCommand(blockIds)  ← 只读 RPC
                                       ▼
                    agent-status-store.ts  历史缓存（Map<blockId, Segment[]>）
                                       ▼
                    session-overview.tsx  timelineRows / miniTimelines
                                       ▼
                    buildTimelineSegments(row, {history})   ← 已有参数，零结构改动
```

关键边界：

- **写点唯一**：`report()` / `release()` 内 `willEmit == true` 处。`sameStatus()` 已把 `UpdatedAt/ActiveSince` 排除，所以 `willEmit` 就是"呈现态变化"的精确信号——不另写判定，避免与状态机分叉。
- **不碰 AgentStatus 结构**：历史不进 `AgentStatus`，也不进 `publishAgentStatus` 的事件载荷。理由：状态事件是高频推送面，200 段 × 100+ 块会污染每个 push。
- **读面独立**：新 RPC 只读，不广播。

## 2. 后端类型与容量

```go
// pkg/agentstatus/history.go
type AgentStatusSegment struct {
    FromMs int64  `json:"fromMs"`
    ToMs   int64  `json:"toMs"`
    State  string `json:"state"`
    Phase  string `json:"phase,omitempty"`
}

const (
    HistoryMaxSegmentsPerBlock = 200
    HistoryMaxTotalBytes       = 1 << 20 // 1MB
    HistoryRetentionMs         = 30 * 24 * 3600 * 1000
)
```

- `blockState.history []AgentStatusSegment`：**关闭段**集合。开段（当前态）仍由 `AgentStatus.ActiveSince + State` 表达，不重复存，避免"开段何时关闭"的二义。
- append 规则（在 `report()` 的 `willEmit` 分支、`release()` 的 `willEmit` 分支）：
  ```
  prev := 上一段开段 = (activeSinceOf(prevStatus), nowMs, normalize(prevState), prevPhase)
  if prev.FromMs < nowMs: history = append(history, prev)
  ```
- 裁剪：每块 append 后若 `len > 200` → 从头丢，保留最新 200。
- 全局上限：维护 `map[blockId]int64 lastActiveMs`；每次 append 后若总字节超 1MB，按 `lastActiveMs` 升序淘汰整块历史，直到降到 80%（滞后避免抖动）。
- 互斥：所有历史读写都在 `statusManager.lock` 内（现有锁，不新增锁）。
- `get(blockId)` 快照不含历史；新增 `History(blockIds []string) map[string][]AgentStatusSegment` 返回**拷贝**（防外部改 ring）。

## 3. 持久化（jsonl）

- 路径：`filepath.Join(wavebase.GetWaveDataDir(), "agentstatus-history.jsonl")`。
- 行格式：`{"blockId":"...","fromMs":...,"toMs":...,"state":"...","phase":"..."}`，每段一行，append（`O_APPEND|O_CREATE|O_WRONLY`，互斥）。
- 写失败只记一次日志并置 `persistDisabled`（避免每段刷日志）；内存 ring 不受影响。
- 加载：启动时 `init()`（懒加载一次，`sync.Once`）读全文件：
  - 丢弃 `toMs < now-30d` 的行；
  - 每块保留最新 200；
  - 按 blockId 重建 ring；
  - 之后重写一次压缩后的文件（tmp + rename）。
- 写放大评估：一次状态变化一行（~80B）。假设 20 个活跃 agent、每轮 4 次变化、每小时 2 轮 ≈ 160 行/小时 ≈ 12KB/小时 —— 可接受；30 天压缩周期足够。

## 4. RPC 面

- `pkg/wshrpc/wshrpctypes.go`：
  ```go
  // AgentStatusHistoryCommand
  Command: "agentstatushistory"
  DataType: []string          // blockIds
  RespType: map[string][]agentstatus.AgentStatusSegment
  ```
- `pkg/wshrpc/wshserver`：薄转调 `agentstatus.History(blockIds)`（拒绝 `blockIds == nil`？空数组 = 返回空 map；上限 256 个 id，超出截断）。
- 生成物：`node scripts/run-task.mjs generate` → `frontend/types/gotypes.d.ts`、（wshclient 需要时同步四文件注册）。
  注意：本次**不加 wsh CLI 子命令**，所以 `cmd/wsh` 白名单外不动。

## 5. 前端接线

- `frontend/app/agent-status/agent-status-store.ts`（同目录新增 `agent-status-history-cache.ts` 更好，独立文件不拉大 store）：
  ```ts
  const cache = new Map<string, AgentStatusSegment[]>();
  const inflight = new Map<string, Promise<void>>();
  export async function ensureAgentStatusHistory(blockIds: string[]): Promise<void>;
  export function peekAgentStatusHistory(blockId: string): AgentStatusSegment[] | null;
  ```
  - 幂等：同一组 blockIds 在 5s 内不重复请求；缺失的 id 才请求。
  - 失败：静默降级（时间线退回 G2.1 两段），pslog 记一条。
- `session-overview.tsx`：
  - 已有 `agentStatuses` memo；新增 `historyVersion` atom（或 state）在历史缓存更新时 bump。
  - 时间线视图可见（`viewMode === timeline`）时 `useEffect` → `ensureAgentStatusHistory(visibleRows.map(blockId))`。
  - `agentstatus` 事件：复用现有订阅点，加 2s debounce 触发 `ensureAgentStatusHistory`（失效 + 重取）。
  - 窗口切换（`timelineRange` 变化）：清缓存版本号，强制重取（window 只影响渲染裁剪，其实可取一次全量——但 P0 保留按窗口刷新，语义简单）。
- 传参：`overview-timeline.tsx:102` 与 `session-overview.tsx:3060` 两处 `buildTimelineBar/Segments` 增加 `history: peekAgentStatusHistory(row.blockId) ?? undefined`。
- 事件类型：`AgentStatusSegment` 加进 `agent-status-types.ts`（从 gotypes 重新导出或本地声明，跟随现有惯例）。

## 6. 验证策略（分层）

| 层 | 手段 | 证明什么 |
|---|---|---|
| L1 | `go test ./pkg/agentstatus/` | ring 规则（append 条件/裁剪/LRU/持久化还原/release 终段） |
| L1 | `vitest overview-timeline-model.test.ts` | history 裁剪/补洞/多段 pct 换算 |
| L1 | `frontend/app/agent-status/agent-status-history-cache.test.ts` | 缓存语义：5s 去重 / peek / 失败降级 / 失效重取（替代真机台的离线判据） |

**真机台后置（2026-12-11 nita：本机性能不足，不起真机实例）**：`scripts/verify/overview-timeline/verify.mjs`
新增的多段断言已写好但不在本包判据内，留待有富余的机器或 G7 复核时执行。
届时造多段数据的方式：**store 注入**——探针在 renderer 里调用历史缓存写入面（不新增测试专用 RPC）
塞 3 段历史后触发重渲染；若 store 无法从探针写入，退回 `wsh` 两次 `agentstatus` 上报（working→idle）。

## 7. 风险与对策

| 风险 | 对策 |
|---|---|
| 高频状态变化把 jsonl 写爆 | 每块 200 cap + 30d 保留 + 启动压缩；写失败降级 |
| 全局 1MB 被少数块吃满 | LRU 按 lastActive 淘汰整块，滞后阈值 80% |
| 前端每次 render 打 RPC | 5s 去重 + 只在 timeline 可见时取 + debounce 2s |
| `willEmit` 语义被后人改坏 | 在 `history.go` 顶部写「写点唯一」注释 + go test 锁「同态重报不 append」 |
| 老块无历史 → 又变单色 | 这是预期降级（G2.1 两段），PRD 已写明；不做回填 |

## 8. 与现有契约的兼容

- `sameStatus()`、`SanitizeReport`、`SourceGate`、`publishAgentStatus` 零改动。
- 前端不传 `history` 的调用点行为与今天完全一致。
- `overview-timeline-model.test.ts` 原 30 例必须全绿（新增例只加不减）。
