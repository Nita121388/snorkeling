---
id: N-1207-overview-add-agent-image-paste-r2
title: "修复：Overview「＋新建 Agent」编辑框不支持粘贴图片（漏接 11-24 R9 粘贴管线）"
type: fix-small
priority: P1
severity: S2
solution: fixed
status: released
origin: self
source: "nita 2026-12-07 提问「新建 agent 编辑框还是不支持粘贴图片？」；核查确认弹窗 textarea 无 onPaste（卡片发送框已支持，N-1124-agentsend-image-paste）"
task: 12-07-overview-add-agent-image-paste
order: 100
touch: [frontend/app/session-overview/overview-add-agent-modal.tsx, frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx, frontend/i18n/locales/zh/session-overview.json, frontend/i18n/locales/en/session-overview.json]
rollback: null
budget: {minutes: 45, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:33Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T02:04:48Z"
---

# 修复：Overview「＋新建 Agent」编辑框不支持粘贴图片（漏接 11-24 R9 粘贴管线）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-07 提问「新建 agent 编辑框还是不支持粘贴图片？」；核查确认弹窗 textarea 无 onPaste（卡片发送框已支持，N-1124-agentsend-image-paste）

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx` → `passed`
- [ ] `npx vitest run frontend/app/session-overview` → `passed`
- [ ] `npx eslint frontend/app/session-overview/overview-add-agent-modal.tsx frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`

## 记录

- 2026-12-07 落地：`overview-add-agent-modal.tsx` 的「发送内容」textarea 接 `onPaste`，复用卡片发送框同源管线（`pickPastedImages` → `materializeOverviewSendImages`，子目录 `overview-send-images`）→ `spliceTextAtRange` 在光标处插 markdown。纯文本粘贴零接管；远端路径不落盘只给内联提示（新增 `session-overview:addAgent.pasteImageRemote`）；落盘失败不留半截引用。光标回位用 `pendingCaretRef` + `useEffect([message])` 同步落位，不靠 rAF（jsdom 里可断言）。
- 红→绿：实现前 `Tests 3 failed | 16 passed`（红因全部是「弹窗 textarea 无 onPaste」），实现后 `19 passed`。
- tsc 窄证据（不进判据）：`npx tsc --noEmit -p tsconfig.json` 输出里 `overview-add-agent-modal` 命中 **0** 条；全仓既有 47 条无关错，与本次改动无关。
- 教训：本包连 drop 两次（-r1 判据 `npx tsc --noEmit` 零输出却 expect `PROVE_TSC_OK`；-r1 换成 `&& echo` 后撞 **L-0008**，全量 tsc 实测 119.5s 顶满 prove 默认 120s 超时）。写判据前先给命令计时、先看它成功时到底打印什么；**tsc 全量永远不进 prove**（用 `npx eslint <两个改动文件>` 或脚本窄口子）。
