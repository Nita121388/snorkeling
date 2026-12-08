# pi 运行期报错精准识别 + 持久 hook 槽 error（防洗白）+ waitForReply 终态早返回

## Goal

Pack A：pi 扩展抓 turn_end/agent_before_settle 终态 outcome；error 走持久 hook 槽（无 TTL）；每次 report 带单调 --seq；provider 槽保持 60s 短 TTL 只做瞬时提示；agentstatus.sanitizeReport 脱敏 + 200 rune 截断；waitForReply 只对 hook 槽终态 error 早返回。不做进程崩溃逻辑 / 不自动续发 / 不动前端。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
