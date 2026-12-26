# Hero GUI 弹窗与联动套件 × 并发上限修复 — 详细设计与开发交接（2026-12-25）

> 状态：▲ 设计活跃（未实现）
> 镜像源：`frontend/app/workspace/hero-launch-window.tsx`, `frontend/app/workspace/hero-hover-companion.tsx`, `frontend/app/workspace/hero-launch.ts`, `frontend/app/view/hero/hero-bot-chat.tsx`, `frontend/app/view/hero/hero.tsx`, `frontend/app/modals/hero-roster-modal.tsx`, `frontend/app/store/hero-roster.ts`, `pkg/service/aisessionsservice/aisessionsservice.go`, `pkg/agentrun/manager.go`, `pkg/agentrun/types.go`, `pkg/wshrpc/wshserver/herobot.go`, `pkg/hub/adapter_project.go`
> 对应原型：`design/prototypes/hero/hero-hover-ux/`（待按本稿 §3 同步迭代）
> 关联 INBOX：`L56`, `L57`, `L58`, `L59`, `L60`, `L61`, `L62`, `L63`, `L64`, `L67`

本稿统筹全部 Hero GUI / 并发 / 通信 INBOX 条目，全部根因均已对照 HEAD `501258044` 逐行核验，并拆分为 **Pack H1–H4** 供其他 Agent 按白名单直接取件。

---

## 1. 现状代码根因取证（已核实，接手无需重查）

| INBOX | 精确位置（`file:line`） | 已验证根因 / 现状 |
|---|---|---|
| **L63** 钉住按钮改图标 | `frontend/app/workspace/hero-hover-companion.tsx:289-309` | 按钮正文渲染纯文字 `{isPinnedVisual ? t("...pinned") : t("...pin")}`（「钉住/已钉住」），挤占头部宽度。已具备 `aria-pressed={isPinnedVisual}` 与双态 `title`。 |
| **L61** 发送框过小 & 不支持贴图 | `frontend/app/view/hero/hero-bot-chat.tsx:456-474` | `<textarea rows={isCompact ? 1 : 2}>`，compact 态写死 `max-h-[84px]`，**无自适应高度逻辑、无 `onPaste` 处理器**。仓内已有可复用粘贴管线：`frontend/app/commontext/commontext-paste-image.ts`（`overview-card-send-panel.tsx:664` 与 `overview-add-agent-modal.tsx:198` 已接入）。 |
| **L59** 升格/续接 TUI 疑似新建 | `frontend/app/workspace/hero-hover-companion.tsx:180-201` 与 `frontend/app/view/hero/hero.tsx:260-266` | **两条静默回退路径**：① `botSession == null` 时直接调 `onFallbackLaunchTui()`（开全新 TUI）；② `AgentResumeCommand` 抛错时 `catch` 仅 `console.warn` 并立刻回退全新 launch。用户肉眼无法区分「成功续接」与「静默新建」。后端 `herobot.go:122,163,175` 已正确回传 `LastSessionID`。 |
| **L64** `E_CONCURRENCY_LIMIT (6)` | `pkg/agentrun/types.go:80` + `pkg/agentrun/manager.go:216-226` | `DefaultMaxConcurrentRuns = 6`，且 `Start()` 统计 `if r.State != StateClosed { active++ }`——**把早已处于 `StateIdle` 的常驻 Hero Bot 热进程也算进了并发配额！** 打开/聊过 6 个不同 Hero 后，给第 7 个发消息必然报错 `max concurrent headless runs (6) reached`。 |
| **L58** Hero 列表无运行态 | `pkg/service/aisessionsservice/aisessionsservice.go:88,124,178` + `frontend/app/workspace/hero-launch.ts` | `loadHeroRoster()`（TTL 5s）只读静态 `hero.json`，`HeroSummary` 仅含身份/模型字段，无运行态；但会话侧已通过 `HeroPropertyKey = "hero"` 关联 hero ID。 |
| **L60** 面板看不到运行中 TUI 块 | `frontend/app/workspace/hero-hover-companion.tsx` + `frontend/app/view/hero/hero.tsx` | 顶部状态条只反映无头 `agentrun` 状态（`HeroBotChatPanel`），未查询/展示工作区中属于该 `heroId` 的活动 Agent TUI Block，无法一键跳到正在跑的终端块。 |
| **L62** Hero GUI 弹窗无会话 Tab | `frontend/app/view/hero/hero.tsx:272-402` + `aisessionsservice.go:988-1003` | `HeroView` 详情体为单列固定堆叠（聊天 + 容量 + 待批 + Charter），无 Tab；`HeroOverviewEntry` 无会话列表。参照物为 `frontend/app/modals/agentcardmodal.tsx`。 |
| **L57** 弹窗不默认钉住 / 可改大小 / 运行中方块条 | `frontend/app/workspace/hero-launch-window.tsx:123-125,191-193,267,340` | `manualPinned` 初值已为 `false`，但：① `companionOpen` 初值 `true` 且 `hero-bot-chat.tsx:185` 在 `focused \|\| draft !== "" \|\| sending \|\| isRunning` 时触发 `autoPinned = true`（一旦聚焦输入框或 Hero 在跑就黏住）；② `panel-a` 宽高硬编码 `w-[min(420px,calc(100vw-436px))] h-[min(74vh,560px)]`，`picker-a` 硬编码 `w-[400px]`，无拖拽改大小与 `localStorage` 记忆；③ 列表上方无「运行中 Hero emoji 方块条」。 |
| **L56** widget Hero 列表按使用次数排序 | `frontend/app/workspace/hero-launch-window.tsx:469` | 名册按后端返回顺序渲染，无使用次数统计与排序切换（推荐/使用次数/名称）。 |
| **L67** 不 `@hero` 也能通信 | `pkg/hub/adapter_project.go:20,223,283` | 当前仅 `INBOX.md` / Hub 文本解析依赖正则 `@([a-zA-Z0-9_-]+)` 路由归属 Hero；其他入口（`HeroBotChat`、`wsh hero`、`wsh agent run`）已支持显式 `heroId`。 |

