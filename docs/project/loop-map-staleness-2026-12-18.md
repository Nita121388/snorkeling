# loop map 过时审计报告（2026-12-18）

> 派单：任务调度 Hero 2026-12-12（会话 26a68e13），用户原话「扫描 loop map 是否过时 是否需要更新」。
> 本报告于 2026-12-18 10:26–10:50 实测重跑（任务书 12-12 数字为快照，已全部重新实测，未照抄）。
> 引擎：`E:/primary/projects/loop`（只读分析，未改）。数据仓：`E:/code/snorkeling` @ `209b6089e`（开工前 `git fetch origin main` 核对，未被并发推进）。
> 审计口径命令：`node E:/primary/projects/loop/bin/loop.mjs queue map --json --root E:/code/snorkeling`

## 结论（先回答问题）

**是，需要更新，且是三重过时叠加**（生成物过期 + 源数据缺条目 + 映射未维护三者同时成立，修法各不相同）：

1. **生成物过期**（`loop/map.html`）→ 一键重建即可修，**本轮已修**（见 §5）。
2. **源数据缺条目**（releases 16 条、新功能点节点若干）→ 需人/agent 补 md，**清单见 §6，等 nita 批**。
3. **映射未维护**（163/207 = **78.7%** 工作项没写 `feature:`）→ 需批量补 item frontmatter，**清单见 §6，等批**。这是地图主体的最大缺口，且比例还在恶化（12-12 时 103/148 = 69.6%，六天涨 9 个百分点）。

## 1. 五条「过时」信号实测（2026-12-18）

| # | 信号 | 2026-12-18 实测值 | 12-12 快照 | 判定 |
|---|---|---|---|---|
| 1 | orphans（未挂功能节点的工作项） | **163 / 207（78.7%）**，其中 open 65 / released 94 / accepted 4 | 103/148（69.6%） | ✅ 成立，**且在恶化** |
| 2 | map.html 生成时间 vs 现在 | 页内戳 `loop map · build 2026-11-28`，文件 mtime 2026-11-30 08:25 → **落后 20 天**（今天 12-18） | 12 天未重建 | ✅ 成立（重建后已消除，见 §5） |
| 3 | 期间提交数 | `git log --since=2026-11-30` = **354 提交**；自 build 日 11-28 起更多；自派单日 12-12 起 **217 提交** | 151 提交 | ✅ 成立 |
| 4 | releases 最新 vs package.json | `loop/map/releases/` 最新 **0.0.139**（2026-11-25）；`package.json` 已是 **0.14.6-beta.0.snorkeling.0.0.155** → **缺 0.0.140–0.0.155 共 16 个版本条目**（tag 均已存在，见 §6.1） | 缺 0.0.140~0.0.150（11 个） | ✅ 成立（又多缺 5 个） |
| 5 | map/features 最新 mtime | `loop/map/features/` 最新文件 2026-11-30 08:25（`sessions-annotations.md`/`perf-hardening.md`）；`git log -1 -- loop/map` = **2026-11-28**（节点 emoji 轮）→ **功能层 18 天零新增条目** | 12 天 | ✅ 成立 |

当前全量 counts（--json，重建前后相同——重建只改渲染物不改数据）：

```json
{"features":157,"planned":0,"changes":207,"openChanges":98,"orphans":163,"blockers":2,"openNotes":0}
```

vs 12-12 快照：changes 148→207（+59）、openChanges 46→98（+52）、orphans 103→163（+60）——六天新增约 60 个工作项全部成了新孤儿。

## 2. orphans 163 构成（按 module 分布）

方法：先按「id + 标题 + touch 路径」关键词规则粗分，再逐条人工校对归入 `loop/map/modules/` 的 12 个模块口径。边界项（如 hero 相关跨 persona/定时任务、i18n 修的可能是 preview 面）按主要归属面归类，**误差 ≤2 条，不影响结论量级**。

