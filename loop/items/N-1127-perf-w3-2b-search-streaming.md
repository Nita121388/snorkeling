---
id: N-1127-perf-w3-2b-search-streaming
title: "W3-2 阶段 C：全文搜索流式 rows.Next()——高命中 P50 -36%、峰值堆 -39%、总分配 -55%（design §3.C 已三策略实测裁决，保持 Unicode 子串语义 0 语义漂移）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-17 W3-2 拆包（原 N-1127-perf-w3-2-index-rework 范围拆分），design.md §3 阶段 C"
task: .trellis/tasks/12-18-w3-2b-search-streaming
order: 100
touch: [pkg/aisessions/sqlite_index.go, pkg/aisessions/search_test.go]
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

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/aisessions/ -run TestW32b -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/aisessions/" 2>&1 | wc -l` → `0`

（整包 count=1/count=3 由主链路手跑记账，prove 120s 上限先例）

## 记录

- 定位：\`SQLiteIndex.Search\`（sqlite_index.go）内层块原为整会话 \`SELECT text\` 物化 \`[]string\` 再 Contains——即 design 实测 866MB 拉取路径。三路径边界确认：thinking 分列天然不搜、GUI List 只走元数据、详情前端子串，均未触碰。
- 修法：\`Search\` 内层改调新方法 \`sessionTextMatches\`（rows.Next() 逐行 + 命中即 return + rows.Err() + ctx 取消尊重）；SQL 与 strings.ToLower+Contains 判定逐字保留，无 FTS5、无 SQL lower()、无截断。
- 红证（\`loop/red/N-1127-perf-w3-2b-search-streaming.txt\`）：14 形态 parity 改前全 PASS（vs 测试内 bulk shadow 逐字段 DeepEqual）；\`TestW32bSearchStreamingAllocBound\` 改前 FAIL（TotalAlloc 49.08MB 超 12.58MB 上限、AllocsPerRun 13407 超 1500）。
- prove：契约改后绿；整包 count=1 ok 41.1s、count=3 ok 120.5s、vet 0 行。基准（同语料 24 会话×100 行×~20KB，needle 在每会话第 1 行）：扫描行 2400→24（-99.0%）、单查 TotalAlloc 49.08→0.14MB（-99.7%）、AllocsPerRun 13407→1215（-90.9%）、耗时 93.95→0.615ms（-99.3%）；无命中仍需全扫（FTS5 trigram 另立项，design §3.C）。
- GitNexus：\`impact Search\`/\`sessionTextMatches\` 均 LOW/4 上游；detect-changes 聚合如实（本轮索引因 WAL 损坏全量重建，54,254 nodes，与旧计数不可比）。
- 真机 ⏭ skipped；G7 留 nita。