---

## 2. 分包设计与实现契约

### Pack H1（P0 · 止痛快修包，零架构争议，可立即开工）

覆盖：**L63 + L61（便宜层）+ L59 + L64**

#### 2.1 L63：钉住按钮去文字改图标
- `hero-hover-companion.tsx:289-309`：按钮内容改为图标 `<i className="fa fa-solid fa-thumbtack text-[11px]" />`（或未钉住态微旋转 `-rotate-45`、已钉住态竖直 + `border-accent/50 bg-accent/15 text-accent`），保留 `aria-pressed={isPinnedVisual}` 与 `aria-label` / `title` 双态提示。
- 尺寸固定 `h-6 w-6`，与右侧「打开详情」「关闭」图标按钮完全对齐。

#### 2.2 L61：Hero Bot 发送框自适应增高（+ 可选图片粘贴方案）
- **第一层（必做，零后端改动）**：
  - `hero-bot-chat.tsx` 为 `<textarea>` 接入轻量 `useEffect` 自适应高度：按 `scrollHeight` 动态调整 `height`，`compact` 态 `min-h-[34px] max-h-[160px]`，`full` 态 `min-h-[48px] max-h-[240px]`，超限内部滚动；清空 `draft` 时自动缩回最小高度。
  - 若 `isCompact` 且当前草稿超过 2 行，保留流畅滚动与 Shift+Enter 换行。
- **第二层（图片粘贴，待用户确认是否走「落盘路径引用」还是「base64 多模态透传」）**：
  - **推荐方案 A（轻量复用，低风险）**：直接复用 `frontend/app/commontext/commontext-paste-image.ts` 把粘贴图片落盘到 `<WaveDataDir>/hero-chat-images/waveterm_paste_<ts>_<rand>.<ext>`，往输入框插入路径/Markdown 引用（兼容所有 agent 源，无需改 `HeroChatSendRequest` 协议）。
  - 方案 B（原生多模态）：扩展 `HeroChatSendRequest` 增 `Images []ImageAttachment` 并透传至 `agentrun` → `chat.Session`（仅支持 `SupportsImages == true` 的源如 pi/claude，antigravity/opencode 不支持）。

#### 2.3 L59：Hero Bot 升格/续接 TUI 禁用静默回退
- **原则**：宁可失败可见，绝不偷偷开新会话冒充续接。
- `hero-hover-companion.tsx:180-201` 与 `hero.tsx:260-266` 统一改为：
  1. `botSession == null` 时：**隐藏或禁用「升格 TUI」按钮**（提示「当前无 Bot 会话，请点右侧『上台』新建 TUI」），绝不悄悄调 `onFallbackLaunchTui()`。
  2. `AgentResumeCommand` 抛错时：**不自动 fallback 新建**；在面板顶部/错误条展示明确错误原因 + 两个显式按钮：「重试续接」/「改为新建 TUI 会话」。
  3. 成功时：记录轻量 system notice（`已续接会话 #<shortId>`）后再按需要关闭浮层。

