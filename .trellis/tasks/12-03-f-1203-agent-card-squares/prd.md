> **Confirmed: 2026-12-03 @nita**

# agent Block 悬浮卡显示会话方块条（复用 SessionMessageSquares + 停留门限，零额外请求）

> Loop 包：`F-1203-agent-card-squares`（feature / P1）。G1 签字对象 = 本文件「做什么 / 不做什么 / 验收判据」三段。

## Goal

把 Overview 列表行/看板卡/整卡弹窗已有的会话方块条接到 agent Block 悬浮卡（AgentHoverCard），复用同一组件与同一会话缓存管线，并加停留门限保证 hover 风暴不产生 RPC。

**硬约束（nita 原话）：功能上一定注意不要影响性能。**

## 背景

会话方块条（`SessionMessageSquares`，一个方块 = 会话里一条消息，点开看那条消息）目前覆盖三个表面：Overview 列表行、看板卡、整卡弹窗（AgentCardModal）。nita 拍板：把它接到第 4 个表面 —— agent Block 悬浮卡（AgentHoverCard，GUI header hover 与 TUI SessionRail 共用）。

## 做什么（Requirements）

1. **渲染**：AgentHoverCard 在 note 区之前渲染方块条（与看板卡信息层级一致：身份 → 最近动作 → 备注）。
   - 复用 `SessionMessageSquares` 组件本体，`surface` 新增 `"hover"` 值，并给方块加 `data-hover-message-square` 真机探针锚点（沿用 board 的先例）。
   - hover 卡上限 **8 条 + `+n`**（看板是 10；hover 卡 340px 宽定位是「瞥一眼」）。`buildRecentMessageSquares` 的 `limit` 参数已支持。
2. **数据**：把 AgentCardModal 里的私有 hook `useSessionRecentMessages` 抽到共享模块（session-overview 目录），悬浮卡与整卡弹窗共用同一管线：同步缓存初值（`getCachedSessionDetail`）→ 停留门限通过后才 `loadCachedSessionDetail`（tail:100，TTL + single-flight，全仓唯一缓存）。
3. **性能护栏（本包核心，逐条可判）**：
   - **停留门限**：卡开 < **250ms** 不发任何请求（快速划过零 RPC）；到点才拉。卸载时取消 pending setState。
   - **缓存优先**：缓存命中（TTL 内）同步渲染，0 请求。
   - **零 CSS 增量**：不改任何 `.scss`。方块样式类（`.session-overview-message-square` 等）已在渲染器主 CSS 里（index-*.css 实测含 4 处），AgentHoverCard 需要时直接 import `session-overview.scss`（Vite 去重，构建产物零增量）。**若实现中发现必须改 scss → 停手，本包升级 redesign 回炉 G3/G4，不许静默写**。
   - **不引入新依赖、不新建 store、不加轮询、不加 watcher**：数据只从既有 detail 缓存读。
4. **点击语义**：点方块 = 开那条消息的详情弹窗（`AISessionMessageDetailModal`）。在悬浮卡场景必须先 dismiss 悬浮卡（claim 单例）再 push modal；未绑定会话的方块不渲染。TUI SessionRail 场景同语义。

## 不做什么（非目标）

- **不把 SessionMetrics 塞进悬浮卡**（消息数/时长/费用留给整卡弹窗）。
- **不动既有三个表面的方块实现**（列表行 / 看板卡 / 整卡弹窗的行为与视觉零变化；`agentcardmodal` 只做 hook 抽出搬迁，不改渲染结构）。
- **不改后端**（不加 RPC、不改 aisessions 服务）。
- **不碰 `agent-status` / note / tags 的任何现有行为**。
- **不做悬浮卡内的方塊加载失败提示**：拉取失败保持空态不渲染该段（悬浮卡是瞬态表面，红色错误行只会闪烁干扰）。

## 验收判据

- [ ] `npx vitest run frontend/app/view/term/agent-hover-card-squares.dom.test.tsx && echo HOVER_SQUARES_OK` → `HOVER_SQUARES_OK`
      覆盖断言：①缓存命中 → 同步出方块且 Detail RPC = 0；②无 sessionId → 整段不渲染；③卡开 <250ms 卸载 → Detail RPC = 0；④到点触发 → 恰好 1 次 Detail；⑤方块点击 → 悬浮卡被 dismiss 且 push 消息详情 modal。
- [ ] `npx vitest run frontend/app/session-overview/ frontend/app/modals/agentcardmodal.dom.test.tsx && echo SQUARES_REGRESSION_OK` → `SQUARES_REGRESSION_OK`（既有三表面零回归）
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线 62`
- [ ] 真机（G7 前置证据）：新验证台 `scripts/verify/agent-card-squares/`——隔离实例 hover agent 块 header 20 次（其中缓存内会话 ≥10 次）：方块渲染正确、缓存内会话 Detail RPC = 0（日志计数）、无 React 报错；结论入 `docs/project/verify-ledger.md`。

## 技术注记（实现参考，非 G1 冻结内容）

- 悬浮卡是 `React.memo` 组件，detail 异步到达会触发一次重渲染——hook 内部消化状态，不向卡外泄漏。
- `loadCachedSessionDetail` 自带 DetailTtlMs + single-flight + 队列；停留门限之外不需要再包一层。
- blockframe-header 的卡在 `onPointerEnter` 即开（无 dwell），所以门限必须做在 AgentHoverCard 自己挂载之后（250ms timer），不能指望宿主。
- 参考实现：`agentcardmodal.tsx` 的 `useSessionRecentMessages`（搬迁而非重写）。
