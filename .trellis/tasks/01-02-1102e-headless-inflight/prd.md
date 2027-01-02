# scheduler inFlight 守卫只护 send 模式——headless/block 同任务并发 run 无守卫重叠 spawn agent 子进程（interval<run 时长）；守卫上提 RunTaskWithTrigger 全模式（F6 最小切片，计时器漂移语义留拍板）——scout F6（72%）

## Goal

scheduler inFlight 守卫只护 send 模式——headless/block 同任务并发 run 无守卫重叠 spawn agent 子进程（interval<run 时长）；守卫上提 RunTaskWithTrigger 全模式（F6 最小切片，计时器漂移语义留拍板）——scout F6（72%）

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
