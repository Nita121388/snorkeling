# 执行计划：hero widget → 名册弹窗

## Touch 白名单

```
frontend/app/modals/hero-roster-modal.tsx          新增
frontend/app/modals/hero-roster-modal.dom.test.tsx 新增
frontend/app/modals/modal-size.ts                  新增
frontend/app/modals/modal-size.test.ts             新增
frontend/app/modals/modal.scss                     +.hero-roster-modal resize 段
frontend/app/modals/modalregistry.tsx              注册
frontend/app/workspace/widget-actions.ts           +hero:roster case
frontend/app/workspace/widget-actions.test.ts      +case
frontend/app/workspace/widgets.tsx                 hero 点击分支改开弹窗
frontend/app/view/hero/hero.tsx                    HeroView +showTitle 可选 prop
frontend/i18n/locales/{en,zh}/hero.json            新增 key（如需）
pkg/wconfig/defaultconfig/widgets.json             defwidget@hero +action
schema/widgets.json                                action enum +hero:roster
```

写出界 = out-of-scope，停手回报。

## 步骤（按序）

1. **`modal-size.ts`**：`loadModalSize/saveModalSize/usePersistedModalSize`（ResizeObserver + 150ms 防抖 + min clamp + 卸载前 flush）；配 `modal-size.test.ts`（假 ResizeObserver，验证 load/save/clamp）。
2. **`hero.tsx`**：`HeroViewProps` 加 `showTitle?: boolean = true`，标题行条件渲染。
3. **`hero-roster-modal.tsx`**：env 拼装 + `HeroViewModel` 构造 + dispose + `<Modal>` 壳 + resize + 关闭（`onClose ?? modalsModel.popModal()`）。
4. **`modal.scss`**：`.modal.hero-roster-modal` resize 段。
5. **`modalregistry.tsx`** 注册。
6. **`widget-actions.ts`**：`HeroRosterWidgetAction` + case + `pushModal("HeroRosterModal", {})`；`widget-actions.test.ts` 加断言（mock `modalsModel.pushModal` 调用一次、返回 true）。
7. **`widgets.tsx`**：`runWidgetAction` 成功分支 `widgetId === HeroWidgetId` → `closeHeroLaunchWindow()`；`HeroWidgetId` 分支由 `createBlock` 改为 `pushModal` + 关浮窗。
8. **`defaultconfig/widgets.json`** + **`schema/widgets.json`**：action/enum。
9. **`hero-roster-modal.dom.test.tsx`**：jsdom 渲染（mock RPC 返回 2 个 hero）→ 断言列表两栏、标题、关闭按钮调 popModal、无 hero 时空态文案；断言 model dispose（可 spy refresh 后卸载）。
10. i18n key 补齐 en/zh。

## 判据（命令 → 期望）

| # | 命令 | 期望 |
|---|---|---|
| 1 | `npx vitest run app/workspace/widget-actions.test.ts` | 全绿，含 hero:roster → pushModal 1 次 |
| 2 | `npx vitest run app/modals/hero-roster-modal.dom.test.tsx` | 全绿（≥4 例） |
| 3 | `npx vitest run app/modals/modal-size.test.ts` | 全绿 |
| 4 | `npx vitest run app/view/hero/` | 既有 hero 测试全绿，无回归 |
| 5 | `node scripts/check-tsc-baseline.mjs` | `62 = 基线 62`（或 ≤ 基线，不得新增） |
| 6 | i18n parity（`node scripts/i18n/*` 现有入口） | 绿，en/zh key 一致 |
| 7 | `node -e "…读 schema/widgets.json…"` | enum 含 `hero:roster`；`defaultconfig/widgets.json` 的 hero 有该 action |

真机 G7：本机不起 Electron（用户 2026-12-08 指示本机性能差），由 nita 在好机器上冒烟：点击弹窗开、resize 记忆、hover 浮窗照旧、Esc/✕ 关闭。

## 回滚点

- 每步独立可回滚：`widgets.tsx` 分支 revert 即恢复「建 Block」旧行为；schema/defaultconfig 单独 revert 不影响弹窗存在。
- 整体回滚：`git revert` 本次提交。
