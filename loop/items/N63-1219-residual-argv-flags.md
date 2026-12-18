---
id: N63-1219-residual-argv-flags
title: "残余 argv 文本 flag 收尾：6 入口 --*-file/stdin + agent guide 能力说明 + r58 两处漂移（helper 复用）"
type: feature
priority: P3
status: open
origin: self
source: "第 59 轮线索①兑现——第 64 轮，supervisor 批白名单扩 agentguide/agentskill/agentmcp"
task: 12-19-residual-argv-flags
order: 100
touch: [cmd/wsh/cmd/wshcmd-session.go, cmd/wsh/cmd/wshcmd-hero.go, cmd/wsh/cmd/wshcmd-agentstatus.go, cmd/wsh/cmd/wshcmd-notify.go, cmd/wsh/cmd/wshcmd-agent-card.go, cmd/wsh/cmd/wshcmd-emoji.go, pkg/agentguide/agentguide.go, pkg/agentmcp/tools.go, pkg/agentskill/content/snorkeling-control/reference/commands.md]
rollback: "git revert 即回滚；纯增量 flag"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T21:31:30Z"
---

# 残余 argv 文本 flag 收尾：6 入口 --*-file/stdin + agent guide 能力说明 + r58 两处漂移（helper 复用）

## 背景

_（待补）_

## 来源

- self：第 59 轮线索①兑现——第 64 轮，supervisor 批白名单扩 agentguide/agentskill/agentmcp

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./cmd/wsh/cmd/ ./pkg/agentskill/ -count=1" 2>&1 | grep -c "^ok"` → `2`

## 记录

_（待补）_
