# PRD — Pack AL-2 + W1：16-hop 链深预算与反向唤醒禁止 + SSH `known_hosts` 单行容错（L66）+ `wsh auth grant --ttl` 支持 `d` 后缀

- Loop ID：`N74-1226-al2-w1-budget-knownhosts`
- Trellis 任务目录：`.trellis/tasks/12-26-al2-w1-budget-knownhosts`
- 隔离 Worktree：`E:\code\snorkeling-al2`（分支 `feat/pack-al2`，基线 `c7ff89d17`）
- 关联总设计：`design/plans/alma-lody-reference-architecture-plan-2026-12-25.md`（Pack AL-2）+ `design/plans/inbox-workbench-and-infra-specs-2026-12-25.md`（Pack W1）+ `loop/INBOX.md` L66 & L71

## Goal

一次性落地 3 项高杠杆纯 Go 后端安全与稳定性加固：
1. **AL-2a：16-hop 因果链深预算（`pkg/agentrun/chain_budget.go` + `types.go` + `manager.go`）**：
   - 参考 Lody `session-orchestration.md`：`DefaultMaxChainDepth = 16`、`ChainBudgetSoftThreshold = 8`；
   - `StartRequest` 增 `ChainDepth int`（默认 0）；`RunSnapshot` 增可选 `ChainBudget *ChainBudgetInfo`（`{Current, Max, Remaining}`）；
   - 当 `req.ChainDepth >= DefaultMaxChainDepth` → 拒绝启动并返回哨兵错误 `ErrChainDepthExceeded`（`E_CHAIN_DEPTH_EXCEEDED`）；
   - 当 `req.ChainDepth >= ChainBudgetSoftThreshold`（8..15）→ 快照携带 `ChainBudget` 让委派方可见剩余预算；depth < 8 时不噪音透出；人工 `Send()` 可清零链深。
2. **AL-2b：反向唤醒禁止（`pkg/hub/trigger.go`）**：
   - 参考 Lody `REVERSE_CHAT_FORBIDDEN`：`TriggerDispatcher` 追踪活跃唤醒对 `(waker -> target)`；当 A 正在驱动 B 的活跃唤醒窗口期间（可由 `MarkTurnActive(waker, target)` / `MarkTurnDone(waker, target)` 或 `Dispatch` 携带 `SourceHeroID` 声明），若 B 尝试反向唤醒 A → 立即拒绝并返回 `SkippedBy: "reverse-wake"` / `ErrReverseWakeForbidden`（`E_REVERSE_WAKE_FORBIDDEN`），且绝不消耗冷却窗。
3. **W1（INBOX L66）：SSH `known_hosts` 单行格式错误容错与精准诊断（`pkg/remote/sshclient.go`）**：
   - 修复 `pkg/remote/sshclient.go:675-696` 遇单行格式错（如 `known_hosts:73 missing key type pattern`）即导致整条 SSH 连接失败的缺陷；
   - 改为逐行容错预解析：跳过空行与 `#` 注释，逐行验证格式，仅跳过格式错误的坏行并记录精确告警 `[]KnownHostsLineWarning{File, Line, Reason}`（写日志/连接提示），**绝不修改用户原 `~/.ssh/known_hosts` 文件**，对所有合法行保持 100% 严格主机密钥校验！
4. **INBOX L71：`wsh auth grant --ttl` 支持 `d`（天）后缀（`cmd/wsh/cmd/wshcmd-auth.go`）**：
   - 新增 `parseTTLDuration(raw string) (time.Duration, error)`：除既有 `time.ParseDuration` 和纯秒数外，支持 `<N>d`（如 `7d` → `168h`、`30d` → `720h`），与 UI 7d/30d 档位一致。

## Non-Goals
- 不改前端文件、不修改 `wshrpctypes.go`/`gotypes.d.ts`；
- 不碰 `pkg/hub/adapter_askuser.go`、`loop/**`、不 commit；严禁读取或修改用户真实 `~/.ssh/known_hosts`。

## Acceptance Criteria
1. `go test ./pkg/agentrun/... -run TestChainBudget` 全绿（depth 7 无 budget、depth 8..15 带 budget、depth 16 返回 `ErrChainDepthExceeded`、人工重置归 0）。
2. `go test ./pkg/hub/... -run TestReverseWake` 全绿（A→B 活跃期 B→A 返回 `ErrReverseWakeForbidden`，A→B 结束后 B→A 放行）。
3. `go test ./pkg/remote/... -run TestKnownHosts` 全绿（临时文件含第 3 行坏记录 + 第 4 行合法主机 → 第 4 行通过校验、精准报告 line 3 告警、原文件字节零修改）。
4. `go test ./cmd/wsh/cmd/ -run TestAuthGrantTTL` 全绿（`7d`→168h、`30d`→720h、`30m`→30m、`1800`→1800s、非法串报错）。
5. `go vet ./pkg/agentrun/... ./pkg/hub/... ./pkg/remote/... ./cmd/wsh/cmd/...` 0 行；`go build -tags wshremote ./cmd/wsh` exit 0。
