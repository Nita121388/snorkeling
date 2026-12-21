# scripts/verify —— 真机验证台

> 目标：**能自证**。每个改动都能用一条命令跑出 `verdict + 证据`，而不是靠"我看了一下没问题"。
> 方法论见 [`docs/project/ui-verify-playbook.md`](../../docs/project/ui-verify-playbook.md)；
> 硬约束见 [`.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md`](../../.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md)。

## 目录结构

```
scripts/verify/
  index.mjs              # 索引 / 自查：每个 area 最近一次 verdict（读入库台账）
  lib/                   # 共享内核（唯一真身），新台子只能从这里拿能力
    cdp.mjs              #   CDP 连接（connect / connectToTarget / connectWhere / listPageTargets）
    launch.mjs           #   实例生命周期（ensureInstance / findPidByPort / killPid / dismissOverlays）
    pixel.mjs            #   png 读写 / 缩放 / 像素比对
    observe.mjs          #   几何与像素采样
    oracle.mjs           #   规则执行器
    open.mjs             #   打开/定位被测对象
    report.mjs           #   verdict 落地：report.json/md + 台账 + 退出码
    probes.mjs           #   页面探针与等待器（visible / 文本归一化 / hoverUntil / 键盘输入）
  _template/verify.mjs   # 新 area 的起点（复制改名即可）
  <area>/verify.mjs      # 场景入口（历史命名 run.mjs 也认）
  <area>/rules/*.mjs     # 可选：可复用的判据（preview-edit 的 rules 库只增不减）
  <area>/rules/*.mjs     # 可选：可复用的判据（preview-edit 的 rules 库只增不减）
```

## 三份必须统一的契约

| 契约             | 规定                                                                                                                                            | 落地实现         |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| **实例生命周期** | `--attach` 复用 / 默认干净实例（reset profile）/ 结束按**端口→PID** 关闭；只有 `--keep-open` 才留                                               | `lib/launch.mjs` |
| **产物与退出码** | `verify-runs/<ts>-<area>/{report.json,report.md,*.png}`；`0` 全绿 / `1` 断言失败 / `2` 环境错误；台账追加一行到 `docs/project/verify-ledger.md` | `lib/report.mjs` |
| **探针**         | 只读语义（class / `data-*` / 文案），不读颜色；文本先归一化（去 LRM）；hover 一律重试                                                           | `lib/probes.mjs` |

> **兼容层**：`preview-edit/lib/*.mjs` 现在只是 `export * from "../../lib/…"` 的转发文件，
> 让 image-pager / overview-board / vcs-tree-status 里既有的 `../preview-edit/lib/…`
> import 不用改。新代码请写 `../lib/…`；等旧 area 有空再顺手挪。

`verify-runs/` 是 **gitignore** 的（截图太大）；入库的是 `docs/project/verify-ledger.md`
里的一行结论：`时间 | area | ✅ n/n | 模式 | 证据目录 | commit`。

## 常用命令

```bash
node scripts/verify/index.mjs                 # 所有 area 的最近结论
node scripts/verify/index.mjs --strict        # 任一 area 最近一次失败 → exit 1（可进 CI/收尾门）
node scripts/verify/index.mjs --json --area agent-card-seen

node scripts/verify/agent-card-seen/verify.mjs --attach     # 迭代：复用实例，单轮 <1min
node scripts/verify/agent-card-seen/verify.mjs --dry        # 只解析参数/依赖，不启动 GUI
```

## 新增一个 area（照抄顺序）

