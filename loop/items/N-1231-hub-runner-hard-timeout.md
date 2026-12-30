---
id: N-1231-hub-runner-hard-timeout
title: "ExecLoopRunner 无 WaitDelay 超时非硬超时——孙进程继承 stdout/stderr 管道时 cmd.Run() 阻塞无上限（agenthook 8bb620b18 同型镜像遗漏）：defaultLoopRunnerTimeout=15s 声明的硬超时实际无上限，挂死 Hub RPC worker（scout 深读候选 1，把握~85%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-31 第 96 轮 relay：pkg/hub 深读 scout（runner_exec.go:56-95：cmd.Stdout/Stderr=&bytes.Buffer 走管道 copier，ctx 超时只 kill 直接子进程 node）"
task: 12-31-hub-runner-hard-timeout
order: 100
touch: [pkg/hub/runner_exec.go, pkg/hub/runner_exec_test.go]
rollback: "删 cmd.WaitDelay 一行与新增测试，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T22:46:24Z"
---

# ExecLoopRunner 无 WaitDelay 超时非硬超时——孙进程继承 stdout/stderr 管道时 cmd.Run() 阻塞无上限（agenthook 8bb620b18 同型镜像遗漏）：defaultLoopRunnerTimeout=15s 声明的硬超时实际无上限，挂死 Hub RPC worker（scout 深读候选 1，把握~85%）

## 背景

与 agenthook N-1231-agenthook-probe-hard-timeout（8bb620b18）完全同型：exec.CommandContext 只杀直接子进程，孙进程持有管道时 Wait 阻塞。Hub Apply 调 loop CLI（node）若其再 spawn 孙进程（插件/hook/构建脚本）且挂卡死，15s 超时后 Run 仍无限期阻塞，占用 Hub RPC worker。修法一行 cmd.WaitDelay=500ms（与 agenthook 修法对齐，硬上限=timeout+WaitDelay）。

## 来源

- self：2026-12-31 第 96 轮 relay：pkg/hub 深读 scout（runner_exec.go:56-95：cmd.Stdout/Stderr=&bytes.Buffer 走管道 copier，ctx 超时只 kill 直接子进程 node）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/hub/ -run TestExecLoopRunnerHardTimeout -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/hub/ -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/hub/ && echo VETOK` → `VETOK`

## 记录

- 红证：`loop/red/N-1231-hub-runner-hard-timeout.txt`——3 用例未修实现上确定性红（双跑一致）：DescendantHoldsPipe **200ms Timeout 实际 3.027s 返回**（sh -c "sleep 3 & echo hi" 孙进程持管道）；Timeout 语义锁与正常路径用例改前即绿。
- 根因：`ExecLoopRunner.Run` 的 exec.CommandContext 只 kill 直接子进程（node）；`cmd.Stdout/Stderr=&bytes.Buffer{}` 走管道 copier，孙进程持管道时 Run 阻塞无上限——`defaultLoopRunnerTimeout=15s` 声明的硬超时实际无上限，挂死的 loop CLI 孙进程会占死 Hub RPC worker。**agenthook 8bb620b18 同型的镜像遗漏**（同仓同月两处同型）。
- 修法（`pkg/hub/runner_exec.go`，净 1 行 + 注释）：`cmd.WaitDelay = 500 * time.Millisecond`（硬上限 = timeout + WaitDelay）。
- prove 3/3 绿：3 用例 ok（用例 1 修后 0.51s） / hub 整包 ok / vet 0；-count=3 跨迭代稳定；detect-changes 3 symbols low。注入方式：`ExecLoopRunner{NodeBin:"sh", LoopBin:"-c"}`（resolveLoopBin 非空原样返回），Unix/Windows 双分支。
- 产出方式：pkg/hub 深读 scout 候选 1（85%）→ worker 红证+修复合一 → 主链路复核+gate/pick/prove。
- 边界：G7 ⏭ skipped（超时语义内部修复，无用户可见变化）。

