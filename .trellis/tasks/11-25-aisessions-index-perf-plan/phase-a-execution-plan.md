# W3-2 索引整改：阶段 A 执行计划（2026-12-17 核证版）

> 状态：**计划已核证，未开工**。本文档是 `N-1127-perf-w3-2-index-rework` 拆包后的阶段 A 详细方案。
> 证据全部来自 2026-12-17 本机实测（非 11-25 快照重放）。
> 上游设计：本目录 `design.md`（11-25 调查轮）+ `research/performance-baseline.md`。

## 0. 一句话结论

阶段 A（删重复索引 + user 部分索引）把握高（~90%）、数据风险≈0、对用户的影响是一次性启动延迟（估 30 秒~2 分钟）与磁盘不立刻回收；收益是每库 ~604MB 冗余消除 + turn 扫描提速（基线 30.3ms→9.2ms）。B/C/D 阶段各自单独建包，不在本轮。

## 1. 现状证据（本机生产库实测，2026-12-17 13:49）

库：`C:\Users\chemclin\.snorkeling\ai-sessions\index-v2.sqlite`，**3,722,682,368 B（3.72GB）**，dbstat 只读测量：

| 索引 | 实测大小 | 性质 |
|---|---|---|
| `sqlite_autoindex_ai_session_messages_1`（PK 自动索引） | **309.2 MB** | 保留 |
| `idx_ai_session_messages_session` | **309.2 MB** | 与上行**逐字节同列序重复**（消息表 PK = `(session_key, seq)`，索引列 = `(session_key, seq)`），纯冗余 → **删** |
| `idx_ai_session_messages_user` | **295.2 MB** | 全角色索引；改 `WHERE role='user'` 部分索引后，11-25 基线为 **14.4 MB（-94.8%）** → **重建为部分索引** |
| 其余索引合计 | ~8 MB | 不动 |

- 可消除冗余：**~590-604 MB/库**（删 309 + 部分化 295→14）。
- 11-25 基线快照（3.42GB）与基准工具 followup.exe 已在历次 tmp 清理中删除；本文档数字为 2026-12-17 直测，与基线一致（当时重复索引 295.9MB，本库现为 309.2MB——库还在增长）。

## 2. 范围（做/不做）

**做（阶段 A）**：
1. 建表 DDL：删除 `idx_ai_session_messages_session` 一行；`idx_ai_session_messages_user` 改为 `... (session_key, role, seq) WHERE role = 'user'`（部分索引）。
2. 存量库迁移：`schema_version` bump + 一次性 `DROP INDEX IF EXISTS idx_ai_session_messages_session` + `DROP INDEX IF EXISTS idx_ai_session_messages_user`（旧全量版）+ `CREATE INDEX`（部分版）。挂 `init()` 既有迁移框架（`migrateThinkingMessageCache` / `migrateSessionTags` 同款模式）。
3. 更新/新增测试：现索引断言改为锁部分索引条件（`sqlite_master.sql` 含 `WHERE role = 'user'`）；新增迁移用例（旧 schema fixture → 迁移后形态）。
4. 真实库副本演练 + 前后 dbstat 数字（见 §6 判据）。

**不做（本轮红线）**：
- **VACUUM 不进自动路径**（design §3 阶段 A 第 5 条：只在应用关闭/维护窗口做；本轮完全不做，见 §5）。
- 阶段 B（整数 fk sidecar 双读双写）、阶段 C（搜索流式）、阶段 D（SaveMessages 增量）——各自建包排后续轮（见 §8）。
- 不动任何行数据、不动消息表 schema、不动查询语句（`sqlite_read.go` 4 个消费查询零改动）。

## 3. 查询安全性论证（已逐条核证）

### 3.1 删 `idx_ai_session_messages_session` 为何安全

消息表 PK = `(session_key, seq)` → SQLite 自动建 `sqlite_autoindex_ai_session_messages_1`，列序与被删索引**完全相同**。SQLite 对重复索引只会选用其一，删除后所有原查询计划落到自动索引，**计划与扫描量不变**（11-25 基线已用 EXPLAIN QUERY PLAN 证实，本方案维持该结论，判据里重验）。

### 3.2 user 部分索引为何安全

部分索引只可能被「WHERE 命中部分索引条件」的查询使用；全仓 `ai_session_messages` 上带该索引的查询共 4 处（`pkg/aisessions/sqlite_read.go`）：

| 行号 | 查询形态 | `role='user'`？ |
|---|---|---|
| :61 | `COUNT(*) WHERE session_key=? AND role='user' AND <userTextNotEmpty>` | ✅ |
| :90 | `SELECT ... WHERE session_key=? AND role='user' AND ...` | ✅ |
| :119 | `SELECT ... WHERE session_key=? AND role='user' AND ...` | ✅ |
| :137 | `WHERE role='user' AND (prev_role IS NULL OR prev_role != 'user')`（全表窗口函数，本就不用该索引） | ✅ |

无一处「`session_key + role 任意值`」的索引消费——不存在因部分化而计划退化或漏行的路径。

## 4. 迁移机制（挂既有框架）

- 位置：`OpenSQLiteIndex → init()` 的 `schema_version` 迁移链（`pkg/aisessions/sqlite_index.go:159` 起，先例 `migrateThinkingMessageCache` / `migrateSessionTags`）。
- 幂等：`DROP INDEX IF EXISTS` + `CREATE INDEX IF NOT EXISTS`；schema_version 守卫保证同库只迁移一次。
- 事务性：SQLite DDL 可回滚，迁移中途崩溃 → 库保持旧 schema，下次启动重试。**无数据损坏面**（索引是可重建物）。
- 快路径缓存注意：`sqliteInitCache` 按进程缓存 init 结果（第 28 轮已在其上修过旧库模拟），迁移用例须先失效缓存（先例 `TestSQLiteIndexEmojiTablesCreatedIdempotently`）。

