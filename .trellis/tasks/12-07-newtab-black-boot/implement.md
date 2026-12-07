# 包 B 执行清单（前端初始化容错）

技术唯一来源：`design/plans/new-tab-black-screen-fix-2026-12-07.md` §4.3 / §4.4 / §4.5 / §4.6。
判据：(1) 三个前端测试文件绿 (2) Go `objectservice` 绿 (3) tsc 基线不涨。

## 顺序

1. 新增 `frontend/app/wave/init-boot.ts`（纯函数 seam，可测）
   - `revealBody` / `hideBodyForInit` / `waitForPaint`（rAF + 100ms 兜底）
   - `notifyFontsReadyNonBlocking`
   - `finishWaveBoot`（reveal → paint → wave-ready）
   - `runInitWaveLifecycle`（异常也渲染兜底态并保证 wave-ready）
2. `frontend/wave.ts`
   - `initBare` 不再被 `document.fonts.ready` 阻塞；`readyState` 防御
   - `initWave` 关键 RPC 加超时、配置/AI 模式失败不中断
   - `initWaveWrap` 走 `runInitWaveLifecycle`
3. 新增 `frontend/app/badge-auto-clearing.tsx`（从 app.tsx 搬出）+ `app.tsx` 只保留引用
   - `layoutModel?.focusedNode ?? NullAtom`，`useEffect` 里 `if (!layoutModel) return`
4. `frontend/util/fontutil.ts` 修 `isHackFontLoaded` → `isHackNerdFontLoaded`
5. `pkg/service/objectservice/objectservice.go`：`DefaultTimeout` 2s → 5s

## 真机验证

前端首屏行为无法在单测里完整复现，按 `docs/project/verify-ledger.md` 登记 skipped + 待验断言。
