# aisessions 测试默认路径隔离：TestMain 重定向 WAVETERM_AI_SESSIONS_* + 诱饵 home 契约

## Goal

pkg/aisessions 与 pkg/service/aisessionsservice 无 TestMain，annotation audit 链与 newLocalManager 打开开发机真实 3.7GB 库；两包 TestMain 统一重定向至进程级临时目录，子进程诱饵 home 契约锁零触碰

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
