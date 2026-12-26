# Snorkeling Subagent 操作指南 — Pack AL-2 + W1 (`N74-1226-al2-w1-budget-knownhosts`)

> 执行角色：Snorkeling Pi Worker（`deepseek/deepseek-v4.1-flash`）
> **唯一允许工作目录**：`E:\code\snorkeling-al2`（独立 `git worktree`，分支 `feat/pack-al2`）
> **严禁触碰**：`E:\code\snorkeling` 主目录、`loop/**`、`.trellis/**`、用户真实 `~/.ssh/`；**严禁执行 `git commit` / `git push` / `git checkout` / `git stash`**。

## 1. 精确任务拆解

### 子任务 1：AL-2a 16-hop 链深预算（`pkg/agentrun/`）
1. 阅读 `pkg/agentrun/types.go`、`pkg/agentrun/manager.go:20-35,205-250,590-640`。
2. 新建 `pkg/agentrun/chain_budget.go`：
   - `const DefaultMaxChainDepth = 16`、`const ChainBudgetSoftThreshold = 8`；
   - `var ErrChainDepthExceeded = errors.New("E_CHAIN_DEPTH_EXCEEDED")`；
   - `type ChainBudgetInfo struct { Current int `json:"current"`; Max int `json:"max"`; Remaining int `json:"remaining"` }`；
   - `CheckChainDepth(depth, max int) (*ChainBudgetInfo, error)`：若 `max <= 0` 用 `DefaultMaxChainDepth`；`depth < 0` 归一 0；`depth >= max` 返回 `(nil, fmt.Errorf("%w: chain depth %d reached limit %d", ErrChainDepthExceeded, depth, max))`；`depth >= ChainBudgetSoftThreshold` 返回 `&ChainBudgetInfo{Current: depth, Max: max, Remaining: max - depth}, nil`；否则 `(nil, nil)`。
3. 在 `types.go` 增量添加：`StartRequest.ChainDepth int`（`json:"chainDepth,omitempty"`）、`RunSnapshot.ChainBudget *ChainBudgetInfo`（`json:"chainBudget,omitempty"`）、`agentRun.ChainDepth int`。
4. 在 `manager.go`：`Start()` 入口校验 `CheckChainDepth(req.ChainDepth, DefaultMaxChainDepth)`，写入 `run.ChainDepth`，`snapshotLocked()` 按 `CheckChainDepth` 填充 `ChainBudget`；提供 `ResetChainDepth(runID string)`（人工跟进清零）。
5. 新建 `pkg/agentrun/chain_budget_test.go`：覆盖 depth=0/7/8/15/16、`ErrChainDepthExceeded` 不可重试错误码、以及 `Start()` 拒绝 depth=16、`ResetChainDepth` 清零。

### 子任务 2：AL-2b 反向唤醒禁止（`pkg/hub/trigger.go`）
1. 阅读 `pkg/hub/trigger.go`、`pkg/hub/trigger_test.go`（注意不要碰 `pkg/hub/types.go`！）。
2. 在 `pkg/hub/trigger.go` 新增：
   - `var ErrReverseWakeForbidden = errors.New("E_REVERSE_WAKE_FORBIDDEN")`；
   - `TriggerDispatcher` 新增 `activeLinks map[string]int`（key = `"<waker>-><target>"`）与公开方法：
     - `BeginDirectedWake(wakerHeroID, targetHeroID string) error`：先检查反向键 `"<target>-><waker>"` 是否 `> 0`，若是则立即返回 `ErrReverseWakeForbidden`；否则递增正向引用计数；
     - `EndDirectedWake(wakerHeroID, targetHeroID string)`：递减并清理；
     - `DispatchFrom(ctx context.Context, wakerHeroID string, res *ApplyResult, wakeFn TriggerWakeFn) (TriggerOutcome, error)`：保留原有 `Dispatch(...)` 签名 100% 兼容！`DispatchFrom` 在调用 `Dispatch` 前检查反向活跃链接，冲突时返回 `TriggerOutcome{Triggered: false, HeroID: target, SkippedBy: "reverse-wake"}, ErrReverseWakeForbidden`（绝不写入 `seenIdem`/`lastByHero` 冷却窗！）。
