> **Confirmed: 2026-12-03 @nita**（用户：「本项目中 Antigravity 的 logo 不正确叭，并且为什么还是没有实现该 agent 的状态更新」「ok go」）

# Antigravity：状态 hook 真正生效 + 官方 Logo

## Goal

1. Antigravity (`agy`) 在块内运行时，块头/列表/看板的状态徽章能真实跟随 working/tool/idle 变化 —— 即写入 `~/.gemini/config/hooks.json` 的结构必须被 agy 接受（当前整个文件被跳过，hook 从未触发）。
2. Antigravity 的品牌 Logo 换成官方标识（当前是通用几何字母 A），品牌色统一官方蓝 `#3186FF`。

## Confirmed Facts（取证）

1. **状态更新从未生效**：11-30 包 `N-1130-antigravity-cli-parity` 把 hooks.json 写进了
   `~/.gemini/config/hooks.json`，但**结构被 agy 拒绝，整个文件被跳过**：
   - agy 自身日志（`~/.gemini/antigravity-cli/cli.log`，12-03 多次）：
     `Failed to parse hooks file C:\Users\chemclin\.gemini\config\hooks.json: invalid hook "snorkeling-agentstatus": command hook must specify 'command'`
   - Snorkeling hook 日志 `%LOCALAPPDATA%\snorkeling-agentstatus-hook.log` 共 1,745,992 行，
     `provider=antigravity` 命中 **0** 条 → hook 脚本一次都没被调用过。
   - 离线机器复现（`agy plugin validate`，零额度、零网络）：当前结构 → 3 errors + “loader skips this whole file”。
2. **正确结构（官方文档 + 本机 `agy plugin validate --strict` 迭代确认）**：
   - 工具事件 `PreToolUse` / `PostToolUse` → 条目必须是
     `{ "matcher": "*", "hooks": [ { "type": "command", "command": "...", "timeout": 10 } ] }`
   - 非工具事件 `SessionStart` / `PreInvocation` / `Stop` → 条目**直接放 handler**
     `{ "type": "command", "command": "...", "timeout": 10 }`（套 `hooks` 包装会被当 handler 解析 → `must specify 'command'`）
   - 顶层 hook 名键 + `enabled: true` 保持不变；用户其它 hook 键必须原样保留。
   - 文档：https://antigravity.google/docs/hooks（`Schema and file format` / `Hook handler configuration`）。
3. **Logo 不正确**：`frontend/app/view/aisessions/controls.tsx:115 AntigravityLogo` 画的是通用几何字母“A”，
   不是品牌标识。官方标识（`https://antigravity.google/favicon.svg`、`/assets/image/antigravity-logo.png`）：
   蓝色 `#3186FF` 的双弧交叉 A 字形，主字形单一路径
   `M89.6992 93.695C94.3659 97.195 101.366 94.8617 94.9492 88.445C75.6992 69.7783 79.7825 18.445 55.8659 18.445C31.9492 18.445 36.0325 69.7783 16.7825 88.445C9.78251 95.445 17.3658 97.195 22.0325 93.695C40.1159 81.445 38.9492 59.8617 55.8659 59.8617C72.7825 59.8617 71.6159 81.445 89.6992 93.695Z`
   （136×136 viewBox，字形内部有彩虹渐变辉光；列表里的小图标取单色/品牌蓝即可）。
   附带：`frontend/app/view/term/agent-logo.tsx` 的 Antigravity `iconColor` 是 `#4ea1f3`，与品牌色 `#3186FF` 不一致。

## Requirements

- R1 `pkg/agentstatus/hookinstall.go` 的 `antigravityHookEntry()` 产出混合式结构（见背景 2），
  `antigravityHookCommandsInstalled()` / `checkAntigravityHooks()` 同步按新结构识别（否则「已安装」判定永远 false）。
- R2 黄金夹具：`pkg/agentstatus/fixtures/antigravity-hooks-entry.json` 作为唯一形状真源；
  Go 测试断言 `antigravityHookEntry()`（command 路径归一后）与夹具一致；
  `scripts/verify/antigravity-hooks-format/verify.mjs` 用 agy 真机离线校验夹具。
- R3 Logo：`AntigravityLogo` 改为官方主字形 path（沿用 `fill="currentColor"` 单色制式），
  品牌色统一为 `#3186FF`（`agent-logo.tsx`）。
- R4 `scripts/verify/agent-1130-trio/verify.mjs` 的 hooks 断言按新结构更新（当前断言会误红），
  预置的用户 hook fixture 也用合法结构。

## Acceptance Criteria

- [ ] `go test -p 1 ./pkg/agentstatus/...` 全绿（含新增形状断言）。
- [ ] `node scripts/verify/antigravity-hooks-format/verify.mjs` 退出 0（agy plugin validate --strict 通过，hooks ≥ 1）。
- [ ] `npx vitest run frontend/app/view/term/agent-logo.test.ts` 全绿（Logo 断言官方 path 前缀 + 品牌色）。
- [ ] `node scripts/check-tsc-baseline.mjs` = 基线 62。
- [ ] **真机（G7，nita）**：安装 hook 后块内跑 `agy` → 块头状态徽章跟随 working/tool/idle 变化；
     列表/AI Sessions 里 Antigravity 行显示官方 Logo 而非字母 A。

## Out of Scope

- 外部（IDE/App）会话运行态（已有 `antigravity-runstate` 验证台，走 `conversation_summaries.status`）。
- 改 agy 本身或其它 provider 的 hooks 结构。
