# INBOX 全量对账总索引与接手指南（2026-12-25）

> 状态：▲ 设计活跃（未实现）
> 镜像源：`loop/INBOX.md`, `design/plans/hero-gui-suite-redesign-2026-12-25.md`, `design/plans/inbox-workbench-and-infra-specs-2026-12-25.md`, `design/plans/agent-plugins-hooks-multichat-2026-12-21.md`
> 对应原型：`design/prototypes/hero/hero-hover-ux/`（待按 L56/L57 迭代）
> 基准 HEAD：`501258044`（Pack P4 已落地，工作区另有未提交 `frontend/app/tab/tabcontent.tsx` 与 `loop/INBOX.md`）

本文件为**所有接手开发 Agent 的单一入口索引**：把 `loop/INBOX.md` 当前 **53 条未勾选条目**（`checked: 0`）与 `loop` 队列 **230 包**、主线已落地 **Pack P1–P4** 完整对账，指明哪些可直接归档、哪些已出定稿设计文档、哪些需用户拍板。

---

## 0. 全局盘点速览

### 0.1 `loop` 队列现状（`node E:/primary/projects/loop/bin/loop.mjs queue list --root e:/code/snorkeling`）

| 维度 | 数量 | 说明 |
|---|---:|---|
| 总工作项 | **230** | `released: 104` / `green: 106` / `accepted: 5` / `idle: 13` / `running: 1` / `committed: 1` |
| 待人验收（`toAccept`） | **107** | `green` 等验收为主（含 1 条 `N-1210-sessionwatch-core` drift） |
| **真正未开工 `idle`** | **13** | 全部 blocked：`g1: 7` / `g2: 3` / `g5: 2` / `g6: 1`（见 §4） |
| **进行中 / 已提交未完结** | **2** | `N37-1217-agentrun-crash-stderr-drain-race`（running）/ `N9-1216-tab-agent-avatar-no-border`（committed, blocked:g2） |
| 待回应 / 待拍板批注 | **0** | `queue pending` 清零 |
| 框架健康度 | 2 symptoms | `queue-dry`（可跑包 0/230，high）/ `freeze-granularity`（`N-1210-sessionwatch-core` drift，mid）；`doctor` 提示 `lesson L-0004` 规范文件缺失 |

> 注：`queue morning` 显示「发版阻断 8 个」，而 `queue board --json` 的 `releaseBlockers: 2`（已知引擎口径差异，见 12-18 报告）。

### 0.2 `loop/INBOX.md` 53 条分类汇总

| 分类 | 条数 | 行号 | 处置路径 |
|---|---:|---|---|
| **① 已落地 / 已过时 / 已豁免（可直接归档）** | **23** | L10, L25, L27, L28, L29, L30(①②), L31, L32, L33, L34, L35, L36, L37, L38(索引), L39, L41, L42, L43, L44, L46, L47, L53(①②③) | 用户确认后勾选移入 `loop/INBOX-ARCHIVE/2026-12.md` |
| **② 仓外 / `loop` 引擎仓 / 流程约定** | **8** | L11, L12, L13, L14, L15, L16, L48, L49 | 归属 `E:/primary/projects/loop`、`C:\Users\chemclin\bin\nblk.mjs` 或 hero 协作约定 |
| **③ Hero GUI 弹窗与联动套件 + 并发上限** | **10** | L56, L57, L58, L59, L60, L61, L62, L63, L64, L67 | 详见 [`hero-gui-suite-redesign-2026-12-25.md`](./hero-gui-suite-redesign-2026-12-25.md)（Pack H1–H4 + 调研项） |
| **④ 工作台交互 / Bug / 基础设施** | **9** | L40, L50, L51, L52, L54, L55, L66, L69, L70 | 详见 [`inbox-workbench-and-infra-specs-2026-12-25.md`](./inbox-workbench-and-infra-specs-2026-12-25.md)（Pack W1–W7） |
| **⑤ 长期架构 / 调研 / 保留观察** | **4** | L26, L45, L65, L68（+ L53④） | L26 真机豁免留观察；L45 见既有草案与 #28；L65/L68 见 §3 |

---

## 1. 可直接归档条目核对表（23 条，已兑现或过期）

