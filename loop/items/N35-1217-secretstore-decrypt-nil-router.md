---
id: N35-1217-secretstore-decrypt-nil-router
title: "secretstore 解密/加密路径无 wsh router 任意平台 nil-deref panic 守卫（第 29/31/32/33/34 轮连续挂账线索）"
type: bug
priority: P1
severity: S2
solution: fixed
status: released
origin: self
source: "第 35 轮 relay：第 29/31/32/33/34 轮连续挂账线索（secretstore 解密路径无 router panic）"
task: .trellis/tasks/12-17-secretstore-decrypt-nil-router-guard
order: 100
touch: [pkg/secretstore/secretstore.go, pkg/secretstore/secretstore_decrypt_test.go]
rollback: "还原 pkg/secretstore/secretstore.go 中 readSecretsFromFile 与 writeSecretsToFile 两处 `wshutil.DefaultRouter == nil` 守卫（各 4-5 行）；删除 pkg/secretstore/secretstore_decrypt_test.go 新契约与红证，零持久化状态"
score: {value: 4, by: nita-relay, at: "2026-12-16T20:40:24Z", note: "prove 5/5 绿；两契约改前 panic 红证存档；真机 ⏭ skipped（零 UI 面）"}
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-16T20:36:31Z"
---

# secretstore 解密/加密路径无 wsh router 任意平台 nil-deref panic 守卫（第 29/31/32/33/34 轮连续挂账线索）

## 背景

第 29 轮只修了 Linux **缺文件**探测路径（`getLinuxStorageBackend` 入口 nil-router 守卫）。同族还有解密/加密路径：

1. `readSecretsFromFile`：secrets.enc **存在**时直接 `wshclient.GetBareRpcClient()` → `wshutil.DefaultRouter.RegisterTrustedLeaf`（barerpcclient.go:31）→ 无 router 进程**任意平台**（不只 Linux）nil pointer dereference panic。
2. `writeSecretsToFile`：同款裸调用。可达路径：secrets.enc 不存在时 init 成功（空 map）→ `SetSecret` → 1s 防抖后 `writeSecretsToFile` 在 writerLoop goroutine 里 panic（进程级崩溃，比同步 panic 更隐蔽）。

`DefaultRouter` 只有 `cmd/server` main（main-server.go:533）与 `cmd/test-conn`（testutil.go:76）初始化；`wsh` CLI 走 RPC 不直接进 secretstore。in-process 消费者（aiusechat / syncmanager / waveappstore / ccswitchservice / wshserver / sshclient）都在 wavesrv 进程内（router 存在），所以守卫只影响测试进程与假想的 no-router 工具进程。

**修法**：两处入口 `wshutil.DefaultRouter == nil` 守卫返回错误。`readSecretsFromFile` **必须返回错误而不是静默空 map**：空 map 会让 init 成功、随后 `SetSecret` 触发 write 把整个 secrets 文件覆盖成只剩新键（数据丢失）。`writeSecretsToFile` 返回错误（writerLoop 本就 log 该错误，不再崩进程）。

## 来源

- self：第 35 轮 relay：第 29/31/32/33/34 轮连续挂账线索（secretstore 解密路径无 router panic）

## 验收判据

- [x] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/secretstore/ -run 'TestGetSecretWithSecretsFileWithoutRouter|TestWriteSecretsWithoutRouter' -count=1 -v 2>&1 | grep -c '^--- PASS' | tr -d ' '` → `2`
- [x] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/secretstore/ ./pkg/aiusechat/ ./pkg/service/aitestservice/ -count=1 2>&1 | grep -c '^ok' | tr -d ' '` → `3`
- [x] `cd /Users/nita/Primary/projects/snorkeling && go test ./... -count=1 2>&1 | grep -c '^FAIL' | tr -d ' '` → `0`
- [x] `cd /Users/nita/Primary/projects/snorkeling && GOOS=linux go vet ./pkg/secretstore/ 2>&1 | wc -l | tr -d ' '` → `0`
- [x] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N35-1217-secretstore-decrypt-nil-router.txt`（改前两契约在未修实现上 panic：`GetSecret → initSecretStore → readSecretsFromFile:102 → GetBareRpcClient → RegisterTrustedLeaf(0x0) → runtime panic nil pointer dereference`）。
- 新契约：`pkg/secretstore/secretstore_decrypt_test.go`（2 条，无 build tag、任意平台可跑：fake secrets.enc + 临时 config dir + `DefaultRouter == nil` → GetSecret 返回含 "router" 的错误且 exists=false；writeSecretsToFile 直接调用返回含 "router" 的错误。测试收尾 `t.Cleanup(resetSecretStoreState)` 清包级单例状态，避免污染 linux-only 用例的 1s 重试缓存）。
- prove 5/5 绿：契约 **2 PASS** / `pkg/secretstore + pkg/aiusechat + pkg/service/aitestservice` **3 ok** / 全仓 `go test ./...` **0 FAIL** / `GOOS=linux go vet` **0 行** / tsc **62 = 基线 62**。
- GitNexus `impact readSecretsFromFile` **CRITICAL**（8 上游 / 1 直接 / 141 流程 / 20 模块，`set-origin` 类扩散面）——守卫只动 `DefaultRouter == nil` 分支（app 进程恒非 nil，行为零变化；无 router 进程 panic → 返回错误，严格改善），全仓 go test 回归背书，如实记录不豁免。
- 真机 ⏭ skipped（零 UI 面），G7 留 nita：真机观察无需专门操作；CI run 49900469588 全绿（Linux 侧 pkg/secretstore ok 0.011s）。
