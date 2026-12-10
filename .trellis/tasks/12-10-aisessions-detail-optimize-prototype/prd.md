# aisessions detail 界面优化（先落原型 HTML 再改码）

## Goal

优化 Session Detail 界面（`frontend/app/view/aisessions/session-detail.tsx`，3109 行）。**交付形式：先落入原型 HTML**——在 `design/prototypes/aisessions/` 下按 `PROCESS.md` 纪律新建原型目录（index.html + README.md 状态三行 + 镜像源），原型定稿后再实施改码。

## 现状证据（预调研）

- 镜像源：`frontend/app/view/aisessions/session-detail.tsx`（`SessionDetailPane`，:400 起；消息分桶 BucketHeaderRow/BucketGapRow :311/:365、工具调用卡 ToolCallCard :234、面板头 :2429）
- **已知未决项**：`design/prototypes/aisessions/session-detail-block-header/`（▲ 设计活跃）——双 Header 问题（块框头 30px + 详情头 46px = 76px chrome，块框头几乎全空），方案对比已出**未拍板**
- 相邻已落地：`session-detail-card-redesign/`（● 2026-12-03 悬浮卡同构化）、`aisessions-chat-redesign/`（▲ v2 现代 Agent Chat）
- 用户指令（2026-12-10 原话）：「还有 aisessions detail 界面的优化 落入原型html」

## 待定（需主人拍板后进原型）

优化方向候选（原型可多轴并做）：

1. **单 Header 融合**：消化 session-detail-block-header 的 A/B/C 方案（76px chrome → 一条）
2. **信息密度与分组**：消息分桶/日期 chip/工具卡视觉层级
3. **Composer 输入区**（对话重设计 v2 的落地衔接）
4. **滚动与长会话性能观感**（配合 4091457b 已落的 memo 优化）

## Acceptance Criteria

- [ ] 原型目录 `design/prototypes/aisessions/<新目录>/` 含 index.html + README.md（顶部三行：`▲ 设计活跃` + 镜像源 + 同步日期）
- [ ] index.html 逐字段对齐真实组件 DOM 结构/类名/文案，仅叠加「优化新增点」；暗/亮双主题（对齐仓库原型惯例）
- [ ] 每个优化点有「问题 → 方案」小节，可单独拍板采纳/否决
- [ ] 跑 `node project-docs/sync-audit/audit-sync.mjs` 对账通过

## 边界

- 本任务记录态：**不动真实组件代码、不 commit / 不 push**
- 原型定稿前不改 `session-detail.tsx`；实施另开工（或续用本任务）

## Notes

- 环境提醒：Trellis 脚本用 `python` 调（`python3` 是 WindowsApps 桩，静默 exit 49）
- 同日记录类任务：`12-10-overview-scrollbar-aesthetics`、`12-10-ai-completion-403-inferaia`
