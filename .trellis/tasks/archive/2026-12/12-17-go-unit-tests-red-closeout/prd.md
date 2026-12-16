# Go 单测 4 红收口：agentcontrol client 残留污染 + aisessions 快路径遮蔽旧库模拟

## Goal

修复 CI Go unit tests 暴露的 4 个本地可复现确定性失败：pkg/agentcontrol TestBuildUIActiveSelfDistinct/TestBuildUIActiveFocusedUnavailableDegrades（tab_ops_test withActiveWindow 残留 client 行污染 DBGetSingleton LIMIT 1）与 pkg/aisessions TestSQLiteIndexEmojiTablesCreatedIdempotently/TestSQLiteMigratePropTypeStatus（同进程 init 快路径缓存遮蔽『旧库启动』模拟）。纯测试侧修复，零产品代码改动。

## Requirements

- 仅改测试代码，零产品代码改动。
- agentcontrol 根因：`tab_ops_test.go` 的 `withActiveWindow` 在 client 表不存在时创建随机 UUID Client 行，cleanup 只还原 WindowIds 不删行；`DBGetSingletonByType` 用 `SELECT ... LIMIT 1` 取任意首行，后续 `ui_e2e_test.go` 的 BuildUIActive 测试拿到指向已删 window 的残留行 → currentActiveTarget 报错 → snap.Active 为 nil。修法：cleanup 时删除自己创建的 client 行。
- aisessions 根因：`sqlite_index.go` 的同进程 init 快路径缓存（c339698f2 引入）在 reopen 时跳过幂等 DDL 与迁移；两个『旧库启动』测试（DROP 表 / 播种 status 行+删 sentinel 后同进程 reopen）被快路径遮蔽。修法：reopen 前 `sqliteInitCache.Delete(sqliteInitCacheKey(...))` 模拟新进程（与 TestEmojiAliasTableCreatedForOldDatabase 的 meta stamp 失效同意图，但不改写 meta 文件内容）。

## Acceptance Criteria

- [ ] `go test ./pkg/agentcontrol/ -count=1` 由 FAIL(2) 转 ok
- [ ] `go test ./pkg/aisessions/ -count=1` 由 FAIL(2) 转 ok
- [ ] 红证存 `loop/red/N28-1217-go-unit-tests-red-closeout.txt`（含最小 2 测试复现）
- [ ] CI 其余 Go 失败（TestResolveAPIToken 等）本地复跑全绿，分类为环境性并记录，不在本包范围

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
