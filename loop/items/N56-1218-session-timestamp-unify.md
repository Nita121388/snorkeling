---
id: N56-1218-session-timestamp-unify
title: "session 时间戳口径统一：list/get JSON 补 createdAt/updatedAt ISO + 查询 ISO/epoch 前缀双轨（INBOX #17+#20）"
type: feature
priority: P2
status: open
origin: self
source: "INBOX #17+#20（Copilot/steward 12-11 实锤：ISO 前缀查 38 条→0 条）——第 57 轮实现，supervisor 已批白名单扩（wshrpctypes/agentcontrol/gotypes.d.ts）"
task: 12-19-session-timestamp-unify
order: 100
touch: [pkg/aisessions/timestamp_query.go, pkg/aisessions/index.go, pkg/wshrpc/wshrpctypes.go, pkg/agentcontrol/live.go, cmd/wsh/cmd/wshcmd-session.go, frontend/types/gotypes.d.ts]
rollback: "git revert 即回滚；新字段纯 additive、查询分轨只增不减"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T19:11:39Z"
---

# session 时间戳口径统一：list/get JSON 补 createdAt/updatedAt ISO + 查询 ISO/epoch 前缀双轨（INBOX #17+#20）

## 背景

INBOX #17+#20：`wsh session list --json` 无 created/updated 时间戳、字段名 sessionkey 与索引库 key 不一致；时间戳口径分裂（索引库 epoch ms vs CLI 部分 ISO），**ISO 前缀查询静默 0 行**（12-10 实锤 38 条查成 0 条）。根因：`summaryMatchesQuery`（index.go:534）完全不匹配时间戳（sqlite 与 in-memory 两条 Search 路径四处调用点共享此缝）；DTO `SessionLiveRecord` 无时间字段且 `applySummary` 漏拷 `summary.CreatedAt/UpdatedAt`。

## 来源

- self：INBOX #17+#20（Copilot/steward 12-11 实锤：ISO 前缀查 38 条→0 条）——第 57 轮实现，supervisor 已批白名单扩（wshrpctypes/agentcontrol/gotypes.d.ts）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/aisessions/ -run TestTimestamp -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentcontrol/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/aisessions/ ./pkg/agentcontrol/" 2>&1 | wc -l` → `0`

## 记录

- 实现：① `pkg/aisessions/timestamp_query.go` 新增（~140 行）：ISO 前缀→epoch 窗口（日/时/分/秒粒度、尾缀 Z=UTC、空格分隔归一、小数秒截断）+ epoch 数字前缀（4-13 位，秒级天然兼容）；② `summaryMatchesQuery` 追加时间戳分轨（只增不减，文本语义原样）；③ `SessionLiveRecord` 加 createdAt/updatedAt（ISO 8601 带时区，纯 additive）；④ `applySummary` 填充 + `isoTimestampFromMillis`（list/get 共用缝，live 自然生效）；⑤ `sessionkey`↔`ai_sessions.key` 映射文档化（help）+ `session get` 文本输出补两行；⑥ `gotypes.d.ts` 生成器重出（+2 字段，另 lasteid 一行既有漂移机械补齐——HEAD 的 wshrpctypes 已有而旧生成物落后，已按 supervisor 要求如实报告）。
- prove 3/3 判据绿 + worker 全量：新契约 **9/9**（aisessions 5 + agentcontrol 3 + cmd 1）；`pkg/aisessions` ok 36.1s、`pkg/agentcontrol` ok 23.0s、`aisessionsservice`+`agentmcp` ok、`cmd/wsh/cmd` ok 2.3s；`go vet` 四包 0 行；tsc **62=62**。
- 红证：`loop/red/N56-1218-session-timestamp-unify.txt`（改前 ISO/epoch 前缀均静默 0 行 + JSON 无时间字段的契约红）。
- GitNexus：`summaryMatchesQuery` **HIGH**（14 上游/4 直接/3 模块——四处调用点全回归背书）；`applySummary` LOW；新符号文本搜索收口。
- 真机 ⏭ skipped；G7 留 nita。
- 给下一棒：① docs/「数据源时间单位表」可开小文档包（session info/turns 仍只显 age）；② live 无索引行时 createdAt 为空的语义待明确；③ gotypes.d.ts 漂移模式值得 CI staleness 检查（本轮实锤 1 例）。

