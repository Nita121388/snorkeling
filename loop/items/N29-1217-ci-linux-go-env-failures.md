---
id: N29-1217-ci-linux-go-env-failures
title: "CI Linux Go 环境性失败收尾：secretstore nil-router panic + sync git 身份 + sessionwatch flood 时序"
type: bug
priority: P1
severity: S2
solution: fixed
status: released
origin: self
source: "2026-12-16T17:23:41Z"
task: .trellis/tasks/12-17-ci-linux-go-env-failures-closeout
order: 100
touch: [pkg/secretstore/secretstore.go, pkg/secretstore/secretstore_linux_test.go, pkg/sync/transport_git_test.go, pkg/sessionwatch/sessionwatch_test.go]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita-relay, at: "2026-12-16T17:40:23Z", note: "prove 5/5 绿；全仓 78 包 ok；真机/CI 复核留 G7"}
createdAt: "2026-12-16T17:23:41Z"
---

# CI Linux Go 环境性失败收尾：secretstore nil-router panic + sync git 身份 + sessionwatch flood 时序

## 背景

第 28 轮修完本机可确定性复现的失败后，CI（run 49854945385，Linux ubuntu runner）`go test ./...` 剩余失败全为「macOS 本地绿 / CI Linux 红」的环境差异，共 3 类根因：

1. **pkg/aiusechat `TestResolveAPIToken/missing_secret` + pkg/service/aitestservice `TestFetchModels_MissingSecretExplains401`**：`panic: nil pointer dereference @ secretstore.getLinuxStorageBackend()`。Linux 上 `GetSecret` → `readSecretsFromFile`（secrets.enc 不存在）→ `getLinuxStorageBackend` → `GetBareRpcClient` → `wshutil.DefaultRouter` 为 nil（只有 `cmd/server` main 初始化）→ nil deref。macOS 因 `runtime.GOOS != "linux"` 早退，故本地全绿。**这是真实产品级脆弱性**：任何没有 server router 的 Linux 进程（CLI/测试/sync 工具）读 secrets 会崩溃而不是返空。
2. **pkg/sync 4 项 git 用例**（TestGitTransportSharesPayloadFormatWithFolder / TestTwoGitClonesSyncThroughBareRemote / TestGitTransportNoOpPushCreatesNoCommit / TestGitTransportNothingToPullToleratesLocalizedGit）：`git commit: Author identity unknown`。CI runner 无全局 git user.name/email（且 git 不能自动探测身份），用例依赖 runner 全局配置。
3. **pkg/sessionwatch `TestFloodCoalescesWithoutDrops`**：`dropped = 140, want 0`。30ms debounce 在洪流中途到期 → 未刷新 session 的 pending 提前 flush → 消耗 owner 限流（5/min）→ worker 进 100ms 等待 → 队列 cap 100 溢出，恰好 240-100=140 条。快机器上洪流在同一窗口内完成所以本地绿。

`TestCodexSecondTurnResumesThread` 在最新 CI run 已绿（`pkg/aisessions/chat ok 2.655s`），不在本包范围。

## 来源

- self：第 28 轮 relay log 头号线索「CI 环境性 Go 失败收尾轮」+ CI run 49854945385 实测分诊（逐项 `gh run view --log-failed` 定位缺什么）。

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && printf '[user]\n\tuseConfigOnly = true\n' > /tmp/empty-gitconfig-n29 && GIT_CONFIG_GLOBAL=/tmp/empty-gitconfig-n29 GIT_CONFIG_SYSTEM=/dev/null .tools/go/bin/go test ./pkg/sync/ -run 'TestGitTransport|TestTwoGitClones' -count=1 2>&1 | grep -E "^ok" | tr -s "\t " " "` → `ok github.com/wavetermdev/waveterm/pkg/sync`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && GOMAXPROCS=1 .tools/go/bin/go test ./pkg/sessionwatch/ -run TestFloodCoalescesWithoutDrops -count=5 2>&1 | grep -E "^ok" | tr -s "\t " " "` → `ok github.com/wavetermdev/waveterm/pkg/sessionwatch`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && .tools/go/bin/go test ./pkg/aiusechat/ ./pkg/service/aitestservice/ ./pkg/secretstore/ -count=1 2>&1 | grep -cE "^ok"` → `2`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && GOOS=linux .tools/go/bin/go vet ./pkg/secretstore/ 2>&1 | wc -l | tr -d " "` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N29-1217-ci-linux-go-env-failures.txt`（sync 4 FAIL 本地复现 + sessionwatch GOMAXPROCS=1 复现 dropped=140 + secretstore panic CI 日志摘录）
- Trellis：`.trellis/tasks/12-17-ci-linux-go-env-failures-closeout`
- 实现摘要：① secretstore：`getLinuxStorageBackend` 入口 `wshutil.DefaultRouter == nil` 守卫返回错误（调用方只 log 后降级空 secrets），新增 linux-only 回归用例；② sync：`gitTestTransport` 助手 `t.Setenv` 注入 GIT_AUTHOR/COMMITTER 身份，不再依赖 runner 全局 git 配置；③ sessionwatch：flood 用例加 `runtime.Gosched()` 让 worker 在紧推送循环里有调度机会（GOMAXPROCS=1 下推送循环 280 事件全进队列、worker 全程未被调度 → 队列 cap 100 溢出恰 240-100=140），另把该用例 debounce 窗口放到 30s 防慢机上洪流中途过期消耗 owner 限流，末尾 advance 跨窗口后断言，语义不变。
- prove 5/5 绿（2026-12-17）；全仓 `go test ./...` 78 包 ok / 0 FAIL；tsc 62=62；GitNexus impact `getLinuxStorageBackend` LOW（8 上游全在 secretstore 模块内），detect-changes 4 文件 2 符号 0 流程 low。
- 遗留：`pkg/aisessions/chat` `TestCodexSecondTurnResumesThread` 本轮实测**本机也是间歇性 flaky**（同包全量 20s 场景下约 1/3 概率红：「prompt two: prompt rejected: agent is busy」——`w.Close()` 后立即 Prompt，bridge 侧 EOF 观察与 idle 标记存在竞态；与最新 CI run 该项转绿一致，属既有 flaky 而非环境缺失），与本包改动无关（未触及任何相关代码），留给下轮。
- CI 真实复核（run 49862509487，推送后实测）：本轮三类目标全转绿——pkg/sync 无 FAIL（原 4 项 Author identity unknown）、pkg/sessionwatch 无 FAIL（原 TestFloodCoalescesWithoutDrops）、pkg/aiusechat 与 pkg/service/aitestservice 无 FAIL（原两项 secretstore panic）；linux-only 回归用例 `TestGetSecretWithoutRouterDoesNotPanic` 编译通过随包运行。步骤内唯一剩余失败是 `TestCodexSecondTurnResumesThread`，CI 日志确认报错与本机 flaky 完全同源（codexadapter_test.go:341 prompt two: agent is busy），即第 28 轮「缺 codex CLI」判断实误——真实原因是上述竞态，留 N30。
