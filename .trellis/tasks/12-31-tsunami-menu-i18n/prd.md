# tsunami 右键菜单 4 项硬编码英文（Stop WaveApp / Restart WaveApp / Restart WaveApp and Force Rebuild / Remix WaveApp in Builder）——对象字面量 ContextMenuItem label 逃过闸门，同文件其余文案已迁 i18n（i18n 盲区候选 2）

## Goal

tsunami 右键菜单 4 项 label 硬编码英文（品牌名 WaveApp 可保留，动词短语应 i18n：停止/重启/强制重建并重启/在构建器中 Remix）。同文件其余文案已用 i18n.t（tsunami:title/start/error.*）。修法：tsunami json 加 menu.stop/menu.restart/menu.restartRebuild/menu.remix 4 键（en 逐字一致、zh 自然中文）+ label 改 i18n.t + 契约测试 2 用例。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
