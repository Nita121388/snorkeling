---
id: N57-1218-wsh-cli-four
title: "wsh CLI 外部 agent 四点：agentprofilelist 入 Observe 白名单 + auth grant help 补 launch + session wait 上限 1800000ms/退出码显性化 + setmeta=Data/getmeta=Observe（INBOX #29）"
type: feature
priority: P2
status: open
origin: self
source: "INBOX #29（agent-antigravity 2026-12-17 四点实测投递）——第 58 轮实现"
task: 12-19-wsh-cli-four
order: 100
touch: [pkg/agentscope/scope.go, cmd/wsh/cmd/wshcmd-auth.go, cmd/wsh/cmd/wshcmd-session.go, pkg/wshrpc/wshserver/session_commands.go, cmd/wsh/cmd/wshcmd-root.go]
rollback: "git revert 即回滚；白名单/文案/上限均为增量"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T19:41:25Z"
---

# wsh CLI 外部 agent 四点：agentprofilelist 入 Observe 白名单 + auth grant help 补 launch + session wait 上限 1800000ms/退出码显性化 + setmeta=Data/getmeta=Observe（INBOX #29）

## 背景

_（待补）_

## 来源

- self：INBOX #29（agent-antigravity 2026-12-17 四点实测投递）——第 58 轮实现

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentscope/ ./cmd/wsh/cmd/ -count=1" 2>&1 | grep -c "^ok"` → `2`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/agentscope/ ./cmd/wsh/cmd/ ./pkg/wshrpc/wshserver/" 2>&1 | wc -l` → `0`

## 记录

_（待补）_
