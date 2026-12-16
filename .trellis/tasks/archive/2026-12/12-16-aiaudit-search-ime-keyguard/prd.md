# AI Audit 搜索框补 IME 合成守卫

## Goal

`frontend/app/view/aiaudit/aiaudit-view.tsx` 顶栏搜索框（`input[aria-label=aiaudit:search.aria]`）的 `onKeyDown` 处理 Enter（立即取消防抖并 `model.load()`）与 Escape（`onSearchChange("")` 清空搜索词），两分支均**无 IME 合成守卫**：中文输入法打拼音、按 Enter 确认候选时旧实现直接把半成品拼音提交成搜索词并触发一次 `load()`；合成期按 Escape 取消候选时旧实现把搜索框整个清空。补上与仓内既定约定一致的三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `key === "Process"`），只加在处理器入口；非合成路径零改动。

## Requirements

- R1 合成期（`isComposing` / `keyCode === 229` / `key === "Process"`）：Enter 与 Escape 都**直接 return**——不 `clearTimeout`、不 `model.load()`、不 `onSearchChange("")`。
- R2 非合成 Enter：清防抖并 `model.load()` 一次，行为不变。
- R3 非合成 Escape：清空搜索词（`queryAtom` → `""`），行为不变。

## Acceptance Criteria

- [ ] `frontend/app/view/aiaudit/aiaudit-view.dom.test.tsx` 新增 4 条 IME 契约（改前 2 红，红证 `loop/red/N21-1216-aiaudit-search-ime-keyguard.txt`）→ 修后全绿。
- [ ] `npx vitest run frontend/app/view/aiaudit/aiaudit-view.dom.test.tsx` → 11 passed。
- [ ] 消费面回归：`npx vitest run frontend/app/view/aiaudit` 全绿。
- [ ] `node scripts/check-tsc-baseline.mjs` → 62 = 基线 62。
- [ ] 真机 ⏭ skipped，G7 留 nita。

## 白名单（touch）

- `frontend/app/view/aiaudit/aiaudit-view.tsx`
- `frontend/app/view/aiaudit/aiaudit-view.dom.test.tsx`
- `loop/red/N21-1216-aiaudit-search-ime-keyguard.txt`

## 回滚

还原 `aiaudit-view.tsx` 搜索框 `onKeyDown` 入口守卫 3 行 + revert 测试新增 describe，零持久化状态。
