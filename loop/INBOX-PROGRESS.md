# INBOX 逐条处理进度（2026-12-15 起）

> 约定：按 `loop/INBOX.md` 未勾选条目的**文件顺序**编号 #1–#33（行号见下表）。
> 每条走「nita 看任务 → agent 给方案 → nita 同意 → 才动手」。
> **进度只更新本文件**；条目处理完才回 `INBOX.md` 勾选（或搬 ARCHIVE）。

## 状态图例

`待确认` → `已同意` → `进行中` → `已完成`；`跳过` / `暂缓`（写明原因）

## 当前进度

- 正在处理：**#2**（待 nita 确认方案）
- 上次更新：2026-12-15（另：并行的 `12-15-inbox-batch-1215` 会话按 nita 离线指令完成 #1/#7/#8/#10/#18/#25/#28/#29/#30/#32 已完成，已由引擎 triage 归档到 `INBOX-ARCHIVE/2026-12.md`）
- **#1 跳过**：nita 说其他 agent 在改相关任务（Files 刷新链路）——交回对方，本清单不重复做。

## 进度表

| # | INBOX 行 | 标题（简） | 状态 | 方案/备注 |
|---|---|---|---|---|
| 1 | L10 | Files 块刷新静默吞错 | 已完成 | 并行 `12-15-inbox-batch-1215`：TreeView `onRefreshError` + preview-explorer 报错条/重试 + 重连自动重试；已 triage 归档 |
| 2 | L11 | 看板 Drawer 缺 redproof/set-priority；4 依赖零引用 | 待确认 | 已修（1cacdd5）；依赖半也过期→ 建议直接关掉 |
| 3 | L12 | 签字 hash 只能由引擎函数产出 | 未开始 | |
| 4 | L13 | queue.mjs 不认 --root；LOOP_ROOT 失效静默 0 包 | 未开始 | |
| 5 | L14 | mergeBoards 重算 summary、多仓合并丢 g8 | 未开始 | |
| 6 | L15 | 原型示例条目：预览块滚到顶轻微抖动 | 未开始 | |
| 7 | L16 | Trellis 钩子路径写死 Windows，macOS 无引擎事件 | 已完成 | `.trellis/config.yaml` 改相对路径 `../loop/bin/loop.mjs`，实测 created/started 落账 |
| 8 | L17 | F-1117-overview-card-props 缺台账事件 | 已完成 | 12-08 已验收 released（4/5, 3/3 门 clear）→ 自然闭环，已归档 |
| 9 | L18 | N-1117-tab-collapse-to-more 回填包待入库 | 未开始 | |
| 10 | L19 | package-lock 与 package.json 版本脱节 | 已完成 | 已同步（0.0.152）；release skill bump 步骤加校验命令 |
| 11 | L20 | N-1117-commontext-send-background 待入库 + tsc 基线 | 未开始 | |
| 12 | L29 | i18n:check 基线红：72 条硬编码 CJK | 未开始 | |
| 13 | L30 | overview-board / overview-ux 验证台待复跑 | 未开始 | |
| 14 | L31 | agent 路径链接补真机验证（nita 已说有空再验） | 未开始 | |
| 15 | L32 | macOS 必红：commontext compose-modal 3 例 | 未开始 | |
| 16 | L33 | macOS 必红：pkg/agentcontrol 整包 | 未开始 | |
| 17 | L34 | 状态 Hero 观察：session watch 缺字段/无否定 selector | 未开始 | |
| 18 | L35 | session watch cancel 不撤回在途唤醒（写进 guide） | 已完成 | agentguide.go + 重新生成 commands.md |
| 19 | L36 | headless agent 会话无 wsh 凭据 | 未开始 | |
| 20 | L37 | 活跃会话 session info/users/turns 必 EC-TIME | 未开始 | |
| 21 | L38 | Windows wsh 传中文参数被 MSYS 搞坏 | 未开始 | |
| 22 | L39 | session list --json 缺时间戳、字段名不一致 | 未开始 | |
| 23 | L40 | CommonText agent 侧只能 patch 不能建卡 | 未开始 | |
| 24 | L41 | web 块刷新只能 setmeta 破缓存 | 未开始 | |
| 25 | L42 | hero memory add 恒 exit 1 致脚本误判重跑 | 已完成 | agentguide.go 注明 exit 1 为设计（提案已写，勿重试） + 重新生成 commands.md |
| 26 | L43 | 时间戳口径分裂（epoch 毫秒 vs ISO） | 未开始 | |
| 27 | L44 | 九条详版见 steward problem-ledger.md（索引条） | 未开始 | |
| 28 | L45 | Tab 激活态视觉辨识度不足（先出设计稿） | 已完成 | 原型 `design/prototypes/tabs-shell-launch/tab-active-state/`（4 方案 × 4 主题，▲ 待拍板） |
| 29 | L46 | agent GUI 消息队列 pill 不支持编辑 | 已完成 | 已在 12-12 `0c8aa8ca2` 落地（store update + pill 编辑）；本轮复核 21/21 绿 |
| 30 | L47 | composer 随 Block 尺寸变化样式不美观（先只读分析） | 已完成 | 只读分析 `docs/project/composer-resize-ui-analysis.md`（未改代码） |
| 31 | L48 | loop map 过时审计 + loop/README.md 文档 bug | 未开始 | |
| 32 | L49 | CommonText Editor 无可见滚动条、收起态静默裁切 | 已完成 | modal.scss 编辑器中域 8px 滚动条 + 四主题 thumb token + 收起态渐隐 |
| 33 | L50 | agent GUI 恢复会话无法选 Tab / Tab 化 | 未开始 | |

