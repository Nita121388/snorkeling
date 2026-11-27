# Tab Agent 状态视觉对齐原型 G（hybrid 构图重构）

## 背景

设计原型 `design/prototypes/tabs-shell-launch/tab-agent-status/`（方案 G「状态轨 + 头像」，对应实现的 `hybrid` 模式）已部分落地为代码（`tabbadges.tsx` / `tab.scss`），但真机 CDP 注入实测显示构图严重偏离原型：

| 症状 | 实测证据（T1-01 实例，tab 130x24） |
|---|---|
| 头像栈顶出 Tab 顶边 | avatars y=1..17，Tab 顶边 y=5，上溢 4px |
| name 压在轨道上且溢出底边 | name y=17..30，Tab 底边 29 |
| 轨道与 close 重叠 | rail 402..510 与 close 494..514 交叠 |
| Tab 过矮装不下构图 | tab 24px（原型 38px） |

## 根因

1. 双定位系统打架：`tabbadges.tsx` `DefaultClassName` 用 Tailwind 工具类定位，`tab.scss` `.tab-badges--agent-hybrid` 想覆盖，层叠结果混杂。
2. `.tab-agent-rail` 嵌在 `.tab-badges` 里，宽度被徽章容器钳制；原型里 rail 是 `.tab-inner` 直接子元素横贯 Tab。
3. `.name` 绝对居中 + `:has()` 魔法偏移（删 `transform` 未补 `top`，组合覆盖不全）。
4. Tab 高度 24px 物理上放不下 16px 头像 + 11px 文字 + 3px 轨道。

## 需求（对齐原型 G 构图）

1. `.tab-inner` 改 flex 布局：`display:flex; align-items:center; gap:5px; padding:0 6px`；`.name` in-flow（`flex:1 1 auto; min-width:0` 左对齐 ellipsis）；删除全部 `:has()` 偏移规则。
2. 定位收口单一来源：`DefaultClassName` 去掉定位工具类，定位全部写进 `tab.scss`。
3. `.tab-agent-rail` 脱离徽章容器的宽度钳制：badges 容器 `position:static`，rail 绝对定位锚到 `.tab-inner`（横排）/ vtab 行（竖排），`left:6px; right:6px; bottom:0; height:3px`。
4. Tab 加高：tab-bar-wrapper 33px → 42px、tab-bar 27px → 35px、tab 24 → 32px（原型 42/38 的折中，用户已同意）。
5. close 改 in-flow（`visibility` 显隐），不再绝对定位遮挡徽章。
6. 垂直 Tab（vtab）复用同一组件，不回归（rail 锚到 vtab 行底部）。
7. 细节对齐原型：rail segment `min-width:2px`、gap 2px；avatars 16px、gap 2px；`+N` 9px mono。

## 验收判据（可机器判定）

- `tabbadges.test.tsx` 全绿（结构断言随新 DOM 调整）。
- vitest 相关用例（tabbadges / tab-agent-status-mode / tabinfo 等）全绿。
- 真机 CDP 注入测量：badges / name / rail / close 四元素两两不重叠，且全部落在 Tab 边界内；rail 宽度 ≈ tab 宽 - 12px。
- 三种模式（avatars / rail / hybrid）均无元素溢出 Tab。
- verify 台账入库一行。

## 范围

- `frontend/app/tab/tabbadges.tsx`、`frontend/app/tab/tab.scss`、`frontend/app/tab/tabbar.scss`（+ `tab.tsx` 如需）
- 不改数据链路（`agent-status-tab-aggregate` 不动）、不改配置键、不做 180px 宽度实验。
