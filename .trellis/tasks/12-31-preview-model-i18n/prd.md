# preview-model.tsx 工具栏/菜单 ~30 串硬编码英文（iconbutton title：Preview Options/Refresh/Table of Contents/Edit/Show-Hide Hidden Files/Scroll Sync ternary 等 + 路径面板与文件菜单）——与 3714 完全同型的 ternary-in-object（857 行），i18n 盲区候选 3（量最大）

## Goal

preview-model.tsx 的 endIconButtons/startIconButtons/菜单构建对象字面量里 ~30 串硬编码英文（iconbutton title 渲染为 tooltip、menu label 渲染为菜单文本）。scout 标注 857 行 title: syncEnabled ? A : B 与已修 3714 完全同型。修法：preview:toolbar.* / preview:menu.* 键组（en 逐字、zh 自然中文含插值）+ i18n.t（既有 import）+ 契约测试 2 用例。若既有 preview-model 测试断言英文需钉 initI18n(en) 基线（同 105/106 先例）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
