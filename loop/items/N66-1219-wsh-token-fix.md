---
id: N66-1219-wsh-token-fix
title: "wsh token 严格度修复：socket 解绑（发现文件）+ TTL 全档位放长（默认 7d 上限 30d）——治 Windows 重启全灭 + 每日过期"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "nita 2026-12-19 逐批审批第 2 步（第 55 轮查因兑现；修订指示：TTL 不分读写统一放长）"
task: 12-19-wsh-token-fix
order: 100
touch: [pkg/wshrpc/agentrpcdiscovery.go, pkg/wshrpc/wshserver/auth_commands.go, pkg/web/web.go, cmd/wsh/cmd/wshcmd-root.go, frontend/app/view/waveconfig/agentaccesssettings.tsx]
rollback: "git revert 单 commit（发现文件留存无害，token 机制兼容旧 token）"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-19T09:41:31Z"
---

# wsh token 严格度修复：socket 解绑（发现文件）+ TTL 全档位放长（默认 7d 上限 30d）——治 Windows 重启全灭 + 每日过期

## 背景

_（待补）_

## 来源

- self：nita 2026-12-19 逐批审批第 2 步（第 55 轮查因兑现；修订指示：TTL 不分读写统一放长）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver/ -count=1" 2>&1 | grep -c "^ok"` → `1`

## 记录

_（待补）_