| INBOX 行 | 内容简述 | 证据 / Commit / 轮次 |
|---|---|---|
| L10 | 看板 Drawer 缺 redproof/set-priority；4 依赖零引用 | `loop` `1cacdd5` + `deps-policy.json`（已核实） |
| L25 | `i18n:check` 基线红（72 条 CJK） | N7-1216 + 后续收口，P1–P4 均实测 allowlist 外 0 / parity 0 |
| L27 | F-1124 agent 路径链接真机验证 | 原文附 nita 豁免（有空再验） |
| L28 / L29 | macOS 既有红：compose-modal / agentcontrol | R59 (`N59-1219-macos-test-reds-verified`) 核验均为过时报告 |
| L30①② | `session watch` 缺字段 + 否定 selector | R61 (`N60-1219-watch-negation-selector`) 已落地（③④留观察） |
| L31 | headless agent 无 wsh 凭据 | `3bc6a2745` (`MintHeadlessScopedTokenFile`，0600 临时 token) |
| L32 | 活跃会话 `session info/users/turns` 必 EC-TIME | `wsh session tail` (`pkg/aisessions/session_tail.go`) |
| L33 | Windows `wsh` 中文参数乱码 | R59 + R64 (`N58` / `N63`) 14 入口统一 `--*-file` / stdin |
| L34 / L37 | `session list --json` 缺时间戳 + ISO/epoch 分裂 | R57 (`N56-1218-session-timestamp-unify`) |
| L35 | CommonText agent 建卡入口（带人批闸门） | R65 (`N64-1219-commontext-create-gate`) + i18n 修复 |
| L36 | web 块刷新支持 `block refresh` | R62 (`N61-1219-webview-block-refresh`) |
| L38 | L30–L37 详版索引条 | 随主条目一并归档 |
| L39 | `loop map` 过时审计 + `loop/README.md` `--root` bug | R49 (`N48-1218-loop-map-staleness`) 报告与 `map.html` 已重建（补齐清单另批） |
| L41 / L42 | Overview 时间线按 phase 着色 | R53 (`N52-1218-timeline-phase-colors`) |
| L43 | agent TUI 块头 redraw 按钮变 start | R66 (`N65-1219-term-header-status-fix`) |
| L44 | `wsh token` socket 绑定重启全灭 + TTL 短 | R67 (`N66-1219-wsh-token-fix`)：发现文件 + 7d/30d |
| L46 | 外部 agent 用 `wsh` 四点不便 | R58 (`N57-1218-wsh-cli-four`) |
| L47 | webview Block 显示网页自身 favicon 与标题 | R68 (`N67-1219-webview-icon-title`) |
| L53①②③ | 会话终态标准化 / `session wait` JSON | `SessionWaitResult.outcome/reason` + `wsh agent run wait`（④ 钩子并入 P4/W6） |

> 注：L31 若仍有旧用户反馈「scheduledtask 定时任务跑起来还是没凭据」，应核对实际跑的是否为升级到 `0.0.157+` 后的安装包，以及 `agentrun` vs `scheduler` 两条入口是否都注入了 `envProvider`（见 W6）。

---

## 2. 仓外 / `loop` 引擎仓 / 流程约定条目（8 条）

| INBOX 行 | 归属 | 现状与建议 |
|---|---|---|
| L11 | `loop` 引擎仓 | 签字 hash 统一走引擎 `queue hash`，禁裸 `sha256sum`（文档说明） |
| L12 | `loop` 引擎仓 | `queue.mjs` 不认 `--root` 且 `LOOP_ROOT` 失效静默 0 包 → 报 symptom |
| L13 | `loop` 引擎仓 | `mergeBoards` 多仓合并丢失 `g8Ok` / `drift` |
| L14 | 原型示例 | 「预览块滚到顶轻微抖动」示例条目，建议确认是否真实问题后 drop |
| L15 / L16 | 回填包入库 | `N-1117-tab-collapse-to-more` / `N-1117-commontext-send-background` 待补引擎事件 |
| L48 | 仓外脚本 `C:\Users\chemclin\bin\nblk.mjs` | 15 行 fail-fast 补丁已备于 [`docs/project/inbox-triage-audit-2026-12-21.md`](../../docs/project/inbox-triage-audit-2026-12-21.md) §4 |
| L49 | Hero 协作规范 | 跨 hero 移交文件先声明路径/锁约定（不入 snorkeling 代码包） |

---

## 3. 长期架构 / 调研 / 外部项目条目（需用户定优先级）

| INBOX 行 | 主题 | 现状与建议 |
|---|---|---|
| **L45** | `wsh` CLI 重命名 + agent 封装通信工具（#28） | `E:/primary/heros/task-dispatcher/work/research/wsh-cli-rename-agent-tooling-design.md` 有一份早期草案（已标作废，核心主张：`snk` + `wsh` 永久别名 + `snk ctl` 统一 JSON 信封）。**需用户拍板**：新名是否用 `snk`、是否做永久别名、是否立即拆正式定稿设计。 |
| **L65** | 插件化支持各种语言调试可行性分析 | 当前仓库**零 DAP / DebugAdapter 实现**（仅 `agentplugin` ACP Sidecar 可借鉴进程协议架构）。建议结论：**短期不做内置 IDE 级调试器**（维护 DAP 适配器 + 断点 UI + 变量面板成本极高且与终端工作台定位偏移）；若确需，仅做「外接 `debug-adapter` 协议桥 / 跳转外部编辑器」调研。 |
| **L68** | 深度调研 `yetone/alma` 与 `LodyAI/Lody` | 属外部仓库调研（需联网读取两仓源码/README），按 `DESIGN-GOVERNANCE.md` 应落 Obsidian `方案/竞品与生态调研/`。待用户确认是否本轮或独立调研轮执行。 |
| **L26** | `overview-board` / `overview-ux` 验证台复跑 | 受本机性能约束暂缓，保留观察。 |

