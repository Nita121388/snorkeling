---
id: N49-1218-live-session-flake
title: "TestLiveSessionStateCurrentModel 既有 flaky 收口：fixture 隔离默认 provider 根（codex 152MB/opencode 711MB 同步扫描烧穿 8s 预算）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "第 50 轮 relay：第 47 轮记录的既有 flaky 根因收口（4/20→5/20 实测，与本轮隔离无关的既有问题）"
task: .trellis/tasks/12-18-live-session-flake
order: 100
touch: [pkg/service/aisessionsservice/chatcontrol_test.go]
rollback: "删除 setupPiModelFixture 新增的 5 个 t.Setenv 即回滚；纯测试夹具"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T03:28:33Z"
---

# TestLiveSessionStateCurrentModel 既有 flaky 收口：fixture 隔离默认 provider 根（codex 152MB/opencode 711MB 同步扫描烧穿 8s 预算）

## 背景

`TestLiveSessionStateCurrentModel`（11-19 起既有）：单跑 8–15s、`-count=20` 5/20 FAIL（`expected current model kimi-k3, got ""`）。根因（DEBUG 日志+逐个隔离实验实测）：fixture 只隔离了 pi 目录与 index env；`LiveSessionState` 磁盘回退 → `refreshAllSummaries` 同步扫描开发机全部默认 provider——**codex（180 文件 152MB）是主因**（仅隔离 CODEX_HOME 即 5/5 PASS）、**opencode（711MB db）次因**、claude 一并隔离；scan 烧穿 8s 预算后在负载下顶破 10s `liveSessionStateTimeout` → ModelID ""。

## 来源

- self：第 50 轮 relay：第 47 轮记录的既有 flaky 根因收口（4/20→5/20 实测，与本轮隔离无关的既有问题）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/service/aisessionsservice/ -run TestLiveSessionStateCurrentModel -count=20" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/service/aisessionsservice/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/service/aisessionsservice/" 2>&1 | wc -l` → `0`

## 记录

- 修法（纯测试侧，零产品代码）：仅 `setupPiModelFixture`（只被该用例使用）补 5 个 t.Setenv：`HOME`/`USERPROFILE`（home 派生 claude 目录无独立 env）+ `CODEX_HOME` + `CLAUDE_CONFIG_DIR` + `OPENCODE_DB`（指向不存在的临时路径，stat 门就不注册 opencode）→ 只扫 pi fixture。
- 红证：`loop/red/N49-1218-live-session-flake.txt`（改前 -count=20 → **5/20 FAIL / 195.5s**，PASS 8.1–9.9s、FAIL 10.0–13.0s 逐次耗时 + 根因实验表：仅 OPENCODE_DB 隔离仍 FAIL 8.8–11.8s、+CODEX_HOME 3/3 PASS 0.27–0.54s、仅 CODEX_HOME 5/5 PASS 1.63–3.30s）。
- prove 3/3 判据绿（主链路实测）：改后 -count=20 **20/20 PASS 总 9.1s**（逐次 0.10–0.33s，快 20 倍）；整包 -count=1 **ok 69.6s**；vet 0 行。
- 真机 ⏭ skipped；G7 留 nita。
