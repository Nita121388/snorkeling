---
id: N28b-1217-go-unit-tests-red-closeout
title: "Go 单测 4 红收口：agentcontrol client 残留污染 + aisessions 快路径遮蔽旧库模拟"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T16:53:30Z"
task: .trellis/tasks/12-17-go-unit-tests-red-closeout
order: 100
touch: [pkg/agentcontrol/tab_ops_test.go, pkg/aisessions/emoji_prefs_test.go, pkg/aisessions/sqlite_index_test.go]
rollback: null
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T16:53:30Z"
---

# Go 单测 4 红收口：agentcontrol client 残留污染 + aisessions 快路径遮蔽旧库模拟

## 背景

第 27 轮解锁 CI 后暴露的既有 Go 失败中，本机可确定性复现 4 个（其余 CI 失败本地复跑全绿，属 CI 环境缺 key/网络/CLI，不在本包范围）：

1. **pkg/agentcontrol（2 红）** `TestBuildUIActiveSelfDistinct` / `TestBuildUIActiveFocusedUnavailableDegrades` —— 根因是测试间 client 行污染：`tab_ops_test.go` 的 `withActiveWindow` 在 client 表无行时插入一条**随机 UUID** Client，cleanup 只还原 `WindowIds` 不删行；`DBGetSingletonByType` 是 `SELECT ... LIMIT 1` 取任意首行，后续 `ui_e2e_test.go` 的 BuildUIActive 测试拿到这条指向**已删 window** 的残留行 → `currentActiveTarget` 的 `GetWindow` 报错 → `snap.Active` 为 nil。最小复现：`-run 'TestTabShotEmptyTabIdUsesActiveTab|TestBuildUIActiveSelfDistinct'` 两测试先后跑必红（红证含此对拍）。
2. **pkg/aisessions（2 红）** `TestSQLiteIndexEmojiTablesCreatedIdempotently` / `TestSQLiteMigratePropTypeStatus` —— 根因是 `c339698f2` 引入的同进程 init 快路径缓存（`sqliteInitCache`）遮蔽了「旧库启动」模拟：两个测试都是先 Open 建库、直接 DROP 表 / 播种 status 行 + 删 sentinel、再**同进程** reopen；reopen 时 `existedBeforeOpen && 缓存命中 && schema_version 一致` → 直接 return，幂等 DDL 与 `migratePropTypeStatus` 全被跳过。真实升级场景是**新进程**（缓存空），产品行为无问题，属测试模拟不忠实。

## 来源

- self：第 27 轮 relay log 线索 1（CI 解锁后 Go unit tests 转红；本机 `go test ./...` 见 4 个失败）——本轮逐项定位并收口本地可复现部分。

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentcontrol/ -count=1 2>&1 | grep -v "filestore zone" | grep -E "^ok" | tr -s "\t " " "` → `ok github.com/wavetermdev/waveterm/pkg/agentcontrol`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/ -count=1 2>&1 | grep -E "^ok" | tr -s "\t " " "` → `ok github.com/wavetermdev/waveterm/pkg/aisessions`

## 记录

- **修法（纯测试侧，零产品代码）**：
  - `pkg/agentcontrol/tab_ops_test.go`：`withActiveWindow` 记录 `created`，cleanup 时若由自己创建则 `DBDelete` 该 client 行（否则还原 `WindowIds`）——污染者自清自己的行。
  - `pkg/aisessions/emoji_prefs_test.go` / `sqlite_index_test.go`：同进程 reopen 前 `sqliteInitCache.Delete(sqliteInitCacheKey(sqlitePath, metaPath))` 模拟新进程（与仓内既有 `TestEmojiAliasTableCreatedForOldDatabase` 改 meta stamp 失效快路径**同意图**，但不改写 meta 文件内容）。
- **验证**：prove 2/2 绿（`go test ./pkg/agentcontrol/` ok、`go test ./pkg/aisessions/` ok）；**全仓 `go test ./...` 0 FAIL / 78 包 ok**（含此前 CI 侧失败的 TestResolveAPIToken / TestFetchModels_MissingSecretExplains401 / TestFloodCoalescesWithoutDrops / TestGitTransportSharesPayloadFormatWithFolder / TestCodexSecondTurnResumesThread，本地均绿 → 确认为 CI 环境性）；tsc **62 = 基线 62**；GitNexus detect-changes 5 文件 4 符号 0 流程 low（纯测试）。
- **执行插曲**：判据首版 expect 写 `ok  github.com/...`，而 `go test` 实际打印 `ok  <tab>github.com/...`（两空格 + 制表符），prove 假红 → 按 N11/N17/N18 先例 `queue drop` 重建 `N28b`，命令加 `tr -s "\t " " "` 归一化，语义不放宽。
- **G7 真机**：⏭ skipped（纯测试代码，零用户可见行为）；留 nita 复核项为 CI「Go unit tests」步骤转绿。
