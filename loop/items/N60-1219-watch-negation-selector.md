---
id: N60-1219-watch-negation-selector
title: "session watch 否定 selector --session !<blockid>（INBOX #13②；①lasteid/lastdeliveredat 核验为过时报告已于 12-15 落地）"
type: feature
priority: P3
status: open
origin: self
source: "INBOX #13①②（状态 Hero 观察）——第 61 轮实现，supervisor 批白名单扩 pkg/sessionwatch"
task: 12-19-watch-negation-selector
order: 100
touch: [pkg/sessionwatch/deliver.go, cmd/wsh/cmd/wshcmd-session.go]
rollback: "git revert 即回滚；! 前缀为增量语法"
budget: {minutes: 60, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T20:37:52Z"
---

# session watch 否定 selector --session !<blockid>（INBOX #13②；①lasteid/lastdeliveredat 核验为过时报告已于 12-15 落地）

## 背景

_（待补）_

## 来源

- self：INBOX #13①②（状态 Hero 观察）——第 61 轮实现，supervisor 批白名单扩 pkg/sessionwatch

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/sessionwatch/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/sessionwatch/" 2>&1 | wc -l` → `0`

## 记录

_（待补）_
