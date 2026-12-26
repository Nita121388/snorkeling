# PROTOTYPE · Snorkeling ADE 联邦工程控制面（ade-control-plane）

> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/commontext/hub/hub-views.tsx, frontend/app/commontext/hub/hub-deck.tsx, frontend/app/commontext/hub/hub-model.ts, pkg/hub/types.go, pkg/hub/adapter_project.go, frontend/app/workspace/hero-hover-companion.tsx
> 对应设计书：design/plans/ade-control-plane-roadmap-and-handoff-2026-12-26.md
> 最后同步：2026-12-26

## 一句话

用 **Snorkeling 原生联邦工程控制面（ADE Control Plane）** 取代低效的静态 `loop/map.html`：
- **零手工孤儿**：基于 `touch` 路径白名单与 `.trellis/spec` 的 `paths:` 自动归属子系统，根治旧 `map.html` 中 78.7%（163/207）工作项沦为 `_orphan` 的问题；
- **正交双维保真**：完整展示 `loop` 的 7 道门状态（G1–G7 含 `drift` / 人门 / 机门）× `runState` × 实测数字证据，不再降维成 3.2px 红点；
- **联邦大一统**：作为 CommonText 联邦中枢（`hub:views`）的一等视图，打通 **工程作战台 / 能力地形图 / 统一审批牌桌 / 常用文本 SOP 弹药库 / 右侧 Hero Bot 自动唤醒**。

## 打开方式

零构建、零依赖，直接用浏览器打开 [index.html](file:///e:/code/snorkeling/design/prototypes/ade-control-plane/index.html) 即可完整交互。

## 推荐体验的 5 条核心闭环

1. **行动优先作战台**：顶部 5 张脉冲卡（等我拍板 / 待 G7 / 机器在跑 / S0-S1 阻断 / INBOX 分诊）点击即过滤；选中任意包在右侧固定抽屉 4 层穿透（门禁决策 / Trellis Spec / 常用文本模板注入 / LEDGER 台账）。
2. **模拟 Agent 撞人墙 → 牌桌拍板 → 自动唤醒 Hero**：点顶栏「⚡ 模拟 Agent 撞人墙」，切到 `🃏 审批牌桌` 按 `→`（或点击批准），观察原文件 Writeback Diff、审计链更新与右侧 Hero Bot `TriggerDispatcher` 自动唤醒。
3. **重构能力地形图**：切到 `🗺️ 能力地形图`，体验从 10 个子系统热力网格渐进钻取到功能点与近 30 天活跃演进（替代 158 行全铺 SVG）。
4. **常用文本升级为 ADE 弹药库**：切到 `📝 常用文本 × SOP`，切换绑定上下文工作项，观察 `{{item.id}}` / `{{item.touch}}` / `{{trellis.specs}}` 变量自动渲染，一键派发给 Hero；体验 Agent 自建待批模板卡的审批转正联动。
5. **INBOX 三选一分诊**：点顶部「📥 INBOX 待分诊」脉冲卡，体验 5 秒随手记原地转包 / 交给 Hero / 丢弃归档的零摩擦闭环。
