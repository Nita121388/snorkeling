---
id: N7-1216-i18n-scan-gate-green
title: "i18n 硬编码扫描闸门收口：三处用户可见文案 i18n 化 + 非 UI 条目补 allowlist，scan 由红转绿"
type: bug
priority: P2
severity: S3
status: open
origin: self
source: "2026-12-16 接力第 7 轮自主选点：node scripts/i18n/scan-hardcoded.mjs 当前 exit 1（97 条发现，allowlist 外 40 条），即 loop/INBOX.md 2026-11-23 既有红「i18n:check 基线本就红…需专项收口（提取为 i18n key 或扩 allowlist）」；其中 preview-explorer 右键菜单、agent-emoji-picker aria-label、emain-wavesrv OOM 原生对话框 7 条为用户可见硬编码中文"
task: 12-16-i18n-scan-gate-green
order: 100
touch: [frontend/app/view/preview/preview-explorer.tsx, frontend/app/view/term/agent-emoji-picker.tsx, emain/emain-wavesrv.ts, emain/emain-wavesrv.test.ts, frontend/i18n/locales/en/preview.json, frontend/i18n/locales/zh/preview.json, frontend/i18n/locales/en/term.json, frontend/i18n/locales/zh/term.json, frontend/i18n/locales/en/common.json, frontend/i18n/locales/zh/common.json, scripts/i18n/allowlist.json, frontend/i18n/i18n-scan-gate-green.test.ts]
rollback: "单 commit revert；zh 词条即旧硬编码原文（观感零变化）；allowlist 33 条按 file+content hash 匹配，revert 后 scan 回到 40 红也即回到现状"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-16T02:45:00Z"
---

# i18n 硬编码扫描闸门收口（scan 由红转绿）

## 背景

`node scripts/i18n/scan-hardcoded.mjs` 是 i18n:check 的中英混杂闸门（R4/R7 防回潮），当前 **exit 1：97 条发现、allowlist 外 40 条**——INBOX 2026-11-23 既有红。本轮收口到 0：7 条用户可见硬编码中文 i18n 化（en 界面不再弹中文），33 条非 UI 条目（console 诊断日志 / 正则字符类 / 装饰协议词表 / worker 源码 / 产品术语 Tab）按类补 allowlist reason。

## 验收判据

- [x] `node scripts/i18n/scan-hardcoded.mjs` → exit 0（allowlist 外 0 条）
- [x] `node scripts/i18n/check-parity.mjs` → 键 parity diff: 0
- [x] `npm run i18n:check` → exit 0（scan + parity 全绿）
- [x] `npx vitest run frontend/i18n/` → 16 passed (16)（含新 `i18n-scan-gate-green.test.ts` 4 条契约）
- [x] `npx vitest run emain/emain-wavesrv.test.ts emain/emain-i18n.test.ts emain/emain-menu-i18n.test.ts` → 19 passed (19)
- [x] `npx vitest run frontend/app/view/preview` → 545 passed (42 files)
- [x] `npx vitest run frontend/app/view/term` → 217 passed (27 files)
- [x] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 记录

- 红证：`loop/red/N7-1216-i18n-scan-gate-green.txt`（改动前 HEAD `9991e218b`，scan exit 1 · 40 条 allowlist 外）。
- 用户可见修复：① `preview-explorer.tsx` 背景右键「开启/关闭索引徽标（实验）」→ `preview:explorer.idxBadgesEnable/Disable`；② `agent-emoji-picker.tsx` 推荐行 `aria-label="推荐"` → `term:agentEmoji.recommended`；③ `emain-wavesrv.ts` OOM 停止自动恢复原生对话框 4 条 → `tmew("common:wavesrv.respawnLimit.*")`（emain 已有 emain-i18n 基建，非新增）。
- allowlist +33 条全部带真实 reason：console 诊断日志 16（[overview-card-send] 7 / [commontext] 4 / [overview-drag]+[overview-add-agent] 3 / agentstatushistory 1 / [overview-input-memory] 1）、folder-index 装饰协议词表 9 + 诊断串/worker 源码 6（本地化决策归 11-24-idxbadges-decoration-protocol，数据契约：匹配用户 index.md 表格的键）、'Tab' 产品术语 1、正则字符类 1。
- `emain-wavesrv.test.ts` 补 `beforeAll(initI18nMain("en"))` + 对话框断言（title=Snorkeling / buttons=[Quit]）。
- GitNexus：`launchWaveSrv` LOW(5 上游)、`AgentEmojiPicker` LOW(3)；`detect-changes` = medium（12 文件/6 符号/4 流程，PreviewExplorer 相关为既有流程序列）。
- G7 真机留 nita：en locale 下 ① Files 块背景右键看索引徽标开关为英文 ② wavesrv OOM 对话框为英文 ③ zh locale 下三处与原先中文一致。
