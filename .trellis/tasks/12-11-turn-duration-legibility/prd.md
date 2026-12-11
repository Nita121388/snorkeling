> **Confirmed: 2026-12-11 @nita**

# 轮内时长段条不可读修复（F-1211）

## Goal

会话详情里 F-1210 落地的「轮内运行时长段条」当前**传递不了任何信息**：4px 高、think/reply 只差透明度（同一 accent 绿），纯问答轮整条渲染成一根均匀暗绿细线。本包让这条段条**一眼能分出 think / tool / reply / idle**，并把每段时长从「只能 hover 整条」改为「逐段可读」。

## 现状证据（像素实测，2026-12-11 09:5x）

nita 截图（会话详情，红框标出段条）逐列取样：

- 段条几何：`y=418–421`，即 **4px 高**（与 `.turn-duration-row { height: 4px }` 一致）
- 颜色：`x=68–1104` 全宽**同一个值 `(55,97,46)`**，只有 91/177/641/894 处 1px 的缝
- 反推配色：`(55,97,46) ≈ color-mix(in srgb, #58C142 40%, #212221)` = **纯 think 段**（`--accent-color` 40%）
- 结论：DOM 里 5 个段全部同色同透明度 → 视觉上是一条均匀细线，`title` 是唯一信息通道

## 做什么

### 1. 分色（只用主题 token，G5 硬约束）

`frontend/app/view/aisessions/turn-duration-row.scss`：

| 段 | 现在 | 改成 | 语义 |
|---|---|---|---|
| think | `--accent-color` 40% | `--agent-working-color` 45%（蓝） | 模型往返（含网络/API 延迟，title 带 ≈） |
| tool | `--text-secondary` 45%（灰） | `--warning-color` 60%（橙） | 工具外部执行 |
| reply | `--accent-color` 100% | 不变（绿实心） | 本轮产出 |
| idle | 斜纹 | 不变 | 用户走开 |
| merged | `--text-secondary` 25% | 不变 | >60 段收敛产物 |

### 2. 几何

- 段条高度 `4px → 7px`（仍低于消息行高，不抢视觉主体）
- 段间缝 `gap: 1px → 2px`，单段 `min-width: 2px → 3px`

### 3. 段级 title（把 hover 信息下沉到每一段）

`turn-duration-row.tsx`：每个 `.turn-duration-row__segment` 增加 `title` = 该段 kind + 时长（think 带 `≈` 前缀，复用既有 i18n key `aisessions:turnDuration.*`，**不新增 i18n 条目**）；根节点 `aria-label` 聚合文案保持不变。

**不做什么**：不动挂载位置、不动 `turn-segments.ts` 计算口径、不加图例块（避免动详情头部布局）、不改数据层。

## 验收判据（v2，2026-12-11 @nita 会话指示「不要真机验证 本机性能不足」→ 真机台改为离线可判定）

- [x] `npx vitest run frontend/app/view/aisessions/turn-duration-row.dom.test.tsx && echo TDR_DOM_OK` → `TDR_DOM_OK` ✅ 2026-12-11（6/6）
- [x] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62` ✅ 2026-12-11
- [x] `node scripts/verify/aisessions-turn-duration/check-legibility-offline.mjs && echo TDR_OFFLINE_OK` → `TDR_OFFLINE_OK` ✅ 2026-12-11（9/9；红绿对照：旧样式 8 项红 → 新样式全绿，loop/red/F-1211-turn-duration-legibility-v2-g2.txt；queue prove 三判据全绿）

**真机探针已写但不在本包判据内**：`verify.mjs` 新增的 4 条（seg-hue-distinct / bar-height-readable / segment-title-present / idle-striped-vs-solid）留待有富余的机器或 G7 复核时跑（nita 2026-12-11：本机性能不足，不起真机实例）。

## 回滚

纯视觉 + title 属性，无数据/逻辑变更；单 commit revert 即回旧样式。

## 上游

- F-1210（`8d649078d`）的 G7 人验反馈：nita 2026-12-11「完全看不出来有什么用」→ 判不通过
- 口径来源：`.trellis/tasks/12-10-aisessions-turn-duration/prd.md`
