# Pack 3 执行清单

## 0. 红证（g2）
先落测试骨架引用 BlockSendKeysRequest/SendBlockKeys/BlockSendKeysCommand，跑：
- `go test ./pkg/agentcontrol/ -run "BlockSendKeys|SendBlockKeys|BlockKeys" -count=1` → build failed
- `go test ./pkg/agentmcp/ -count=1` → 工具数断言红（39 vs 38）
→ loop/red/F-1207-block-send-keys.txt → g2 → g5 → `queue run --emit-pick`

## 1. 类型 + RPC 接口
wshrpctypes：BlockSendKeysRequest/Result + WshServer 方法声明。

## 2. agentcontrol/block_keys.go（先测后码）
校验链 → EncodeKeys → 限流 → 逐键 → waitAfter → 快照 → 日志；seam 与时钟。

## 3. 权限 + 入口
agentscope（Launch）→ wshserver 一行转调 → CLI `wsh block key` → MCP 工具 + rpcBackend。

## 4. 文档与生成物
agentguide/agentcap 命令表；`node scripts/run-task.mjs generate`（wshclient/gotypes/wshclientapi/skill commands.md）。

## 5. 判据
```bash
go test ./pkg/agentcontrol/ -run "BlockSendKeys|SendBlockKeys|BlockKeys" -count=1 && echo BLOCKKEYS_OK
go test ./pkg/agentscope/ -count=1 && echo AGSCOPE_OK
go test ./pkg/agentmcp/ -count=1 && echo AGENTMCP_OK
go test ./pkg/agentguide/ ./pkg/agentskill/ -count=1 && echo GUIDE_OK
go test ./pkg/agentcap/ -count=1 && echo AGENTCAP_OK
go vet ./pkg/agentcontrol/ ./pkg/agentscope/ ./pkg/agentmcp/ ./pkg/agentguide/ ./pkg/agentcap/ ./pkg/wshrpc/wshserver/ && echo VET_OK
go build ./cmd/wsh/ && echo WSH_BUILD_OK
node scripts/run-task.mjs generate && grep -q "BlockSendKeysCommand" pkg/wshrpc/wshclient/wshclient.go && grep -q "block key" pkg/agentskill/content/snorkeling-control/reference/commands.md && echo GEN_OK
```
tsc 全量人工核验（基线 62）；commit 只收白名单。
