# refresh-status-icon 整模块无 i18n：aisessions 头部刷新状态图标 tooltip/ariaLabel/相对时间全英文（Up to date/Syncing sessions…/just now/…s ago 等 ~20 处，STATUS_CONFIG 常量表+局部变量赋值逃过闸门）——i18n 盲区扫描候选 1

## Goal

i18n 系统性盲区首个自包含修复：refresh-status-icon.tsx 整文件 0 处 i18n（STATUS_CONFIG 5 个 ariaLabel + tooltip 5 分支 + formatElapsed/formatCountdown 相对时间 8 串，全部英文）。zh UI 下 aisessions 面板出现英文 tooltip（Up to date/Syncing sessions…）。修法：element 命名空间新增 refreshStatus.* 键（en 逐字一致、zh 自然中文含 {{n}} 插值）+ 组件走 i18n.t（注意 render 期求值不冻结 locale，STATUS_CONFIG 若为模块常量需改为函数或在 render 期取文案）+ 契约测试 2 用例。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
