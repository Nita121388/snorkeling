# 新开/冷 Tab 黑屏：前端初始化容错（包 B · P1/P2）

## Goal

让 renderer 首屏在 RPC 抖动 / 字体加载 / 布局模型未就绪时不再留黑屏或崩掉初始化，并且**任何异常路径都必须发出 `wave-ready`**，绝不让主进程无限等待。
技术唯一来源：`design/plans/new-tab-black-screen-fix-2026-12-07.md` §2 根因 3/4/5、§4.3、§4.4、§4.5、§4.6。

## 背景（本机日志实锤，见设计文档 §1）

- E4①：`line 19386 root-render-error: TypeError: Cannot read properties of undefined (reading 'focusedNode') at BadgeAutoClearing` —— `getLayoutModelForStaticTab()` 在 `tabData` 未加载时返回 `undefined`。
- E4②：`Error in initWave call object.GetObject error: error getting object: context deadline exceeded` —— `objectservice.DefaultTimeout` 2s 撞上 `SetMaxOpenConns(1)` 的写争用。
- `initWave` 中 `GetFullConfigCommand` 在 try 之外且无超时；抛错时 `initWaveWrap` 的 catch 不执行 `root.render()` 也不发 `wave-ready` → 空 `#main` 黑屏 + 主进程卡死等 `waveReadyPromise`。
- `initBare` 必须等 9.47MB 字体 + `document.fonts.ready` 才发 `"ready"`；`fontutil` 还有 `isHackFontLoaded = true` 的笔误，导致每次重入都重新加载 4 个 Hack TTF。

## Requirements

1. `initBare` 不再被字体阻塞：注册完 IPC 监听即发 `setWindowInitStatus("ready")`；`document.fonts.ready` 只用于日志/后置动作。
2. 可见性先于 `wave-ready`：先清 `visibility/opacity/is-transparent`，等一帧（`requestAnimationFrame`，100ms 超时兜底），**再**发 `wave-ready`。
3. `initWave` 任何异常路径都要渲染可重试错误态并发送 `wave-ready`（`initWaveWrap` 的 catch/finally 双保险）。
4. 关键 RPC 有超时，配置/AI 模式读取失败不致首屏中断；`loadBadges` / `waveaiModeConfig` 后台化，默认值安全。
5. `BadgeAutoClearing` 在 `getLayoutModelForStaticTab()` 返回 `undefined` 时不崩（`NullAtom` 兜底 + `useEffect` 守卫）。
6. `frontend/util/fontutil.ts` 修正重复加载标志位笔误（`isHackFontLoaded` → `isHackNerdFontLoaded`）。
7. `objectservice.DefaultTimeout` 2s → 5s。

## 不做什么

- 不动 `emain/**`（包 A）。
- 不改 `reinitWave` 既有 reload 计划语义（仅在 `reinit-wave-*` 之上加超时/容错）。
- 不引入新依赖。

## Acceptance Criteria

- [ ] `npx vitest run frontend/app/wave/init-boot.test.ts frontend/app/badge-auto-clearing.test.tsx frontend/util/fontutil.test.ts && echo FE_BOOT_OK` → `FE_BOOT_OK`
- [ ] `go test ./pkg/service/objectservice/...`（经 `scripts/use-local-env.ps1`）→ `GO_OBJECT_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → 错误数不上升
- [ ] 单测锁死：`revealBody` 清除三件套、`waitForPaint` rAF 与 100ms 兜底、顺序 reveal→paint→`wave-ready`、异常路径仍发 `wave-ready`、`document.fonts.ready` 未 resolve 时 `"ready"` 照发、Hack 字体只加载一次、`layoutModel===null` 不抛。
