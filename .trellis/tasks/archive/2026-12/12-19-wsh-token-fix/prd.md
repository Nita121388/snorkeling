> **Confirmed: 2026-12-19 @nita**

# wsh token 严格度修复（socket 解绑 + TTL 放长）

## Goal

②agent-rpc-sock 发现文件（0600 原子写，wsh 先读后回落）+ claims 解绑 socket；①默认 30m→7d 上限 24h→30d 面板补 7d/30d 档

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
