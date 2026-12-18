---
id: N58-1218-wsh-utf8-textinput
title: "wsh CLI 文本参数防 Windows argv 乱码：八入口 --send-file/--text-file/--prompt-file/--message-file（'='=stdin）（INBOX #16）"
type: feature
priority: P2
status: open
origin: self
source: "INBOX #16（steward 12-11 实锤 agent launch --send 存进去乱码）——第 59 轮实现"
task: 12-19-wsh-utf8-textinput
order: 100
touch: [cmd/wsh/cmd/wshcmd-textinput.go, cmd/wsh/cmd/wshcmd-agent-launch.go, cmd/wsh/cmd/wshcmd-agent-resume.go, cmd/wsh/cmd/wshcmd-agent-run.go, cmd/wsh/cmd/wshcmd-scheduledtask.go, cmd/wsh/cmd/wshcmd-ai.go]
rollback: "git revert 即回滚；纯新增入口旧路径零改动"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T20:03:49Z"
---

# wsh CLI 文本参数防 Windows argv 乱码：八入口 --send-file/--text-file/--prompt-file/--message-file（'='=stdin）（INBOX #16）

## 背景

_（待补）_

## 来源

- self：INBOX #16（steward 12-11 实锤 agent launch --send 存进去乱码）——第 59 轮实现

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./cmd/wsh/cmd/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./cmd/wsh/cmd/" 2>&1 | wc -l` → `0`

## 记录

_（待补）_