| module（模块 title） | orphans 数 | 主要构成（缺口来源） |
|---|---|---|
| **platform**（调度/稳定性/i18n） | **46** | perf Wave 0–3 共 20 条（`N-1126-perf-w0-*` ~ `N-1127-perf-w3-2d`）；i18n/IME 守卫族 19 条（`N3~N42-1216/1217` 接力轮）；稳定性 3 条（wavesrv-respawn / connmonitor / secretstore-nil-router）；定时任务 4 条（schedtask-modal / entry-fix / hero-sched-core / hero-sched-ui） |
| **agents**（Agent 会话与控制） | **42** | 无头 Agent 编排（agentrun Pack 1–5b）12 条；Agent TUI 启动门（agentgate Pack 1–4）约 8 条；Agent 卡/agentsend 收尾 8 条；外部 agent 控制面登记（scope/MCP/默认拒绝）3 条；sessionwatch 2 条；antigravity/opencode/pi/codex 适配与报错族 6 条；其余 3 条 |
| **workspace**（Tab/布局/主题） | **15** | Tab 黑屏/闪黑/宽度/收口 8 条；Tab 拖拽/恢复 2 条；Modal 弹窗壳 Esc 2 条；内联 Tab/头像/边框 3 条 |
| **overview**（会话总览与看板） | **13** | 看板融合/拖拽/logo/滚动条 9 条；Tab 分组与可见性 2 条；甘特历史 1 条；act-flush 1 条 |
| **engineering**（工程流程/loop/验证） | **10** | 测试隔离族（ccswitch/aisessions/Windows-Go/CI）7 条；queue/eslint/vitest 台账卫生 3 条 |
| **persona**（Persona/Hero） | **9** | persona 六件套（create-ui/journal/relocate/roster/sync/widget）6 条；hero 模型名/恢复 header/widget 弹窗 3 条 |
| **commontext**（CommonText/属性/同步） | **9** | 属性（property-scope/status-to-select/add-option/SessionTagChips）4 条；发送与粘贴 3 条；打开聚焦竞态 1 条；页面图标 1 条 |
| **files**（Files/Editor/Preview） | **8** | preview 错误页/图片/重连 4 条；索引徽标 3 条；块编辑器调色板 1 条 |
| **aisessions**（AI Sessions） | **5** | 轮内时长 v2 两条；详情绑定错位 1 条；worker 池生命周期 1 条；Hero 折叠组头 emoji 1 条 |
| **wave-core**（Wave 继承基线） | **5** | wsh 远程安装/协议解耦/SFTP 流水线/瘦身/emoji 接线全组 |
| **vcs**（版本控制） | **1** | fsmonitor daemon 收口 |
| identity-release（品牌与发布） | 0 | — |
| 合计 | **163** | |

**最大缺口结论**：platform（46）与 agents（42）合计 88/163（54%）——直接对应 11 月底以来两大开发主线：性能 Wave 整改（11-26 起 20+ 包）与无头 Agent/启动门（12-13 起约 20 包），再加 12-16~12-17 连续 i18n/IME 接力轮 19 条。**孤儿不是零散漂移，是「地图功能层停在 11-30，开发没有停」的系统性断层**：11-30 之后立项的所有工作项（≈60 个/6 天）全部无归位。

## 3. 性质判定（三者修法不同）

| 性质 | 成立？ | 证据 | 修法 |
|---|---|---|---|
| A. 生成物过期 | ✅ | map.html build 2026-11-28；期间 354 提交 | `queue map build` 一键重建 → **本轮已做** |
| B. 源数据缺条目 | ✅ | releases 停在 0.0.139 而 package.json 到 0.0.155；features 层 11-30 后零新增（但期间有 agentrun、agentgate、sessionwatch、wsh 瘦身等成建制新功能面） | 人工补 `loop/map/releases/*.md` + 新增 `loop/map/features/*.md` 节点 → **清单 §6，等批** |
| C. 映射未维护 | ✅（主体缺口） | 163/207 items 没有 `feature:` 字段（实测 grep：207 个 items md 中 163 个无 `feature:`，44 个有且全部指向有效节点、0 个悬空引用） | 批量给 item frontmatter 补 `feature: <id>` → **清单 §6，等批**；批准后可用脚本一次性写入，预计 orphans 163→个位数 |

三者独立：A 修完 B/C 不修，地图时间线和功能层仍是空的；B/C 修完不重建，map.html 也不会自己变。**建议顺序：批 §6 清单 → 补数据（B+C）→ 重跑 map build**。

