# PRD · keyutil 合成事件解包

## 背景

`frontend/util/keyutil.ts` 的 `adaptFromReactOrNativeKeyEvent(event)` 把 `(rtn as any).nativeEvent = event`
直接记成入参本身。当入参是 **React 合成事件**（React `onKeyDown` / `keydownWrapper` 包装的 React handler），
`waveEvent.nativeEvent` 指向合成事件，而真正携带 `isComposing` / `keyCode === 229` / `which === 229` 的
原生 `KeyboardEvent` 在合成事件的 `.nativeEvent` 上——`isComposingEvent()` / `isInputEvent()` 只查一层，
在 React 处理器路径上**静默漏判 IME 合成期**。

第 22 轮（`12-16-userinputmodal-ime-keyguard`）已在 `userinputmodal.tsx` 局部拆两层绕过，并明确记账
「动 keyutil 影响全仓键盘分发，需单独评估 impact」。第 24 轮线索仍挂账。

## 目标

在 `adaptFromReactOrNativeKeyEvent` 里解包一层：`nativeEvent = (event as any).nativeEvent ?? event`。
React 路径得到真原生事件 → `isComposing` 与 `keyCode 229` 口径恢复；原生路径（document / xterm /
Monaco `browserEvent` / Electron）行为零改动（原生事件没有 `.nativeEvent` 属性，`??` 落到自身）。

## 影响面（已核对）

`waveEvent.nativeEvent` 全仓仅 2 处消费：

1. `frontend/app/store/keymodel.ts:459-463` `appHandleKeyDown` 的 `lastHandledEvent` 去重——解包后 React
   路径与 document 原生路径比较的是**同一个原生对象**，去重从「失效」变成「生效」（更严格，非更松）。
2. `frontend/app/modals/userinputmodal.tsx:71-80` 的局部两层拆解——`synthetic?.nativeEvent ?? synthetic`
   在真原生事件上退化为自身，**语义不变**（向后兼容）。

## 验收判据（命令 → 期望输出）

- [ ] `npx vitest run frontend/util/keyutil.test.ts` → 通过且新增用例全绿
- [ ] `npx vitest run frontend/util` → 全绿
- [ ] `npx eslint frontend/util/keyutil.ts frontend/util/keyutil.test.ts` → `PROVE_ESLINT_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62`（= 基线 62）

## 红证

先在新用例上跑红（合成事件路径 `isComposingEvent` 返回 false，期望 true），存
`loop/red/N25-1216-keyutil-react-native-event-unwrap.txt`。

## 非目标

- 不改 `isComposingEvent` / `isInputEvent` 的判定口径本身（仍是 `isComposing` / 229 / `Process` / `Unidentified`）。
- 不改 `keydownWrapper` 的 preventDefault/stopPropagation 语义。
- 不动 userinputmodal 的局部守卫（冗余但正确，删除属独立收敛）。
