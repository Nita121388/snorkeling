---
id: N74-1226-al2-w1-budget-knownhosts
title: "Pack AL-2 + W1: Lody 16-hop 链深预算与反向唤醒禁止 + SSH known_hosts 单行容错告警 (L66) + wsh auth grant --ttl 支持 d 后缀"
type: bug
priority: P0
severity: S2
status: open
origin: self
source: "2026-12-25T18:00:39Z"
task: 12-26-al2-w1-budget-knownhosts
order: 100
touch: [pkg/agentrun/chain_budget.go, pkg/agentrun/chain_budget_test.go, pkg/agentrun/types.go, pkg/agentrun/manager.go, pkg/hub/trigger.go, pkg/hub/trigger_test.go, pkg/remote/sshclient.go, pkg/remote/sshclient_knownhosts_test.go, cmd/wsh/cmd/wshcmd-auth.go, cmd/wsh/cmd/wshcmd-auth_test.go]
rollback: null
budget: {minutes: 55}
releaseCandidate: false
createdAt: "2026-12-25T18:00:39Z"
---

# Pack AL-2 + W1: Lody 16-hop 链深预算与反向唤醒禁止 + SSH known_hosts 单行容错告警 (L66) + wsh auth grant --ttl 支持 d 后缀

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentrun/... ./pkg/hub/... ./pkg/remote/... ./cmd/wsh/cmd/"` → `ok`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/agentrun/... ./pkg/hub/... ./pkg/remote/... ./cmd/wsh/cmd/..."` → `exit 0`

## 记录

_（待补）_
