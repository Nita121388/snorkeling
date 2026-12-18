---
id: N-1127-perf-w3-2b-search-streaming
title: "W3-2 阶段 C：全文搜索流式 rows.Next()——高命中 P50 -36%、峰值堆 -39%、总分配 -55%（design §3.C 已三策略实测裁决，保持 Unicode 子串语义 0 语义漂移）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-17 W3-2 拆包（原 N-1127-perf-w3-2-index-rework 范围拆分），design.md §3 阶段 C"
task: .trellis/tasks/11-25-aisessions-index-perf-plan
order: 100
touch: [pkg/aisessions/sqlite_read.go, pkg/aisessions/search_test.go]
rollback: "git revert 提交；各阶段均有独立回滚设计"
budget: {minutes: 120, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T08:13:15Z"
---

# W3-2 阶段 C：全文搜索流式 rows.Next()——高命中 P50 -36%、峰值堆 -39%、总分配 -55%（design §3.C 已三策略实测裁决，保持 Unicode 子串语义 0 语义漂移）

## 背景

阶段 C：搜索改 rows.Next() 流式逐行处理（design §3.C 实测裁决：高命中（错误，4454 命中）P50 4789.5→3062.5ms -36.1%、峰值堆 104.97→64.03MB -39%、总分配 1230→548MB -55.5%；无命中仍 8.5s 级——FTS5 trigram 加速器另立项）。红线：保持 strings.ToLower+Contains 的 Unicode 子串语义（10 例对拍 0 漂移）；三路径不混（thinking 不搜/GUI List 不搜正文/详情前端子串）。

来源：2026-12-17 W3-2 拆包（原 N-1127-perf-w3-2-index-rework 一揽子范围拆分；核证与拆包依据 .trellis/tasks/11-25-aisessions-index-perf-plan/phase-a-execution-plan.md §8）。

## 来源

- self：2026-12-17 W3-2 拆包（原 N-1127-perf-w3-2-index-rework 范围拆分），design.md §3 阶段 C

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/aisessions/ -count=1" 2>&1 | grep -c "^ok"` → `1`

## 记录

_（待补）_
