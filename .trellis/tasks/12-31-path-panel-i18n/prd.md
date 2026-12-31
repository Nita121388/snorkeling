# path-panel-model 纯函数工厂 7 串硬编码英文（分区标题 Search/Pinned/Frequent/Recent + 空态 No matching paths 等）——preview 新建文件面板在 zh UI 全英文，纯 .ts 零 i18n（i18n 盲区候选 4）

## Goal

buildPathPanelSections() 返回结构被 preview-new-files.tsx:202/207 直接渲染 {section.title}/{section.emptyHint}。纯 .ts 工厂 0 处 i18n。修法：preview:pathPanel.* 7 键（search/pinned/frequent/recent/emptySearch/emptyFrequent/emptyRecent；en 逐字一致、zh 自然中文），调用期求值（i18n.t 单例，Pattern F，不做模块顶层常量）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
