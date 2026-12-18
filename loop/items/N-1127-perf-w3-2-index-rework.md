---
id: N-1127-perf-w3-2-index-rework
title: "W3-2 阶段 A：删重复索引 idx_ai_session_messages_session + user 部分索引 WHERE role='user'（拆包后范围；B/C/D 见 w3-2b/c/d 包）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "HANDOFF.md W3-2 段 + .trellis/tasks/11-25-aisessions-index-perf-plan/{design.md,NEXT-STEPS.md}"
task: 11-25-aisessions-index-perf-plan
order: 100
touch: [pkg/aisessions/sqlite_index.go, pkg/aisessions/sqlite_read.go, pkg/aisessions/sessionread_test.go, pkg/aisessions/w3_2_index_test.go]
rollback: null
budget: {minutes: 150}
releaseCandidate: false
createdAt: "2026-11-27T01:25:16Z"
feature: perf-hardening
---

# W3-2 阶段 A：删重复索引 + user 部分索引（拆包后范围）

## 背景

执行计划：`.trellis/tasks/11-25-aisessions-index-perf-plan/phase-a-execution-plan.md`（2026-12-17 核证版，nita 已同意方向）。本包为拆包后的阶段 A：

- 删 `idx_ai_session_messages_session`——与 PK 自动索引 `sqlite_autoindex_ai_session_messages_1` **逐字节同列序重复**（本机生产库实测 309.2 MB）；
- `idx_ai_session_messages_user` 改部分索引 `WHERE role = 'user'`（实测 295.2 MB → 基线 14.4 MB）；
- 存量库迁移挂 `init()` 既有 schema_version 链（DROP IF EXISTS + CREATE IF NOT EXISTS，幂等）；
- **VACUUM 禁止进自动路径**（plan 红线，维护窗口单独做）；
- 阶段 B（w3-2c sidecar）/ C（w3-2b 搜索流式）/ D（w3-2d SaveMessages 增量）各自建包，不在本包。

安全依据：4 个消费查询（`sqlite_read.go:61/90/119/137`）全部带 `role='user'`；删重复索引后计划落 PK 自动索引，扫描量不变（plan §3 已逐条核证）。

## 来源

- self：HANDOFF.md W3-2 段 + .trellis/tasks/11-25-aisessions-index-perf-plan/{design.md,NEXT-STEPS.md}

## 验收判据

（prove 内置 120s/条 + pkg/aisessions 默认路径测试隔离缺陷：`NewManager("",nil)` 会打开开发机真实 3.7GB 库——与本轮无关但影响 prove 稳定性，故判据统一带 `WAVETERM_AI_SESSIONS_*` 指向仓库 `tmp/` 隔离库；`-count=3`（113.7s）与消费面 `pkg/service/aisessionsservice` 由主链路手跑记账，N39/N44/N45 先例）

- [ ] `set "WAVETERM_AI_SESSIONS_SQLITE_INDEX=tmp/prove-w32-a.sqlite" && set "WAVETERM_AI_SESSIONS_META=tmp/prove-w32-a-meta.json" && powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/aisessions/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `set "WAVETERM_AI_SESSIONS_SQLITE_INDEX=tmp/prove-w32-a.sqlite" && set "WAVETERM_AI_SESSIONS_META=tmp/prove-w32-a-meta.json" && powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/aisessions/" 2>&1 | wc -l` → `0`

（新契约 `w3_2_index_test.go` 内含：旧库迁移形态、部分索引条件断言、查询计划 parity；一并随 pkg/aisessions 跑。`pkg/service/aisessionsservice` 消费面与真实库副本演练由主链路手跑记账，prove 120s 上限先例 N44/N45。）

## 记录

- 2026-12-17 拆包：原包把 design.md 阶段 A–D 全塞进一个 P1 包（预算 150 分钟）属打包错误，拆为本包（A）+ w3-2b/c/d 三包（搜索流式/sidecar/SaveMessages 增量）；核证见 phase-a-execution-plan.md。
- 红证：`loop/red/N-1127-perf-w3-2-index-rework-phase-a.txt`——改前 3 例确定性契约红 + 3 例查询计划红（改前 seq 顺序读/COUNT/turn 窗口扫描全落在待删重复索引上，`SEARCH USING INDEX`/`USING COVERING INDEX` 两种形态，删后由同列同序 PK 自动索引承接——parity 论证素材）。
- 修法（`sqlite_index.go`）：schema_version 4→5 + DDL 改两行 + `migrateMessageIndexes` 幂等迁移（version<5 时 DROP IF EXISTS 两条旧名 + CREATE 部分版）；`sqlite_read.go` 仅注释一行（过期索引名→PK autoindex）；`sessionread_test.go` 断言同步；新契约 5 条（fresh 形态/旧库迁移含数据存活+幂等/EXPLAIN QUERY PLAN parity×4 消费查询+顺序读）。
- prove（隔离环境）：`-count=1` ok 37.7s、`-count=3` ok 113.7s、消费面 `pkg/service/aisessionsservice` ok（58 例）64.2s/64.3s 连续两轮、`go vet` 0 行。
- 副本演练（plan §6 判据 4）：在线 backup 快照 3.47GiB（112.5s）→ 真实 OpenSQLiteIndex 迁移 **44.69s** → 重复索引 278.66MB→**0**、user 索引 288.58MB→**14.54MB（-95.0%）**、autoindex 309.89MB 不变、freelist 36.0MB→**588.7MB（+564.9MB）**、文件大小不变（无 VACUUM）、130 万行零触碰；副本已删。
- 真库意外事件（已决策维持现状）：prove 首跑经 `NewManager("",nil)→DefaultSQLiteIndexPath()` 在真实库执行了迁移；运行中旧版 app（0.14.6-beta）随即重建 278.7MB 重复索引并重置 version 4——**plan §5 旧版共存预言实测成立**。真库现状=共存期混合态，行数据零触碰，新二进制上线首开自动完成第二次迁移即终态。
- GitNexus：`impact OpenSQLiteIndex` **HIGH**（49 上游/4 模块，open 路径固有半径，契约+真库演练双重验证）；`impact migrateMessageIndexes` **LOW**（3 上游）；`detect-changes --scope all` 聚合值 medium（混入并发 agent 未提交改动，受影响 flow 为 WorkspaceElem 族与本轮无关）。
- 真机 ⏭ skipped（纯索引层）；G7 留 nita。
