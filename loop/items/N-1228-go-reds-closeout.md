---
id: N-1228-go-reds-closeout
title: "1228 Go 四包既有红收口（引入即红、macOS/Linux 全红、零产品路径风险）：scheduler TestValidateRunLogPath 测试没建 log 文件致 EvalSymlinks 双根 / wshremote TestRemoteFileMoveCommandFolderRename 测试用 file:// URI 被 connparse 吞前导斜杠成相对路径（CI main 连续红根因）/ web TestMakeWshRpcListenerWritesDiscoveryFile t.TempDir 超过 macOS sun_path 104 / aisessions TestDeclarativeCmdProviderErrors node 管道异步写被 process.exit 截断"
type: fix-small
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-28T14:37:53Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [pkg/scheduler/store_test.go, pkg/wshrpc/wshremote/wshremote_file_move_test.go, pkg/web/web_agentdiscovery_test.go, pkg/aisessions/provider_declarative_cmd_test.go]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T14:37:53Z"
---

# 1228 Go 四包既有红收口（引入即红、macOS/Linux 全红、零产品路径风险）：scheduler TestValidateRunLogPath 测试没建 log 文件致 EvalSymlinks 双根 / wshremote TestRemoteFileMoveCommandFolderRename 测试用 file:// URI 被 connparse 吞前导斜杠成相对路径（CI main 连续红根因）/ web TestMakeWshRpcListenerWritesDiscoveryFile t.TempDir 超过 macOS sun_path 104 / aisessions TestDeclarativeCmdProviderErrors node 管道异步写被 process.exit 截断

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `go test -count=1 ./pkg/scheduler/ ./pkg/wshrpc/wshremote/ ./pkg/web/ ./pkg/aisessions/` → `4 包全部 ok`
- [ ] `go test ./...` → `0 FAIL`
- [ ] `go build ./cmd/... ./pkg/...` → `exit 0`
- [ ] `git diff --name-only` → `仅白名单 4 个测试文件`
## 记录

_（待补）_
