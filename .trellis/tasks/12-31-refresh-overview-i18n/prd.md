# UI 普查 ★项：Overview 头部刷新按钮 title 硬编码英文 "Refresh overview"/"Refreshing overview…"（session-overview.tsx:3714 对象字面量逃过 scan-hardcoded 闸门，与 12-17 conntypeahead 同型；zh UI 显示英文 tooltip）

## Goal

session-overview.tsx:3714 title: syncing ? "Refreshing overview…" : "Refresh overview"（iconbutton 对象字面量）。zh UI 下 tooltip 英文，且不在 scripts/i18n/allowlist.json（grep=0）。修法：i18n.t("session-overview:panel.refreshOverview") 等两键 en/zh 同步 + 契约测试（源码不含硬编码字面量 + 两 locale 键存在且 zh 为中文）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