## 4. 已发现的工具/文档缺陷（实测复核）

### 4.1 `loop/README.md` 的 `--root` 文档 bug —— 已修（本轮）

旧文档示例写 `--root .`，且 README 位于 `loop/` 目录内，照抄即在 `loop/` 里执行。实测四种口径（2026-12-18）：

| 调用方式 | project | features | errors/warnings | 判定 |
|---|---|---|---|---|
| cwd=仓库根，`--root .` | Snorkeling | 157 | 空/空 | ✅ 正确 |
| **cwd=loop/，`--root .`（旧文档照抄场景）** | **null** | **0** | **空/空** | ❌ 静默失败 |
| cwd=仓库根，`--root E:/code/snorkeling/loop` | null | 0 | 空/空 | ❌ 静默失败 |
| cwd=loop/，不带 `--root`（引擎向上找 .git 兜底） | Snorkeling | 157 | 空/空 | ✅ 正确（顺带可用） |

机制：`lib/paths.mjs` 里 `LOOP_DIR = join(REPO_ROOT, 'loop')`——`--root` 指到 `loop/` 目录本身时会去找 `<loop>/loop`（不存在），`loadMapLayer` 对缺失目录不报错，返回空层。已把 README 示例改为 `--root E:/code/snorkeling`（仓库根）并注明静默失败口径。

### 4.2 引擎侧问题：`--root` 指向 loop/ 目录应报错而非静默全 0 —— 只记录，不擅改

- 引擎仓：`E:/primary/projects/loop`（不在本仓，本轮零改动）。
- 症状：见上表第 2/3 行，`project: null`、全 0、`errors`/`warnings` 皆空——不报错但什么都没读到。任何 agent 照抄文档都会得出「地图是空的」的误判（本任务书派单时的判断即被此 bug 误导过一次：任务书写「读成引擎自身项目、全 0」，实测准确症状是「project: null、全 0」——读取的是 `<loop>/loop` 这个不存在的数据目录，不是引擎自身项目）。
- 建议修法（引擎侧）：`loadMapLayer`（`lib/map.mjs`）或 `paths.mjs` 在 `LOOP_DIR` 不存在时 push 一条 error（如「--root 必须是仓库根：找不到 <root>/loop 数据目录」），即可把静默失败变成显式报错；顺带 `bin/queue.mjs:54` 已有「直调不支持 --root」的先例模式。
- 归属：需引擎仓单独开工，不属本 relay 写权限。

### 4.3 顺带记录（独立既有缺陷，不在本轮范围）

- `queue doctor` 实测：`✗ lesson L-0004: 规范不可注入（文件不存在）`（任务书写作 L-0001..L-0011，当前实测仅剩 L-0004 一条挂账）。
- doctor 另提示 22 个包的门凭据可从事件流重建（`queue rebuild`），属台账卫生，与地图过时无关。

## 5. 本轮已自动修复的部分（含 prove 数字）

### 5.1 `loop/README.md` `--root` 说明修正

- 示例命令改为 `--root E:/code/snorkeling`（仓库根）。
- 追加警告段：在 `loop/` 里用 `--root .` 或把 `--root` 指到 `loop/` 目录会静默失败（project:null / features 全 0 / errors、warnings 皆空）。
- **prove**：照修正后的命令实测 `queue list` / `queue introspect` / `queue map --json` 均正常读到数据（`queue map --json` → `features: 157`，不再全 0；输出见 §1 与本节下方）。

### 5.2 `loop/map.html` 重建

- 命令：`node E:/primary/projects/loop/bin/loop.mjs queue map build --root E:/code/snorkeling`
- 输出：`✓ 地图已生成：loop/map.html（13 模块 · 158 功能点 · 207 修改点）`，exit 0。
- **prove**：
  - mtime = **2026-12-18 10:48**（当天）✓
  - 页内戳 `loop map · build 2026-11-28` → **`loop map · build 2026-12-18`** ✓
  - 功能点数量与 --json 一致性：页内 MODULES 13 = 12 真实模块 + 1 个合成 `_orphan`（未归类）；FEATURES 158 = **157（= `counts.features`）** + 1 个 `_orphan` 合成节点；BUGS 207 行 = `counts.changes`，其中 `feature:"_orphan"` 恰 **163** = `counts.orphans` ✓（引擎把无归位项统一挂进 `_orphan` 合成节点，数量逐项对上）
  - 内嵌脚本抽出后 `node --check` 语法通过（页面可打开的静态判据；file:// 零依赖）
