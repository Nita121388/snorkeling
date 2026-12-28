---
id: N-1228-wsh-this-block-env-fallback
title: "wsh CLI 显式 'this' 块参数客户端解析：agent-rpc-sock 发现通道（N66-1219）的 token RPC context 不带 BlockId，服务端 'this' 解析在块内也必失败（INBOX #14：wsh session watch --notify this 报 E_NOT_FOUND 只能手填 UUID；agent send --block this 默认值同族）——sessionBlockArg 对 'this' 加 WAVETERM_BLOCKID env 兜底"
type: fix-small
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-28T15:05:32Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [cmd/wsh/cmd/wshcmd-session.go, cmd/wsh/cmd/wshcmd-agent-launch.go, cmd/wsh/cmd/wshcmd-session-blockarg_test.go]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T15:05:32Z"
---

# wsh CLI 显式 'this' 块参数客户端解析：agent-rpc-sock 发现通道（N66-1219）的 token RPC context 不带 BlockId，服务端 'this' 解析在块内也必失败（INBOX #14：wsh session watch --notify this 报 E_NOT_FOUND 只能手填 UUID；agent send --block this 默认值同族）——sessionBlockArg 对 'this' 加 WAVETERM_BLOCKID env 兜底

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `go test -count=1 ./cmd/wsh/...` → `all ok`
- [ ] `go build ./cmd/...` → `exit 0`
- [ ] `go vet ./cmd/wsh/...` → `无输出`
- [ ] `git diff --name-only` → `仅白名单 3 文件`
## 记录

_（待补）_
