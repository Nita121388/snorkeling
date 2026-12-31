# property-list.dom.test.tsx 跨年时间炸弹：title 断言硬编码 toContain("2026")，2027-01-01 跨年后全量 vitest 红 1 例（expected Jan 1, 2027 03:21 to contain 2026）——改年份动态断言

## Goal

测试 179-184 行：const now = Date.now()（模块收集期）→ updatedAt = now - 3min → expect(title).toContain("2026")。跨年（本地 2027-01-01 03:28）后 updatedAt 落在 2027，断言必红（全量 497 文件唯一红）。修法：断言改为含 String(new Date(now - 3*60_000).getFullYear())（动态年份，跨年不炸），语义不变：title 含绝对年份。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
