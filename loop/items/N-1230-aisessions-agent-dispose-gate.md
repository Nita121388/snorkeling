---
id: N-1230-aisessions-agent-dispose-gate
title: "AiSessionsViewModel/AgentViewModel 的 promoteNewSession 重试定时器与 detail 续拉链不受 dispose 约束——块关闭后 8s 内仍对已销毁 VM 发 Summary/Detail/DetailDelta RPC 并写 atoms（term/vdom dispose 闸门同型，scan-dispose 候选 2+3 合并，把握 75%/70%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-30 第 89 轮 relay：scout scan-dispose 并行侦察候选 2（aisessions.tsx:1028-1037 dispose 只清 filter 定时器；promoteNewSession 退避重试 514-518 最长 8s；loadDetailDelta 底部续拉链 1352-1355）+ 候选 3（agent.tsx:35 实现 ViewModel 接口但全文无 dispose，promoteNewSession 逐字同款 196-219）"
task: 12-31-aisessions-agent-dispose-gate
order: 100
touch: [frontend/app/view/aisessions/aisessions.tsx, frontend/app/view/aisessions/agent.tsx, frontend/app/view/aisessions/aisessions-agent-dispose.test.tsx]
rollback: "还原两文件的 disposed 字段/闸门/定时器清理与新增 dispose()、删测试文件，零持久化状态"
budget: {minutes: 50, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T20:56:24Z"
---

# AiSessionsViewModel/AgentViewModel 的 promoteNewSession 重试定时器与 detail 续拉链不受 dispose 约束——块关闭后 8s 内仍对已销毁 VM 发 Summary/Detail/DetailDelta RPC 并写 atoms（term/vdom dispose 闸门同型，scan-dispose 候选 2+3 合并，把握 75%/70%）

## 背景

竞态：新 chat 绑定后 service.Summary 因后端未 flush/连接抖动 reject → promoteNewSession 排入退避 setTimeout（500ms→8s × 5 次）→ 此期间关闭块 → dispose 执行但不清该定时器、无 disposed 闸门 → 重试回调在已销毁 VM 上再发 Summary RPC，成功分支还级联 loadDetail/loadSessions；失败分支续排。loadDetailDelta 的 setTimeout(0) 自续链同型。agent.tsx 连 dispose() 都没有（block.tsx:1519/1580 的 viewModel?.dispose?.() 对它是 no-op）。修法：两类各加 disposed 标志 + dispose() 置 true 并 clearTimeout 重试句柄 + promoteNewSession/loadDetailDelta 入口闸门。

## 来源

- self：2026-12-30 第 89 轮 relay：scout scan-dispose 并行侦察候选 2（aisessions.tsx:1028-1037 dispose 只清 filter 定时器；promoteNewSession 退避重试 514-518 最长 8s；loadDetailDelta 底部续拉链 1352-1355）+ 候选 3（agent.tsx:35 实现 ViewModel 接口但全文无 dispose，promoteNewSession 逐字同款 196-219）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/aisessions/aisessions-agent-dispose.test.tsx 2>&1 | grep -c "4 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/aisessions/ 2>&1 | grep -c "1044 passed"` → `1`（判据修正：全绿时 vitest 不打印 "0 failed" 字样——L-0012 同型判据笔误，语义不变：基线 70 文件/1040 + 新文件 +4）
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx eslint frontend/app/view/aisessions/aisessions.tsx frontend/app/view/aisessions/agent.tsx frontend/app/view/aisessions/aisessions-agent-dispose.test.tsx && echo LINTOK` → `LINTOK`

## 记录

- 红证：`loop/red/N-1230-aisessions-agent-dispose-gate.txt`——新契约（4 用例）未修实现上确定性红：**3 failed | 1 passed**（① dispose 后 promoteNewSession 仍发 Summary 1 次 want 0；② dispose 后重试链 10s 内打满剩余 5 次 Summary（fixture 自检 callsAtDispose=1 后红在增长断言）；③ AgentViewModel dispose 为 undefined——全文无此方法；④ 正常路径防过度修复用例改前即绿）。
- 根因：AiSessionsViewModel.dispose() 只清 filter 定时器/退订/persistFilterState，promoteNewSession 退避重试 setTimeout（500ms→8s ×5）与 loadDetailDelta 自续链不受约束；AgentViewModel 实现 ViewModel 接口但无 dispose()（block.tsx 的 viewModel?.dispose?.() 对它是 no-op）。
- 修法：两类同型（term/vdom dispose 闸门同型）——`disposed` 标志 + dispose() 置 true 并清 promoteRetryTimer + promoteNewSession/loadDetailDelta 入口闸门；AgentViewModel 补全新增 dispose()。aisessions.tsx +16/-1、agent.tsx +23/-1。
- prove 4/4 绿：契约 4 passed / aisessions 面 71 文件 1044 passed（基线 70/1040+4）/ tsc 62=62 / eslint exit 0（agent.tsx:755 'loading' warning 经 stash 对拍确认既有）。
- 判据修正：判据 2 原 grep "0 failed"（全绿时 vitest 不打印该字样，永不命中）→ 改 grep "1044 passed"，L-0012 同型判据笔误、语义不变（第 77 轮 N44b 有先例）。
- impact：detect-changes 13 symbols **CRITICAL**（LoadDetailDelta→GetProcess/GetEnv/GetApi、ApplyFilterPreset 等流程）——改动本质为 dispose 后闸门行，**全量 vitest 490 文件 5200 passed 0 failed** 背书。
- 产出方式：scout 侦察（scan-dispose 候选 2+3 合并）→ worker 红证 → 主链路复核+gate/pick → worker 修复 → 主链路 prove+全量回归。
- 边界：G7 ⏭ skipped（内部防御性收口，无用户可见变化；最坏场景=关闭的块少发几次无效 RPC）。

