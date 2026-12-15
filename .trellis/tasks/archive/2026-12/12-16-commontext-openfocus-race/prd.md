# CommonText 弹窗打开自动聚焦抢焦点竞态修复

## Goal

修复 CommonText 弹窗「打开即自动聚焦搜索框」的竞态：`state.open` 翻真后排下的 `requestAnimationFrame` 回调无条件 `searchInputRef.current?.focus()`。当 rAF 到期晚于用户/其它逻辑把焦点落进弹窗内可编辑控件（同一帧内点进详情区、机器负载高时 rAF 推迟），焦点会被偷回搜索框：用户明明点到详情区却打到搜索里。同时这是 `frontend/app/commontext/commontext-compose-modal.dom.test.tsx` 两条「详情焦点保护 (11-23)」用例间歇红的根因（`loop/INBOX.md` 2026-12-08 既有红条目）。

## Requirements

- **R1 不偷焦点**：自动聚焦回调执行时，若 `document.activeElement` 已是弹窗内可编辑控件（`INPUT` / `TEXTAREA` / `contentEditable`，且位于 `.commontext-compose-modal` 内），跳过聚焦，不改变焦点。
- **R2 正常路径不变**：打开时焦点仍在 body / 弹窗外（含触发按钮）→ 仍自动聚焦搜索框（用户可直接打字搜索，既有体验不变）。
- **R3 不留后患**：effect 清理时 `cancelAnimationFrame`，弹窗关闭/卸载后不再有排队的聚焦回调。
- **R4 零行为外溢**：不改其它聚焦路径（insert 后回搜索框、详情焦点保护回收、编辑器展开聚焦）；不改 `handleListItemSelected` / `handleInsertDetail` 的 `manualSearchActive` 语义。

## Acceptance Criteria

- [ ] `npx vitest run frontend/app/commontext/commontext-compose-modal.dom.test.tsx` → 全绿（含新增 2 条确定性用例：冻结 rAF 后焦点落详情 textarea 再触发回调不偷焦点；body 焦点时仍自动聚焦搜索框）。
- [ ] `npx vitest run frontend/app/commontext` → 0 failed（16 files / 227 tests；改前该目录间歇 1–2 红）。
- [ ] 稳定性证据：`npx vitest run frontend/app/commontext` 连跑 3 次均 0 failed。
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] GitNexus `detect-changes --scope all` 复核并记录。
- [ ] 真机验证：本机夜间纪律不起 Electron → 台账标 ⏭ skipped，G7 留 nita（打开 CommonText 后同一帧内点详情区再打字，焦点留在详情区）。

## Notes

- 改动范围：`frontend/app/commontext/commontext-compose-modal.tsx`（打开自动聚焦 effect）、`frontend/app/commontext/commontext-compose-modal.dom.test.tsx`（新增回归用例）。
- 红证：新增用例先在旧实现上跑红 → 记 `loop/red/N5-1216-commontext-openfocus-race.txt`。
- 测试环境噪音（`failed to initialize isFullScreenAtom / zoomFactorAtom / updaterStatusAtom`：jsdom 无 emain 桩，被 atom 初始化吞掉的 stderr）与本竞态无关，本轮不动，作为残留风险记录。
