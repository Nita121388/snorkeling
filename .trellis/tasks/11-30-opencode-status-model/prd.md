> **Confirmed: 2026-11-30 @nita**

# OpenCode 实时状态 Hook（Windows 路径与事件补齐）+ 模型识别（model.json + 运行态模型）

## Goal

修通 OpenCode 的实时状态上报与模型识别，使 OpenCode 在 Snorkeling 中达到与 Codex / Claude Code / Pi 一致的实时状态显示与模型发现体验。

## Confirmed Facts

- 本机 `opencode 1.18.32` 实测 `opencode debug paths`：
  - `config = C:\Users\chemclin\.config\opencode`（含 `opencode.jsonc`）
  - `data = C:\Users\chemclin\.local\share\opencode`（含 `opencode.db`、`auth.json`）
  - `state = C:\Users\chemclin\.local\state\opencode`（含 `model.json`，1KB，记录 `recent` / `favorite` / `variant`）
  - `cache = C:\Users\chemclin\.cache\opencode`（含 `models.json`）
- `pkg/agentstatus/hookinstall.go` 的 `openCodeConfigDir()` 在 Windows 上硬编码 `%APPDATA%\opencode`，该目录在本机不存在，导致插件从未安装成功。
- `pkg/agentcatalog/discovery.go` 的 `discoverOpencode()` 仅读取 `opencode.json[c]` 中手配的 `provider.*.models`，未读取 `~/.local/state/opencode/model.json`，在默认空配置下识别为 0 个模型。

## Requirements

- R1 修复 `openCodeConfigDir()` 路径解析：按 `OPENCODE_CONFIG_DIR` → `XDG_CONFIG_HOME/opencode` → `~/.config/opencode` 顺序解析；Windows 仅在 `~/.config/opencode` 不存在且 `%APPDATA%\opencode` 存在时回退旧路径。
- R2 实测验证 OpenCode 1.18.x 插件加载目录（`plugins/` vs `plugin/`）与事件结构，更新 `openCodePluginSource()`：
  - 区分 `thinking` / `tool` / `approval` / `idle` / `error` 阶段；
  - 上报 `--session-id`（用于块 ↔ 会话关联与卡片模型显示）；
  - 事件驱动的 watchdog TTL 续期（避免长回合误判 stale，同时真正卡死可衰减为 stale）。
- R3 升级 `discoverOpencode()`：
  - 优先合并 `opencode.json[c]` 显式配置模型与 `~/.local/state/opencode/model.json`（`favorite` + `recent`，使用 `providerID/modelID` 规范 ID，第一条 recent 作为未配置 `opencode.json.model` 时的默认候选）；
  - 保持纯本地文件只读、毫秒级无子进程探测，不违反 `agent-catalog-contract.md`。
- R4 端到端链路核验：OpenCode 会话与块绑定后，卡片与悬浮卡正常展示当前模型与实时运行状态。

## Acceptance Criteria

- [ ] `go test -p 1 ./pkg/agentstatus/... ./pkg/agentcatalog/... ./pkg/aisessions/...` 全绿（含 Windows `~/.config/opencode` 解析单测、插件脚本契约单测、`model.json` 模型发现与去重单测）。
- [ ] `npx vitest run frontend/app/agent-status/ frontend/app/session-overview/session-overview-agent-status.test.ts` 全绿。
- [ ] 本机 `opencode` 真实校验：`checkOpenCodeHooks()` 识别到 `~/.config/opencode` 目录，`discoverOpencode()` 识别出真实模型数量 > 0。

## Out of Scope

- 运行慢速子进程 `opencode models`（约 6s，遵守 `agent-catalog-contract.md` 同步 RPC 禁令）。