#### 2.4 L64：`E_CONCURRENCY_LIMIT` 根因修复（区分「在跑」与「空闲热进程」）
- **核心问题**：`manager.go:219` 统计 `r.State != StateClosed`，导致早已完成回合、停在 `StateIdle` 等待下一句的 Hero Bot 热线程占死并发槽位。
- **推荐方案（双层防护，零破坏）**：
  1. **语义修正**：并发配额 `MaxConcurrent` 仅计入**真正活跃运行中**的 run（`StateQueued` / `StateSending` / `StateStreaming`）——或引入独立 `MaxResidentSessions`（默认 `16`），当总驻留 `!= StateClosed` 达上限时，按 LRU **自动优雅回收最久未活动的 `StateIdle`（且无 attach 观察者）run**，释放子进程后再启动新 run！
  2. **可配置化**：在 `pkg/wconfig/settingsconfig.go` 预留 `agentrun:maxconcurrent`（默认提高至 `10`，并允许用户设 `1..32`）与 `agentrun:maxresident`（默认 `16`）。
  3. **错误提示改善**：真撞并发上限时，错误消息附上当前占用列表（runId/heroId/state），便于排障。
- **注意**：改动前务必保留 `TestAgentRun_ConcurrencyLimit` 语义（通过测试构造真正 `StateSending`/`StateStreaming` 占用，并新增 `TestAgentRun_EvictsIdleBeforeRejecting`）。

- **Pack H1 `touch` 白名单**：
  - `frontend/app/workspace/hero-hover-companion.tsx` + `.dom.test.tsx`
  - `frontend/app/view/hero/hero-bot-chat.tsx` + `.dom.test.tsx`
  - `frontend/app/view/hero/hero.tsx` + `hero-view.dom.test.tsx`
  - `pkg/agentrun/types.go` + `manager.go` + `agentrun_test.go`
  - `frontend/i18n/locales/{en,zh}/{workspace,hero}.json`
- **Pack H1 验收判据**：
  1. `go test ./pkg/agentrun/...` 全绿，含「6 个 `StateIdle` 驻留时启动第 7 个 run 成功 / LRU 回收最老 idle」。
  2. `npx vitest run frontend/app/workspace/hero-hover-companion.dom.test.tsx frontend/app/view/hero/` 全绿：钉住按钮无文字仅图标 + `aria-pressed`；`resumeTui` 抛错时不自动调 `onFallbackLaunchTui` 而显示错误与显式确认；textarea 随多行输入动态增高。
  3. `npm run i18n:check` allowlist 外 0 / parity 0。

---

### Pack H2（P1 · Hero 运行态全链路可见：L58 + L60 + L57 运行中方块条）

#### 2.1 运行态统一判定口径（单一真理源）
定义一个 Hero 为「运行中（`running`）」满足以下**任一**条件：
1. **有活动无头 Run**：`agentrun.Manager` 存在 `run.HeroID == hero.ID && run.State ∈ {queued, sending, streaming}`；
2. **有活动 TUI Block**：当前工作区打开的 Block 中存在 `meta["hero:id"] == hero.ID`（或 session props `hero == hero.ID`）且 `agentstatus ∈ {working, waiting_approval, waiting_user}`；
3. **有活跃会话（次级态 `active`）**：存在关联 TUI Block 但处于 `idle`/`done`（区分「正在跑」与「挂着待命」）。

#### 2.2 后端增量字段（全部向后兼容 additive）
- `pkg/service/aisessionsservice/aisessionsservice.go` `HeroSummary` 增量字段：
  ```go
  ActiveRunCount   int      `json:"activeRunCount,omitempty"`   // 无头 running 数
  ActiveBlockCount int      `json:"activeBlockCount,omitempty"` // 工作区已打开关联块数
  RunState         string   `json:"runState,omitempty"`         // "running" | "waiting" | "idle" | ""
  ActiveBlockIDs   []string `json:"activeBlockIds,omitempty"`   // 可直接跳转 focusBlock
  ```
- 前端 **同时** 支持本地块原子聚合（`block.meta` 扫出实时 `hero:id` + `agentstatus`）与 `HeroRoster` 返回的 `activeRunCount` / `runState` 合并——确保切状态时 **零延迟、零轮询风暴**。
- **重要前置核查**：建 TUI 块时（`hero-launch.ts` `buildHeroLaunchBlockDef`）确认是否已写入 `meta["hero:id"] = hero.id`；若只写了 `cwd` 未写显式 `hero:id`，则在 `buildHeroLaunchBlockDef` 补写 `hero:id`（并兼容旧块按 `heroRoot/<id>` 路径前缀推断）。

