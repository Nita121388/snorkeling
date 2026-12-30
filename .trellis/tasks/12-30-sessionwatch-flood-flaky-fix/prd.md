# TestFloodCoalescesWithoutDrops 负载敏感 flaky 收口：push 的 runtime.Gosched 换成等队列腾位（watch 队列 cap 100，worker 未被调度时 280 次推送溢出丢 12 事件）

## Goal

测试的 push 用 runtime.Gosched 让 worker 排水——重载机器上 Gosched 不保证 worker 被调度，队列（WatchQueueCap=100）被 280 次推送塞满，enqueue 溢出丢最旧同会话事件（dropped=12）。产品行为（有界队列+gap 合成）是设计背压，不动；只修测试：push 后等 watch 队列深度回落到 cap-10 以下再继续（fake-clock debounce 窗口语义不受真实时间影响）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