- **修复前后 counts 对比**：README 修复与 map 重建均不改动数据，`queue map --json` 修复前后完全一致（features 157 / changes 207 / orphans 163 / openChanges 98 / blockers 2 / openNotes 0，errors 0、warnings 0）。**orphans 不因重建下降**——重建只渲染既有数据，163 条归位必须等 §6 清单批准后补 `feature:` 字段（预期可降到个位数，见 §3.C）。

### 5.3 本轮改动文件（全部在允许清单内）

- `loop/README.md`（--root 说明修正）
- `loop/map.html`（引擎重建的生成物）
- `docs/project/loop-map-staleness-2026-12-18.md`（本报告，新建）
- tmp 审计中间件已清理（tmp/map-audit.json、tmp/orphan-rows.json、tmp/map-after.json、tmp/map-script.js）

## 6. 数据补齐清单（**不执行，等 nita 批**）

批准口径建议：批 §6.1+§6.2 后由一轮值班批量写入（items frontmatter 属数据改动，按规则需先获清单批准；写入时逐模块核对，写完重跑 `queue map build` 收口）。

### 6.1 release 条目：补 0.0.140–0.0.155（16 条）

tag 均已存在（`snorkeling-v0.14.6-beta.0-0.0.*`），每条格式沿用 `loop/map/releases/0.0.139.md`（v/date/一句话+commit）：

| 版本 | tag 日期 |
|---|---|
| 0.0.140 | 2026-11-27 |
| 0.0.141 | 2026-11-29 |
| 0.0.142 | 2026-12-01 |
| 0.0.143 | 2026-12-03 |
| 0.0.144 | 2026-12-05 |
| 0.0.145 | 2026-12-06 |
| 0.0.146 | 2026-12-08 |
| 0.0.147 | 2026-12-08 |
| 0.0.148 | 2026-12-09 |
| 0.0.149 | 2026-12-10 |
| 0.0.150 | 2026-12-11 |
| 0.0.151 | 2026-12-13 |
| 0.0.152 | 2026-12-14 |
| 0.0.153 | 2026-12-15 |
| 0.0.154 | 2026-12-16 |
| 0.0.155 | 2026-12-17（0.14.6-beta.0 主发版，HANDOFF 第 40-48 轮内容） |

一句话摘要可从各 tag 的 annotated message 或 HANDOFF 对应轮条目取材（写入轮自取，不在此预写）。

### 6.2 新增 feature 节点（成建制新功能面，现有 157 个节点盖不住）

| 建议 id | module / parent | 覆盖的 orphan（全部 open） | 条数 |
|---|---|---|---|
| `agentrun`（无头 Agent 编排） | agents / agent-workflow | F-1213-chat-headless-foundation、F-1213-agentrun-core、F-1213-agentrun-cli-rpc-watch、F-1213-agentrun-multi-harness、F-1213-agentrun-antigravity-adapter、F-1213-agentrun-ui-attach、N31-1217-codex-second-turn-idle-race、N37-1217-agentrun-crash-stderr-drain-race | 8 |
| `agent-tui-gate`（Agent TUI 启动门） | agents / agent-workflow | F-1207-agent-gate-screen-rules、F-1207-agent-dispatch-gate-resume、F-1207-block-send-keys、F-1207-overview-gate-ui、N-1208-pi-update-banner-false-gate | 5 |
| `sessionwatch`（session 事件订阅注册表） | agents / agent-workflow | N-1210-sessionwatch-core、N-1211-sessionwatch-self-wake-guard | 2 |
| `agent-harness-gui`（agent GUI harness 支持面） | agents / agent-workflow | N-1212-harness-matrix、N-1212-queue-msg-edit、N-1212-tool-row-compact | 3 |
| `modal-shell`（弹窗壳 Esc/栈仲裁） | workspace / tab-system | N-1215-modal-shell-escape-close、N2-1216-modal-nested-shell-order | 2 |
| `tab-black-screen`（Tab 黑屏/闪黑治理） | workspace / tab-system | N-1207-newtab-black-boot-v2、N-1207-newtab-black-main-v2、N-1208-tab-flicker-throttling-v3、N-1209-remove-bg-throttling-off | 4 |

