# sessionwatch sweeper goroutine 每轮 select 重读 stopSweeperCh 字段：无锁读 data race + Shutdown 置 nil 后分支永不就绪致永久泄漏（生产 ctx=Background），再启动出双 sweeper——scout sessionwatch B3（80%）

## Goal

sessionwatch sweeper goroutine 每轮 select 重读 stopSweeperCh 字段：无锁读 data race + Shutdown 置 nil 后分支永不就绪致永久泄漏（生产 ctx=Background），再启动出双 sweeper——scout sessionwatch B3（80%）

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
