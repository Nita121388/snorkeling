# AiSessionsViewModel/AgentViewModel 的 promoteNewSession 重试定时器与 detail 续拉链不受 dispose 约束——块关闭后 8s 内仍对已销毁 VM 发 Summary/Detail/DetailDelta RPC 并写 atoms（term/vdom dispose 闸门同型，scan-dispose 候选 2+3 合并，把握 75%/70%）

## Goal

竞态：新 chat 绑定后 service.Summary 因后端未 flush/连接抖动 reject → promoteNewSession 排入退避 setTimeout（500ms→8s × 5 次）→ 此期间关闭块 → dispose 执行但不清该定时器、无 disposed 闸门 → 重试回调在已销毁 VM 上再发 Summary RPC，成功分支还级联 loadDetail/loadSessions；失败分支续排。loadDetailDelta 的 setTimeout(0) 自续链同型。agent.tsx 连 dispose() 都没有（block.tsx:1519/1580 的 viewModel?.dispose?.() 对它是 no-op）。修法：两类各加 disposed 标志 + dispose() 置 true 并 clearTimeout 重试句柄 + promoteNewSession/loadDetailDelta 入口闸门。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
