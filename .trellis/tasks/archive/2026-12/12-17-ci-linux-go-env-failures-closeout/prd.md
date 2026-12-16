# PRD — CI Linux Go 环境性失败收尾

## 背景

第 28 轮把本机可确定性复现的 4 个 Go 测试失败修完后，CI（run 49854945385，Linux ubuntu runner）剩余 `go test ./...` 失败全部集中在「本机 macOS 绿、CI Linux 红」的环境差异上：

| 失败 | 报错 | 根因 |
| --- | --- | --- |
| `pkg/aiusechat` `TestResolveAPIToken/missing_secret` | `panic: runtime error: invalid memory address or nil pointer dereference` @ `secretstore.getLinuxStorageBackend()` | Linux 上 `GetSecret` → `readSecretsFromFile`（secrets.enc 不存在）→ `getLinuxStorageBackend` → `GetBareRpcClient` → `wshutil.DefaultRouter` 为 nil（只有 `cmd/server` main 初始化它）→ nil deref panic。macOS 因 `runtime.GOOS != "linux"` 早退而全绿。 |
| `pkg/service/aitestservice` `TestFetchModels_MissingSecretExplains401` | 同上 | 同上 |
| `pkg/sync` 4 项 git 用例 | `git commit: Author identity unknown` | CI runner 无全局 git `user.name/user.email`；本地 macOS 有全局配置所以绿。 |
| `pkg/sessionwatch` `TestFloodCoalescesWithoutDrops` | `dropped = 140, want 0` | 测试里 30ms debounce 在洪流中途过期 → 未刷新 session 的 pending 提前 flush → 消耗 owner 限流（5/min）→ worker 进 100ms 等待 → 队列（cap 100）溢出正好 240-100=140 条。机器快时洪流在同一个窗口内完成所以本地绿。 |

`TestCodexSecondTurnResumesThread` 在最新 CI run 已绿（`pkg/aisessions/chat ok 2.655s`），本轮无需处理。

## 目标

1. **产品侧防护**（唯一产品代码改动）：`secretstore.getLinuxStorageBackend` 在 `wshutil.DefaultRouter == nil` 时返回错误而不是 panic——任何没有 server router 的 Linux 进程（CLI、测试、sync 工具）读 secrets 都应该是「优雅空 secrets + 日志」，不该崩。
2. **pkg/sync 测试自足**：用例内 `t.Setenv` 注入 `GIT_AUTHOR_NAME/EMAIL`、`GIT_COMMITTER_NAME/EMAIL`，不再依赖 runner 全局 git 配置。
3. **pkg/sessionwatch flood 测试去时序脆性**：把该用例的 debounce 窗口放大（`setDebounceMsForTest`），洪水期不再有 pending 中途到期 → 不消耗限流 → 不溢出；结束后 `clock.advance` 跨过窗口再断言。语义（洪流 → 合并 → 不丢）不变。
4. 新增 linux-only 回归用例（`pkg/secretstore/secretstore_linux_test.go`，`//go:build linux`）：无 router 时 `GetSecret` 返回错误而不是 panic。

## 非目标

- 不改 `.github/**`、不加 secrets、不改 CI workflow（章程边界）。
- 不动 `wshclient.GetBareRpcClient` 中心行为（MEDIUM 影响面）。
- 不修 `pkg/sync` 产品侧身份策略（真实用户无 git 身份时的报错属另一回事）。

## 判据（命令 → 期望输出）

1. `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null go test ./pkg/sync/ -run 'TestGitTransport|TestTwoGitClones' -count=1` — 改前 FAIL（Author identity unknown），改后 `ok`
2. `GOMAXPROCS=2 go test ./pkg/sessionwatch/ -run TestFloodCoalescesWithoutDrops -count=5` — 改后 5/5 `ok`（并尽量在改前复现红）
3. `go test ./pkg/aiusechat/ ./pkg/service/aitestservice/ ./pkg/secretstore/ -count=1` — 改后 `ok`
4. `GOOS=linux go vet ./pkg/secretstore/` — exit 0（linux-only 用例可编译）
5. `go test ./... -count=1` — 0 FAIL
6. `node scripts/check-tsc-baseline.mjs` — 62 = 基线 62
