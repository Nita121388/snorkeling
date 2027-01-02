# chat Manager.PromoteSession realKey 已占用时泄漏 loser 会话——不入 map 也不 Close：子进程+readLoop+stderr goroutine 进程级泄漏（sweeper 不可见），别名还指向 winner 而调用方持有 orphan——scout B3（75%）

## Goal

chat Manager.PromoteSession realKey 已占用时泄漏 loser 会话——不入 map 也不 Close：子进程+readLoop+stderr goroutine 进程级泄漏（sweeper 不可见），别名还指向 winner 而调用方持有 orphan——scout B3（75%）

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
