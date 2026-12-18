# TestLiveSessionStateCurrentModel 既有 flaky 收口：fixture 隔离默认 provider 根

## Goal

pi fixture 只隔离了 pi 目录与 index env，LiveSessionState 磁盘回退同步扫开发机真实 codex(152MB)/opencode(711MB)/claude 目录烧穿 8s 预算致 5/20 假红；fixture 补 HOME/USERPROFILE/CODEX_HOME/CLAUDE_CONFIG_DIR/OPENCODE_DB 隔离

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
