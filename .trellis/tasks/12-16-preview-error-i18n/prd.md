# Preview 专视图错误文案 i18n 化

## Goal

`PreviewModel.getSpecializedView()` / `openLivePreviewBlock()` 里 9 处用户可见错误文案是硬编码英文字面量，
在中文界面（`ui:locale=zh`）里会以英文弹出（`CenteredDiv` 直出 `errorStr`、`ErrorOverlay` 直出 `errorMsg.text`）。
本轮把这批文案收进 `preview` 命名空间的 `loadError` 组（en + zh 词条齐备），让中文界面看到中文。

## 现状清单（`frontend/app/view/preview/preview-model.tsx`）

| 行 | 文案 | 触发场景 |
| --- | --- | --- |
| 1516 | `Live Preview Block only supports Markdown files.` | Live Preview 块打开非 Markdown |
| 1526 | `Connection Error: ${errText}` | 远程连接未 connected 且带错误文本 |
| 1530 | `Connection Error: ${wsh 原因}` | 远程 connected 但 wsh 未启用 |
| 1545 / 1554 | `Connection Error: ${connErr}` | 有连接错误 |
| 1549 | `Load Error: ${errText}` | statFile 缺失且带错误文本 |
| 1551 | `Load Error: Unable to load file` | statFile 缺失且无错误文本 |
| 1578 | `Unable to determine mimetype for: ${path}` | mimeType 为 null |
| 1588 | `File Too Large to Preview (10 MB Max)` | 超出预览大小上限 |
| 1591 | `CSV File Too Large to Preview (1 MB Max)` | 超出 CSV 预览上限 |
| 2331-2333 | `Live Preview Unavailable` + 同一句 markdown-only 文案 | `openLivePreviewBlock()` 前置校验失败 |

## Requirements

- R1：上述文案全部改走 `i18n.t("preview:loadError.<key>", {...})`（`preview-model.tsx` 已 import `i18n`）。
- R2：`en/preview.json` 与 `zh/preview.json` 各新增 `loadError` 组，键集完全一致；英文文案**逐字保持**现有字面量（含 `Connection Error: ` / `Load Error: ` 前缀与 `(10 MB Max)` 括号写法），避免改变既有文案契约。
- R3：中文文案用全角冒号，占位符（`{{error}}` / `{{path}}`）保留。
- R4：不改分流逻辑、不改错误优先级、不改 `specializedView` 判定，只换文案来源。
- R5：既有测试语义不回退——`preview-remote-reconnect.test.ts` 断言 `errorStr` 不含字面量 `undefined` 且含连接错误原文、`preview-image-notfound-perf.test.ts` 断言 `errorStr === undefined`，均须继续绿（必要时在测试 setup 里 `await initI18n("en")`，与仓库既有测试写法一致）。

## Acceptance Criteria

- [ ] 新增 `frontend/app/view/preview/preview-load-error-i18n.test.ts`：`en` 下 9 条文案与旧字面量逐字一致、`zh` 下前缀与文案为中文且保留错误原文 → 全绿（改动前在旧实现上红，红证落 `loop/red/`）。
- [ ] `npx vitest run frontend/app/view/preview/preview-load-error-i18n.test.ts frontend/app/view/preview/preview-remote-reconnect.test.ts frontend/app/view/preview/preview-image-notfound-perf.test.ts` → 全绿。
- [ ] `npx vitest run frontend/app/view/preview frontend/i18n` → 全绿。
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] GitNexus `detect-changes --scope all` 复核并记录。
- [ ] 真机验证：本机夜间纪律不起 Electron → 台账标 ⏭ skipped，G7 留 nita（zh 界面打开超 10MB 文件 / 远端断连时看中文错误）。

## Notes

- 不改 `preview.tsx` 的 `CenteredDiv` 渲染路径；`errorStr` 仍是字符串契约。
- `preview-error-overlay.tsx` 的 `copy` 标题早已 i18n 化，无需改动。
