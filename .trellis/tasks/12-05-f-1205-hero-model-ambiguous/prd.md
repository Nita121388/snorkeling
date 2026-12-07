# Hero/定时任务的裸模型名在多 provider 认证下登场直接失败

## Goal

2026-12-05 侍从 Hero 登场报：Error: Model "deepseek-v4.1-flash" is ambiguous across providers (7 个已认证 provider)。hero.json 的 model 被原样拼进 pi --model，裸模型名不唯一即失败；app-installer 未设 model 故不报错。临时规避：清空 hero-forge/steward/a25c3feb 的 model。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
