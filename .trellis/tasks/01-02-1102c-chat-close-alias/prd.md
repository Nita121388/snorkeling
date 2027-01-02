# chat Manager.Close 不清 aliases（sweepOnce 有而 Close 遗漏）：stale alias 存活致下一个新会话被重定向到旧 real key——follow/Get 附到错误新会话且 PromoteSession 无法自愈——scout B2（75%）

## Goal

chat Manager.Close 不清 aliases（sweepOnce 有而 Close 遗漏）：stale alias 存活致下一个新会话被重定向到旧 real key——follow/Get 附到错误新会话且 PromoteSession 无法自愈——scout B2（75%）

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
