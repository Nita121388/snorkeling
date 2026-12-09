---
id: N-1210-tab-agent-entries-subscribe-gap
title: "Tab 头像/状态轨缺员：聚合 atom 只 peek 不订阅，后 acquire 的 Agent 永远不唤醒"
type: bug
priority: P2
severity: S2
status: open
origin: internal
source: "nita 2026-12-10：Tab 页上面的头像和状态轨有的显示有的不显示，导致数量不对，和 agent 创建时机与 Tab 激活时间相关"
task: 12-09-tab-agent-entries-subscribe-gap
order: 100
touch: [frontend/app/agent-status/agent-status-store.ts, frontend/app/agent-status/agent-status-store.test.ts, frontend/app/agent-status/agent-status-tab-aggregate.ts, frontend/app/agent-status/agent-status-tab-aggregate.test.ts, frontend/app/agent-status/agent-status-tab-aggregate-late-acquire.test.ts, docs/project/tab-agent-status-modes.md]
rollback: "纯前端 jotai atom 接线改动，无持久化 / 无迁移 / 无 RPC 变更；单 commit 可直接 revert。bump atom 初始值 0 且语义只做唤醒，删掉后行为退回当前（漏员）实现。"
budget: {minutes: 120, retries: 2}
releaseCandidate: false
createdAt: "2026-12-09T07:54:42Z"
---

# Tab 头像/状态轨缺员：聚合 atom 只 peek 不订阅，后 acquire 的 Agent 永远不唤醒

## 背景

Tab 上的 Agent 头像栈 / 状态轨 / +N 计数会漏掉部分 Agent，且漏哪个取决于时序。根因：getTabAgentStatusEntriesAtom 与 getTabAgentStatusDotsAtom 派生时用 AgentStatusStore.peekPresentedStatusAtom() 只看当时已 acquire 的 block；新建 agent block 先改 tab.blockids → 聚合 atom 先派生（store 里还没 entry）→ 跳过且不订阅；随后 useAcquireWorkspaceBlockStatuses 的 effect 才 acquire + GetAgentStatus 写入 store 自己的 jotai atom，但聚合 atom 对该 atom 无依赖，不会重派生 —— 该 agent 在 Tab 栏长期缺失，直到切 Tab / 别的 block 状态变化 / 分钟 tick 等巧合触发重派生。修复：AgentStatusStore 增加 agentStatusStoreBumpAtom，entry 创建（首次 acquire）与 teardown 删除时 bump；两个聚合 atom get() 它，让后 acquire 的 block 能唤醒重派生并建立订阅。

## 来源

- internal：nita 2026-12-10：Tab 页上面的头像和状态轨有的显示有的不显示，导致数量不对，和 agent 创建时机与 Tab 激活时间相关

## 验收判据

- [ ] `npx vitest run frontend/app/agent-status/agent-status-tab-aggregate-late-acquire.test.ts --pool=threads && echo LATEACQ_OK` → `LATEACQ_OK`
- [ ] `npx vitest run frontend/app/agent-status/agent-status-tab-aggregate.test.ts --pool=threads && echo AGG_OK` → `AGG_OK`
- [ ] `npx vitest run frontend/app/agent-status/ --pool=threads && echo AGENTSTATUS_OK` → `AGENTSTATUS_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
