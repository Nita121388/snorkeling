# service 包 provider 根 HOME 级隔离：套件 82.5s→14.8s 且不再扫真实 agent 数据

## Goal

TestMain 重定向 HOME/USERPROFILE（无条件，supervisor 裁决 N51）+ 五 provider env（if-unset）到进程级隔离目录；诱饵契约+突变红契约

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
