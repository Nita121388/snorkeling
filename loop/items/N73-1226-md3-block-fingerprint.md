---
id: N73-1226-md3-block-fingerprint
title: "Pack MD-3: 借鉴 Quiet.md 实现 pkg/mdblock 块级指纹引用 (#ref~fp) + rev 乐观锁 + LCS 块级 diff + wsh md CLI"
type: feature
priority: P1
status: open
origin: self
source: "2026-12-25T18:00:39Z"
task: 12-26-md3-block-fingerprint
order: 100
touch: [pkg/mdblock/**, cmd/wsh/cmd/wshcmd-md.go, cmd/wsh/cmd/wshcmd-md_test.go, pkg/agentguide/agentguide.go]
rollback: null
budget: {minutes: 55}
releaseCandidate: false
createdAt: "2026-12-25T18:00:39Z"
---

# Pack MD-3: 借鉴 Quiet.md 实现 pkg/mdblock 块级指纹引用 (#ref~fp) + rev 乐观锁 + LCS 块级 diff + wsh md CLI

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/mdblock/... ./cmd/wsh/cmd/"` → `ok`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go build -tags wshremote ./cmd/wsh"` → `exit 0`

## 记录

_（待补）_
