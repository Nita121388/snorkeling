> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/tab/tab.scss, frontend/app/tab/tab.tsx, frontend/app/tab/tabbar.scss
> 最后同步：2026-12-15

# Tab 激活态辨识增强（INBOX 2026-12-11）

## 问题

应用里 Tab 的激活态与未激活态视觉差异不明显（用户有时分不清当前焦点在哪个 Tab）。
现状（`tab.scss` 的 `.tab.active`）只变两项：

- `.tab-inner` 背景 `rgb(main-text / 0.1)`（hover 是 `0.055`）
- `.name` 字重 500 → 600，颜色 secondary → main

在深色底（`#222`）上 `0.1` 的白色叠加只有约 `+8` 的亮度差，且只靠颜色一个维度。

## 提议

激活态用**多维度**变化（背景 + 字重 + 指示条 + 对比度），不只靠颜色。

| 方案 | 背景 | 边框/阴影 | 指示条 | 字重 | 评价 |
|---|---|---|---|---|---|
| 现状 | main-text 0.1 | — | — | 600 | 视觉差不足 |
| **A（推荐）** | `block-bg-solid` 实底 | 1px border + 轻阴影 | 底部 2px accent | 700 | 四维度同时变化，且在所有主题下都是"亮一层实底卡片"，最接近当前审美 |
| B | accent 16% 淡染 | accent 40% 边框 | 左侧 3px accent 竖条 | 700 | 最显眼，但小尺寸彩色底略重 |
| C | 不换底 | — | 底部 2px accent 线 | 700 | 最克制、浏览器 Tab 语法；黑白主题下 accent 是纯黑/纯白，指示条仍明显 |

## 文件

- `index.html` —— 自包含交互原型：四方案并排 + 四主题切换（dark / light / light2 / monochrome）+ 点击任一 Tab 切换选中位置（全方案同步）。

## 落地时要改的地方（等拍板后）

- `frontend/app/tab/tab.scss` 的 `.tab.active`（方案 A：`background` 换 `var(--block-bg-solid-color)`、加 `border`/`box-shadow`、`.name { font-weight: 700 }`、`.tab.active::after` 指示条）。
- 需复核：`body:not(.nohover) .tab.active:hover .tab-inner`（active+hover 分支也要对齐新样式，现状写死 `0.1`）。
- 需复核：`.tab.unopened-this-launch` 的灰度降调叠加在 active 上时的观感。
- 真机验证台：需要新建/复用 tab 栏 area，量 `getComputedStyle(active).backgroundColor` / `fontWeight` / `::after` 高度 + 四主题截图。