3. 在 `pkg/hub/trigger_test.go` 新增 `TestReverseWakeForbidden`：A→B 活跃期间 B→A 报 `ErrReverseWakeForbidden` 且 `SkippedBy == "reverse-wake"`，不污染冷却窗；`EndDirectedWake(A, B)` 后 B→A 成功放行。

### 子任务 3：W1（INBOX L66）SSH `known_hosts` 单行容错（`pkg/remote/sshclient.go`）
1. 阅读 `pkg/remote/sshclient.go:640-720`。
2. 实现 `KnownHostsLineWarning { File string; Line int; Reason string }` 与纯函数 `filterKnownHostsFile(path string) (validContent []byte, warnings []KnownHostsLineWarning, err error)`：
   - 逐行扫描文件（保留行号 1-based）；空行或 `#` 注释直接保留；
   - 对每条非空非注释行用 `ssh.ParseKnownHosts([]byte(line + "\n"))`（或 `xknownhosts` 解析器）校验单行；合法则写入 `validContent`；非法则跳过并记录 `KnownHostsLineWarning{File: path, Line: lineNo, Reason: err.Error()}`；
   - **绝不写回或修改原文件**！
3. 在 `sshclient.go:670-696`：当 `knownhosts.NewDB(knownHostsFiles...)` 报非 `*os.PathError` 的格式错误时，对每个存在的 `knownHostsFiles` 调用 `filterKnownHostsFile`，将合法内容写进 `os.CreateTemp("", "snorkeling-kh-*")`（权限 `0600`，函数返回前 `defer os.Remove(...)` 清理！），用过滤后的临时文件构造 `knownhosts.NewDB`，并通过 `log.Printf`（及若有连接 logger 一并）清晰打印每一条跳过的 `file:line (reason)` 告警！若目标主机本身不在合法行中，自然落入既有的 unknown host key 验证流程（绝不降低 MITM 安全！）。
4. 新建 `pkg/remote/sshclient_knownhosts_test.go`（纯 `t.TempDir()`，**严禁碰 `~/.ssh/`**）：
   - 构造包含注释行、第 3 行坏记录（`bad-host-only-no-keytype`）、第 4 行真实 Ed25519 合法主机密钥（用 `crypto/ed25519` + `ssh.NewPublicKey` 动态生成）的临时 `known_hosts`；
   - 验证 `filterKnownHostsFile` 精准报告 `Line == 3` 告警、过滤后的 DB 对第 4 行主机 `HostKeyCallback` 返回 `nil`（校验通过）、对错误密钥仍返回 `*xknownhosts.KeyError`（MITM 保护完好）、且原文件字节与内容零修改！

### 子任务 4：INBOX L71 `wsh auth grant --ttl` 支持 `d` 后缀（`cmd/wsh/cmd/wshcmd-auth.go`）
1. 阅读 `cmd/wsh/cmd/wshcmd-auth.go` 中解析 `--ttl` 的函数和 `cmd/wsh/cmd/wshcmd-auth_test.go`（如无则新建）。
2. 抽出 `parseAuthTTL(raw string) (time.Duration, error)`：支持 `<int>d`（如 `7d` → `7 * 24 * time.Hour`、`30d` → `30 * 24 * time.Hour`；拒绝 `0d`/`-1d`），其余保持原有 `time.ParseDuration` 与纯秒数逻辑不变；同时检查 `help` 文案注明支持 `7d`/`30d`/`168h`/`30m`。
3. 新增 `TestAuthGrantTTL` 覆盖 `7d`、`30d`、`168h`、`30m`、`1800`、`0d`（报错）、`abc`（报错）。

## 2. 验证命令（在 `E:\code\snorkeling-al2` 执行）
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -v ./pkg/agentrun/... -run TestChainBudget; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go test -v ./pkg/hub/... -run TestReverseWake; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go test -v ./pkg/remote/... -run TestKnownHosts; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go test -v ./cmd/wsh/cmd/ -run TestAuthGrantTTL; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go test ./pkg/agentrun/... ./pkg/hub/... ./pkg/remote/... ./cmd/wsh/cmd/; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go vet ./pkg/agentrun/... ./pkg/hub/... ./pkg/remote/... ./cmd/wsh/cmd/...; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go build -tags wshremote ./cmd/wsh; if (`$LASTEXITCODE -eq 0 -and (Test-Path .\wsh.exe)) { Remove-Item .\wsh.exe -Force }"
git status --short
```
（确认零残留二进制、全部在白名单内，严禁 commit。）
