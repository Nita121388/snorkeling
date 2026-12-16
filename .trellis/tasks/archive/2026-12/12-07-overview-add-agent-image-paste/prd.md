# 修复：Overview「＋新建 Agent」编辑框不支持粘贴图片（漏接 11-24 R9 粘贴管线）

## Goal

修复：Overview「＋新建 Agent」编辑框不支持粘贴图片（漏接 11-24 R9 粘贴管线）

## Requirements

- Overview 看板「＋ 新建 Agent」弹窗的「发送内容」textarea 支持粘贴图片：剪贴板图片落盘 `overview-send-images` 后在光标处插入 markdown 引用，随首发消息一起发送（复用卡片发送框 N-1124 同源管线，不改后端）。
- 纯文本粘贴零接管；提交中不接受粘贴。
- 远端路径不落盘、不插入引用，只给内联提示（首发消息本就发不到远端）。
- 落盘失败不留半截引用，只给内联提示（4s 自动消失）。

## Acceptance Criteria

- [ ] `npx vitest run frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx` → passed
- [ ] `npx vitest run frontend/app/session-overview` → passed
- [ ] `npx eslint frontend/app/session-overview/overview-add-agent-modal.tsx frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`

（tsc 不作判据：全量 tsc 实测 119.5s 顶满 prove 120s 超时且全仓既有 47 条无关错——L-0008；窄证据：tsc 输出中 `overview-add-agent-modal` 命中 0 条。）

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
