# Overview Tab 分组契约（tab-first）

> 来源：2026-11-22 `11-22-overview-tab-grouping`（loop `F-1122-overview-tab-grouping`）。
> 代码：`frontend/app/session-overview/overview-tab-groups.ts`（纯函数）、
> `session-overview.tsx`（`useOverviewBlocks` / `TabGroupSection`）、`store/wos.ts`（`primeWaveObjects`）。

## 1. Scope / Trigger

Overview 列表视图的 Tab 分组渲染。任何「为什么这个 Tab 不显示 / 为什么组没了」的问题都先查这条契约。

## 2. 组必须常驻（不是"能显示"而是"不许消失"）

组从 `workspace.tabids` 生成，**删除组的权力只有一条**：`showCollectedTabs === false` 时删除
`collected` 组（2026-12-05 F-1205 起取代旧 `hideUnopenedTabs 删 unopened` 的删组权力）。

| 历史缺陷（都被这条杀掉） | 机制 |
|---|---|
| 空组被 `blocks.length > 0` 过滤 | 只有 Overview 块的 Tab 自我消失 |
| 块未加载 → 组为空 → 被删 | 首帧 190 次串行 `GetObject`，无骨架 |
| `agentsOnly` 先过滤行再删空组 | 无 agent 的 Tab 整组消失 |

## 3. 五状态判定顺序（不可调换）

```text
tab 未解析        → loading（骨架；对所有过滤器免疫）
可展示块数 == 0   → empty（含"只有 Overview 块"的 Tab；对所有过滤器免疫）
bar 口径判定隐藏  → collected（收进「更多」；showCollectedTabs=false 时删组）
未打开(且非当前)  → unopened（灰行；默认折叠；= 未读点豁免后仍可见的那批）
其余              → live
```

- `blockCount` 统计 `tab.blockids` 去掉 Overview 块本身。
- 当前 Tab 即使本次启动未激活过，也**不算** `unopened`。
- **`collected` 的判定必须复用 `tab-more-model.ts` 的 `isTabHiddenFromBar`**（激活 > 未读点 >
  手动收起 > 本次未打开，四信号合成），Overview 侧**不许写第二份判定**——两套口径分叉就是
  「Tab 栏上没了、Overview 还在」撕裂的根因（F-1205 修复前实测）。`buildTabGroups` 入参收
  `barContext: TabMoreVisibilityContext` + `showCollectedTabs`，不再单独收 openedThisLaunch/activeTabId。
- 过滤规则在 `buildTabGroups` 内：`showCollectedTabs` 删/放 `collected`；`agentsOnly` **只过滤组内行**。
- 折叠默认：`empty` / `unopened` / `collected` 默认折叠，`live` 默认展开；翻转相对"生效值"。

## 4. 折叠态：翻转相对"生效值"，不是相对显式记忆

```ts
// 对：显式记忆 ?? 默认值 才是当前生效值
const cur = collapsed[tabId] ?? (status === "empty" || status === "unopened");
setCollapsed({ ...collapsed, [tabId]: !cur });
```

写成 `if (collapsed[tabId]) delete ... else collapsed[tabId] = true` 会让默认折叠组**永远翻不开**
（点一次写 true＝还是折叠，点两次删回 undefined＝默认折叠，toggle 成死按钮）。
2026-11-22 真机抓过：`empty-tab-group-shows-no-blocks` FAIL，`aria-expanded` 两次点击都 false。

## 5. 取数：批量 prime，别逐块拉

- `WOS.primeWaveObjects(orefs)`：一次 `ObjectService.GetObjects`，400/批，已解析跳过（幂等），
  null 跳过，写缓存走 `updateWaveObject` 的 version guard（不回退新版本）。
- Overview 两阶段 prime：先 tab orefs，再这些 tab 的 block orefs。
- 真机数字（8 Tab）：`GetObjects` 2 次、`GetObject` 单件 23 次（旧路径 ~190 次）；
  首屏组头数 == tabids 数（0ms 实测，阈值 1.2s）。
- `useOverviewBlocks` 的输出 shape 不得变（board/timeline 同源消费）。

## 6. 验证钩子

