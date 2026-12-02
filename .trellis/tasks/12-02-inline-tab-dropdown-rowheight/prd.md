# 内联Tab「更多」下拉行高统一到 30px

## Goal

Tab 化 Block 的「更多」下拉行高 28px，与主 Tab 栏「更多」下拉(30px)视觉不一致。把 .inline-tab-block-dropdown-item 与 .inline-tab-block-addmenu-item 同步提到 30px，三处菜单行高统一。

## Requirements

- `frontend/app/block/block.scss` 中 `.inline-tab-block-dropdown-item` 的 `height: 28px` 改为 `height: 30px`。
- 同文件 `.inline-tab-block-addmenu-item` 的 `height: 28px` 同步改为 `height: 30px`（两菜单行高继续互相对齐）。
- 更新 `.inline-tab-block-dropdown-item` 处引用 24px 历史的注释，说明新值与主 Tab 栏 TabMoreMenu 的 30px 对齐。
- 不动主 Tab 栏 `tab-more-menu.tsx`（其 `h-[30px]` 已是目标值）。
- 不改任何布局逻辑（flex/gap/padding 不动），只改两个高度值 + 注释。

## Acceptance Criteria

- [x] `rg -n "height: 30px" frontend/app/block/block.scss` 命中 2 处（addmenu-item 与 dropdown-item）。（实测命中 L1940/L2041，另 L164/L168 为无关的既有规则）
- [x] `rg -n "height: 28px" frontend/app/block/block.scss` 在这两个选择器内无残留（唯一剩余命中 L1530 属无关选择器）。
- [x] scss 编译通过：`sass --load-path=frontend` 编译 block.scss exit 0，产物中两选择器 `height: 30px`（编译警告为既有 mixed-decls，与本次无关）。
- [x] 相关单测绿：`vitest run inlinetab-dropdown.test.tsx inlinetab-addmenu.test.ts` 19/19。
- [x] 真机验证台已建（`scripts/verify/inline-tab-rowheight/`，独立 profile 9337/51907），本次真机 skipped——用户 2026-12-02 指示本机性能不够不需真机；台账已登记豁免理由。

## Notes

- 历史脉络：26px(初版) → 24px(重构) → 28px(2026-10-25 回退，注释保留在 block.scss:2036-2037)。本次 30px 与 `tab-more-menu.tsx` 的 `h-[30px]` 对齐。
