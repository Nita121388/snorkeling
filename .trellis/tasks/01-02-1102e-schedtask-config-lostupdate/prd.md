# scheduledtask 设置读改写丢更新：5 个变更点 load→改→SetBaseConfigValue 无锁覆盖写入（红证 8 并发只存 1/8）——创建成功重启消失/删除复活/run meta 丢失；SetBaseConfigValue 错误被吞——scout F1（85%）

## Goal

scheduledtask 设置读改写丢更新：5 个变更点 load→改→SetBaseConfigValue 无锁覆盖写入（红证 8 并发只存 1/8）——创建成功重启消失/删除复活/run meta 丢失；SetBaseConfigValue 错误被吞——scout F1（85%）

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