组头带 `data-overview-tab-group` / `data-overview-tab-status`，汇总行带 `data-overview-tab-summary`。
`scripts/verify/overview-ux` 用它们数「组头数 == tabids 数」「切换过滤器后组数不变」。

## 7. 不要动

- 不要为了"没结果"去删组——画占位（`noBlocks`）。
- 不要给骨架行加出现动画（会和虚拟行稳定性冲突）。
- 不要改 `workspace.tabids` 数据层。

## 8. 卡片展开 composer（11-22-overview-card-send）

- **RPC 超时必须放大**：`waitreply` 走 `cardSendRpcTimeoutMs()`（`min(320000, waitms+20s)`），
  沿用 `agent-roundtrip-contract.md` §3——8s 默认会把 60s 等待窗口假杀成 E_TIMEOUT。
- **映射顺序固定**（`overview-card-send.ts outcomeFromSend`）：抛错→failed（取 `E_` 码）→
  replied → warnings 含 reply-timeout/reply-rpc-deadline→timeout（**不是失败**）→
  submitconfirmed→submitted → 其余 unconfirmed。
- `waitReply=true` 时**绝不带 `async`**（服务端 E_USAGE）；文本走 `text64`。
- 失败原地 `⚠ <code> [重试]`；`E_AGENT_NOT_READY` 额外给「改为不等待」；超时给「继续等」
  （`SessionWaitCommand until idle`，**不重发消息**——重发会重复投递）。
- **热区纪律**：行内既有热区（跳转/备注/关闭/`[↪]`）必须 `stopPropagation`；
  展开只在行主体空白区生效。展开互斥（面板级 `expandedBlockId`）。

## 9. Overview 新建 Tab（11-22-overview-new-tab）

- `WorkspaceService.CreateTab(workspaceId, name, activateTab=false)` 返回 tabId——
  **不要**先 `getApi().createTab()` 再查 id。
- 建 agent 块照 `overview-add-agent-modal.tsx` 范式（`CreateBlockInTab(…, false, false)`），
  别造第二份。
- 弹窗壳用全仓唯一 `<Modal>`（`modals/modal.tsx`）；「从模板」是占位，
  `planNewTab` 层直接拒绝（`template-unsupported`），不靠按钮 disabled 兜底。
- 验证台已知竞态：profile 列表来自异步 `FindCommand`，agent radio 挂载初期短暂 disabled——
  台子必须等 radio 可用再点，不能当产品 bug 报。

## 10. 看板卡动作（11-23-board-card-actions）

- 能力判定是纯函数 `boardCardCapabilities`（`overview-board-card-actions.ts`）：
  非 agent → 双 false；agent 但 `sessionId === ""` → 双 false；
  agent + sessionId → `canRestore` 恒 true（恢复=建新块，不依赖旧块），
  `canSend` 额外要求 `blockId !== ""`（发送必须有 PTY 目标）。
- 「恢复」= `AgentResumeCommand({identifier: sessionId, tab: card.tabId, nofocus:true, wait:true})`
  —— 恢复到**卡片所在 Tab 的新块**，不是替换旧卡（旧卡仍在，属预期）。
- 「发消息」= `CardSendPanel variant="popover"`（FloatingPortal + `placement:"bottom-end"`，
  宽 320、`modal:false` 不抢焦点）；列表行同一个组件 `variant="inline"`。
  **逻辑不得复制**：请求/超时/映射全部来自 `overview-card-send.ts`。
- 两枚热区必须在 `.session-overview-board-card-actions` 容器内（已 stopPropagation），
  卡片主体点击仍是开详情。

## 11. 看板 Tab 列头右键 = Tab 栏同一份菜单（11-28-overview-board-tab-column-menu）

- 看板 `group="tab"` 的列头（`column.key = "tab:<tabId>"`）挂右键，**直接调真源**
  `buildTabContextMenu()`（`frontend/app/tab/tabcontextmenu.ts`），**不复制菜单项、不改真源逻辑**；
  status / provider / project / tags 等派生列不挂（列不是 Tab）。
