---
id: F-1213-agentrun-antigravity-adapter
title: "无头 Agent 扩展 Pack 4b：Antigravity (agy) 官方合规无头适配器（仅调官方 agy CLI 公开参数 / 官方 SDK，绝不抽 Token）"
type: feature
priority: P2
status: open
origin: self
source: "nita 2026-12-13 指示创建 Pack 4b，要求严格遵守官方限制、零封号风险；总设计 design/plans/agent-headless-runtime-2026-12-13.md"
task: 12-13-f-1213-agentrun-antigravity-adapter
order: 100
touch: [pkg/aisessions/chat/provider.go, pkg/aisessions/chat/registry.go, pkg/aisessions/chat/registry_test.go, pkg/aisessions/chat/antigravityadapter.go, pkg/aisessions/chat/antigravityadapter_test.go, HANDOFF.md]
rollback: "纯新增 antigravityadapter 与 registry 登记项，未安装 agy 时优雅报错不崩溃；单 commit revert 即回滚。"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
createdAt: "2026-12-13T08:36:54Z"
---

# 无头 Agent 扩展 Pack 4b：Antigravity (agy) 官方合规无头适配器（仅调官方 agy CLI 公开参数 / 官方 SDK，绝不抽 Token）

## 背景

在 Pack 4（claude/codex）之外补齐 Antigravity 无头适配器。合规红线：只通过本机已安装的官方 agy CLI 公开非交互/JSON 流参数或官方公开 google-antigravity Python SDK 驱动，绝不抽取/复用/中转内部 OAuth Token，绝不调用私有未公开接口，绝不绕过官方鉴权或限流，且受 agentrun 并发护栏约束。

## 来源

- self：nita 2026-12-13 指示创建 Pack 4b，要求严格遵守官方限制、零封号风险；总设计 design/plans/agent-headless-runtime-2026-12-13.md

## 验收判据

- [ ] `go test ./pkg/aisessions/chat/ -run "Antigravity|Registry|Provider" -count=1 && echo AGY_ADAPTER_OK` → `AGY_ADAPTER_OK`
- [ ] `go vet ./pkg/aisessions/chat/... && echo VET_OK` → `VET_OK`

## 记录

_（待补）_
