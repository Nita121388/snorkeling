# wcore QueueLayoutAction 读改写跨两事务非原子：RPC 并发丢 action（红证 8 writer×4 丢 24/32）——块已建但 layout 永无 insert（幽灵块/block open --wait 永等 layout-not-applied）——scout wcore 候选2（75%）

## Goal

wcore QueueLayoutAction 读改写跨两事务非原子：RPC 并发丢 action（红证 8 writer×4 丢 24/32）——块已建但 layout 永无 insert（幽灵块/block open --wait 永等 layout-not-applied）——scout wcore 候选2（75%）

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