- visibility 折算抽纯函数 `overview-board-tab-menu.ts: resolveBoardTabMenuVisibility()`，
  口径与 `vtabbar.tsx` 逐项一致：`active` / `hasUnreadDot`(getTabsWithUnreadDotsAtom) /
  `switchTargetTabId`(pickCollapseSwitchTarget，**只对激活 Tab 解析**) /
  `renameAvailable`（重命名 UI 只在 Tab 栏，已收进 ⋯ 的 Tab 无回调 → 置灰）。
- 关闭语义逐字复用 vtabbar：`confirmCurrentTabClose` → `confirmCloseTabIfHasContent` →
  `env.electron.closeTab(workspace.oid, tabId, false)`。
- **性能约束**：右键 handler 在事件里 `globalStore.get` 读快照，不在渲染期订阅 atom ——
  收起态/未读点变化不得触发整板重渲染（Wave 2-2 契约）。
- 收起后看板 Tab 列**不消失**（列 = 有卡的列）：`collapsedTabIds` 只影响 Tab 栏显示，
  不影响看板列集合。这不是 bug，是「同一意图、两个面各自渲染」的预期。
- 验证：`overview-board-tab-menu.test.ts`（口径单测）+ `overview-board-column-menu.dom.test.tsx`
  （接线 DOM）+ 真机台 `scripts/verify/overview-board/verify.mjs` 的
  `group-tab-column-context-menu-hook` 断言。

## 12. Overview 可见性对齐 Tab 栏「更多」（12-05-overview-tab-visibility）

- **单一真源**：Overview 判定"Tab 是否在 Tab 栏可见"复用 `isTabHiddenFromBar`；`session-overview.tsx`
  组装 `tabBarContext`（activeTabId / openedThisLaunch / unreadTabIds / collapsedTabIds）传入
  `buildTabGroups`。订阅只限 `collapsedTabIdsAtom` + `getTabsWithUnreadDotsAtom(tabIds)`（tabIdsKey
  稳定依赖，避免每次渲染新派生 atom）；未读点数据靠 Tab 栏常驻的 `useAcquireWorkspaceBlockStatuses`
  acquire，Overview 不重复 acquire（零额外 RPC）。
- **默认隐藏 + 开关放出**：`showCollectedTabsAtom`（localStorage key
  `snorkeling:session-overview:show-collected-tabs`，默认 false）= 右上角「已收纳 Tab」按钮；
  旧 `hideUnopenedTabsAtom` / key `hide-unopened-tabs` / `panel.openedTabs` 文案全部退役，**旧 key 不迁移**（语义不同）。
- **board 同口径**：看板卡片源就是列表的 `displayedTabGroups`（五套分组 status/tab/provider/project/tags
  都从它派生），删组后看板同步消失；「列表看不见、看板还有」不许出现。看板 `group="tab"` 的列头
  语义不变（见 §11）：列 = 有卡的列。
- **新建 Tab 立即可见（12-06-f-1205-newtab-visible）**：Overview「＋ 新建 Tab」走
  `CreateTab(..., activateTab=false)`（不抢焦点），但**建成功后必须调 `markTabOpenedThisLaunch(tabId)`**——
  否则 `isTabHiddenFromBar` 判成 collected，Tab 栏进「更多」、Overview 默认不展示，用户以为没建成。
  落点固定用 `overview-new-tab.ts: createTabAndMarkOpened(createTab, markOpened)`（纯函数，单测锁
  「建完必标记 / 抛错不标记 / 空 id 不标记」），不要在调用点手写两行。手动「收起到更多」不受影响：
  `isTabHiddenFromBar` 里收起优先级高于「本次未打开」。
- **验证台陷阱（overview-ux）**：台自建 Tab 全部 `activateTab=false` → 在新语义下全部是
  `collected`（默认不展示）→ 台子必须**先点开 👁（fa-eye）再数组头**，否则「组头数 == tabids 数」
  永远不成立；断言 4 改为「👁 关只删 collected（empty 免疫）、开回恢复基线」。
  真机 G7 判据：收 Tab 进「更多」→ Overview 组消失；开开关 → 组回来（灰化 + 「已收进更多」徽章 +
  默认折叠）；有未读点的已收纳 Tab 两边都强制露出。
