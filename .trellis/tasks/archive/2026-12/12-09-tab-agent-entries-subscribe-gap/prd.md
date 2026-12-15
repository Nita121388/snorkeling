# Tab 头像/状态轨缺员：聚合 atom 只 peek 不订阅，后 acquire 的 Agent 永远不唤醒

## Goal

Tab 栏的 Agent 头像栈（B）、状态轨（C）、`+N` 计数（G）会随机漏掉部分 Agent，漏谁取决于 agent 创建时机与 Tab 激活时机。本包修复这条订阅缺口，让「先派生、后 acquire」的 block 也能稳定出现在 Tab 状态编码里。

## 用户症状

- 同一 Tab 里有多个 Agent 时，头像/轨段**有的显示有的不显示**，数量与实际 Agent 数不符（对应 loop 包来源：nita 2026-12-10）。
- 切一次 Tab 或等其它 Agent 状态变化后，缺失的有时会「自己补上」——典型的订阅唤醒缺口，不是数据丢失。

## 根因（已实测复现）

`frontend/app/agent-status/agent-status-tab-aggregate.ts` 的两个聚合 atom（`getTabAgentStatusEntriesAtom` / `getTabAgentStatusDotsAtom`）在派生时对每个 blockId 调 `AgentStatusStore.peekPresentedStatusAtom()`——只**偷看**已 acquire 的 entry，不创建订阅。新建 Agent 的时序：

1. block 加入 `tab.blockids` → 聚合 atom 立即派生一次；此时 `useAcquireWorkspaceBlockStatuses` 的 effect（acquire）**还没跑**，peek 返回 null → 该 agent 被跳过，且**没有建立对它 status atom 的依赖**。
2. effect 随后 acquire → store 创建 entry 并发起 `GetAgentStatus`；RPC / `agentstatus` 事件把状态写进 store 自己的 jotai atom。
3. 聚合 atom 对这个 atom 没有依赖 → **永不重派生** → 该 agent 在 Tab 栏长期缺失。
4. 只有巧合（切 Tab 引发的 block/tab atom 更新、别的 Agent 状态变化、done/stale 存在时的分钟 tick、ack 写入）才触发重派生把它捞回来——因此表现为「看时序、看运气」。

红证：`tmp/diag-entries-timing.test.ts`（2026-12-10 实测 vitest 1 failed：`expected [] to deeply equal [ 'a', 'b' ]`——先派生 → 后 acquire → 两个 block 的 status 事件都到达，entries atom 一次都没重派生）。

## Requirements

- 在 block 于聚合 atom 首次派生**之后**才被 acquire 的场景下，该 block 的 Agent 状态必须在首个状态到达后出现在：
  - `getTabAgentStatusEntriesAtom`（B/C/G 展示源：头像栈、状态轨、`+N` 计数）
  - `getTabAgentStatusDotsAtom`（旧未阅圆点 / `getTabsWithUnreadDotsAtom` 强制可见）
- 非激活 Tab、从未切到的 inline 子 block 同样适用（走 `useAcquireWorkspaceBlockStatuses` 的 acquire 路径）。
- 不新增 RPC、不改变 `AgentStatusStore.acquire/release` 引用计数语义、不改变 ack / read 判定语义。
- 修复必须是「唤醒重派生」而不是「轮询」：不允许引入定时器刷新。

## Acceptance Criteria

- [ ] `npx vitest run frontend/app/agent-status/agent-status-tab-aggregate-late-acquire.test.ts --pool=threads && echo LATEACQ_OK` → `LATEACQ_OK`（新增回归：先派生、后 acquire、再上报，必须出现）
- [ ] `npx vitest run frontend/app/agent-status/agent-status-tab-aggregate.test.ts --pool=threads && echo AGG_OK` → `AGG_OK`
- [ ] `npx vitest run frontend/app/agent-status/ --pool=threads && echo AGENTSTATUS_OK` → `AGENTSTATUS_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`
- [ ] 真机（G7，留实机复核）：非激活 Tab 里新建 agent → 不切过去，头像/轨段在首个状态到达后 5s 内出现；Tab 内多 agent 计数与实际一致

## Notes

- 技术方案与执行清单见 `implement.md`。
- 同一缺口理论上也影响 `getTabsWithUnreadDotsAtom`（内层读 dots atom）——修 dots atom 即一并覆盖。
