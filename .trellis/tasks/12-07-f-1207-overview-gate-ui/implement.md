# Pack 4 执行清单

## 0. 红证（g2）
先写 `overview-card-send-gate.test.ts`（引用 waiting_user phase/gate 字段）+ chip 追加用例
+ panel 追加 banner 用例 → vitest 三组红 → loop/red → g2 → g5 → 取件。

## 1. 纯逻辑
overview-card-send.ts：phase/字段/kind 提取/label 映射/tone + 同步 waitinguser。

## 2. chip
轮询条件加 waiting_user；gate 字段透传；不淡出。

## 3. panel
CardSendDispatchEntry 扩展；applyDispatchReceipt waiting_user 分支；SendGateBanner 三动作。

## 4. i18n en/zh 同 key；vitest i18n parity。

## 5. 判据
```bash
npx vitest run frontend/app/session-overview/overview-card-send.test.ts frontend/app/session-overview/overview-card-send-gate.test.ts --reporter=dot 2>&1 && echo SENDMAP_OK
npx vitest run frontend/app/session-overview/send-status-chip.test.tsx frontend/app/session-overview/overview-card-send-panel.dom.test.tsx --reporter=dot 2>&1 && echo CHIP_OK
npx vitest run frontend/i18n --reporter=dot 2>&1 && echo I18N_OK
node scripts/check-tsc-baseline.mjs && echo TSC_BASELINE_OK
```
commit 只收白名单（loop/.trellis 留 chore 批次）。
