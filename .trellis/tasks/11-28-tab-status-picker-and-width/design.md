# 技术设计：Tab 状态显示选择器可视化 + 水平 Tab 宽度档位

## 边界

- 前端：`frontend/app/tab/`（contextmenu、tabbar、tabbadges、vtab/tab-more）、新增模式选择弹层组件
- 配置：`schema/settings.json` → `pkg/wconfig/settingsconfig.go` + `metaconsts.go` → `cmd/generatets` 生成 `frontend/types/gotypes.d.ts`
- 后端不改行为，只加一个 string enum 配置键（走既有 `SetConfigCommand` RPC）
- 验证：`scripts/verify/tab-agent-status-modes/verify.mjs` 扩展

## D1 — 模式选择弹层

### 数据流

```
右键 Tab → buildTabContextMenu → menu item「Agent 状态显示…」
  → click: menuPickerStore.open({x, y, tabId})   // 存触发坐标
  → ContextMenuModel.onSelect 回调也带坐标（ev.clientX/clientY 在 build 时闭包捕获）
  → <TabModePickerPortal />（挂在 App 顶层，atom 驱动）渲染 FloatingPortal
  → 每个选项 = <MiniTab mode={mode} /> + 白话标签
  → 点选 → SetConfigCommand({tab:agent-status-mode: mode}) → 关闭
```

关键：原生菜单 item 的 `click` 在**主进程回传后才执行**，此时 `ev` 已失效，但坐标是 `buildTabContextMenu(id, ..., env, ..., anchor)` 时在 React 事件里捕获的 plain number，闭包里保存即可。给 `buildTabContextMenu` 加一个可选 `onOpenPicker?: (anchor:{x,y}) => void` 注入参数（沿用现有 visibility 注入风格，不在纯函数里读 store）。

### 迷你 Tab 预览

- 新组件 `TabModePreview`：固定尺寸（130 或当前档位宽 × 32px），内部渲染 `.tab-inner > .name + TabBadges + rail`
- **直接复用 `TabBadges`**（内部已含 avatars + rail 兄弟节点），喂 3 个假 `TabAgentStatusEntry`（working/done/seen/blocked），`maxAgentTokens` 按当前宽度档位
- 三种 mode 各渲染一个，让用户直观看到「徽标 / 色条 / 两者」的区别
- 用 CSS 缩放或真实尺寸均可；预览放在浮层里，宽度 = 档位宽度（narrow 100 时预览也 100），所见即所得

### 触发点选择

- 右键菜单：把「Agent 状态显示」子菜单替换成单个 `normal` item「Agent 状态显示…」，click → `onOpenPicker(anchor)`
- 「更多」面板（`tab-more-menu.tsx`）：若其中有模式子菜单入口同样替换（当前 grep 显示它只读 mode 用于渲染行徽章，没有设置入口，确认后如无需跳过）
- `TabEnv` 增加注入的可选回调，或由调用方（`TabInner.handleContextMenu`）用 `opts.onSelect` 监听 menu item id 来触发——优先前者（依赖注入，纯函数可测）

### 状态管理

- `tab-mode-picker.ts`：一个 jotai atom `tabModePickerAtom`（`null | {x, y}`）+ `openTabModePicker/closeTabModePicker` 纯函数
- 组件 `tab-mode-picker.tsx` 挂在 app 顶层（找根组件，参考 hero-launch-window 挂载点）；用 `@floating-ui/react` 的 `useFloating` + `FloatingPortal` + `useDismiss` + `shift`/`flip` middleware 做视口钳位

## D2 — 水平 Tab 宽度档位

### 配置键

`tab:width` : `"narrow" | "standard" | "wide"` → 100 / 130 / 180 px，默认 standard。

- `schema/settings.json`：enum + default（在 `app:tabbar` / `tab:agent-status-mode` 附近）
- `pkg/wconfig/settingsconfig.go`：`TabWidth string \`json:"tab:width,omitempty" jsonschema:"enum=narrow,enum=standard,enum=wide"\``
- `pkg/wconfig/metaconsts.go`：`ConfigKey_TabWidth = "tab:width"`
- 运行 `node scripts/run-task.mjs generate`（或 `go run cmd/generatets/main-generatets.go`）刷新 `frontend/types/gotypes.d.ts`，不手改生成文件
- `pkg/wconfig/settingsconfig_test.go` 加一条注册测试（对齐既有 `tab:agent-status-mode` 用例）

### 宽度计算

`tabbar.tsx`：
- 删 `const TabDefaultWidth = 130` 常量语义，改为 `resolveTabMaxWidth(mode: TabWidthMode): number`（纯函数，放 `tab-width.ts`，可单测）
- 在 `TabBarInner` 里 `useAtomValue(env.getSettingsKeyAtom("tab:width"))` 读档位 → maxWidth
- `tabbar.tsx` 的 `TabEnv.getSettingsKeyAtom` 类型补 `"tab:width"`；两处 clamp 用新 maxWidth
- `TabMinWidth = 100` 保持不变（narrow 档位时 min=max=100，等于固定窄）

### 头像预算

`tab.tsx` 里 `maxAgentTokens={2}` 改为按档位：narrow=1、standard=2、wide=4（垂直 Tab 仍是 5，不受影响）。`tab-mode-picker` 的预览用同一映射，保证所见即所得。映射抽到 `tab-width.ts` 的 `avatarBudgetForWidth(mode)`。

### 菜单入口

`buildTabContextMenu` 加「Tab 宽度」子菜单，三个 radio（narrow/standard/wide），复用 `setConfig` 模式（写 `tab:width` + `recordTEvent`）。i18n key：`tab:contextMenu.tabWidth` / `.narrow` / `.standard` / `.wide`。

## 兼容与风险

- `tab:width` 未配置（老用户）→ `normalize` 回退 standard，与现状完全一致
- 宽档位下可见 Tab 数减少 → 已有「更多」溢出机制兜底
- 配置 enum 变更需前后端 schema 同步，**先改 schema 再 generate**，否则 `check:ts` 报 `tab:width` 不在 `SettingsType`
- 原生菜单 click 回传是异步的（`contextmenu-click` IPC），锚点坐标必须同步捕获，不能读 live event

## 验证扩展

`scripts/verify/tab-agent-status-modes/verify.mjs` 末尾加宽度档位段：
- `setConfigRetry("tab:width", "narrow"|"standard"|"wide")` → 量 `.tab` bounding width 期望 100/130/180（留 ±2px 容差）
- hybrid 模式下量 `.tab-agent-avatar` 数量：narrow≤1 / standard=2 / wide=4（用 6 个 seed agent，overflow 相应变化）
- 断言四元素仍全在 Tab 内、轨道横贯、无重叠（复用已有 TAB_STATUS 探针 + `allInsideTab` / `railOverlapsContent`）
- 截图各档位一张

## 回滚

- 配置键保留但默认 standard；兼容旧配置（无 key）
- 如迷你预览有问题，模式选择弹层可临时退回文字菜单（保留 i18n 白话词条），宽度档位独立可回滚
