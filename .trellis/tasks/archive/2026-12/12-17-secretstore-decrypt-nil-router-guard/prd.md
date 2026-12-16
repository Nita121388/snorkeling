# PRD — secretstore 解密路径无 router panic 守卫

## 背景（第 29/31/32/33/34 轮连续挂账线索）

第 29 轮只修了 Linux **缺文件**探测路径（`getLinuxStorageBackend` 入口 nil-router 守卫）。
同族还有解密/加密路径：

- `readSecretsFromFile`：secrets.enc **存在**时直接 `wshclient.GetBareRpcClient()` →
  `wshutil.DefaultRouter.RegisterTrustedLeaf`（barerpcclient.go:31）→ 无 router 进程
  **任意平台**（不只 Linux）nil pointer dereference panic。
- `writeSecretsToFile`：同款裸调用。可达路径：secrets.enc 不存在时 init 成功（空 map）→
  `SetSecret` → 1s 防抖后 `writeSecretsToFile` 在 goroutine 里 panic（进程级崩溃，比同步 panic 更隐蔽）。

`DefaultRouter` 只有 `cmd/server` main（main-server.go:533）与 `cmd/test-conn`（testutil.go:76）
初始化；`wsh` CLI 走 RPC 不直接进 secretstore。in-process 消费者（aiusechat / syncmanager /
waveappstore / ccswitchservice / wshserver / sshclient）都在 wavesrv 进程内（router 存在），
因此守卫只影响测试进程与假想的 no-router 工具进程。

## 修法（与第 29 轮同款守卫）

- `readSecretsFromFile`：读文件成功后、`GetBareRpcClient()` 之前，`wshutil.DefaultRouter == nil`
  → 返回错误。**必须返回错误而不是静默空 map**：空 map 会让 init 成功、随后 `SetSecret`
  触发 write 把整个 secrets 文件覆盖成只剩新键（数据丢失）。
- `writeSecretsToFile`：对称守卫返回错误（writerLoop 本就 log 该错误，不再崩进程）。

## 判据（命令 → 期望输出）

1. `go test ./pkg/secretstore/ -run 'TestGetSecretWithSecretsFileWithoutRouter|TestWriteSecretsWithoutRouter' -count=1 -v` → 改前 panic（红证存 loop/red/）、改后 2 条 PASS。
2. `go test ./pkg/secretstore/ ./pkg/aiusechat/ ./pkg/service/aitestservice/` → 全 `ok`。
3. `go test ./...` → 0 FAIL（全仓回归）。
4. `GOOS=linux go vet ./pkg/secretstore/` → 0 行输出。

## 非目标

- 不动 `GetBareRpcClient` 本体（barerpcclient 全仓消费面大，属另一轮）。
- 不改 Linux 缺文件路径行为（第 29 轮已收）。
