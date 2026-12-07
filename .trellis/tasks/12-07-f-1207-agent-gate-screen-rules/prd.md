> **Confirmed: 2026-12-07 @nita**

# Agent TUI 启动门 Pack 1（F-1207-agent-gate-screen-rules）

## Goal

为「Agent TUI 后台启动交互门识别、挂起续投与受控 TUI 操作」（设计母文档
`design/plans/agent-tui-startup-gate-and-control-2026-12-07.md`）建立**识别与读取底座**，本包不接发送链路：

1. 新建零外部依赖的 `pkg/agentgate`：
   - 轻量 VT/ANSI 屏幕还原器：从 `BlockFile_Term` 尾部原始字节还原「当前可见屏」（不再对乱序 ANSI 字节跑正则）；
   - 脱敏器：任何对外暴露的屏幕行先抹掉 API key / Bearer / 常见密钥模式；
   - 具名按键表：`Up/Down/Left/Right/Enter/Esc/Tab/Shift+Tab/Space/Backspace/Ctrl+C/Ctrl+D` + 单字符，
     严格拒绝原始 ESC 序列（供 Pack 3 的 `BlockSendKeys` 单源复用）；
   - 声明式 JSON 规则引擎：内置规则（`go:embed`）+ 用户外置规则（
     `wavebase.GetWaveConfigDir()/agent-gates/*.json`）热加载（stat mtime，改文件即生效，零重启），
     用户同 id 规则覆盖内置、`disabled:true` 可关内置；
   - 内核安全策略门 `DecideGateAction`：`auth_required` / `trust_prompt` / `unknown` **一律强制 ask_user**，
     仅 `update_prompt` / `onboarding` 且用户显式允许时才可 `send_keys`（单次启动 ≤2 步）。
2. 打通 `BlockRead` 后台未挂载 Tab 盲区：`pkg/agentcontrol/ui.go` 的 `readTermBlock` 在前端路由不可达时
   回退 `agentgate` 后端快照（`payload.source = "backend-snapshot"`），仍读不到才保留原
   `term-route-unavailable` 行为。

## Requirements

- **R1 零新依赖**：`go.mod` 不变；VT 解析与字符宽度自实现，`cmd/wsh` 不膨胀。
- **R2 有界**：尾部最多读 64 KiB；默认 `120x40`（有 `RuntimeOpts.TermSize` 用其值）；
  输出最多 60 行；`BlockRead` 继续受 `tail`/`maxBytes` 双上限约束。
- **R3 脱敏先行**：`ScreenSnapshot.Lines` 出口即脱敏（传给外部脚本、诊断包、RPC 的同一份数据）。
- **R4 热加载无重启**：目录/文件 mtime 未变 → 零磁盘读；解析失败保留 last-good 并记 trace，绝不 fatal。
- **R5 安全硬锁**：策略门对 `auth_required` / `trust_prompt` / `unknown` 忽略规则/脚本建议的 `send_keys`，
  强制 `ask_user`；`update_prompt` / `onboarding` 默认也是 `ask_user`。
- **R6 不改既有安全契约**：`SanitizeSendText`、bracketed paste、`AgentSendCommand` 行为零改动；
  本包不写 PTY、不发按键（按键执行是 Pack 3）。
- **R7 不改环境**：不读改系统/用户环境变量，不注入 `cmd:env`（本包根本不碰启动环境）。
- **R8 兼容**：`termScrollbackFn` 可用时行为与现状完全一致（只是不触发回退）。

## Acceptance Criteria

- [ ] `pkg/agentgate` 单测覆盖：光标定位/擦除/alt-screen/换行回绕/CJK 宽字符还原；
      脱敏（`sk-`/Bearer/`api_key=`/JWT/GitHub token）；具名按键编码与非法 ESC 拒收；
      规则热加载（改文件即生效、内置→用户覆盖、`disabled`、非法 JSON 保留 last-good）；
      策略门（auth/trust/unknown 强制 ask_user、≤2 步上限）。
- [ ] `pkg/agentcontrol`：前端路由不可达 + `BlockFile_Term` 有内容 → `source=backend-snapshot` 且行已脱敏；
      两者都不可用 → 保持 `term-route-unavailable`；路由可用时零行为变化。
- [ ] `go test ./pkg/agentgate/ -count=1` → `AGENTGATE_OK`
- [ ] `go test ./pkg/agentcontrol/ -run "ReadBlock|ReadTerm|Truncate" -count=1` → `BLOCKREAD_OK`
- [ ] `go vet ./pkg/agentgate/ ./pkg/agentcontrol/` → `VET_OK`
- [ ] `go build ./cmd/wsh/` → `WSH_BUILD_OK`

## 不做什么

- 不接 `agentsend.go` / `agentdispatch`（Pack 2）；不新增 `waiting_user` / `agentstatus` 联动。
- 不实现外置脚本插件执行器（Pack 2 只留配置与协议入口，本包只做 JSON 规则）。
- 不新增 RPC / CLI / MCP 命令（`BlockSendKeys` 是 Pack 3）；`BlockRead` 的 RPC 形状不变。
- 不改前端任何文件。
- 不修本机既有红：`pkg/agentcontrol` 的 `TestBuildUIActiveSelfDistinct` /
  `TestBuildUIActiveFocusedUnavailableDegrades` 在 macOS 本机 HEAD 即红（与 UI 焦点路由相关，
  Windows 主开发机为绿）；本包判据只跑 `ReadBlock|ReadTerm|Truncate` 子集，避免被既有红污染。

## 已知限制

- 快照从「尾部 64 KiB」开始解析：若一帧被切在中间，首行可能是截断残片（已有文档与测试锁定该行为）。
- alt-screen 标志只反映尾部内最后一次切换（更早状态不可知）。
- 字符宽度为内置近似表（CJK/全角/emoji 记 2 列，组合符 0 列），非完整 wcwidth 实现。
- 本包纯后端 + 离线单测，不涉及 UI/交互面，因此不跑真机验证台。

## G1 签字