---

## 4. `loop` 队列 `idle` / 未完结包清单（15 包）

| 优先级 | ID | 门状态 | 与主线关系 |
|---|---|---|---|
| P1 | `N37-1217-agentrun-crash-stderr-drain-race` | `clear` (running) | 进行中：agentrun 崩溃 stderr 排干竞态 |
| P2 | `N9-1216-tab-agent-avatar-no-border` | `blocked:g2` (committed) | 缺红证待补 |
| P1 | `N-1105-harness-redproof` | `blocked:g5` | 历史 chore |
| P1 | `N-1105-cleanup-46to22` | `blocked:g2` | 历史任务归档清账 |
| P1 | `F-1107-commontext-sync-meta` | `blocked:g1` | CommonText 同步元数据 |
| P1 | `F-1116-commontext-sync-ws-push` | `blocked:g6` | CommonText WS 推送 |
| P1 | `N-1105-night-runner` | `blocked:g1` | 历史夜班 runner（已被 loop 新流程部分替代） |
| P2 | `N-1127-perf-w3-2c-sidecar-meta` | `blocked:g2` | AI Sessions W3-2B 窄元数据 sidecar |
| P2 | `N-1127-perf-w3-2d-save-messages-incremental` | `blocked:g2` | AI Sessions W3-2D SaveMessages 增量写 |
| P2 | `F-1209-web-block-tab-title` | `blocked:g1` | 图标+标题已在 N67 落地；剩余「Tab 化」 |
| P2 | `N-1117-tab-collapse-to-more` | `blocked:g1` | 回填包（见 L15） |
| P2 | `N52-1218-readme-refresh` | `blocked:g5` | 已被 N62 替代 |
| P2 | `F-1109-agent-block-launch` / `F-1118-agent-block-send` | `blocked:g1` | 历史功能包待补门签 |
| P3 | `N53-1218-storybook-eval` | `blocked:g1` | 可选项评估 |

> **与 `agent-plugins-hooks-multichat-2026-12-21.md` 主线关系**：Pack P1–P4 已推 `origin/main`（HEAD `501258044`）；**Pack P5**（`pkg/agentplugin` Manifest v1 + SHA-256 信任门禁 + ACP Sidecar）与 **Pack P6**（`AskUser` 接审批牌桌 / 晨报 Hero / `hub:views`）为下一棒主线，不要与本批 INBOX 包混淆。

---

## 5. 推荐接手执行顺序（供其他 Agent 分包取件）

1. **快修止痛批（半天，零架构争议，可立即修）**：
   - **Pack H1**：Hero 悬浮体验止痛（L63 钉住改图标 + L61 发送框自适应增高 + L59 升格 TUI 禁静默回退新建 + L64 `E_CONCURRENCY_LIMIT` 不再计入 idle 会话）
   - **Pack W1**：SSH `known_hosts` 单行格式错误容错跳过 + 精准告警（L66）
   - **Pack W2**：Files Block 文件夹重命名报错查修（L55）
2. **中等体验批（1–2 天）**：
   - **Pack H2**：Hero 运行态透传 + 运行中 Hero emoji 方块条 + 面板显示运行中 TUI 块（L58 + L60 + L57 运行态部分）
   - **Pack H3**：Hero GUI 弹窗拖拽改大小持久化 + 使用次数排序 + 会话列表 Tab（L56 + L57 尺寸/默认钉住 + L62）
   - **Pack W3**：CommonText 左侧列表拖拽调宽与折叠（L54）
   - **Pack W4**：`aisessions` 新建/恢复会话选 Tab + Tab 化 Block（L40，待用户拍板）
3. **架构增强批（待用户拍板后开工）**：
   - **Pack W5**：统一文件打开策略 Single Open Resolver（L50）
   - **Pack W6**：Block 跨 agent 精准移动落位 + 单 TUI 块原地新建并入 group（L51 + L52）
   - **Pack W7**：事件驱动唤醒 Hero 原语 `wsh watch file` / workflow 真实触发链（L69，复用 P4 `pkg/agenthook/workflow.go` + `pkg/hub/trigger.go`）
   - **Pack W8**：Terminal 粘贴图片变迁核查 + 悬浮图片预览（L70）
   - **Pack H4**：不 `@hero` 的 Hero 通信方案（L67，待用户明确场景）
