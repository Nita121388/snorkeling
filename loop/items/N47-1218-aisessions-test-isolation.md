---
id: N47-1218-aisessions-test-isolation
title: "aisessions 两包测试默认路径隔离：TestMain 重定向 WAVETERM_AI_SESSIONS_* + 诱饵 home 零触碰契约（不再打开开发机真实 3.7GB 库）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "第 47 轮 relay：第 46 轮 prove 在真库意外执行迁移事件的根因（N44/N45 测试夹具族第三例）"
task: .trellis/tasks/12-18-aisessions-test-isolation
order: 100
touch: [pkg/aisessions/main_test.go, pkg/service/aisessionsservice/main_test.go]
rollback: "删除这两个 main_test.go 即回滚；纯测试隔离，零产品代码"
budget: {minutes: 60, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T01:28:24Z"
---

# aisessions 两包测试默认路径隔离：TestMain 重定向 WAVETERM_AI_SESSIONS_* + 诱饵 home 零触碰契约（不再打开开发机真实 3.7GB 库）

## 背景

`pkg/aisessions` 与 `pkg/service/aisessionsservice` 均无 TestMain：
- aisessions：`annotation_assist_jobs.go beginAssistAudit/finishAssistAudit → NewManager("", nil) → DefaultIndexPath/DefaultMetaPath/DefaultSQLiteIndexPath` → 打开开发机真实 3.7GB 库（触发用例 TestAnnotationAssistEventStates / TestAnnotationAssistCancel）；第 46 轮 prove 曾因此在真库误执行 v4→v5 迁移并与运行中旧 app 形成 4↔5 索引重建乒乓。
- service（同族第二处，本轮普查新发现）：`newLocalManager()=NewManagerWithOptions(ManagerOptions{})` 零显式路径 → 默认库；`originIndexPath` 还会在真实 home `origins/` 落 dump sqlite（诱饵实证 5 个 dump-*-index-v2.sqlite + 212KB 主库）。触发面：origin_service_test.go 等 9 个未设 env 的测试文件。
- 其余 48 个 aisessions 测试文件均显式 `t.TempDir()`，不触默认路径。

## 来源

- self：第 47 轮 relay：第 46 轮 prove 在真库意外执行迁移事件的根因（N44/N45 测试夹具族第三例）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/aisessions/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/aisessions/ ./pkg/service/aisessionsservice/" 2>&1 | wc -l` → `0`

## 记录

- 修法（纯测试侧，零产品代码）：两包各新增 `main_test.go`——`TestMain` 统一 `WAVETERM_AI_SESSIONS_{INDEX,META,SQLITE_INDEX,DELETED_DIR}` → `os.MkdirTemp` 进程级隔离目录（`setEnvIfUnset` 保留外部显式设置，与 Default*Path env 优先级同口径）+ 子进程诱饵 home 契约（含突变红方向验证：临时禁用隔离必转红）。
- 红证：`loop/red/N47-1218-aisessions-test-isolation.txt`（诱饵 home 子进程法：改前仅跑两用例即创建诱饵 index-v2.sqlite 159744B 含 audit 2 行 k1-done/k2-queued；service 全跑创建 212992B 主库 + origins dump×5；改后诱饵目录 total 0；真实库 mtime/size 快照零触碰）。
- prove 2/2 判据绿（主链路实测）：plain `go test ./pkg/aisessions/ -count=1` **ok 50.4s**（无 env 前置）、`go vet` 两包 **0 行**。另手跑：service `-count=1` ok 75.1s/77.6s/75.6s（3 绿）；worker 侧 aisessions count=3 ok 144.2s（TestAnnotationAssistEventStates 稳定绿）、service ok 80.8s。
- **既有 flaky 如实记录（与本轮无关）**：主链路复核 service 包 7 跑 2 红、`-run TestLiveSessionStateCurrentModel -count=20` 失败 4/20（`expected current model kimi-k3, got ""`）。该测试（11-19 起既有）自己 t.Setenv 全套隔离，与 TestMain 无关；失败因 10s bounded 预算（liveSessionStateTimeout）被 8s 同步扫描（仍扫开发机真实 claude/codex 大目录）顶破 → managerForIdentifier 超时返回空。→ 下一轮线索。
- GitNexus：detect-changes 聚合 medium（混入并发 agent 改动）；impact TestMain LOW/ambiguous。
- 真机 ⏭ skipped；G7 留 nita。
