> **Confirmed: 2026-12-13 @nita**

# 无头 Agent 扩展 Pack 4b：Antigravity (agy) 官方合规无头适配器

> 设计文档（唯一技术来源）：`design/plans/agent-headless-runtime-2026-12-13.md`
> 本 PRD 只写「做什么 / 不做什么 / 合规红线 / 验收判据」。

## Goal

在 `pkg/aisessions/chat` 新增官方合规的 `antigravity` 无头适配器（`SourceAntigravity = "antigravity"`），让 Antigravity 也能通过 `pkg/agentrun`（后台静默）和 AI Sessions（GUI 查看）运行，同时严格遵守官方使用条款，零违规、零封号风险。

## 合规红线（强制约束）

1. **只走官方公开通道**：仅允许调用用户本机已安装并正常登录的官方 `agy` CLI 公开参数（开工前以 `agy --help` 与 `https://antigravity.google/docs/cli/reference.md` 实测为准），或官方公开的 `google-antigravity` Python SDK（`pip install google-antigravity`）。
2. **严禁抽 Token / 严禁逆向**：绝不读取、抽取、复制或转发 Antigravity 内部 OAuth/Session Token，绝不直连未公开私有 HTTP/gRPC 接口，绝不伪造客户端标识或绕过权限弹窗/限流。
3. **受资源与并发护栏保护**：严格复用 `pkg/agentrun` 的并发上限（默认 ≤6）与超时护栏，不做无节制轮询或批量并发刷请求。

## 做什么（Pack 4b 范围）

1. **开工前探测确认官方协议**：核对本机 `agy --help` 公开的非交互/JSON 流式输出参数（若本机 `agy` 版本暂未暴露结构化 JSON 流，则采用官方 `google-antigravity` SDK 轻量 bridge 或按官方公开 CLI 文本流封装）。
2. **`pkg/aisessions/chat/antigravityadapter.go`**：
   - `provider.go` 新增常量 `SourceAntigravity = "antigravity"`，`registry.go` 登记 `providerFactories[SourceAntigravity]`。
   - 实现 `Provider` 接口（`Source()` / `Capabilities()` / `Start(ctx, StartOptions)`），支持 `--model` / `ProjectPath` / 会话续跑（若官方 CLI 支持） / `Abort` / `Close`。
   - 将官方输出事件映射为统一 `ChatEvent`（`ThreadStart` / `TurnStart` / `ThinkingDelta` / `AssistantDelta` / `ToolCallStart` / `ToolCallEnd` / `TurnEnd` / `TurnFailed`）。
   - 未安装 `agy`（或未登录）时返回清晰错误提示（引导用户运行 `agy` 登录），绝不崩溃。
3. **离线单测（`antigravityadapter_test.go` + `registry_test.go`）**：
   - 使用假事件流/假子进程验证 argv 构造、事件映射、Abort、缺失二进制错误处理与 `AvailableProviders()` 注册，不强依赖外部账号登录。

## 不做什么（Pack 4b 明确出界）

- 不实现 Antigravity 历史 JSONL 浏览层（若后续需要在 AI Sessions 历史列表独立索引，单独建包）。
- 不做任何凭据抽取、代理转发或绕过官方权限确认的逻辑。

## Acceptance Criteria

- [ ] `go test ./pkg/aisessions/chat/ -run "Antigravity|Registry|Provider" -count=1 && echo AGY_ADAPTER_OK` → `AGY_ADAPTER_OK`
- [ ] `go vet ./pkg/aisessions/chat/... && echo VET_OK` → `VET_OK`