1. `mkdir scripts/verify/<area>` → 复制 `_template/verify.mjs` 为 `verify.mjs`；
2. 只从 `lib/` 拿能力，**不要**再写第二份 CDP client / 截图 / report 逻辑；
3. 断言命名用 `<面>-<语义>`（`hover-card-unread`、`tab-card-seen`），失败时能直接看出是哪个面；
4. 有意不覆盖的面写进 `skipped`（进 report.md），不要静默省略；
5. 跑通后 `index.mjs` 会自动看到它（台账追加）；把入口和一句话说明补进本节下方；
6. **多 agent 并行**：`ensureInstance({ profile, cdpPort, vitePort })` 传自己的档位与端口
   （默认 `verify` / 9231 是共用的，撞上别人的实例会读到别人的工作区，且 `resetProfile`
   会 `rm -rf` 别人的 `.runcfg/<profile>`）。新 area 建议 `profile: "verify-<area>"` +
   独占端口，例：`property-editor` 用 `verify-property-editor` / `9233` / `51801`。

   **不想改代码就能错开**：`lib/launch.mjs` 的默认档位支持环境变量覆盖
   （`VERIFY_PROFILE` / `VERIFY_VITE_PORT` / `VERIFY_CDP_PORT`，纯空白或非法端口自动回落默认，
   解析逻辑有单测 `lib/launch.test.mjs`）：

   ```bash
   VERIFY_PROFILE=verify-b VERIFY_VITE_PORT=51899 VERIFY_CDP_PORT=9331 \
       node scripts/verify/overview-timeline/verify.mjs
   ```

   并行 checklist：① 每个写者一个 worktree；② 每个实例一套 profile+端口；
   ③ 验证台自己起的实例默认关（`--keep-open` 才留），别把端口占着给下一轮添堵。

### `vcs-panel-buttons` 的运行前提

它是**只 attach** 的台子（不自己起实例，避免和并行 agent 抢 `.runcfg/verify`）：

```bash
# 用专用 profile + 端口起一个实例（与别人的 verify 实例互不干扰）
node scripts/dev-isolated.mjs --profile verify-vcs-panel-buttons --vite-port 51798 --cdp-port 9232
# 页面里没有 vcs 块也没关系：台子会用 app 自己的 createBlock 建一个（vcs:path = 本仓库）
node scripts/verify/vcs-panel-buttons/verify.mjs --port 9232
```

### 外部 `wsh` 的凭据（真机 CLI 断言）

app 外的 `wsh` 没有 token，`--token-file` 是唯一入口。台子里的铸发路径（`agent-resume` 用它）：

1. **首选：renderer 内直铸** —— CDP 里调 `RpcApi.AgentAuthGrantCommand(TabRpcClient, { name, scope:["launch"], ttlseconds, out })`。
   app 内部调用不受 scope 门限制，server 端按 0600 规则**自己写文件**；
2. 兜底：建一个 `{view:"term", controller:"shell"}` 块，把 `wsh auth grant --out <abs path>` 打进终端，
   轮询 token 文件出现（30s）。

拿到 token 后所有断言都是 `child_process.execFile(<repo>/tmp/<area>/wsh.exe, ["--token-file", …])`——
`wsh.exe` 由台子自己 `go build -o tmp/<area>/wsh.exe ./cmd/wsh`，不用机器上装的那份。
注意 `commandScopes`（`pkg/agentscope/scope.go`）**不在表里的命令对外部 token 一律拒绝**：
`getmeta` / `deleteblock` 不能走 CLI，块 meta 读用 renderer 的 `RpcApi.GetMetaCommand`、
收块用 renderer 的 `RpcApi.DeleteBlockCommand`。

## 现有 area

