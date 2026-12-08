# 设计：hero widget → 名册弹窗

## 1. 方案选择

| | A. `modalsModel` 弹窗栈（**采用**） | B. `app.tsx` 常驻组件 + window 事件（CommonText 的路子） |
|---|---|---|
| 与现有惯例 | 定时任务管理面、HeroCreateWizard 都是 `pushModal` | CommonText compose 因为「常驻 + 极重热路径」才直接挂载 |
| hero 需求 | 数据只在打开时拉一次 `HeroOverview`，无常驻成本 | 无性能收益，多一条事件通道 |
| 关闭语义 | 栈 pop、Esc、backdrop、modalOpen 登记全部免费 | 需自己对齐 |

选 A：`HeroRosterModal` 注册进 `modalregistry`，点击走 `pushModal`。

## 2. 复用边界（不复制视图）

`frontend/app/view/hero/hero.tsx` 已经和 Block 解耦：

- `HeroViewModel({ blockId, waveEnv })`：只用到 `waveEnv.services.aisessions.HeroOverview`、`waveEnv.atoms.fullConfigAtom`、`waveEnv.createBlock`；
- `HeroView({ model })`：纯展示 + 回调，`blockId` 仅存字段、不参与渲染逻辑。

因此弹窗侧：

```ts
const heroEnv: HeroEnv = {
    services: { aisessions: AISessionsService },        // app/store/services
    atoms: { fullConfigAtom: atoms.fullConfigAtom },     // app/store/global
    createBlock,                                         // app/store/global（签名与 WaveEnv 一致）
};
const model = new HeroViewModel({ blockId: "hero-roster-modal", waveEnv: heroEnv });
```

（同文件 `app/modals/conntypeahead.tsx`/`aisessiondetailmodal.tsx` 已用全局 `createBlock`，无 waveenv context 依赖。）

**唯一视图改动**：`HeroView` 增加可选 prop（`showTitle?: boolean`，默认 `true`），弹窗传 `false` 隐藏内部那行 `hero:viewName` 标题，保留 root 路径 / 计数 / 刷新按钮——避免与 Modal 结构化 header 双标题。Block 视图不传，行为不变。

## 3. 弹窗形状

```
<Modal title={t("hero:viewName")} className="hero-roster-modal"
       scrollBody={false} onClose={close} onClickBackdrop={close}
       style={{ width, height, minWidth, minHeight, maxWidth: "96vw", maxHeight: "92vh" }}>
    <HeroView model={model} showTitle={false} />
</Modal>
```

- 尺寸：默认 `min(85vw,900px) × min(78vh,620px)`，min `520×360`（与名册两栏最小可用宽度一致）。
- resize：`modal.scss` 新增 `.modal.hero-roster-modal { resize: both; overflow: hidden; }` + `::-webkit-resizer` 命中区（照抄 commontext 段，独立选择器，不影响其它 modal）。
- 持久化：新 helper `frontend/app/modals/modal-size.ts`：`loadModalSize(key)` / `saveModalSize(key, size)` / `usePersistedModalSize(key, fallback, min)`（ResizeObserver + 150ms 防抖 + 底部 clamp），本批只给 hero 用；commontext 现有实现（perf 调优过、有测试）**本批不动**，留 TODO 待后续统一。

## 4. 生命周期

- `useState(() => ({ env, model }))` 创建一次；`model.refresh()` 在构造里已触发。
- `useEffect(() => () => model.dispose(), [model])`：关闭时 `disposed = true`，迟到的 RPC 结果不再写 atom。
- 每次打开都是新 model（栈里 key 唯一，关闭即卸载），不缓存脏数据。

## 5. 打开通道

1. `pkg/wconfig/defaultconfig/widgets.json`：`defwidget@hero` 加 `"action": "hero:roster"`，`description` 改为点击/hover 双语义措辞。
2. `schema/widgets.json`：`action` enum → `["commontext:search","note","scheduledtasks:manager","hero:roster"]`。
3. `widget-actions.ts`：`HeroRosterWidgetAction = "hero:roster"` → `modalsModel.pushModal("HeroRosterModal", {})`。
4. `widgets.tsx` `handleWidgetSelect`：
   - `runWidgetAction` 成功分支里，若 `widgetId === HeroWidgetId` 先 `closeHeroLaunchWindow()`；
   - 原 `widgetId === HeroWidgetId` 分支（`createBlock({view:"hero"})`）改为 `pushModal`（老存档无 action 时的兜底 + 双保险），同样先关 hover 浮窗。
5. `modalregistry.tsx`：注册 `HeroRosterModal`。

## 6. 风险与对策

| 风险 | 对策 |
|---|---|
| hero hover 浮窗压在新弹窗上 | 两条打开路径都先 `closeHeroLaunchWindow()`；jsdom 断言 |
| 双标题条 | `showTitle={false}` |
| Block 视图回归 | `showTitle` 默认 true，`hero-view.dom.test.tsx` 既有断言不变 |
| 老布局存档不生效 | `widgetId` 兜底分支 |
| 弹窗内 Esc 与全局 Escape 双触发 | 沿用 `<Modal>` + keymodel 既有口径，不新写 |
| schema 校验失败导致设置面板报错 | schema enum 与 defaultconfig 同批改；加 schema 断言 |
| tsc 基线 | 只用既有导出（`createBlock`/`atoms`/`AISessionsService`），不引新依赖 |

## 7. 判定（可机器执行）

见 `implement.md` 的判据表：`widget-actions` 单测、`hero-roster-modal` DOM 测试、`hero-view` 既有测试、tsc baseline、i18n parity。
