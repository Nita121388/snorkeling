> **Confirmed: 2026-12-08 @nita**

# Hero widget 点击改为名册弹窗（CommonText 同款）

## Goal

WidgetsBar 的 🎭 hero widget **点击不再建 hero Block**，改为像 CommonText（`defwidget@commontext`）一样**直接打开弹窗**：弹窗内嵌现有的人设名册（左 hero 列表 + 右 CHARTER/容量/待审批/叫TA登场），数据、视图零复制。

## 用户已拍板的决策（2026-12-08 对话确认「按照你推荐的来」）

1. 弹窗内容 = 现 hero Block 名册**全量**（列表 + 详情两栏）。
2. hover 的「登场选择」浮窗**保留**（点击=总览名册，悬浮=快速登场）。
3. hero Block 视图**保留**（老布局 / "+" 菜单仍可建块），只是不再是 widget 的主行为。
4. 尺寸 = 像 CommonText compose 弹窗一样**可拖拽 resize + localStorage 记忆**。

## Requirements

### 1) 点击行为

- 点击 hero widget → `modalsModel.pushModal("HeroRosterModal")`，**不调用 `createBlock`**。
- 打开弹窗前关掉可能开着的 hero hover 浮窗（`closeHeroLaunchWindow()`）。
- 老用户已保存的 widgets.json（hero 无 action 字段）同样开弹窗——`widgetId === HeroWidgetId` 分支兜底。

### 2) 打开通道与 CommonText / 定时任务对齐

- `defaultconfig/widgets.json` 的 `defwidget@hero` 加 `"action": "hero:roster"`，description 更新为「点击开名册弹窗，hover 快速登场」语义。
- `schema/widgets.json` 的 `action` enum 加 `"hero:roster"`。
- `widget-actions.ts` 的 `runWidgetAction` 加 case → push modal。

### 3) HeroRosterModal

- 复用全仓唯一弹窗壳 `<Modal>`（结构化 header / ✕ / Esc / 点 backdrop 关 / 经 modal-open-registry 登记 `atoms.modalOpen`）。
- 内部直接构造 `HeroViewModel` + 渲染 `HeroView`（466 行视图零复制）；`HeroView` 增加可选 prop 隐藏其自带标题行（modal 已有标题，避免双标题条），Block 视图默认行为不变。
- 弹窗内「打开文件」「叫TA登场」仍然 `createBlock`（与 Block 视图一致）。
- 弹窗关闭时 `dispose()` model，防 async refresh 写已卸载 atom。
- resize 手柄（CSS `resize: both`）+ 尺寸 localStorage 持久化，模式与 CommonText compose 相同（ResizeObserver + 防抖提交 + min-w/min-h 下限）。

### 4) 不变项（契约）

- hover 300ms 打开 hero-launch-window 的行为完全不动。
- hero Block 视图（"+" 菜单 / 老布局）完全不动。
- CommonText / note / scheduledtasks widget 行为不动。

## Acceptance Criteria

- [ ] 点击 hero widget：`modalsModel` 栈顶为 `HeroRosterModal`，无新 Block 创建（jsdom 测试断言）。
- [ ] 老 widgets.json（无 action）路径：`widgetId === HeroWidgetId` 分支同样开弹窗，不建块。
- [ ] 弹窗含名册列表与详情（有 hero 时两栏渲染；无 hero 时空态 + create 命令行）；关闭（✕ / Esc / popModal）后 model dispose。
- [ ] 弹窗打开时残留的 hero hover 浮窗被关闭（jsdom 可断言 closeHeroLaunchWindow 被调用或浮窗状态复位）。
- [ ] `wsh settings schema` / schema 校验接受 `"hero:roster"`（widgets.json enum 断言）。
- [ ] `node scripts/check-tsc-baseline.mjs` 维持基线（0 新增错误）。
- [ ] i18n en/zh parity 检查绿；新增 key 两语言同步。
- [ ] 真机（或现有验证台）冒烟：点击 hero → 弹窗开、可拖拽 resize、重开沿用上次尺寸；hover 浮窗照旧。

## Notes

- 真机验证：`scripts/verify` 目前没有 widgets-bar 相关 area；本批先 jsdom + 手动冒烟，不新建 area（用户 2026-12-08 指示本机性能较差、不起 Electron 真机验证）。
