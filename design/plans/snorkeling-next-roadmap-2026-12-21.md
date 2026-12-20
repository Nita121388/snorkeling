# Snorkeling 下一阶段演进蓝图与创新规划（2026-12-21）

> 立足目标：**让 Snorkeling 从“多 Agent 终端工作台”进化为“常驻 Hero Bot × 联邦数据驱动中枢”的个人 AI 操作系统**。
> 截至 2026-12-21，底层双核（Hero Bot 无头续接 + CommonText 联邦多视图中枢 + `wsh hub` / `agent doctor` / `session tail` + 无头自动鉴权）已全部贯通。本蓝图规划接下来最具杠杆效应的四大创新与工程主线。

---

## 一、核心创新方向（产品级跃迁）

### 1. 🌅 每日晨报与“跨仓脉冲”仪式（Ambient Multi-Repo Pulse）
- **痛点**：你同时推进多个代码仓库（Snorkeling / LiCA / Loop / 个人项目），每天早上需要切 4 个目录看各自的 `INBOX.md`、昨夜 agent 跑完的会话和遗留风险。
- **创新方案**：
  - 利用本轮已落地的 **无头定时任务自动注入 `observe+data` Token** + **`wsh hub list`** + **`wsh session tail`**，内置一个「晨间值班 Hero（Steward）」模板：
  - 每天 06:50 自动无头唤醒 → 扫描所有已挂载项目源的 `INBOX.md`、`git status` 与昨夜结束的会话尾部 → 生成 1 张结构化 `Daily Briefing` 汇总卡 + 若干低风险可批提案卡，推入 CommonText **🃏 审批牌桌**。
  - 你早上泡杯咖啡，花 90 秒在牌桌右划「准了」/左划「驳回」，批完的条目通过 `TriggerDispatcher` 自动唤醒对应 Hero 开始白天的活。

### 2. 🕸️ 声明式会话依赖编排（Session DAG：`wait → trigger → handoff`）
- **对应需求**：`INBOX.md` L53（「等 27486e8e 会话开发完再发版」）。
- **创新方案**：
  - 本轮已在 `SessionWaitResult` 增量补齐标准 `outcome`（`done / matched / timed-out / cancelled`）与 `reason`，并新增 `wsh agent run wait <runId>`。
  - 下一步在 `pkg/sessionwatch` 上挂接轻量 **DAG 触发器表**（`when: session=<id> reaches outcome=done → then: hub.dispatch(hero=release-steward, prompt=...)`）：
    - 等待逻辑托管在 `wavesrv` 进程内（不依赖上游发起进程存活）；
    - 自动复用 Phase 4 的 `TriggerDispatcher` 防乒乓冷却与幂等键；
    - 失败（`error/aborted/timed-out`）时自动生成一张高风险审批卡发给人类，绝不盲目发版。

### 3. 🧩 Agent 自建数据视图（`hub:views` Schema Registry，先审后挂）
- **对应需求**：你提出的“CommonText 支持数据驱动扩展，支持 Agent 建立与驱动”。
- **创新方案**：
  - Phase 4 已实现 `type=schema_mount`（Agent 提议挂载新项目源 → 进牌桌人审 → 写入 `hub:sources`）。
  - 下一步把同一套先审后挂机制推广到 **视图声明 `type=view_mount`**：
    - 任何 Hero 可通过 `wsh hub propose-view --id release-gates --filter 'type=gate&status=pending' --layout deck|table|kanban` 提议新建自定义视图；
    - 人类在审批牌桌一键批准后，写入 `settings.json` 的 `"hub:views"`，CommonText 顶栏立刻动态多出该数据视图标签页，彻底实现「零改前端代码即可由 Agent 扩展业务视图」。

### 4. 🔄 Hero Bot 记忆自动蒸馏闭环（Bot Thread → `MEMORY/inbox.md`）
- **创新方案**：
  - 当前 Hero Bot 对话保存在 `<WaveDataDir>/hero-threads/<id>.json`（最近 24 轮）。
  - 当线程满 20 轮或用户点「新对话」重置时，可选触发一次低成本轻量模型摘要，把长期偏好/决策提炼为 1 条 `MEMORY/inbox.md` 提案，进入 Hub 审批牌桌——人划一下「准了」即沉淀进 Hero 永久档案，实现 **“聊完即忘的临时会话” 到 “越用越懂你的常驻数字伙伴”** 的跃迁。

---

## 二、既有积压工程架构规划（对应 `INBOX.md` 未闭环项）

### 3. 📂 文件打开逻辑统一策略（`INBOX.md` L50）
- **现状碎片**：终端路径链接、AI 面板链接、Files 树预览、编辑器打开方式各自判断二进制/编码/默认程序，遇到大文件或非 UTF-8 文件易出现乱码或静默无响应。
- **统一决策表（Single Open Resolver）**：
  1. 探测前 8 KiB 字节（NUL 占比 + UTF-8/GBK 置信度 + 文件体积阈值 5 MiB）；
  2. 明确分 4 档策略：`preview-rich`（Markdown/图片/PDF/SVG）｜`preview-text`（代码/日志，超 5 MiB 自动走只读尾部窗口）｜`external-default`（二进制/Office/音视频，系统默认程序打开）｜`ask-user`（编码存疑或后缀未知，弹轻选单记住偏好）；
  3. 终端 OSC 8 链接与 Files 块共用同一套 resolver。

### 4. 🧱 Block 跨 Agent 精准移动 & 原地新建并组（`INBOX.md` L51 & L52）
- **精确落位（L51）**：在 `MoveBlockToTab` RPC 补可选目标参数 `{ targetTabId, targetGroupBlockId?, insertIndex? }`，支持拖拽或 `wsh block move <id> --tab <name> --join <groupId> --index <n>`。
- **原地并组（L52）**：在单 Agent TUI 块头栏加 `+ 同组新建 Agent` 按钮，直接调用 `CreateBlock` + `joinInlineGroup(currentBlockId)`，跳过「先在旁边开块再拖进去合组」两步操作。

### 5. ⚡ AI Sessions 索引下一阶段性能规划（W3-2 后续 + 测试完全隔离）
- **FTS5 Trigram 预筛选 + Go 精确二次校验**：解决无命中全文检索仍需 8s 全表扫描的尾延迟，保留 14 例 Unicode/CJK parity 锁死零假阴性。
- **`pkg/aisessions` `TestMain` HOME 级隔离**：把 R51 在 `aisessionsservice` 跑通的 `TestMain` 隔离策略复制到 `pkg/aisessions`，根治新增测试用例偶发扫真实开发机目录的风险。
- **在线 VACUUM 维护窗口**：W3-2 Phase A 释放了约 589 MB freelist，可在设置「数据位置」页新增「压缩索引库（VACUUM）」按钮，由用户在空闲窗口一键回收磁盘空间。

---

## 三、推荐实施节奏（接下来 3 个迭代）

| 迭代 | 主题 | 预期产出 |
|---|---|---|
| **v0.0.157** | 编排闭环 + `nblk` & 恢复选 Tab | `agentrun` 区分 `turn_idle`/`agent_idle`、应用 `nblk.mjs` fail-fast、GUI 恢复选 Tab、`hub:views` 视图提案 |
| **v0.0.158** | 晨报 Hero + 会话 DAG | 06:50 跨仓脉冲定时模板、`sessionwatch` DAG 触发器、Bot 重置自动蒸馏提案 |
| **v0.0.159** | 体验与底层打磨 | 统一文件打开策略、Block 原地并组、FTS5 Trigram 预筛选与一键 VACUUM |
