# 执行计划：Tab 聚合 atom 订阅缺口修复

> 关联 loop 包：`N-1210-tab-agent-entries-subscribe-gap`（bug / S2）。
> prd.md 已定根因与验收；本文档给实现细节、红证与验证清单。

## 方案（已论证，1 个 commit）

### 改动 1：`agent-status-store.ts` — 新增 store 级唤醒 atom

```ts
// 与 ackBumpAtom 同款模式：只做「有新 entry 诞生/死亡」的唤醒信号，不携带数据。
export const agentStatusStoreBumpAtom = atom(0);
```

在两处 bump（`globalStore.set`，计数 +1）：

- `getAgentStatusAtom()` 首次为某 blockId 创建 entry 之后（即首次 `acquire` / 首次有人 peek→不会，只有 acquire 会创建）。
- teardown 定时器真正 `entries.delete(blockId)` 之后（删除同样要唤醒，否则已渲染的 entry 不会消失）。

注意：bump 发生在 acquire（React effect / 组件回调）里，不是 render 期，安全。

### 改动 2：`agent-status-tab-aggregate.ts` — 两个聚合 atom 订阅 bump

在 `getTabAgentStatusDotsAtom` 与 `getTabAgentStatusEntriesAtom` 的派生函数里、
`get(ackBumpAtom)` 旁边各加一行：

```ts
get(agentStatusStoreBumpAtom);
```

时序推演（修复后）：

1. 新 block 加进 `tab.blockids` → 聚合 atom 派生：peek 返回 null → 跳过（同旧），但订阅了 bump atom。
2. `useAcquireWorkspaceBlockStatuses` effect acquire → entry 创建 → bump → 聚合 atom 重派生：这次 peek 拿到 presented atom，`get()` 它（状态还是 null 也照读）→ **依赖建立**。
3. `GetAgentStatus` / `agentstatus` 事件写入 → presented atom 变 → 聚合 atom 重派生 → entry 出现。✅

副作用评估：bump 只在 entry 创建/删除时发生（每 block 生命周期内至多 2 次），
不会造成高频重派生；重派生集合是已订阅 tab 的聚合 atom，成本可忽略。

### 回归测试（红证转正）

新增 `frontend/app/agent-status/agent-status-tab-aggregate-late-acquire.test.ts`：
把 `tmp/diag-entries-timing.test.ts` 的诊断用例收编为正式回归（真实 `AgentStatusStore` 实例 + mock
`@/app/store/wps` 的事件订阅 + mock `@/store/services` 的 `GetAgentStatus` 返回 null，模拟 agent 未上报）：

1. tab 挂两个 agent 块 → 订阅 entries atom → 首次派生为空；
2. `store.acquire("a")` / `store.acquire("b")`（模拟 workspace hook 后到）；
3. 触发两个 block 的 status 事件（working）；
4. 断言 `entries == ["a", "b"]`（当前实现红灯：`expected [] to deeply equal [ 'a', 'b' ]`）。

同时在 `agent-status-tab-aggregate.test.ts` 现有 fake store 上补一条断言：
聚合 atom 依赖 `agentStatusStoreBumpAtom`（bump 一次后 entries 能反映新增的 peek 结果）。

### 已排除的替代方案

- **轮询/定时器刷新**：prd 明确禁止（与 stale 的 minute tick 不同，这是订阅缺口，不需要数据）。
- **把 peek 改成 acquire**：会让聚合 atom 变成订阅所有 block 的强持有者，
  破坏「acquire 才是强信号入口」的分层设计，且 `getWorkspaceBlockIdsAtom` 已负责 acquire。
- **在 useAcquireWorkspaceBlockStatuses 里手动 bump**：只覆盖 workspace 路径，
  TermViewModel / useInlineTabAgentStatus 的 acquire 同样可能后到，store 内 bump 才是完备口径。

## 执行清单

- [ ] 0. 前置：`git status` 干净；从 `tmp/diag-entries-timing.test.ts` 复制诊断用例到
      `frontend/app/agent-status/agent-status-tab-aggregate-late-acquire.test.ts`（tmp/ 下 `@/` alias 不生效，必须放模块目录），
      跑一次确认红灯并登记 g2 红证（本会话 2026-12-10 已实测：1 failed）。
- [ ] 1. `agent-status-store.ts`：新增 `agentStatusStoreBumpAtom` + 两处 bump；导出供聚合订阅。
- [ ] 2. `agent-status-tab-aggregate.ts`：dots / entries 两个派生 atom 各加 `get(agentStatusStoreBumpAtom)`。
- [ ] 3. 跑 `npx vitest run frontend/app/agent-status/ --pool=threads` 全绿。
- [ ] 4. `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] 5. 文档回写：`docs/project/tab-agent-status-modes.md` 行为契约补一行「后 acquire 的 block 由 storeBump 唤醒」。
- [ ] 6. loop 流程：`queue run --id N-1210-tab-agent-entries-subscribe-gap --dry-run` 准入 → prove → commit。
      真机 G7 留实机复核（本机性能限制不起 Electron 实例，沿 12-09 惯例）。

## 回滚

单 commit revert 即可；bump atom 删除后行为退回当前缺员实现，无持久化状态。

## 红证原文（2026-12-10 实测，vitest 3.2.4）

```
FAIL  tmp/diag-entries-timing.test.ts > tab entries atom timing gap > picks up a block acquired AFTER the first derive
AssertionError: expected [] to deeply equal [ 'a', 'b' ]
- Expected
+ Received
- [
-   "a",
-   "b",
- ]
+ []
Test Files  1 failed (1)
     Tests  1 failed (1)
```
