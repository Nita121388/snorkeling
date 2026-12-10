# 定位到块高亮不挡交互

## 背景

Overview 看板卡片上的「定位到块」(`onJumpCard` → `jumpToOverviewBlock`) 跳转到目标 Block 后，
目标 Block 会叠加高亮态：

- 蓝色边框 + `bg-blue-500/10` 半透明遮罩
- 中央 48px `location-crosshairs` 图标（50% 透明度）
- 持续时长：同 tab 1200ms；跨 tab 2600ms（`HighlightTtlMs`，要覆盖 storage 信号送达 + 主进程切 view）

问题：`frontend/app/block/block.scss` 中 `.block-mask.show-block-mask { pointer-events: auto; }`
使遮罩在高亮存续期间接管鼠标事件，用户跳过去后 1.2~2.6 秒内无法点击/操作目标 Block——
原本定位就是要立刻操作它，结果只能干等高亮散掉。

## 需求

1. 「定位到块」的高亮必须保留（视觉反馈仍要能告诉用户块在哪）。
2. 高亮存续期间不得阻塞对目标 Block 的鼠标交互（点击、选择、输入）。
3. `isLayoutMode`（control+shift 按住显示块号）时的遮罩行为不得改变。
4. 跨 tab 的时长（2600ms）保留：用户切过来时高亮仍在，是刻意设计。

## 验收标准（可机器判定）

1. `block.scss` 中高亮态（`.block-mask.show-block-mask`）不设置 `pointer-events: auto`；
   布局模式块号遮罩仍保留 `pointer-events: auto`（命令 → 期望输出：grep 断言）。
2. `npx vitest run frontend/app/session-overview/overview-board-jump.test.tsx frontend/app/block/block-jump-signal.test.ts` 全绿。
3. 新增 DOM 回归：高亮态遮罩存在但不可接收指针事件（校验样式/类名分离，见实现）。
4. `npm run lint` / `npx tsc --noEmit` 对改动文件无新增错误。

## 非目标

- 不缩短高亮时长（保留 1200ms / 2600ms）。
- 不改 aipanel `aitooluse.tsx` 的高亮调用时长。
