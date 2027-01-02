# wstore WithTx/WithTxRtn panic 时误 Commit ctx 更新帧：txwrap 已 Rollback DB 但外层 defer 只看命名返回值（panic 时恒 nil）——幽灵 update/delete 事件广播给前端——scout wstore 候选3（70%）

## Goal

wstore WithTx/WithTxRtn panic 时误 Commit ctx 更新帧：txwrap 已 Rollback DB 但外层 defer 只看命名返回值（panic 时恒 nil）——幽灵 update/delete 事件广播给前端——scout wstore 候选3（70%）

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
