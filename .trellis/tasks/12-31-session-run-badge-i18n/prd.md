# session-run-badge / session-run-badge-view 两文件 0 处 i18n：运行徽章 label（Chat/Running/Thinking/Replying/Tool/Background/Error）与 title tooltip ~12 串硬编码英文（zh UI 会话列表徽章/悬停全英文，i18n 盲区候选 6）

## Goal

两文件 0 处 i18n。硬编码串：view 的 Chat / GUI chat is running in this session / Running / This session has a live block in the app — click to jump to block / `${presentation.title} — click to jump to block`；badge.tsx 的 Running/Thinking/Replying/Tool: {{name}}/Tool / Headless run in progress — …; closing this view does not interrupt it / Background / Headless run finished its turn — the agent stays warm in the background / Error / Headless run failed。修法：aisessions:runBadge.* 键组（en 逐字、zh 自然中文含插值）+ i18n.t 调用期求值（纯 .ts/.tsx 工厂）+ 契约测试 2 用例。presentation.label/title 来自共享呈现层不在本轮范围。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
