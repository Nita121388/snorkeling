# Pack 1 执行清单（implement.md）

> 顺序执行；每步先写测试再实现（红→绿）。判据一律 `go test/… && echo MARKER`（Windows cmd 与 macOS sh 都成立）。
> 本机为 macOS：直接 `go`；Windows 主开发机执行同命令时按 AGENTS.md 包一层
> `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; <cmd>; if ($LASTEXITCODE -eq 0) { echo MARKER } else { exit 1 }"`。

## 0. 红证（g2）

```bash
go test ./pkg/agentgate/ -count=1            # 期望：build failed（包不存在）
go test ./pkg/agentcontrol/ -run "ReadBlock|ReadTerm|Truncate" -count=1   # 基线绿，先记录好做对照
```
红证输出落 `loop/red/F-1207-agent-gate-screen-rules.txt`，再
`queue gate --id F-1207-agent-gate-screen-rules --gate g2 --red-proof "<摘要>"`。

## 1. pkg/agentgate 骨架 + 类型

- `agentgate.go`：包文档（母设计 §1 缺口表摘要）、枚举常量、`GateInput`/`GateDecision`/`Action`/`TraceEntry`、
  `ReadTermSnapshot`（64 KiB 有界读 + 调 screen）。
- `agentgate_test.go`：`ReadTermSnapshot` 读到内容/空文件/缺文件三态。

## 2. screen.go + screen_test.go

- `RenderSnapshot(raw, rows, cols)`；首部对齐、CSI/OSC/控制字节/回绕/滚屏/alt-screen/宽度。
- 测试覆盖设计 §9 表格第一行。

## 3. redact.go + redact_test.go

- `RedactScreenLines`；6 类模式 + URL query；反例（git sha / `v1.2.3` / 普通 `token` 词）。
- 在 `RenderSnapshot` 出口调用（R3 单点收口）。

## 4. keys.go + keys_test.go

- `EncodeKeys`；12 具名键 + 别名 + 单字符白名单；非法序列/超 8 键 → 明确错误。

## 5. rules.go + builtin/rules.json + rules_test.go

- `RuleStore`（目录参数注入）、stat 热加载、last-good、合并/覆盖/disabled、priority、provider、求值短路。
- 内置规则 JSON 与母设计 §4.6 格式一致（Pack 2 外部脚本输入复用同一 `GateInput`）。

## 6. policy.go + policy_test.go

- `DecideGateAction` 硬锁（auth/trust/unknown → ask_user）、autoSkip ≤2 步、`Suggested` 留痕。

## 7. pkg/agentcontrol/ui.go 回退 + 测试

- `readTermBlock` 两处失败路径接入 `agentgate.ReadTermSnapshot`；`payload.source=backend-snapshot`。
- 追加测试到 `ui_e2e_test.go`（白名单内）：
  1. `stubScrollback` 返回错误 + 写 `BlockFile_Term`（含 ANSI 与 `sk-` 密钥）→ `source=backend-snapshot`、
     `lines` 已脱敏、`warning` 为空、`Warnings` 含 `term-backend-snapshot`；
  2. 路由错误 + 无 term 文件 → 原 `term-route-unavailable`；
  3. 路由可用 → 输出与今天完全一致（`TestReadTermBlockViaStub` 保持绿）。

## 8. 合规与判据

```bash
gofmt -l pkg/agentgate pkg/agentcontrol
go test ./pkg/agentgate/ -count=1 && echo AGENTGATE_OK
go test ./pkg/agentcontrol/ -run "ReadBlock|ReadTerm|Truncate" -count=1 && echo BLOCKREAD_OK
go vet ./pkg/agentgate/ ./pkg/agentcontrol/ && echo VET_OK
go build ./cmd/wsh/ && echo WSH_BUILD_OK
python3 ./.trellis/scripts/task.py ... # 不涉及（无 RPC 类型变更，无需 task generate）
```

`queue gate --gate g5` → `queue run --id … --emit-pick` → 实现 → `queue prove --id … --json` 全绿 →
`queue run --scope` 自查 diff 白名单 → 独立 commit（只收 touch 内文件；`.trellis/**` 与 `loop/**` 留给
`chore(loop)` 批次提交）。

## 9. 收尾

- `HANDOFF.md` 记实现事实 + 既有红（`TestBuildUIActive*` macOS 本机 HEAD 即红）+ 判据数字。
- 真机验证：本包无 UI/交互面，不跑验证台；如需要记录，`docs/project/verify-ledger.md` 写一行「离线单测覆盖，无 UI 面」。
- `queue verify --to green` + `queue accept`（nita 打分，G7）。