## 5. 用户影响（nita 本地）

| 项 | 影响 |
|---|---|
| 一次性启动延迟 | 迁移在 app 启动开索引时跑：DROP 亚秒；建部分索引需全表扫消息表（1.17M 行），估 **30 秒~2 分钟**（一次性；期间 AI Sessions 不可用，本来就在启动路径）。之后启动恢复正常 |
| 磁盘大小 | **不会立刻变小**：~604MB 变 free pages 留在 3.72GB 文件内，被后续写入复用（抑制文件增长）。真正回收需维护窗口 VACUUM（关 app，~3-8 分钟，需 ~4GB 空闲盘）——**单独窗口做，可由 duty-relay 代跑（先备份），不自动** |
| 旧版本共存 | 旧二进制 `CREATE INDEX IF NOT EXISTS` 会**把删掉的重复索引加回来**（重建 309MB，无害但收益回吐）；部分索引同名不会被覆盖。共存期接受（design §3 已评估），不做 maintenance 设置门 |
| 数据 | 行数据零触碰；最坏情况=白做，不会丢会话 |

## 6. 验收判据（机器可判定、真数字；prove 用）

1. 迁移用例：旧 schema fixture（含两个全量索引）→ 打开迁移后 → `sqlite_master` 无 `idx_ai_session_messages_session`、`idx_ai_session_messages_user` 的 sql 含 `WHERE role = 'user'`。
2. 全量回归：`go test ./pkg/aisessions/ ./pkg/service/aisessionsservice/ -count=1` 全绿（含更新后的索引断言用例）。
3. 查询计划 parity：对 §3.2 四查询 + 会话消息顺序读做 `EXPLAIN QUERY PLAN` 前后对拍（fixture 库），计划列出的索引/扫描形态等价（删重复后落自动索引）。
4. 真实库副本演练：copy `index-v2.sqlite`（关 app 后）→ 迁移 → dbstat 数字：`idx_ai_session_messages_session` 0 行、部分索引 ≤ 20MB、库文件 free 页增加 ≈ 600MB 量级（`PRAGMA freelist_count` × page_size）。
5. `go vet` 0 行；tsc 62 = 基线 62（零 frontend 改动，兜底）。

**prove 注意（第 40/44 轮踩坑沉淀）**：判据命令须 cmd.exe 兼容（`go` 用 `powershell -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ..."` 包装）；vitest 如涉及须 `node_modules\.bin\vitest.cmd` 且 grep 避开 ANSI 色码夹层；tsc 2.5 分钟超 prove 120s 上限，主链路手跑记账（N39/N44 先例）。

## 7. 回滚

- 代码回滚 = revert 提交（DDL 里加回两行 `CREATE INDEX IF NOT EXISTS` 全量版）。
- 库回滚 = 无需：旧二进制打开时自动重建全量索引（见 §5 共存行为）。
- 不留持久化副作用；迁移后的库对旧二进制完全可用。

## 8. 拆包计划（本轮一并执行的台账动作）

- `N-1127-perf-w3-2-index-rework`：**改判据为 §6**（现只有一条弱 go test 判据）、缩范围为阶段 A、touch 限 `pkg/aisessions/{sqlite_index.go,sqlite_index_test.go}` + 新增 `w3_2_index_test.go`、预算 120 分钟。
- 新建包（各自判据另拟，方向）：
  - `N-1127-perf-w3-2b-search-streaming`（阶段 C：`rows.Next()` 流式，实测裁决已在 design §3.C）
  - `N-1127-perf-w3-2c-sidecar-meta`（阶段 B：整数 fk sidecar，需先重建大库回归台）
  - `N-1127-perf-w3-2d-save-messages-incremental`（阶段 D：**前置** = loadAll freshness 修复落地，见 design §2.3）
- VACUUM 窗口：待 nita 指定（或授权 duty-relay 代跑：关 app → 备份 → `VACUUM` → 前后大小/free 页数字）。

## 9. 开放问题（开工前无需回答，记录在案）

1. VACUUM 时机偏好：nita 手动 / duty-relay 代跑 / 以后做成维护命令？
2. 旧版本共存期是否需要 maintenance 设置门（design 留的选项，默认接受回吐）？
3. 阶段 B 的大库回归台：直接用真实库副本（3.72GB copy）还是重建合成大库？

## 10. 证据文件索引

- 本文档实测命令与数字：`dbstat` 只读查询于 2026-12-17（见 §1 表）。
- 11-25 调查轮全量产物：本目录 `design.md` / `research/performance-baseline.md` / `research/rpc-timeout-root-cause.md` / `docs/answers/aisessions-index-perf-plan-20261126.html`。
- 消费查询清单：`pkg/aisessions/sqlite_read.go:61,90,119,137`。
- 消息表 PK：`pkg/aisessions/sqlite_index.go:213-223`。
- 迁移框架先例：`sqlite_index.go:159` init + `:647` migrateThinkingMessageCache + `:662` migrateSessionTags。
- 讨论记录：2026-12-17 与 nita 的三轮评估（影响面 → 分阶段把握 → 风险/本地影响），duty-relay 会话。
