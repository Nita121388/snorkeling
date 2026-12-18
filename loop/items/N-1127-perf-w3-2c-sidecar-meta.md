---
id: N-1127-perf-w3-2c-sidecar-meta
title: "W3-2 阶段 B：整数 session_fk 窄元数据 sidecar（dual-read/dual-write + generation 新鲜度；turn 扫描基线 30.3ms→9.2ms）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-17 W3-2 拆包（原包范围拆分），design.md §3 阶段 B；需先重建大库回归台（3.42GB 快照已失）"
task: .trellis/tasks/11-25-aisessions-index-perf-plan
order: 100
touch: [pkg/aisessions/sqlite_index.go, pkg/aisessions/sqlite_read.go, pkg/aisessions/manager.go]
rollback: "git revert 提交；各阶段均有独立回滚设计"
budget: {minutes: 120, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T08:13:16Z"
---

# W3-2 阶段 B：整数 session_fk 窄元数据 sidecar（dual-read/dual-write + generation 新鲜度；turn 扫描基线 30.3ms→9.2ms）

## 背景

阶段 B：ai_session_message_map（session_fk 整数 PK）+ ai_session_message_meta 窄元数据 WITHOUT ROWID（design §3.B DDL 现成）；dual-read（sidecar 优先、generation 不符回退宽表）+ dual-write 同事务；feature flag 切流，回滚=停读 sidecar。前置：重建大库回归台（11-25 快照 3.42GB 已失，用真实库副本）；基线 turn 扫描 30.3→9.2ms。

来源：2026-12-17 W3-2 拆包（原 N-1127-perf-w3-2-index-rework 一揽子范围拆分；核证与拆包依据 .trellis/tasks/11-25-aisessions-index-perf-plan/phase-a-execution-plan.md §8）。

## 来源

- self：2026-12-17 W3-2 拆包（原包范围拆分），design.md §3 阶段 B；需先重建大库回归台（3.42GB 快照已失）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/aisessions/ -count=1" 2>&1 | grep -c "^ok"` → `1`

## 记录

_（待补）_
