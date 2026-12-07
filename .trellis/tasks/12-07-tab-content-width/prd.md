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