（是否合并成一个「agentrun」大节点还是拆 pack 逐节点，交 nita 定夺；上表按「一族一节点」最小方案给。）

### 6.3 item → feature 归位映射（163 条，按建议目标分组）

**挂已有节点**（只补 frontmatter `feature:` 行，零新文件）：

- `feature: perf-hardening`（platform）：N-1126-perf-w0-1/2/3、N-1126-perf-w1-1/2、N-1126-perf-w2-1/2/3、N-1127-perf-w2-1b、N-1127-perf-codex-capture-poll、N-1127-perf-pty-output-batch、N-1127-perf-vcs-git-fanout、N-1127-perf-w3-1、N-1127-perf-w3-1b、N-1127-perf-w3-2b/c/d、N-1127-perf-tab-queue-decouple、N-1209-perf-tabswitch-main-fastpath、N-1209-perf-tabswitch-fe-batch-reinit（20 条）
- `feature: i18n`（platform）：N3、N7、N8c、N15、N17c、N18b、N19b、N20、N21、N22、N23、N24、N25、N30、N32、N34、N40、N41、N42（19 条，全部 -1216/-1217 后缀 IME/i18n 族）
- `feature: platform-stability`（platform）：N-1130-wavesrv-respawn-fix、N-1206-connmonitor-activity-clock、N35-1217-secretstore-decrypt-nil-router（3 条）
- `feature: scheduled-tasks`（platform）：N-1123-schedtask-modal、N-1124-schedtask-entry-fix、N-1123-hero-sched-core、N-1123-hero-sched-ui（4 条）
- `feature: agent-card`（agents）：F-1203-agent-card-squares、N-1119-agent-card-display、N-1109-agent-chip-conditional-hook（3 条）
- `feature: agentsend`（agents）：F-1123-agentsend-submit-budget、N-1124-agentsend-false-fail（2 条）
- `feature: agent-resume`（agents）：F-1121-agent-resume、F-1121-agent-roundtrip（2 条）
- `feature: agent-control`（agents）：F-1207-agent-scope-mcp-surface、N-1207-agent-scope-default-deny、F-1205-block-shot-close、F-1207-tab-shot、N-1207-block-shot-single-rect、N-1210-…（sessionwatch 两条约入新节点，见上）——登记/控制面族约 5 条
- `feature: agent-path-links` 等已有 agents 细分节点：F-1124-agent-path-links、N-1124-agent-cmd-resolve2、N-1201-term-header-init-start、N-1208-agent-error-message-ui、N-1130-agent-registry-toggle（约 5 条，写入轮对照 features/ 目录逐条落位）
- `feature: emoji-persona`（agents）：N-1201-emoji-alias-surface（1 条）
- antigravity/opencode/pi 适配族（agents，建议挂 `agent-workflow` 或新节点 `agent-providers`，交 nita 定夺）：N-1130-antigravity-cli-parity、N-1203-antigravity-hooks-format-logo-v2、N-1130-opencode-status-model、N-1208-pi-error-hook-and-reply、N-1208-pi-error-hook-polish（5 条）
- `feature: conn-picker`（agents）：N-1117-conn-typeahead-row-rail-r3（1 条）
- `feature: overview-board`（overview）：F-1117-overview-card-props、N-1123-overview-drag、N-1124-overview-agent-fuse、N-1124-overview-agent-logo-only3、N-1109-overview-board-empty-status-label、N12、N13、N14、N-1211-overview-timeline-history-v2、N-1208-agent-error-message-ui（如不放 agents）（约 10 条）
- `feature: overview-groups`（overview）：F-1122-overview-tab-grouping、F-1205-newtab-visible、F-1205-overview-tab-visibility（3 条）
- `feature: session-overview`（overview）：N-1207-overview-add-agent-image-paste-r2（1 条）
- `feature: tab-system`（workspace）：N-1114-tab-drag-switch-fix、N-1114-tab-restore-all-r3、N-1207-inlinetab-dropdown-shrink-v2、N-1207-tab-content-width、N-1208-agentjoin-inline-tab、N-1208-tab-fit-height、N-1210-tab-agent-entries-subscribe-gap、N9-1216-tab-agent-avatar-no-border、F-1209-web-block-tab-title（9 条，黑屏 4 条约入新节点见 §6.2）
- `feature: commontext-editor`（commontext）：N5、N10、N38（3 条）
- `feature: commontext-send`（commontext）：F-1123-commontext-create-send、N-1125-commontext-send-model-path、N-1125-commontext-paste-default-writer-v2（3 条）
- `feature: md-properties`（commontext）：F-1111-agent-property-scope、N-1119-prop-ui-add-option、N-1120-property-status-to-select（3 条）
- `feature: persona-core`（persona）：F-1113-persona-create-ui-r2、journal、relocate、roster、sync、widget-launch-r2 六件套（6 条）
- `feature: hero-identity`（persona）：F-1205-hero-model-ambiguous、N-1124-hero-restore-header、N-1208-hero-widget-modal（3 条）
- `feature: wave-wsh`（wave-core）：N-1205-wsh-proto-decouple、N-1205-wsh-sftp-pipeline（2 条）
- `feature: wsh-auto-install`（wave-core）：N-1212-wsh-remote-install-fix、N-1212-wsh-remote-slim、N-1120-wsh-session-emoji-unwired（3 条）
- `feature: sessions-annotations` 或 `session-details`（aisessions）：F-1210-aisessions-turn-duration-v2、F-1211-turn-duration-legibility-v2、N-1120-aisessions-detail-binding-mismatch、N-1123-hero-group-emoji、N33-1217-aisessions-worker-pool-lifecycle（5 条）
- `feature: preview-save-conflict` 或新细分（files）：N-1215-preview-image-notfound-and-read-perf、N-1215-preview-remote-reconnect-load-error、N36、N4、N3（如不放 i18n）（4–5 条）
- `feature: folder-index-badges`（files）：N-1124-folder-index-badges-3、N-1124-idxbadges-agent-surface、N-1124-idxbadges-decoration-protocol（3 条）
- `feature: loop-workflow`（engineering）：N-1105-queue-failopen、N26、N27、N11b、N39（5 条）
- 测试隔离族（engineering，建议新节点 `test-hygiene` 或挂 `loop-workflow`，交定夺）：N28b、N29、N44、N45、N47（5 条）
- `feature: vcs-workflow`（vcs）：N-1120-fsmonitor-no-daemon（1 条）
- 编辑器/Markdown 族（files）：N43、N30（2 条）

