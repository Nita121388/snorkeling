# Hero GUI 弹窗 2 期合并方案与实现记录（L56 / L57 / L58 / L60 / L62）

- 日期：2026-12-26
- 关联 INBOX：`loop/INBOX.md` L56、L57、L58、L60、L62
- 目标：零后端新增 RPC，复用现有 `SessionLiveCommand`、`AgentRunListCommand`、`broadcastBlockJumpSignal` 与 `localStorage`，一次性打通 Hero 列表与悬浮伴侣面板的运行态可见性、使用频率排序、尺寸记忆和关联会话卡片 Tab。

## 设计决策

1. **L56 — 按使用次数排序**
   - 键：`hero.picker.usageCounts.v1`、`hero.picker.sortByUsage.v1`（默认开启，按启动次数降序、平局保持名册原序）
   - 交互：Hero 列表标题栏提供「按常用 / 默认顺序」切换按钮；每次从弹窗启动 TUI 时自增该 Hero 计数。
2. **L57 — 不默认钉住 + 拖拽改大小并记住 + 运行中 Emoji 方块条**
   - `manualPinned` 默认始终为 `false`（仅在手动点击图钉或 Bot 正在输出时 `autoPinned`）
   - 伴侣面板左侧边角提供拖拽手柄，范围钳制 `320..680 × 360..780`，持久化至 `hero.hover.panelSize.v1`，双击重置 `420×560`
   - 选择器列表上方渲染「运行中」Emoji 方块条，展示有活跃 TUI 会话或运行中 headless `agentrun` 的 Hero（emoji + 状态圆点 + 计数），点击即选中并展开伴侣面板
3. **L58 — Hero 列表行运行态指示**
   - 与上述方块条共用纯函数 `buildHeroRunningIndex`：优先按 `card.props.hero.value === heroId`、其次按 `projectpath` 末尾匹配 `/<heroId>`；`agentrun` 按 `run.heroId` 或 `projectPath` 匹配，并按 `runid` 去重避免重复计数
   - 列表中每行显示绿色脉冲点（working）或静默点（idle）+ 数量徽章
4. **L60 — 伴侣面板显示活动 TUI 块并支持跳转**
   - 当选中 Hero 有匹配的活动 `SessionLiveRecord` 时，在头部下方渲染紧凑「运行中 TUI」条，点击即调用 `broadcastBlockJumpSignal(tabId, blockId)` + `setActiveTab(tabId)` 跳到对应块
5. **L62 — 伴侣面板新增「会话」Tab（Agent Card 形态）**
   - 伴侣面板 Tab 扩展为 `对话 / 审批 / 通知 / 会话`
   - 「会话」Tab 以紧凑卡片列表合并展示关联的 live TUI 会话与 headless `agentrun`（标题、状态徽章、provider/无头标签、轮次、跳转按钮）

## 验证方式（免真机）

- 纯函数单测：`frontend/app/workspace/hero-launch.test.ts`（排序稳定性、尺寸钳制、运行索引去重与匹配）
- 组件 DOM 测试：`frontend/app/workspace/hero-hover-companion.dom.test.tsx`（默认未钉住、拖拽手柄与尺寸记忆、运行中方块条与行指示、活动 TUI 跳转回调、会话 Tab 卡片渲染）
- `npm run i18n:check` 与 `npx tsc --noEmit`（≤ 62 基线）