#### 2.3 UI 呈现
1. **运行中 Hero Emoji 方块条（L57）**：在 `hero-launch-window.tsx`「选择 Hero 列表」**正上方**渲染紧凑横向方块条（仅当存在 `running` / `waiting` / 有打开块 Hero 时显示）：
   - 每个方块显示：**Hero Emoji + 状态圆点/描边**（蓝脉动=running、黄=waiting_approval/user、绿=idle 在线）；`title` 显示 `名称 · 态 · N 个会话`；
   - 点击方块 = 直接选中该 Hero 并打开/切到其 `panel-a`（或双击聚焦对应 TUI 块）。
2. **Hero 列表行指示器（L58）**：在 `hero-launch-window.tsx`、`hero-roster-modal.tsx`、`hero.tsx` 左侧列表的每个 Hero 行统一复用小组件 `<HeroRunningIndicator />`（状态点 + 可选计数）。
3. **Hero 详情 / 悬浮面板显示运行中 TUI 块（L60）**：在 `hero-hover-companion.tsx` 头部下方（或「会话」Tab 内置顶条）与 `hero.tsx` 头部下方增加紧凑条：「运行中终端：`<emoji> <tab名/短id> [状态]` → `跳转`」（调 `focusBlock(blockId)`）。

- **Pack H2 `touch` 白名单**：
  - `pkg/service/aisessionsservice/aisessionsservice.go` + test
  - `frontend/app/workspace/hero-launch.ts` + `hero-launch-window.tsx`
  - `frontend/app/workspace/hero-hover-companion.tsx`
  - `frontend/app/modals/hero-roster-modal.tsx`
  - `frontend/app/view/hero/hero.tsx`
  - `frontend/i18n/locales/{en,zh}/{workspace,hero}.json`
- **Pack H2 验收判据**：
  1. `go test ./pkg/service/aisessionsservice/...` 新增测试验证 `HeroSummary` 正确汇总 `activeRunCount` / `runState`。
  2. Vitest 契约验证：有 1 个 `running` 和 1 个 `waiting` Hero 时，列表上方方块条精准渲染 2 个 emoji 方块，点击切换到对应 Hero；无运行中 Hero 时方块条不占位。
  3. 面板中点击活动 TUI 块「跳转」触发 `focusBlock(blockId)`。

---

### Pack H3（P1 · Hero GUI 弹窗尺寸持久化 + 使用次数排序 + 会话列表 Tab：L56 + L57 + L62）

#### 3.1 原型先审（若用户要求）
- 先更新 `design/prototypes/hero/hero-hover-ux/`（新增方案迭代视图：不默认钉住 + 左边缘/底边缘拖拽缩放手柄 + 运行中 emoji 方块条 + 列表排序下拉 + 会话列表 Tab 卡片）。

#### 3.2 弹窗拖拽改大小并记住大小（L57）
- 新增轻量 Hook `usePersistedPanelSize(storageKey, defaults, bounds)`（参照 `frontend/app/commontext/commontext-editor-size.ts` 模式，存 `localStorage`）：
  - `hero.companion.panelSize`：`{ width, height }`，默认 `420 × 560`，约束 `min 320×360`、`max min(760, vw-440) × min(85vh, vh-80)`；
  - `hero.picker.panelSize`：可选 `{ width }`，默认 `400`，约束 `320..560`。
- 拖拽手柄：`panel-a` 左侧边缘（向左拖加宽）+ 底边缘（向下拖加高）+ 左下角斜向手柄；拖拽中禁用 `pointerLeave` 自动关闭（防止拖出面板瞬间闪关！），松手即落盘。
- 窄屏回退：视口变化导致记忆宽度超屏时**仅 clamp 渲染尺寸，不覆盖用户宽屏偏好**。

#### 3.3 「不默认钉住」交互收敛（L57）
- 确认默认策略（**待用户拍板，见回复问题**）：
  - **推荐**：打开浮窗时 `manualPinned = false`；**仅在「输入框非空草稿」或「手动点击 📌」或「流式生成中」时 `autoPinned = true`**——移出纯 `focused` 即永久钉住的黏滞感（或保留 focus 防误关但移开失焦立即解除），且关闭面板清空 `autoPinned`。

#### 3.4 Widget Hero 列表按使用次数排序（L56）
- **统计口径**：
  - 轻量方案（推荐起步）：`localStorage` 记录 `hero.usageStats`（`Record<heroId, { count: number; lastUsedAt: number }>`），每次用户点击上台 TUI 或发送 Bot 消息时 `+1`；
  - 可选增强：后端统计 `ai_sessions` 按 `hero` 属性聚合的历史会话数作为初始权重（解决换机/清缓存归零）。
