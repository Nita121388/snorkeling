# chat Session.Close 在 turn 进行中不发终态事件：handleProcessExit 对 StateClosed 早退——SSE handler 的 turnDone 永不关闭，ChatClose 关会话时 HTTP handler 永久阻塞前端 spinner——scout B8（70%）

## Goal

chat Session.Close 在 turn 进行中不发终态事件：handleProcessExit 对 StateClosed 早退——SSE handler 的 turnDone 永不关闭，ChatClose 关会话时 HTTP handler 永久阻塞前端 spinner——scout B8（70%）

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
