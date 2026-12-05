# implement.md — F-1205 执行计划

> 判据命令全部走本地工具链：`powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go …'`

## 顺序清单

1. [ ] **红证（G2）**：先写 `pkg/agentcontrol/block_ops_test.go`（测试用例见 design.md），跑
       `go test ./pkg/agentcontrol/ -run "BlockShot|BlockClose" -count=1` → 必红（符号未定义），输出存 `loop/red/F-1205-block-shot-close.txt`。
2. [ ] `pkg/wshrpc/wshrpctypes.go`：`BlockShotRequest/Result`、`BlockCloseRequest/Result` + 接口方法声明
       （`WshServer` 接口加 `BlockShotCommand` / `BlockCloseCommand`）。
3. [ ] `pkg/wshrpc/wshclient/wshclient.go`：生成物风格的两条 client 函数（`blockshot` / `blockclose`）。
4. [ ] `pkg/agentcontrol/block_ops.go`：`CaptureBlockShot` / `CloseBlock` + seam 变量
       （`captureBlockShotFn`、`layoutAppliedFn`）+ `deleteBlockAndQueue` 私有 helper。
5. [ ] `pkg/wshrpc/wshserver/block_commands.go`：两条一行转调命令。
6. [ ] `pkg/agentscope/scope.go`：commandScopes 加 `blockshot: Observe`、`blockclose: Navigate`。
7. [ ] `cmd/wsh/cmd/wshcmd-block.go`：`block shot` / `block close` 子命令（JSON 输出 + `--out/--max-bytes`、`--force/--wait/--wait-ms`）。
8. [ ] `cmd/wsh/cmd/wshcmd-mcp.go`：rpcBackend 两方法。
9. [ ] `pkg/agentmcp/tools.go` + `server_test.go`：两工具 + 工具数 35→37。
10. [ ] `pkg/agentguide/agentguide.go`：两条命令条目 → 同步 `pkg/agentskill/content/snorkeling-control/reference/commands.md`。
11. [ ] **绿证**：逐条跑 5 条判据（accept 列表）全绿。
12. [ ] `docs/project/verify-ledger.md`：真机验证 skipped 一行（原因：nita 2026-12-05 本机性能不足）。
13. [ ] `HANDOFF.md` 收口段。

## 验证命令（与 loop accept 一致）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentscope/ -count=1'
powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentcontrol/ -run "BlockShot|BlockClose" -count=1'
powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentmcp/ -count=1'
powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentguide/ ./pkg/agentskill/ -count=1'
powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go build ./cmd/wsh/'
```

## 回滚点

- 全部改动集中在白名单 13 文件，git revert 单包提交即可整体回滚；
  `wshclient.go` 若生成器有别的副作用，以本包 diff 为准逐条核对（本包只加两函数）。
