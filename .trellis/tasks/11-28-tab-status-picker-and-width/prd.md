# Tab 状态显示选择器可视化 + 水平 Tab 宽度档位

## 背景与用户诉求

1. 用户截图反馈：右键 Tab →「Agent 状态显示」子菜单里是 `B · 头像栈 / C · 状态轨 / G · 状态轨 + 头像`。**B/C/G 是原型内部方案编号，对用户无意义**；纯文字也让人难以理解「头像 + 状态轨」到底长什么样。
2. 用户问「水平 Tab 支持调整宽度不」——当前不支持。水平 Tab 宽度是 `tabbar.tsx` 里 `clamp(100, space/count, 130)` 自动算的，无配置、无手柄；原型里的「180px 放宽」从未落地。

## 需求

### R1 — 模式选择改成自绘弹层 + 真实迷你预览

- 右键/「更多」菜单里「Agent 状态显示」仍保留一个入口，但**不再列出 B/C/G 文字子菜单**；点击进入一个**应用内 React 弹层**
- 弹层每个选项 = 白话名称 + **真实渲染的迷你 Tab 预览**（复用 `TabBadges` + 假 agent entries，宽度随当前 Tab 宽度档位）。用户看到什么就选什么
- 文案去字母：
  - `avatars` →「头像徽标」(Avatar Badges)
  - `rail` →「底部状态轨」(Bottom Status Rail)
  - `hybrid` →「头像 + 状态轨」(Avatars + Status Rail)
- 弹层用 `@floating-ui/react` 的 `FloatingPortal` + `useFloating`，定位到触发点；点选后 `SetConfigCommand` 落配置、关闭弹层
- 触发方式：原生菜单项 `click` 里通过 `showContextMenu` 的 `onSelect` 回调 + 保存的鼠标坐标打开弹层（ContextMenuModel 已有 `onSelect`/`onClose`），或「更多」菜单里的对应 item 直接开弹层

### R2 — 水平 Tab 宽度档位

- 新全局配置 `tab:width`，枚举 `narrow(100) / standard(130) / wide(180)`，默认 `standard`
- `tabbar.tsx` 的 `TabDefaultWidth` 上限从常量改为读配置；`TabMinWidth=100` 保持
- **头像预算随档位放宽**：宽档位 `maxAgentTokens` 从 2 → 4–5，让宽 Tab 有实际收益
- 菜单入口：Tab 右键「Tab 宽度」子菜单（与「Tab 栏位置」并列），纯原生菜单 radio 即可（档位是文字，无预览需求）
- 配置落地 4 处：`schema/settings.json`、`pkg/wconfig/metaconsts.go`、`pkg/wconfig/settingsconfig.go`、`frontend/types/gotypes.d.ts`（由 generate 脚本产出，按项目规范处理）
- 中英 i18n 同步

### R3 — 垂直 Tab 不改

垂直 Tab 栏已在可 resize 的 `Panel` 里，拖拽分隔条即可加宽，头像预算已是 5。不动。

## 明确不做

- 不引入原型里的 A/D/E/F 编码
- 不做水平 Tab 的拖拽手柄（用档位设置代替，更可预测）
- 不改 agent-status 数据管线 / 配置 key `tab:agent-status-mode` 本身的语义

## 验收判据

- 单测：模式选择器纯逻辑（文案映射、预览数据、档位→宽度/头像预算映射）全绿；`tabcontextmenu.test.ts` / `tabbadges.test.tsx` / `vtab.test.tsx` 全绿
- 真机验证台 `tab-agent-status-modes` 扩档：新增「宽度档位切换后 tab 宽度=100/130/180、头像预算随档位变化、无重叠溢出」断言，全绿；verify-ledger 入库
- i18n scan 无缺 key；`check:ts` 无**新增**错误（仓库既有错误已用 stash A/B 确认为 baseline）
- 菜单里不再出现 `B ·` / `C ·` / `G ·` 字样（真机截图或 DOM 断言）

## 约束

- 工作区有其他 agent 的未提交改动（journal、verify-ledger、prototype 文件等），提交时**只暂存本任务文件**，ledger 用 `git update-index --cacheinfo` 分块暂存自己的行
- 原生 Electron 菜单不能画自定义视图（macOS 不支持菜单图标），因此预览必须走应用内浮层
- 遵守 Snorkeling loop 门链与 Trellis 流程；写码前跑 impact 分析