- **UI**：`hero-launch-window.tsx` 列表标题栏右侧增加微型排序切换：`默认` / `常用`（`count desc, lastUsedAt desc`）/ `名称`；记住用户上次选择（`hero.picker.sortMode`）。

#### 3.5 Hero GUI 弹窗增加「会话」Tab（L62，形态参照 `agentcardmodal.tsx`）
- **布局**：在 `hero.tsx`（详情视图）与 `hero-hover-companion.tsx`（悬浮伴随面板，可选简版）增加 Tab 栏：
  - `hero.tsx`：`对话`（Bot 聊 + 快捷操作）/ **`会话`（新增，带计数徽标）** / `档案`（容量 + 待批提案 + Charter）。
  - `hero-hover-companion.tsx`：原 `对话` / `审批` / `通知` 基础上评估是否增加 `会话` Tab（**建议：悬浮态保持紧凑，加 `会话` 第 4 个 Tab 或在 `对话` 顶部给跳转入口，待用户拍板**）。
- **数据来源**：直接复用 `AISessionsService.List`（按 `propertyFilter: { hero: heroId }` 或前端过滤 `props.hero.value === heroId`），支持「运行中 / 全部」筛选与搜索；每张卡片复用/对齐 `agentcardmodal.tsx` 视觉元素：
  - 状态徽标（running/idle/error）+ Provider/Model + 标题/首句摘要 + 最后活动时间 + turn 数；
  - 动作：点击「打开详情」（开 `aisessions` 详情块）、「续接 TUI」（调 `AgentResumeCommand`）、运行中块显示「跳转」（`focusBlock`）。

- **Pack H3 验收判据**：
  1. 拖拽 `panel-a` 改大小后关闭重开 / 刷新页面，尺寸与保存值误差 ≤ 1px。
  2. 切换「常用」排序后列表顺序严格按 `count desc` 排列，重复使用某个低位 Hero 后排名上升。
  3. 切换 `会话` Tab 展示该 Hero 关联会话卡片（含 running 块跳转与历史会话打开详情）。

---

### Pack H4（P2 · L67：不 `@hero` 也能实现 Hero 通信沟通）

> **注意**：需用户先确认具体使用场景（见回复问题），下方给出完整三选项设计供拍板。

- **现状**：只有在 `INBOX.md` / Hub 文本解析路径（`pkg/hub/adapter_project.go:20,223,283`）才依赖 `@heroId` 正则识别目标 Hero。
- **三个候选方向**：
  1. **方向 A（推荐 · 显式选择器 + 自动路由兜底）**：在任何通信入口（CommonText 派发 / 新建任务 / 悬浮直聊）提供 **Hero 下拉/Chips 选择器**（零 `@` 手打），并给 `pkg/hub` 增加 `source → defaultHero` 默认路由规则（写在 `settings.json["hub:sources"][i].defaultHero`），未写 `@` 时自动投给该项目责任 Hero，无默认时落「未分派池」进审批牌桌。
  2. **方向 B（Hero 间直接通信 / 广播总线）**：增加 `wsh hero send --to <id> --prompt-file <f>` 与 `wsh hero broadcast --role <tag>`，让 Hero 之间无需经过文本 `@` 即可通过 `pkg/hub.TriggerDispatcher`（带幂等 + 15s 冷却防乒乓）直接投递消息。
  3. **方向 C（语义路由器 / Steward 分诊）**：不指定 `@` 时统一投给值班 Steward Hero，由 Steward 判断并转发给对应专业 Hero（多一次 LLM 成本与延迟）。
- **推荐组合**：**A + B**（日常人工/跨仓源走选择器 + `defaultHero`，Hero 间编排走 `wsh hero send` 复用 `TriggerDispatcher`）。

---

## 3. 安全与防坑红线

1. **禁止静默回退**：`AgentResumeCommand` 失败绝对不得自动新开空白 TUI（L59 根因）。
2. **反乒乓护栏**：任何 Hero 间消息自动派发（H4）必须走 `pkg/hub.TriggerDispatcher`（幂等键 + 15s 冷却）。
3. **拖拽与自动关闭互斥**：拖拽 `panel-a` 缩放手柄期间必须锁住 `useOutsideHoverClose`，避免鼠标越界导致面板闪关。
4. **并发上限回归测试**：改 `pkg/agentrun/manager.go` 后必须验证真并发（`StateSending`/`StateStreaming`）仍受限，仅 `StateIdle` 不阻塞新 run 或自动 LRU 回收。