## 每条背景与决策记录

### #1 Files 块刷新静默吞错（2026-12-15，来自本次排查）

- **现象**：`E:/primary/work/2026-12-产品视频讲解/05-合成` 新增 2 个 srt 后，Files 块狂点刷新不显示。
- **证据**：
  - 后端正常：`wsh file ls` 返回全部 5 个文件；`waveapp.log` 10:53 有 `ListEntriesStream: .../05-合成` 说明后端执行了列举。
  - 日志同期大量异常：10:35、11:06–11:15 多个 tab 的 WS `ReadPump ... i/o timeout` 反复断连重连；
    11 点这小时 65 次 `error appending to blockfile: ... context deadline exceeded`。
  - 代码：`frontend/app/treeview/treeview.tsx` `loadChildren` 的 catch 分支——`keepCurrentChildrenOnError`（force 刷新且已有 children）时 `return prev`，**静默保留旧列表零提示**。
- **根因**：WS 断连窗口内 RPC 失败 → force 刷新走 catch → 吞错 → 界面假装刷新成功。
- **方案**（待确认）：见下方「#1 方案」。

### #2 看板 Drawer 缺 redproof/set-priority；4 依赖零引用（2026-11-05）

- **任务是什么**：两半——①看板详情 Drawer 里缺「改优先级」「记红证」两个入口；②`@dnd-kit/motion/sonner/react-resizable-panels` 零引用（要么用要么从 deps-policy 移）。
- **现状核实（两半都已完成/过期）**：
  - ① 当天就修了：`loop` 仓 commit `1cacdd5`（2026-11-05 20:13）「详情弹窗补两个入口（改优先级 P0-P3、记红证 G2 凭据）」；现状：`board/src/components/DetailDialog.tsx:433`（记红证按钮）、`:835/:1012`（PriorityChip → set-priority）；`server/lib/actions.mjs` 动作表含两者，名字被 `actions.test.mjs` EXPECTED 钉死。今日实测 `node --test "server/**/*.test.mjs"` → 106/106 pass。
  - ② `board/deps-policy.json` notes 已记 2026-11-05 复核：dnd-kit / react-resizable-panels 都在用，sonner 从未引入；motion 已 2026-11-09 移除（换 CSS keyframes）。
- **方案**：零代码改动——把 INBOX 这条勾掉/搬 ARCHIVE 即可（若 nita 同意）。
