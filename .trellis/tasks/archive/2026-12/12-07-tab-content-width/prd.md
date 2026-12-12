# Tab 宽度按内容分档：无 Agent 内容的 Tab 不再占满档位宽

## Goal

水平 Tab 栏落地「内容感知宽度」（用户 2026-12-07 选定的方案 A）：展示头像（avatars / hybrid 模式）的 Tab 保持所在宽度档位；没有任何 Agent 头像内容的 Tab 收窄一档，不再占满 130/180px 的空白。

## 背景

- 头像 + 状态轨样式（原型 G，commit ac675bb80）落地后，Tab 构图改为 name 左对齐 + 徽章右贴 + close 最右，空 Tab 的右侧空白变得显眼。
- 宽度算法内容无关：`tabbar.tsx` `setSizeAndPosition` 里 `idealTabWidth = clamp(可用空间 / Tab 数, 100, 档位上限)`，所有 Tab 一律同宽。
- 用户反馈：没有头像 + 状态轨的 Tab 也显示很宽，过多占用空间。
- 方案对比与决策存档：`docs/answers/Tab宽度优化-20261207-0946.html`（用户选定方案 A「内容感知宽度」）。

## Requirements

- 有头像内容的 Tab（`tab:agent-status-mode` ∈ {avatars, hybrid} 且该 Tab 的 Agent entries > 0）：宽度上限 = 所在档位上限（narrow 100 / standard 130 / wide 180）。
- 无头像内容的 Tab（含纯 rail 模式的全部 Tab——rail 是底部覆盖层，不需要宽度）：宽度上限降一档（narrow→100，standard→100，wide→130）。
- 空间不足时保持现有公平收缩行为：每个 Tab 在各自上限内按 `可用空间 / 基数` 收缩，下限仍为 100px（TabMinWidth）。
- Tab 获得/失去 Agent 头像内容、agent-status-mode 或 tab:width 档位切换时，布局立即重排，宽度变化带过渡动画不跳变。
- 拖拽换位、滚动边界、hover 展开等几何行为在分档宽度下仍然正确。
- 垂直 Tab 栏（vtabbar）行为不变。
- 名字超宽仍走既有 14 字截断 + CSS 省略号，不多截断正文。

## 不做什么

- 不做逐字实测的自适应宽度（measureText），只做档位内的二值分档。
- 不改 `tab:width` 配置的档位语义与默认值。
- 不改 MaxTabNameLength 截断策略。

## Acceptance Criteria

- [ ] `npx vitest run frontend/app/tab` 全绿，含新增的分档宽度纯函数与拖拽几何用例。
- [ ] `node scripts/run-task.mjs check:ts` 无新增错误（基线 62 条不变）。
- [x] 真机台 `tab-agent-status-modes`：用户 2026-12-07 明确豁免「不要进行真机验证 本机性能不足」。
      验证台已按新语义改写（`width-<mode>-content-tier` 断言），本机不跑，待性能恢复后补绿跑。

## 边界说明

- `frontend/app/tab/tabbarenv.ts` 需把 `tab:agent-status-mode` 加入 `getSettingsKeyAtom` 白名单，
  否则类型层拒绝该配置键（不在预估 touch 列表里，属于本包必需的一行类型修补）。

## 追加（2026-12-08，方案 A1 + B1，用户真机截图反馈）

第一轮落地后仍有两处不美观（用户 2026-12-08 截图佐证）：

- 无 Agent 的 Tab 固定 100px，短名 Tab（work / Data / 500）右侧仍大片空白 → 宽度要按名字实测。
- Tab 药丸 32px vs 左侧图标 22px，高低差 10px → 统一 24px。

### Requirements（追加）

- Tab 宽度 = 名字 canvas 实测宽 + 头像栈 + 徽标 + 固定 chrome（padding 12 + gap 5 + close 18 + 呼吸 8 = 43），
  clamp 到 [64, 内容档上限]。空间不足时按各自 fit 等比例收缩，下限 64px。
- 头像预算仍按档位（1/2/4），超出折叠成 +N（占 20px）；传统徽标（flag / 未读点）占 18px。
- Tab 药丸、左侧/右侧图标按钮、工作区选择器、＋ 按钮、「更多」统一 24px 高、距容器底 4px；
  Tab 栏容器 42→36px（`.tab-bar` 35→24 + `margin-bottom` 4）。
- 头像 16px、状态轨 3px 在 24px 药丸内仍不重叠；垂直 Tab 栏不变。

### Acceptance Criteria（追加）

- [ ] `npx vitest run frontend/app/tab` 全绿，含 `resolveTabFittedWidth` 矩阵与 24px 高度的编译 SCSS 契约。
- [ ] `node scripts/run-task.mjs check:ts` 基线 62 条不变，0 条落在改动文件。
- [x] 真机台继续豁免（nita 2026-12-07/08：本机性能不足）；验证台宽度断言已改为区间语义。