| area                   | 入口         | 覆盖什么                                                                                                    | 需要 GUI |
| ---------------------- | ------------ | ----------------------------------------------------------------------------------------------------------- | -------- |
| `preview-edit`         | `run.mjs`    | markdown inline 编辑的几何/像素零位移（rules 库）                                                           | ✅       |
| `image-pager`          | `verify.mjs` | 图片翻页与悬停提示                                                                                          | ✅       |
| `overview-board`       | `verify.mjs` | Session Overview 看板：5 列常显 / 横向 snap / 卡片信息架构（emoji·标题·状态 chip，播种 agent 块验证）       | ✅       |
| `overview-timeline`    | `verify.mjs` | Overview 时间线（Gantt · G1 会话寿命条）：刻度/now 线/当前状态尾巴/时间窗持久化                             | ✅       |
| `vcs-tree-status`      | `verify.mjs` | Files VCS 行标记                                                                                            | ✅       |
| `vcs-panel-buttons`    | `verify.mjs` | 版本管理面板按钮语义：无遗留文字按钮 / icon-only 都有 aria-label / 图标字形解析 / 行内动作 hover 浮现       | ✅       |
| `vcshistory-rows`      | `verify.mjs` | vcshistory 块提交行：与 Outgoing 共享两行式 CommitRow（副行 hash·author·相对时间 + 2px 轨 + 分组头计数 chip）+ 行内展开 files 面板 | ✅       |
| `vcs-history-graph`    | `verify.mjs` | VCS History tab 泳道提交图：泳道 cell/HEAD 光环/ref 徽章/头像首字母/展开 ±统计/分页 footer（fixture：tmp/ 两泳道 git 仓） | ✅       |
| `agent-card-seen`      | `verify.mjs` | Agent 状态跨面一致性：Done ↔ ack/seen（头部徽章 / 悬浮卡 / Tab 悬浮卡）                                     | ✅       |
| `agent-card-model`     | `verify.mjs` | Agent 卡片模型展示：切模型无新回复→卡片更新 / provider·模型分两处 / raw 进 tooltip / 标题来源短标记（first_user_message 标记 / ai ✨ / user 无标记）/ Tab mini 行零 RPC / hover↔modal 一致性（fixture pi 会话 + 索引全隔离，独立 profile + 端口 9253/51814） | ✅       |
| `property-editor`      | `verify.mjs` | 属性值下拉编辑器：md 预览浮层（已选标签无描边 + 行尾 ✓）/ agent 悬浮卡浮层 + 「指针移入附属浮层卡片不收起」 | ✅       |
| `agent-card-tags`      | `verify.mjs` | Agent 卡片 Tags 候选：全局清单并入（候选含本会话未选标签）+ 候选项数字计数 + hover 卡与 AgentCardModal 候选一致（独立 profile + 端口 9234） | ✅       |
| `commontext-meta-sort` | `verify.mjs` | CommonText 列表元信息列 / 图标排序控件 / 搜索态禁用 / 次数写入（独立 profile + 端口 9251）                  | ✅       |
| `commontext-send-agent-block` | `verify.mjs` | CommonText Send 目标选择器：split button + popover 四段（聚焦 agent 小卡 / Agents / Type / Folder）+ 确认发送 → 新建 agent 块 + pending input 注入（injected 事件断言，多 agent 并行用 VERIFY_PROFILE/端口错开） | ✅       |
| `commontext-send-background` | `verify.mjs` | CommonText Send 后台异步发送：不换激活 Tab/不抢焦点/不新增 localStorage 键 + 隐藏挂载注入（injected 事件 + block 归属）+ 注入后移出挂载 + 「后台执行」开关三态 + 前台跳转回归 + TTL 回退/删 Tab/焦点不抢/4 连发挂载上限 + 杀进程重启安全（`--startup-only` 单跑重启冒烟） | ✅       |
| `agent-property-scope` | `verify.mjs` | Agent 属性 scope：浮层面板（3 范围默认 session / 类型下拉 9 项 / Esc）+ UI 与外部写入（agent card set 同链）落 settings.json + codex 跨 Agent 过滤（ai-sessions 用临时目录隔离，独立 profile + 端口 9235） | —       |
| `theme-monochrome`     | `verify.mjs` | 三主题矩阵：dark/light token 基线不变 + monochrome 目标值生效 + 终端 default-monochrome 16 色可读可辨（另有 check.py 纯静态判据，不启 GUI） | ✅       |
| `aisessions-run-indicator` | `verify.mjs` | AI Sessions 行内运行指示：左列单点（非 animate-spin 四点）/ 右侧徽章在 row-meta 末尾且 ml-auto 贴右 / 徽章高 15px / 无第二个 GUI Chat spinner | ✅       |
| `session-detail-card` | `verify.mjs` | 会话详情悬浮卡 agent-card 同构化：类名含 `agent-card` / 定宽 340 / 圆角 9px / 头部有来源名与副行且无状态 chip / 标题引用块恰好 1 个、无 marquee、无 `.session-detail-card-meta` / `property-list--agent` 行骨架 + Path 行 mono 与 title 全路径 / footer 在 / 带色 chip 的 computed background 不是 Notion 硬编码浅色（独立 profile + 端口 9271）。未取得真机绿跑：2026-12-03 用户明示本机性能差不跑 Electron，判据已写进脚本，待性能恢复后补跑 | ✅ |
| `aisessions-detail-binding` | `verify.mjs` | 会话详情块绑定错位：双击非第一行 → 详情面板 `data-detail-session-key` 逐字等于被点行（不是列表第一行）/ 再双击另一行 → 面板切到新行 | —       |
| `aisessions-turn-duration` | `verify.mjs` | 轮内运行时长段（F-1210）：长会话每轮有段条（滚动累计采样）/ 单轮段 ≤60 / think 段带 ≈ / 头部三元组自洽（总=有效+等人，容忍 1ms 取整）/ 工具组 `[data-duration-ms]` 探针 / 按日分页后段条仍在 / 段条与 user 行同帧挂载（<300ms）/ 段条与三元组会话级同现同缺 + 零未捕获异常。播种走 in-page `createBlock`（`aisessions:sessionid`，80KB..1.5MB 会话）。冷启动首块可能被 block-mask 盖住（12-07-newtab-black 已知问题）：验证台自动热身重开一块 | ✅ |
| `aisessions-declarative-source` | `verify.mjs` | 声明式 provider（agent:sessionproviders）的会话可见（`antigravity:` key 行 ≥2）/ 来源筛选面板出现配置 label / 选中后只剩该来源 / 双击详情挂载不崩（无正文属已知降级） | ✅       |
| `antigravity-runstate` | `verify.mjs` | 外部会话运行态：fixture provider 注入（settings 预埋 + node:sqlite 造数，不碰真实数据）→ RUNNING（新鲜）行有 `[data-external-running]` 指示 / IDLE 行无指示 / 陈旧 RUNNING（>5min TTL）行无指示（防 agent 崩溃永久 running）；--attach 无法注入 fixture 整体 skip | —       |
| `agent-session-rail` | `verify.mjs` | 会话轨水平滚动轴回归：用 >37 条用户消息的真实会话播种 TUI 轨，断言 overflow-x hidden / 无横向溢出 / 竖滚动条真出现（独立 profile + 端口 9233） | ✅       |
| `agent-card-squares` | `verify.mjs` | 悬浮卡会话方块条（F-1203）：缓存命中 hover 出方块且 Detail RPC=0 / hover 风暴×20 仍 0 请求 / 快划×5 门限内 0 请求且无方块 / 冷会话长停留恰好 1 次 Detail / 点方块开消息详情弹窗 / 方块条高≤24px（性能为第一判据，Detail 计数靠 patch AISessionsServiceType.prototype；慢机适配：List 脚本侧重试 + 等待放宽 30s；独立 profile + 端口 9269） | — 未跑 |
| `header-hover-latch`   | `verify.mjs` | Files block header 锁存式悬停分区：无硬切 / 可达性（可见+溢出=总数）/ 横穿全宽不翻区 / 宽限内保持方向 / 与 isHovered 解耦 / 右锁让位腾宽（A3–A7） | ✅       |
| `sync-conflict-copy`   | `verify.mjs` | Settings → Sync 冲突行 Copy for Agent（title 含计数）/ payload 走 Go 渲染源（SyncConflictsCopy == RenderAll，含 Task + 输出契约）/ Review 抽屉逐条复制+粘回 resolve / conflicts=0 零态不渲染（造 store 文件驱动） | ✅       |
| `sync-diagnostics-copy` | `verify.mjs` | 同步诊断复制：none 传输 probe 短路 / 不可达 server 的 checks+fix payload / 失败 run 的 lastError+journal payload（跑真实失败 sync）/ JournalTail n 上限与 CLI 行格式 | ✅       |
| `term-failure-copy`    | `verify.mjs` | 终端失败复制：真实 exit 3 命令块驱动——失败提示条 + Copy for agent payload（命令行/cwd/exit code/末段输出/三段式契约）；exit 0 块不渲染 | ✅       |
| `vcs-conflict-copy`   | `verify.mjs` | VCS 冲突/失败复制：真实 git 仓库（amend 非快进 → push 被拒；双分支改同一行 → merge 冲突）驱动——失败卡复制含 stderr 被拒原因、冲突条复制含三标记 + `=== path ===` 分段、干净仓库无冲突条 | ✅       |
| `waveconfig-json-error` | `verify.mjs` | 设置 JSON 校验失败复制：Monaco 真实键入坏 JSON（char 事件驱动 EditContext）→ Save → 失败条 + payload（行列/±5 行片段/键名/三段式契约）；初始合法态无按钮；修复后失败条消失 | ✅       |
| `conn-typeahead-rail`  | `verify.mjs` | 连接下拉（Connect to）：打开瞬间骨架必现 / 右栏右边缘极差 ≤1px 且贴边 / hover 复制槽浮现（hover 前后行高零位移 + 点击 copied 反馈）/ localStorage 使用计数改行序；注入三条假连接 + 计数驱动，不碰真实配置 | ✅       |
| `newtab-empty`       | `verify.mjs` | 新建 Tab 不自动建 Terminal：点 Add Tab → 空 Tab「暂无 Block」引导 + 全页 0 个 block；点「新建 Terminal」→ 出块可出门 | ✅       |
| `tab-collapse-cross-renderer` | `verify.mjs` | 「收起到更多」跨 renderer 一致性：播种 5 Tab → IPC 收起 → 每个 Tab renderer 主栏都不渲染它 → 更多下拉 data-hidden/data-dimmed=true → 点开主栏复现 → 再收起并切 Tab 仍一致（独立 profile + 端口 9246/51840） | — 未跑 |
| `tab-startup-restore` | `verify.mjs` | 重启恢复：同 profile 杀掉再起后，主栏应恢复上次打开的全部 Tab（数量/顺序/激活一致 + 无 `unopened-this-launch` 灰化），而不是只显示激活那一个（独立 profile + 端口 9236/51830） | ✅       |
| `tab-info-card-freshness` | `verify.mjs` | Tab 悬浮卡数据新鲜度：播种 2 Tab → 非激活 Tab hover 基线 0 agent 行 → **鼠标不动**走 renderer RPC 写 agent meta → 卡片就地出现 agent 行且 provider=pi（快照读版本会停在旧值，必须移开再 hover）；inline 子块由 dom test 覆盖（独立 profile + 端口 9247/51841） | — 见台账 |
| `tab-agent-status-modes` | `verify.mjs` | Tab Agent 状态 B/C/G：播种 6 个不同状态 Agent → B 头像栈有界 + `+N` / C 状态轨覆盖全部 / G 轨像混合；断言名称·状态·关闭不重叠、非 Agent 块排除、配置回声、三主题与垂直 Tab（独立 profile + 端口 9265/51880） | — 用户豁免 |
| `agent-resume` | `verify.mjs` | `wsh agent resume` / `session mark` 真机闭环：找空闲 pi 会话（跳过本进程与 10min 内活跃写入的）→ 建块 meta（agent:autoresume/provider/sessionid 三对）→ `--send` 注入 → turn 读路径回 `RESUME_OK` → mark/`--unmark`（含 `--marked true` vs `starred` 词表对比）→ `E_NOT_FOUND`；凭据 = renderer 直铸 launch-scope token（独立 profile + 端口 9258/51860） | ✅ |
| `agent-roundtrip` | `verify.mjs` | `wsh agent send --wait-reply` / `--no-wait` / `session wait` 真机闭环：`agent launch --profile pi` 新块 → 180s 窗口等回 `ROUNDTRIP_OK`（`replied/turn/replytext/replywaitedms`，且无 `reply-rpc-deadline` = RPC 超时已放大）→ 5s 窗口对慢任务 `replied=false`+`reply-timeout`+退出码 0（可选补收 SLOW_DONE）→ `--no-wait` 立即返回 `replycursor` 再自取 `NOWAIT_OK` → `session wait --until idle` 命中 / 不存在 key 立即 `E_NOT_FOUND`（独立 profile + 端口 9260/51870） | ✅ |
| `overview-ux` | `verify.mjs` | Overview 列表 Tab 分组 tab-first + 新建 Tab 入口 + 卡片展开/发送：台自建 Tab 全未激活→先点开 👁（fa-eye）再数组头（组头数 == tabids 数）/ 🤖 开关前后组头数不变 / 只含 Overview 块的 Tab 常驻且 `status=empty` + noBlocks / 👁 关只删 `collected` 组、开回恢复基线（旧「本次打开的 Tab」筛选已退役，F-1205） / 汇总行 N·M 与 DOM 计数自洽 / 刷新后面板挂上 1.2s 内组头齐 / 首屏批量 prime `GetObjects` 1..3 次 / 工具栏「＋ 新建 Tab」→ 空 Tab（tabids +1、组头 +1、激活 Tab 不变）/ 组尾入口 → 空 Tab + Agent（新 Tab `blockids` = 1 且块 meta 含 `agent:*`、不抢焦点）/ 点 agent 行 → 展开体 + composer 聚焦 + Esc 收起 / 勾「发送后等回复」发 `CARD_OK` → 徽章「收到回复」+ 卡片内出现 `CARD_OK` / 取消勾选再发 → ≤3s 徽章「已提交/未确认提交」（非回复）且另一行仍可展开（真发送用台内自起 pi 块：`AgentLaunchCommand` + `ControllerResyncCommand`，起不来记 skipped）（独立 profile + 端口 9261/51862） | ✅ |
| `agent-1130-trio` | `verify.mjs` | 2026-11-30 三包联合验收：Agent 管理面板 6 行 + 启停开关写回（New Agent / Overview ＋新建 / 定时任务下拉隐藏、AI Sessions 来源与历史仍在、开关恢复）；OpenCode `plugins/snorkeling-agent-status.ts` 路径（`OPENCODE_CONFIG_DIR` 优先）+ 插件 ESM 六事件 + 旧 `plugin/` 清理 + `model.json` 模型；Antigravity `hooks.json` 合并不破坏用户键 + 五事件 + 无 `WAVETERM_*` 守卫 exit 0 + Logo/模型/`cmd:agy`/`agent:autoresume`/`agy --conversation` 恢复 + R8 未知来源零恢复入口（隔离：`OPENCODE_CONFIG_DIR` + `ANTIGRAVITY_HOOKS_DIR` + fixture provider；独立 profile + 端口 9267/51890；`--live` 才真跑 agent） | ✅ |
| `antigravity-hooks-format` | `verify.mjs` | N-1203 离线结构台（不启动 GUI/不花额度）：黄金夹具 `pkg/agentstatus/fixtures/antigravity-hooks-entry.json` 包成临时插件交给真 `agy plugin validate --strict` —— 非工具事件（SessionStart/PreInvocation/Stop）裸 handler、工具事件（Pre/PostToolUse）matcher+hooks 包装，任一结构漂移即红（夹具与 Go 侧 TestAntigravityHookEntryMatchesGoldenShape 双侧夹住） | ✅ |
| `scheduled-hero` | `verify.mjs` | 11-23 晚间批次：Overview 定时任务区（空态不渲染 / 2 卡 / 禁用置灰 / 下次运行文案 / 无 hero 不画 emoji）+ 编辑弹窗 hero 下拉（存在 / 默认「不绑定 Hero」）+ 定时任务管理弹窗（工具栏入口 / 行数 / 新建 / 行内编辑复用编辑弹窗）+ 看板拖拽（静态 0 落点 / 拖起态每 Tab 一落点 / 空 Tab 可落 / 块真值守恒 / 同 Tab 0 变更）。播种走 in-page `import()`（RpcApi 造任务、createBlock 造块、CreateEmptyTab 造空 Tab）。 | ✅ |
| `scheduled-send` | `verify.mjs` | 定时任务 send 模式（12-07-schedtask-send-mode）：目标 term 块建出并拿到 Tab / create mode=send + block 持久化且 list 回读带 block / 手动 run = success + `sent to block <id>` / `DebugTerm` 尾部命中 `SEND_PROBE_OK`（真注入+真回车）/ run 前后目标 Tab 块数不变（send 绝不新建块）/ 长输出占住 TUI 时并发第二发 = `skipped` + `previous run in flight` / 不存在的 blockid = `E_NOT_FOUND` 且错误带任务名与期望 block / 当前源码重编的 `wsh scheduledtask --help` 含 send 一节与 `--block` | ✅ |
| `inline-tab-rowheight` | `verify.mjs` | Tab 化 Block 两套菜单行高：三 preview 块并组（MergeInlineTab）→「更多」下拉与「＋」菜单每行 getBoundingClientRect 高 30px 且互相同值 + Tab 标签行仍 26px（播种走 in-page `import()` 的 createBlock，独立 profile + 端口 9337/51907） | ✅ |
| `tab-cold-switch` | `verify.mjs` | 冷切换「轻壳先上屏脱节流 → 重块全速水合」（cold-tab-switch-perf Pack 3）：播种 8 Tab × 终端 → 两轮全量遍历（LRU 淘汰）冷切 ≥5 次，wave-ready p50≤400ms / p95≤800ms + 终端可交互 ≤1500ms + 切屏 0/50/150ms 无全屏纯黑帧 + 停留 5s 无闪黑 + 热切 instant=1 ≤60ms（指标取自隔离 profile 的 waveapp.log；独立 profile `verify-tab-cold-switch` + 端口 9289/51816，不撞常驻实例）。未取得真机绿跑：2026-12-17 用户明示本机性能差不起 Electron，判据已写进脚本（`--dry` 依赖/档位校验通过），待性能恢复后补跑 | ✅ |
