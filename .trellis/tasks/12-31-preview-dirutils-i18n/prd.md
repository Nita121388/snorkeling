# preview-directory-utils.tsx 整文件 0 处 i18n：删除确认对话框（Are you sure…/Delete/Delete Recursively）+ 目录排序菜单 + VCS/文件操作菜单 ~30 串硬编码英文（zh UI 右键菜单/确认框全英文，i18n 盲区候选 5）

## Goal

preview-directory-utils.tsx 整文件无 i18n（0 处），用户可见串 ~30：data-confirm 删除对话框文案与按钮（含 {{path}}/{{fileName}}/{{count}} 插值与换行）、Failed to delete 报错、Directory Sort Order/Name/Last Modified/Show Hidden Files/On/Off、Version Control/Detecting/Open All Repos/View History/View Diff/Open VCS Block/New File/New Folder/Rename/Move to.../Move Here 提示/Set as Tab Default/Default Settings。消费方 preview-explorer/preview-directory/preview-model 直接渲染（ErrorMsg 横幅+右键菜单）。修法：preview 命名空间加 delete/dirMenu/fileMenu/vcsMenu 键组（en 逐字一致含标点换行、zh 自然中文含插值）+ i18n.t 调用期求值 + 契约测试 2 用例。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
