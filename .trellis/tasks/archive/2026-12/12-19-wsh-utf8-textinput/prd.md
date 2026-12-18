> **Confirmed: 2026-12-18 @nita**

# wsh 文本参数防 argv 乱码：八入口文件/stdin 传参

## Goal

MSYS/cmd 转码损坏 CJK argv（12-11 实锤）；agent launch/send/resume、run start/send、scheduledtask create/update、ai 八入口新增 -file flag（'-'=stdin），共享 resolveTextPayload helper

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
