---
id: N25-1216-keyutil-react-native-event-unwrap
title: "keyutil 解包 React 合成事件：adaptFromReactOrNativeKeyEvent 记录真原生事件（修复 isComposingEvent/isInputEvent 在 React 处理器路径漏看 IME 合成期）"
type: bug
priority: P1
severity: S2
status: open
origin: internal
source: "2026-12-16T19:36:00Z"
task: .trellis/tasks/12-16-keyutil-react-native-event-unwrap
order: 100
touch: [frontend/util/keyutil.ts, frontend/util/keyutil.dom.test.ts, loop/red/N25-1216-keyutil-react-native-event-unwrap.txt, .trellis/tasks/12-16-keyutil-react-native-event-unwrap/**]
rollback: "还原 frontend/util/keyutil.ts 中 nativeEvent 解包 2 行（改回 (rtn as any).nativeEvent = event）+ 删除 frontend/util/keyutil.dom.test.ts，零持久化状态"
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T11:41:11Z"
---

# keyutil 解包 React 合成事件：adaptFromReactOrNativeKeyEvent 记录真原生事件（修复 isComposingEvent/isInputEvent 在 React 处理器路径漏看 IME 合成期）

## 背景

第 22 轮 userinputmodal 同族审计发现：keydownWrapper/React onKeyDown 路径上 adaptFromReactOrNativeKeyEvent 把 waveEvent.nativeEvent 记成 React 合成事件本身，而真原生 KeyboardEvent（携带 isComposing / keyCode 229）在合成事件的 .nativeEvent 上 —— isComposingEvent()/isInputEvent() 只查一层，React 处理器路径上合成期 isComposing 静默漏判。第 22 轮被迫在 userinputmodal 局部拆两层绕过，第 24 轮线索仍挂账（动 keyutil 需单独评估 impact）。

## 来源

- internal：2026-12-16T19:36:00Z

## 验收判据

- [x] `npx vitest run frontend/util/keyutil.dom.test.ts` → `6 passed`
- [x] `npx vitest run frontend/util` → `48 passed`
- [x] `npx vitest run frontend/app/modals frontend/app/store frontend/app/view/preview frontend/app/view/webview frontend/app/view/term frontend/app/view/vdom frontend/app/view/waveconfig` → `1071 passed`
- [x] `npx eslint frontend/util/keyutil.ts frontend/util/keyutil.dom.test.ts && echo PROVE_ESLINT_OK` → `PROVE_ESLINT_OK`

## 记录

- prove 4/4 绿（2026-12-16，第 25 轮）：契约 `keyutil.dom.test.tsx` 6 passed（改前 4 failed | 2 passed，红证 `loop/red/N25-1216-keyutil-react-native-event-unwrap.txt`：React 路径 nativeEvent 误指合成事件本身 / 真原生 isComposing 与 keyCode 229 两口径漏判 / 非合成用例误判）；`frontend/util` 48 passed；7 个消费面目录（modals / store / view/preview / view/webview / view/term / view/vdom / view/waveconfig）1071 passed；eslint PROVE_ESLINT_OK（0 errors，12 条 prefer-const 警告均为存量）。
- tsc 基线独立跑（单跑 ~3m 超 prove 120s 超时）：`node scripts/check-tsc-baseline.mjs` → **62 = 基线 62**。
- GitNexus：`impact adaptFromReactOrNativeKeyEvent` 23 上游 / 7 直接 / risk MEDIUM（已逐点核对 `waveEvent.nativeEvent` 全仓仅 2 消费点：keymodel.ts:459 去重、userinputmodal.tsx:71 局部绕过）；`detect-changes --scope all` 3 文件 1 符号 1 流程（HandleTerminalKeydown → IsComposingEvent）medium。
- G7 真机留 nita：见 HANDOFF；真机 ⏭ skipped（纯工具函数路径，消费面单测背书）。
- 改动：`frontend/util/keyutil.ts` 2 行解包 + 注释；`frontend/util/keyutil.dom.test.ts` 新增契约 6 条。