**约入 §6.2 新节点**：24 条（agentrun 8 + TUI 门 5 + sessionwatch 2 + harness-gui 3 + modal-shell 2 + tab-black-screen 4）。

> 说明：以上分组是「建议归位」，写入轮需对照 `loop/map/features/` 现有节点逐条确认（部分边界项归属可在写入时微调），批准确认的是「按此清单执行批量补 `feature:` + 6 个新节点 + 16 个 release」这件事，不是逐字锁定每一条的落点。执行后 orphans 预期 163 → 个位数（剩余仅为归属存疑待 nita 点头的边界条）。

## 7. 是否需要更新：最终答复

**需要。** 更新方式 = 三步：

1. ✅ 重建生成物（`queue map build`）——**本轮已完成**，map.html 已是 2026-12-18 当天构建、功能点数与 --json 一致。
2. ⏳ 补源数据（releases 16 条 + 新 feature 节点约 6 个）——**清单已列（§6.1/§6.2），等 nita 批**。
3. ⏳ 批量补 item `feature:` 归位（163 条）——**清单已列（§6.3），等 nita 批**；批准后一轮写入 + 重跑 map build 收口。

另：引擎侧 `--root` 静默失败问题（§4.2）建议在引擎仓 `E:/primary/projects/loop` 单独开工修（loadMapLayer 对缺失数据目录报错），与本仓数据补齐互不阻塞。
