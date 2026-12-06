# Overview 新建 Tab 立即标记「本次已打开」：不激活也在 Tab 栏与 Overview 可见

## Goal

submitNewTab 走 WorkspaceService.CreateTab(..., activateTab=false)，activateTab=false 不会触发 markTabOpenedThisLaunch，于是 isTabHiddenFromBar 判定为 collected → Tab 栏进「更多」、Overview 默认不展示。修法：建完（且只有建成功时）调 markTabOpenedThisLaunch(tabId)。落点收进纯函数 createTabAndMarkOpened(createTab, markOpened) 以便单测锁「建完必标记 / 建失败不标记」。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
