# Block 头部图标按钮 tooltip i18n 化（9 处硬编码英文）

## Goal

`frontend/app/block/blockframe-header.tsx` 的图标按钮 tooltip 仍是硬编码英文字面量：`Split Horizontally` / `Split Vertically` / `More` / `Show in Tab` / `Add to Layout` / `Restore as Block` / `Merge into Previous Block` / `Close Preview` / `Close` / `More (N hidden)`。同文件的块右键菜单（`i18n.t("block:headerMenu.*")`，line 110–160）与相邻 tooltip（`title={t("block:headerMenu.collapseToTab")}`）已走 i18n，唯独这些图标按钮漏掉——zh 界面里每个 Block 头部悬浮都弹英文，属承诺与实现不一致（非口味问题）。

## Requirements

- **R1** 上述 9 处 `title` 一律改为 `i18n.t("block:headerMenu.<key>")`，不再出现英文字面量。
- **R2** 复用既有键不重复造：`Show in Tab` → `headerMenu.showInTab`，`Close Preview` → `headerMenu.closePreview`。
- **R3** 新增键放 `block:headerMenu` 组：`splitHorizontally` / `splitVertically` / `more` / `addToLayout` / `restoreAsBlock` / `mergeIntoPreviousBlock` / `close` / `moreHidden`（带 `{{count}}` 插值）。
- **R4** en 词条逐字等于原字面量（含 `More ({{count}} hidden)` 的格式），zh 给出等价中文；en/zh 键集一致（`check-parity.mjs` 不得漂移）。
- **R5** 行为零变化：不改 tooltip 出现时机、不改 click/禁用逻辑、不改 `decl.title` 在溢出菜单 label 中的用法（只换文案来源）。

## Acceptance Criteria

- [ ] 新增 `frontend/i18n/block-header-tooltip-i18n.test.ts`：旧实现下红（断言该文件不再含这些英文字面量 + 三处新键 en/zh 存在）。
- [ ] `npx vitest run frontend/i18n/block-header-tooltip-i18n.test.ts` → 全绿。
- [ ] `npx vitest run frontend/app/block frontend/i18n` → 全绿（既有 blockframe 测试无回归）。
- [ ] `node scripts/i18n/check-parity.mjs` → `diff: 0`。
- [ ] `node scripts/i18n/scan-hardcoded.mjs` → 仍 exit 0（不新增发现）。
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] GitNexus `detect-changes --scope all` 复核记录。
- [ ] 真机：夜间纪律不起 Electron → 台账标 ⏭ skipped，G7 留 nita（zh 界面悬浮块头看中文 tooltip）。

## Notes

- 改动范围白名单：`frontend/app/block/blockframe-header.tsx`、`frontend/i18n/locales/{en,zh}/block.json`、`frontend/i18n/block-header-tooltip-i18n.test.ts`。
- 测试先行：先落契约测试并在旧实现上跑红 → `loop/red/` 留证。
