> **Confirmed: 2026-11-30 @nita**

# 统一 Agent 注册表 + 一键启停开关（隐藏创建/探测/Hook，保留 AI Sessions 扫描与筛选）

## Goal

建立统一的 Agent 能力注册表与每 Agent 启停开关，让用户可以一键关闭不用的 Agent（从所有新建、运行、探测与 Hook 提示入口隐藏），同时保留 AI Sessions 对历史与外部新会话的正常扫描、展示和筛选。

## Confirmed Facts

- 后端目录 `pkg/agentcatalog/catalog.go` 与前端 `frontend/app/workspace/agent-launch.ts` 各自维护内置 Agent 清单，且 `wconfig.AgentProfileConfigType` 目前没有 `disabled` 字段。
- 前端所有新建/启动入口统一消费两处：`getAgentProfileDetectionCommands` / `getAgentProfileOptions`（`agent-launch.ts` → `use-agent-profile-options.ts` / `widgets.tsx` / `overview-add-agent-modal.tsx` / `overview-new-tab-modal.tsx` / `commontext-send-button.tsx`）与 `loadAgentCatalog`（`agent-catalog.ts` → `scheduledtaskeditormodal.tsx` / `scheduledtasks-model.ts`）。
- 现有设置弹窗 `AgentHookSettingsModal`（New Agent 右上角 ⚙️）仅列出 4 家 Hook provider，没有启停开关。

## Requirements

- R1 配置模型：`wconfig.AgentProfileConfigType` 新增 `Disabled bool` (`json:"disabled,omitempty"`)；`agentcatalog.ProfileInfo` 新增 `Disabled bool` (`json:"disabled,omitempty"`)；同步更新 TS 类型与 JSON Schema。
- R2 后端目录过滤：`agentcatalog.ListWithSettings` 默认过滤 `disabled: true` 的 profile（不向定时任务、`wsh agent list` 等新建面暴露）；`ResolveWithSettings` 仍可按名解析已停用 profile（保证既有定时任务配置不崩）；新增 `ListAllWithSettings` 供管理界面读取完整列表（含已停用项）。
- R3 前端创建与探测过滤：
  - `isAgentProfileDisabled(settings, name)` 为单一禁用判断；
  - `getAgentProfileDetectionCommands(settings)` 默认跳过已禁用 profile（不浪费 `FindCommand` 探测），支持 `includeDisabled: true` 供管理弹窗使用；
  - `getAgentProfileOptions(settings, availableCommands)` 跳过已禁用 profile，自动从 New Agent、Overview ＋新建、Overview 新建 Tab、CommonText 发送目标浮层隐藏；
  - 新增 `getAllAgentProfileOptions(settings, availableCommands?)` 供管理弹窗展示全量 Agent。
- R4 Hook 提示门控：`session-overview-agent-status.ts` 在计算需要安装 Hook 的 provider 时，忽略已禁用的 Agent（不弹窗骚扰）。
- R5 Agent 管理弹窗升级：`AgentHookSettingsModal` 升级为统一管理面板，列出所有内置 + 自定义（配置了 `cmd`）Agent，每行展示：启用/关闭开关、本机 CLI 探测状态、Hook 版本/状态与安装升级按钮；切换开关通过 `SetConfigCommand` 写入 `agent:profiles` 并调用 `invalidateAgentCatalog()`。
- R6 AI Sessions 归档不变量：禁用 `agent:profiles.<name>.disabled = true` **不得**阻止 `pkg/aisessions` 扫描该 Agent 的会话，也不得将其从 AI Sessions 来源列表或筛选器移除。

## Acceptance Criteria

- [ ] `go test -p 1 ./pkg/agentcatalog/... ./pkg/wconfig/... ./pkg/aisessions/... ./pkg/wshrpc/wshserver/...` 全绿（覆盖 disabled 过滤、Resolve 保留、AI Sessions 扫描不受 `agent:profiles.<name>.disabled` 影响）。
- [ ] `npx vitest run frontend/app/workspace/agent-launch.test.ts frontend/app/workspace/agent-catalog.test.ts frontend/app/modals/agenthooksettingsmodal.test.ts frontend/app/session-overview/session-overview-agent-status.test.ts` 全绿（覆盖 disabled 跳过探测与选项、全量管理列表构建、开关写回配置纯函数、Hook 提示跳过禁用 provider）。
- [ ] `node scripts/i18n/check-parity.mjs` 0 error。

## Out of Scope

- OpenCode Hook 路径与模型发现修复（包 2：`11-30-opencode-status-model`）。
- Antigravity CLI (`agy`) 接入（包 3：`11-30-antigravity-cli-parity`）。
- 运行时外部第三方插件加载机制。
