# PRD — INBOX 批量分诊与修复（2026-12-15）

## 背景

nita 离线（做饭）前指令：拉取最新代码 → 分诊 `loop/INBOX.md` 全部条目 → 把握 ≥50% 的直接完成、<50% 保留 → UI 改动大的先出 HTML 原型 → 全部完成后提交推送并发版。

## 本批范围（把握 ≥50% 的条目）

| INBOX # | 条目 | 处置 | 判据（命令 → 期望） |
|---|---|---|---|
| 7 | Trellis 钩子写死 `E:/` 路径，macOS 上 created/started/archived 永不产生 | 钩子改相对路径 `../loop/bin/loop.mjs`（两机均同级目录），实测落账 | `task.py create` 后 `loop/LEDGER-*.jsonl` 出现 `"action":"create"` |
| 1 | Files 块刷新静默吞错：刷新失败保留旧列表零提示 | 刷新失败显性报错（行内提示 + 重试入口），WS 重连后自动重试一次 | vitest `treeview*` / `files*` 绿；失败态可渲染出错误提示 |
| 32 | CommonText compose 编辑器无滚动条（展开态无 overflow-y，收起态静默裁切） | 编辑器作用域覆盖滚动条样式（6–8px、thumb ≥0.3）+ 展开态显式 overflow-y | 样式断言/单测绿；三主题样式变量可查 |
| 29 | agent GUI queued pill 消息不支持编辑 | store 增 `update(id, body)`（保留 id/priority/位置）+ pill 编辑入口 + active 项不可编辑 | 单测：update 后内容为新值、顺序/优先级不变；active 拒编辑 |
| 28 | Tab 激活态视觉辨识不足（UI 改动大 → 先原型） | 只出交互原型 HTML 到 `design/prototypes/`，不改运行代码 | 原型文件可打开，含三主题/多维度激活态 |
| 30 | composer 在 Block 尺寸变化时样式不美观（要求只读分析先行） | 只读分析报告：现象/根因/方案候选，不改代码 | 分析文档落盘 |
| 18 / 25 | agentguide 语义补充：#18 cancel 后在途唤醒仍可能到达；#25 hero memory add exit 1 为预期 | 文档条目补充 | guide 文本含这两条说明 |
| 10 | package-lock 与 package.json 版本脱节风险 | 复核已同步 + release skill 加发布前 lock 校验步骤 | skill 文本含校验命令 |
| 8/9/11 | 三包台账事件缺失/待入库（引擎此前 macOS 不可用） | 用引擎 CLI 补记事件/分诊入库（只经 queue.mjs/ledger.mjs） | `queue show --id X` 可见事件 |

## 明确保留（把握 <50% 或需人拍板）

- 引擎仓自身问题（#2/#3/#4/#5）：属 `/Users/nita/Primary/projects/loop` 引擎/看板仓，有自己的测试门，且 #4 的 `--root` 静默问题按 SKILL.md 已部分修复（现在 exit 2），不夜间擅自改引擎。
- #6 原型示例抖动（描述过泛，无判据）。
- #12 i18n 72 条专项收口（需要 allowlist 决策）。
- #13 overview-board / overview-ux 真机复跑（需要长时 Electron 实例；本机性能差，留 nita 在时安排）。
- #14 已由 nita 2026-11-24 批示「不需要真机验证」→ 归档不执行。
- #15 compose-modal 3 例 macOS 红（前 2 例 mock 漂移需逐例诊断，把握 <50%）。
- #16 pkg/agentcontrol 测试隔离（DB 残留，把握 <50%）。
- #17 ①lastdeliveredat/lasteid ②`!` 否定语法（后端观测性增强，设计取舍未定）；③④观察项。
- #19 headless token（安全模型需人拍板）。
- #20 活跃会话尾部快读原语（新面，需设计）。
- #21 Windows MSYS 中文参数（本机无法验证 Windows 行为）。
- #22 session list 时间戳（字段口径需对齐设计，先留）。
- #23 CommonText create 入口（需人批闸门设计）。
- #24 web 块 refresh 重读（跨面语义未定）。
- #26 时间戳口径统一（需逐源审计）。
- #27 详版指引（信息条目）。
- #31 loop map 过时审计（报告可出，但重建 map/数据补清单需 nita 批准；本轮时间盒内保留）。
- #33 aisessions Tab 化恢复（条目自身要求先确认「以往」指哪种）。

## 交付

1. 上述代码/文档改动 + 对应单测。
2. `HANDOFF.md` / `docs/project/verify-ledger.md` 按仓库惯例补记。
3. 提交推送；按 `snorkeling-release` skill 发 `0.0.153`。
4. INBOX 已处置条目勾选归档（经引擎 triage），保留条目原地。

## 假设（nita 离线，采用最合理默认）

- macOS 与 Windows 上 loop 引擎均为消费仓同级目录（`../loop`），钩子用相对路径跨平台。
- 发版阻断 8 个 S0/S1 由 nita 的「发版」明确指令覆盖；release notes 注明。
- 本批不做引擎仓改动；引擎只作为 CLI 使用。
