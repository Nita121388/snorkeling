---
id: N-1127-perf-w3-2d-save-messages-incremental
title: "W3-2 阶段 D：SaveMessages 增量写入（canonical prefix diff 后替换；前置=loadAll freshness 修复落地，design §2.3/§3-D）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-17 W3-2 拆包（原包范围拆分），design.md §3 阶段 D；硬前置：DetailDelta continuation mtime/size 修复（design §2.3）未落不做"
task: .trellis/tasks/11-25-aisessions-index-perf-plan
order: 100
touch: [pkg/aisessions/manager.go, pkg/aisessions/sqlite_index.go]
rollback: "git revert 提交；各阶段均有独立回滚设计"
budget: {minutes: 120, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T08:13:17Z"
---

# W3-2 阶段 D：SaveMessages 增量写入（canonical prefix diff 后替换；前置=loadAll freshness 修复落地，design §2.3/§3-D）

## 背景

阶段 D：SaveMessages 增量（canonical prefix diff 验证后只替换变化后缀，整会话替换保留为 fallback）。硬前置=loadAll freshness 修复（design §2.3 的 continuation mtime/size=0 乒乓写放大，含 real↔0 假命中实测 8 帧证据）先落单独包；provider 返回完整 canonical 列表不能简单按最大 seq append（pi 分支展开可能重排 seq）。

来源：2026-12-17 W3-2 拆包（原 N-1127-perf-w3-2-index-rework 一揽子范围拆分；核证与拆包依据 .trellis/tasks/11-25-aisessions-index-perf-plan/phase-a-execution-plan.md §8）。

## 来源

- self：2026-12-17 W3-2 拆包（原包范围拆分），design.md §3 阶段 D；硬前置：DetailDelta continuation mtime/size 修复（design §2.3）未落不做

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/aisessions/ -count=1" 2>&1 | grep -c "^ok"` → `1`

## 记录

_（待补）_
