/**
 * Hero × CommonText 联邦数据驱动中枢 — 共享状态与数据引擎
 *
 * 核心原则：
 * 1. 不接管项目数据：Native CommonText 存内置库；项目 INBOX.md / loop / Hero Markdown 均保留原路径，
 *    中枢仅通过 Source Adapter 挂载查询、统一投影，动作回写原文件并留痕。
 * 2. 一份数据多视图：审批中心 / 跨项目 Inbox / 角色总览 / Note / Text / Agent 自建视图
 *    全部由同一份 RECORDS + SCHEMA + SOURCES + ACTIONS 驱动。
 * 3. 数据反驱 Hero：人在任意视图点 Action，除更新记录与回写原文件外，可自动唤醒对应 Hero
 *    的 headless agentrun 执行并回传回执。
 */
(function (global) {
  "use strict";

  const CHIPS = [
    { key: "pi", label: "Pi", glyph: "π", color: "#d3d7cf" },
    { key: "antigravity", label: "Antigravity", glyph: "∆", color: "#d3d7cf" },
    { key: "codex", label: "Codex", glyph: "◈", color: "#d3d7cf" },
    { key: "claude", label: "Claude", glyph: "✳", color: "#d97757" },
    { key: "opencode", label: "OpenCode", glyph: "▣", color: "#4a9eff" }
  ];

  const INITIAL_SOURCES = [
    {
      id: "src-commontext",
      name: "CommonText 内置库",
      short: "CommonText",
      kind: "native",
      ownership: "managed",
      icon: "💬",
      color: "#58c142",
      path: "~/.snorkeling/commontext.sqlite (db_common_text)",
      parser: "sqlite-records",
      writeback: "直接读写 SQLite + 跨机同步（Agent 建卡锁 PendingReview）",
      project: "全局",
      mounted: true,
      syncedAt: "刚刚"
    },
    {
      id: "src-proj-snorkeling",
      name: "snorkeling · 项目 Inbox",
      short: "snorkeling/INBOX.md",
      kind: "project-file",
      ownership: "external",
      icon: "📁",
      color: "#53b4ea",
      path: "E:/code/snorkeling/INBOX.md",
      parser: "markdown-inbox",
      writeback: "原地回写 Markdown 行状态与批注，不搬移文件",
      project: "snorkeling",
      mounted: true,
      syncedAt: "12秒前"
    },
    {
      id: "src-proj-hnode",
      name: "hnode-demo · 项目 Inbox",
      short: "hnode/docs/INBOX.md",
      kind: "project-file",
      ownership: "external",
      icon: "🏥",
      color: "#a78bfa",
      path: "E:/code/hnode-demo/docs/INBOX.md",
      parser: "markdown-inbox",
      writeback: "原地回写 Markdown，保留项目自身 git 提交节奏",
      project: "hnode-demo",
      mounted: true,
      syncedAt: "1分钟前"
    },
    {
      id: "src-hero-files",
      name: "Hero 档案源（纯 Markdown）",
      short: "heros/*/.hero/MEMORY/",
      kind: "hero-file",
      ownership: "external",
      icon: "🦸",
      color: "#e0b956",
      path: "E:/primary/heros/*/.hero/MEMORY/{inbox,journal}.md",
      parser: "hero-markdown",
      writeback: "通过 wsh hero memory approve 回写原 Markdown",
      project: "Hero 档案",
      mounted: true,
      syncedAt: "实时"
    }
  ];

  const INITIAL_SCHEMA = {
    fields: [
      { key: "title", label: "标题", type: "text", writable: true },
      { key: "type", label: "类型", type: "select", writable: false },
      { key: "sourceId", label: "数据源", type: "source", writable: false },
      { key: "project", label: "项目", type: "select", writable: false },
      { key: "heroId", label: "关联 Hero", type: "hero", writable: true },
      { key: "status", label: "状态", type: "select", writable: true, options: ["pending", "doing", "done", "read", "rejected"] },
      { key: "sourceUri", label: "原文件溯源", type: "uri", writable: false },
      { key: "tags", label: "标签", type: "multiselect", writable: true },
      { key: "rev", label: "版本", type: "number", writable: false },
      { key: "time", label: "时间", type: "time", writable: false }
    ],
    types: [
      { key: "proposal", label: "提议", icon: "⚡", color: "#e0b956", group: "approval" },
      { key: "gate", label: "门禁", icon: "⏸", color: "#53b4ea", group: "approval" },
      { key: "schema_mount", label: "源/视图扩展", icon: "🧩", color: "#a78bfa", group: "approval" },
      { key: "inbox", label: "项目 Inbox", icon: "📥", color: "#53b4ea", group: "inbox" },
      { key: "report", label: "汇报/回执", icon: "📰", color: "#6ee785", group: "inbox" },
      { key: "msg", label: "交代/传话", icon: "✉", color: "#38bdf8", group: "inbox" },
      { key: "note", label: "Note 笔记", icon: "🗒", color: "#58c142", group: "note" },
      { key: "text", label: "Text 常用文本", icon: "💬", color: "#c3c8c2", group: "text" }
    ]
  };

  const INITIAL_VIEWS = [
    { id: "v-approval", name: "审批中心", icon: "⚡", kind: "approval", builtin: true, desc: "全系统唯一审批收口（提议 / 门禁 / 文本待批 / 源扩展）" },
    { id: "v-inbox", name: "跨项目 Inbox", icon: "📥", kind: "inbox", builtin: true, desc: "不接管原文件，跨项目聚合查询所有 INBOX.md 与 Hero 动态" },
    { id: "v-studio", name: "角色总览", icon: "🎭", kind: "studio", builtin: true, desc: "按 Hero 聚合：谁在后台值勤、谁开着 TUI、谁在等你拍板" },
    { id: "v-note", name: "Note", icon: "🗒", kind: "note", builtin: true, desc: "Markdown 蓝图与长期思考，可一键引入 Inbox/审批结论并 @Hero" },
    { id: "v-text", name: "常用文本", icon: "💬", kind: "text", builtin: true, desc: "常用提示词与片段库（与右侧极速 Text 浮窗共享同一数据源）" },
    { id: "v-sources", name: "联邦数据源", icon: "🔌", kind: "sources", builtin: true, desc: "查看内置库与各项目原文件挂载，管理解析器与写回规则" }
  ];

  const INITIAL_HEROES = [
    {
      id: "steward",
      name: "Copilot 副驾",
      emoji: "✈️",
      role: "全盘态势 · 日报汇总 · 阻塞识别 · 跨项目交接",
      provider: "pi",
      model: "deepseek/deepseek-v4.1-flash",
      homePath: "E:/primary/heros/steward",
      execMode: "headless", // headless | tui | idle
      runtimeNote: "agentrun warm · 后台静默值勤",
      trustBudget: { used: 4, max: 10 },
      tuiBlockId: null,
      chat: [
        { who: "me", time: "08:50", text: "今天帮我盯一下 snorkeling 和 hnode-demo 两边的 INBOX，有卡点直接标出来。" },
        { who: "hero", time: "09:00", text: "收到，已通过联邦数据源扫描两处 INBOX.md（原文件零改动）。早报已落进跨项目 Inbox，有 1 条记忆提议等你批准。" }
      ]
    },
    {
      id: "duty-relay",
      name: "Duty Relay",
      emoji: "🛎️",
      role: "夜间/空闲值勤 · 门禁放行 · 接力排程",
      provider: "pi",
      model: "deepseek/deepseek-v4.1-flash",
      homePath: "E:/primary/heros/duty-relay",
      execMode: "headless",
      runtimeNote: "agentrun · 卡在权限门禁",
      trustBudget: { used: 2, max: 5 },
      tuiBlockId: null,
      chat: [
        { who: "hero", time: "10:42", text: "我在跑端到端回归截图对比时被目录权限门挡住了，已经把门禁卡推到审批中心，你放行后我立刻继续。" }
      ]
    },
    {
      id: "snorkeling-release",
      name: "Snorkeling Release",
      emoji: "🚀",
      role: "发版护航 · bump · tag · CI 监跑 · 发布说明",
      provider: "pi",
      model: "claude-sonnet-4",
      homePath: "E:/primary/heros/snorkeling-release",
      execMode: "idle",
      runtimeNote: "进程已空闲回收 · 发消息自动续接",
      trustBudget: { used: 1, max: 3 },
      tuiBlockId: null,
      chat: [
        { who: "hero", time: "08:44", text: "v0.14.6-beta.0.0.155 已全部绿灯。需要发下一版时直接在这儿说一声，或者在发版单里点动作驱动我。" }
      ]
    },
    {
      id: "disk-keeper",
      name: "磁盘保洁Hero",
      emoji: "🧹",
      role: "磁盘盘点 · 归档记账 · 缓存清理 · junction 巡检",
      provider: "pi",
      model: "pi",
      homePath: "E:/primary/heros/disk-keeper",
      execMode: "idle",
      runtimeNote: "定时 18:00 触发 · 当前休眠",
      trustBudget: { used: 3, max: 5 },
      tuiBlockId: null,
      chat: [
        { who: "hero", time: "08:31", text: "C 盘已回收 6.4 GB，明细记在 journal 里了。pnpm 缓存清理因为涉及删除，我发了审批卡等你点头。" }
      ]
    },
    {
      id: "hnode-release",
      name: "H-Node 管家",
      emoji: "🏥",
      role: "hnode-demo 三版部署 · 验收 · 探活值守",
      provider: "codex",
      model: "gpt-5.2-codex",
      homePath: "E:/primary/heros/hnode-release",
      execMode: "tui",
      runtimeNote: "已在工作区打开 TUI 块",
      trustBudget: { used: 2, max: 6 },
      tuiBlockId: "blk-tui-hnode",
      chat: [
        { who: "hero", time: "09:15", text: "7799 验收 4/5 通过，剩 1 条样式微调我在工作区 TUI 块里带着项目代码一起改着呢。" }
      ]
    },
    {
      id: "prefs-auditor",
      name: "偏好审查官",
      emoji: "📋",
      role: "沉淀开发偏好 · 提炼 CommonText 片段 · 规矩真源",
      provider: "pi",
      model: "deepseek/deepseek-v4.1-flash",
      homePath: "E:/primary/heros/prefs-auditor",
      execMode: "headless",
      runtimeNote: "agentrun warm · 后台整理中",
      trustBudget: { used: 5, max: 8 },
      tuiBlockId: null,
      chat: [
        { who: "hero", time: "09:30", text: "从昨天会话里提炼出一条高频排障 Prompt，已用 wsh data create 落成「待批准」Text 卡，你批完就会进常用文本库。" }
      ]
    }
  ];

  const INITIAL_RECORDS = [
    // --- 审批源 1：Hero 档案提议（回写 Hero Markdown）---
    {
      id: "rec-prop-1",
      title: "写入 lessons · spawn 前置注入 GOMEMLIMIT",
      type: "proposal",
      sourceId: "src-hero-files",
      project: "Hero 档案",
      heroId: "steward",
      status: "pending",
      risk: "低",
      time: "09:03",
      rev: 3,
      tags: ["记忆提议", "Go"],
      sourceUri: "E:/primary/heros/steward/.hero/MEMORY/inbox.md#L14",
      sum: "昨晚连续拉起 4 个终端块触发 OOM，建议把环境变量前置规范写进 steward/MEMORY/lessons.md。",
      body: "证据：昨晚 23:14 连续 spawn 4 个 headless 子进程时内存瞬峰突破阈值。\n\n批准后将执行：wsh hero memory approve steward 2026-12-19T09:03 --yes（原地追加至 lessons.md，不进 SQLite 接管）。",
      diff: {
        file: "E:/primary/heros/steward/.hero/MEMORY/lessons.md",
        before: "# Lessons\n- 子进程环境变量在启动后按需补齐",
        after: "# Lessons\n- 子进程环境变量（含 GOMEMLIMIT）必须在 cmd.Start() 前组装完毕"
      },
      triggerHero: "steward",
      triggerPrompt: "已批准你的 lessons 记忆提议，请完成回写并在 journal 留一条审计。"
    },

    // --- 审批源 2：Agent 运行门禁 ---
    {
      id: "rec-gate-1",
      title: "权限门禁 · 读取 verify-runs/ 跑端到端截图对比",
      type: "gate",
      sourceId: "src-proj-snorkeling",
      project: "snorkeling",
      heroId: "duty-relay",
      status: "pending",
      risk: "中",
      time: "10:42",
      rev: 2,
      tags: ["门禁", "卡住了"],
      sourceUri: "E:/code/snorkeling/INBOX.md#L27",
      sum: "Duty Relay 正在执行 UI 回归截图，需要临时读写 E:/code/snorkeling/verify-runs/ 目录。",
      body: "当前状态：已挂起等待 18 分钟。放行后仅读写 verify-runs/ 产物目录，不触碰源码与系统配置。",
      diff: {
        file: "E:/code/snorkeling/INBOX.md#L27",
        before: "- [ ] [GATE] verify-runs 目录读写授权 (waiting)",
        after: "- [x] [GATE] verify-runs 目录读写授权 (approved by human)"
      },
      triggerHero: "duty-relay",
      triggerPrompt: "目录权限门已放行，请继续完成 verify-runs 截图回归并汇报结果。"
    },

    // --- 审批源 3：CommonText Agent 建卡（PendingReview，对应 Round 65 真实能力）---
    {
      id: "rec-text-pending-1",
      title: "排障速查 · Windows Go 测试隔离环境命令",
      type: "text",
      sourceId: "src-commontext",
      project: "全局",
      heroId: "prefs-auditor",
      status: "pending",
      pendingReview: true,
      createdBy: "agent:prefs-auditor",
      risk: "低",
      time: "09:30",
      rev: 1,
      tags: ["golang", "windows", "常用命令"],
      sourceUri: "db_common_text#rec-text-pending-1 (PendingReview)",
      sum: "powershell -NoProfile -ExecutionPolicy Bypass -Command \". .\\scripts\\use-local-env.ps1 -Quiet; go test ./...\"",
      body: "powershell -NoProfile -ExecutionPolicy Bypass -Command \". .\\scripts\\use-local-env.ps1 -Quiet; go test ./pkg/hero/... -count=1\"",
      diff: {
        file: "db_common_text (SQLite)",
        before: "pending_review = true（仅审批态可见，不同步到其他设备）",
        after: "pending_review = false（转正进入 Text 常用文本库，并开启跨机同步）"
      },
      triggerHero: "prefs-auditor",
      triggerPrompt: "你提议的 CommonText 卡片已批准入库。"
    },

    // --- 审批源 4：高风险动作审批 ---
    {
      id: "rec-prop-2",
      title: "删除 D:\\cache\\pnpm 下 30 天未访问的 412 个缓存包",
      type: "proposal",
      sourceId: "src-hero-files",
      project: "Hero 档案",
      heroId: "disk-keeper",
      status: "pending",
      risk: "高",
      time: "08:35",
      rev: 1,
      tags: ["清理", "高风险"],
      sourceUri: "E:/primary/heros/disk-keeper/.hero/MEMORY/inbox.md#L8",
      sum: "预计回收 3.8 GB；已逐条记账到 archive-ledger.md，删前会二次校验硬链接引用。",
      body: "风险说明：属于不可逆删除动作（高风险），即使在信任预算内也强制转人工拍板。",
      diff: {
        file: "E:/primary/heros/disk-keeper/.hero/MEMORY/inbox.md#L8",
        before: "- 状态: pending (awaiting human approval)",
        after: "- 状态: approved · 触发 disk-keeper 执行清理"
      },
      triggerHero: "disk-keeper",
      triggerPrompt: "pnpm 缓存清理已批准，请执行清理并把回收结果写回 journal。"
    },

    // --- 跨项目 Inbox：来自 snorkeling/INBOX.md（外部文件，不接管！）---
    {
      id: "rec-inbox-snk-1",
      title: "W3-2 全文搜索无命中路径评估 FTS5 trigram 预筛",
      type: "inbox",
      sourceId: "src-proj-snorkeling",
      project: "snorkeling",
      heroId: "steward",
      status: "doing",
      time: "09:12",
      rev: 4,
      tags: ["性能", "SQLite"],
      sourceUri: "E:/code/snorkeling/INBOX.md#L42",
      sum: "阶段 C 流式搜索已降 99.3% 内存，但无命中查询仍扫 866MB；原文件记录在 snorkeling/INBOX.md 第 42 行。",
      body: "原文位置：E:/code/snorkeling/INBOX.md 第 42-48 行。\n\n中枢未接管此条目：勾选处理或指派 Hero 时，仅原地更新 INBOX.md 对应行，并把任务派给对应 Hero。",
      diff: {
        file: "E:/code/snorkeling/INBOX.md#L42",
        before: "- [ ] #22 W3-2 FTS5 trigram 预筛选评估",
        after: "- [~] #22 W3-2 FTS5 trigram 预筛选评估 (assigned → @steward)"
      },
      triggerHero: "steward",
      triggerPrompt: "请基于 E:/code/snorkeling/INBOX.md#L42 给出一份 FTS5 trigram 评估草稿。"
    },
    {
      id: "rec-inbox-snk-2",
      title: "README 四语言补全后，确认 Docsite Pages 是否开启",
      type: "inbox",
      sourceId: "src-proj-snorkeling",
      project: "snorkeling",
      heroId: "snorkeling-release",
      status: "unread",
      time: "08:20",
      rev: 2,
      tags: ["文档", "CI"],
      sourceUri: "E:/code/snorkeling/INBOX.md#L61",
      sum: "Build 步骤已全绿，Deploy to GitHub Pages 因 fork 未启用 Pages 报 404，需决定开启或降级为 build-only。",
      body: "来自 E:/code/snorkeling/INBOX.md#L61。点击「交给 Hero 处理」可直接让 Snorkeling Release 起草 workflow 降级 PR。",
      diff: {
        file: "E:/code/snorkeling/INBOX.md#L61",
        before: "- [ ] #31 Docsite Pages 404 决策",
        after: "- [x] #31 Docsite Pages 404 决策 (已交由 @snorkeling-release)"
      },
      triggerHero: "snorkeling-release",
      triggerPrompt: "请检查 docsite workflow，准备一份改为 build-only 校验的改动方案。"
    },

    // --- 跨项目 Inbox：来自 hnode-demo/docs/INBOX.md（另一个项目！）---
    {
      id: "rec-inbox-hnode-1",
      title: "7801 实例探活 30 分钟偶发 2 次超时（未达告警线）",
      type: "inbox",
      sourceId: "src-proj-hnode",
      project: "hnode-demo",
      heroId: "hnode-release",
      status: "unread",
      time: "08:52",
      rev: 1,
      tags: ["探活", "线上观察"],
      sourceUri: "E:/code/hnode-demo/docs/INBOX.md#L18",
      sum: "来自 hnode-demo 项目仓库的 INBOX.md，不必切去那个目录翻文件，这里直接聚合可见。",
      body: "原文件：E:/code/hnode-demo/docs/INBOX.md#L18。\n7801 端口在 08:22 与 08:47 各出现一次 >3s 响应，随后自愈。建议让 H-Node 管家拉取最近 50 行慢日志排查。",
      diff: {
        file: "E:/code/hnode-demo/docs/INBOX.md#L18",
        before: "- [ ] 7801 探活偶发超时待查",
        after: "- [~] 7801 探活偶发超时待查 (@hnode-release 排查中)"
      },
      triggerHero: "hnode-release",
      triggerPrompt: "请排查 hnode-demo 7801 端口 08:22 与 08:47 的慢响应日志。"
    },

    // --- 汇报 & 传话 ---
    {
      id: "rec-rep-1",
      title: "Copilot 今日晨报：6 项已收尾，1 项门禁阻塞",
      type: "report",
      sourceId: "src-hero-files",
      project: "Hero 档案",
      heroId: "steward",
      status: "unread",
      time: "09:00",
      rev: 1,
      tags: ["晨报", "态势"],
      sourceUri: "E:/primary/heros/steward/.hero/MEMORY/journal.md#L112",
      sum: "昨夜值勤完成 6 项收尾；今天最优先：放行 Duty Relay 目录门禁 + 审 1 条 CommonText 新卡。",
      body: "1. CommonText PendingReview 闸门已合入主干。\n2. Duty Relay 卡在 verify-runs 权限门。\n3. hnode-demo 的 7801 探活有 2 次抖动，已自动汇总进跨项目 Inbox。"
    },
    {
      id: "rec-msg-1",
      title: "Copilot → Snorkeling Release：下版发布说明记得带上 PendingReview",
      type: "msg",
      sourceId: "src-commontext",
      project: "snorkeling",
      heroId: "steward",
      toHeroId: "snorkeling-release",
      status: "done",
      time: "09:18",
      rev: 1,
      tags: ["Hero协同"],
      sourceUri: "db_common_text#rec-msg-1",
      sum: "Hero 间传话已签收：v0.14.6-beta.0.0.156 草稿已追加该条目。",
      body: "发自 ✈️ Copilot → 🚀 Snorkeling Release（已签收并更新发布草稿）。"
    },

    // --- Note 视图数据（type=note，原生 Markdown）---
    {
      id: "rec-note-1",
      title: "架构蓝图 · Hero × CommonText 联邦数据中枢",
      type: "note",
      sourceId: "src-commontext",
      project: "snorkeling",
      heroId: "steward",
      status: "done",
      time: "14:35",
      rev: 6,
      tags: ["架构定调", "置顶"],
      sourceUri: "db_common_text#rec-note-1",
      sum: "双核分工：Hero 管活的执行（Bot + TUI 双模式），CommonText 管联邦数据与多视图驱动。",
      body: "# Hero × CommonText 联邦数据中枢蓝图\n\n## 三条硬定调\n1. **不接管项目数据**：各项目的 `INBOX.md`、台账、Hero 的 `.hero/MEMORY/` 留在原处，中枢只挂载查询 + 写回原文件。\n2. **审批只有一个口**：Hero 提议、运行门禁、CommonText 待批卡、源扩展提议全收进审批中心。\n3. **Hero 双模式共存**：平时默认后台 `agentrun` 静默当 Bot，深度改代码时一键切回工作区 TUI 会话。\n\n## 关联引用的结论\n- 待补充：点击任意 Inbox/汇报里的「存入 Note」会自动追加到这里。"
    },
    {
      id: "rec-note-2",
      title: "本周发版备忘（0.0.156 候选清单）",
      type: "note",
      sourceId: "src-commontext",
      project: "snorkeling",
      heroId: "snorkeling-release",
      status: "done",
      time: "11:20",
      rev: 3,
      tags: ["发版", "清单"],
      sourceUri: "db_common_text#rec-note-2",
      sum: "收录 CommonText 建卡闸门、webview block refresh、session watch 否定 selector。",
      body: "# 0.0.156 发版候选\n\n- [x] CommonText agent 建卡带 PendingReview 审批闸门\n- [x] webview 块刷新接入 `preview:idxrefresh`\n- [x] `session watch --session !<blockid>` 否定 selector\n- [ ] 等待 Docsite Pages 404 最终拍板"
    },

    // --- Text 视图数据（type=text，已转正的常用文本，与右侧极速 Text 浮窗完全同源！）---
    {
      id: "rec-text-1",
      title: "代码评审标准指令（不改需求只找真风险）",
      type: "text",
      sourceId: "src-commontext",
      project: "全局",
      heroId: "steward",
      status: "done",
      pendingReview: false,
      time: "昨天",
      rev: 5,
      tags: ["prompt", "review", "置顶"],
      sourceUri: "db_common_text#rec-text-1",
      sum: "请只基于当前 git diff 做严格代码审查：优先检查边界条件、竞态、权限绕过与回归风险，按 P0/P1/P2 输出。",
      body: "请只基于当前 git diff 做严格代码审查：优先检查边界条件、竞态、权限绕过与回归风险，按 P0/P1/P2 输出，每条附 file:line 与最小修法。"
    },
    {
      id: "rec-text-2",
      title: "loop 队列体检三连命令",
      type: "text",
      sourceId: "src-commontext",
      project: "snorkeling",
      heroId: "duty-relay",
      status: "done",
      pendingReview: false,
      time: "昨天",
      rev: 2,
      tags: ["cli", "loop"],
      sourceUri: "db_common_text#rec-text-2",
      sum: "node loop/queue.mjs pending && node loop/queue.mjs list",
      body: "node loop/queue.mjs pending\nnode loop/queue.mjs list\nnode scripts/verify/index.mjs"
    },
    {
      id: "rec-text-3",
      title: "结论先行回答模板",
      type: "text",
      sourceId: "src-commontext",
      project: "全局",
      heroId: "prefs-auditor",
      status: "done",
      pendingReview: false,
      time: "2天前",
      rev: 1,
      tags: ["prompt", "偏好"],
      sourceUri: "db_common_text#rec-text-3",
      sum: "先给 1 句话结论，再列 3 条以内关键依据，最后给 1 个最推荐的下一步动作。",
      body: "请按以下结构回复：1）一句话结论；2）不超过 3 条核心依据（带文件/证据）；3）推荐的下一步动作。"
    }
  ];

  // 动作原语 = f(type, status) —— 所有视图共用这一份逻辑
  const INITIAL_ACTIONS = {
    proposal: [
      { key: "approve", label: "批准", primary: true, nextStatus: "done", receipt: "已批准并回写原文件", triggersHero: true },
      { key: "edit_approve", label: "改两笔后批", primary: false, nextStatus: "done", receipt: "按修改后批准并回写", triggersHero: true },
      { key: "reject", label: "拒绝", danger: true, nextStatus: "rejected", receipt: "已拒绝，不动原文件" }
    ],
    gate: [
      { key: "authorize", label: "放行门禁", primary: true, nextStatus: "done", receipt: "已放行，唤醒 Hero 继续执行", triggersHero: true },
      { key: "reject", label: "先拦住", danger: true, nextStatus: "rejected", receipt: "已拒绝放行" }
    ],
    schema_mount: [
      { key: "approve_mount", label: "批准挂载 & 启用视图", primary: true, nextStatus: "done", receipt: "已挂载项目源并生成新视图", triggersHero: true },
      { key: "reject", label: "暂不挂载", danger: true, nextStatus: "rejected", receipt: "已拒绝挂载提议" }
    ],
    text: [
      { key: "approve_text", label: "批准入库", primary: true, nextStatus: "done", onlyStatus: "pending", receipt: "已转正进入 Text 常用库", triggersHero: true },
      { key: "reject", label: "拒绝", danger: true, nextStatus: "rejected", onlyStatus: "pending", receipt: "已拒绝该待批文本" },
      { key: "insert", label: "插入当前焦点", primary: false, onlyStatus: "done", receipt: "已插入目标输入框" }
    ],
    inbox: [
      { key: "dispatch_hero", label: "交给 Hero 处理", primary: true, nextStatus: "doing", onlyStatus: "unread", receipt: "已原地回写状态并唤醒 Hero", triggersHero: true },
      { key: "mark_done", label: "标为完成 [x]", primary: false, nextStatus: "done", onlyNotStatus: "done", receipt: "已回写原 INBOX.md [x]" },
      { key: "to_note", label: "存入 Note", primary: false, receipt: "已追加到架构蓝图 Note" }
    ],
    report: [
      { key: "mark_read", label: "已阅", primary: false, nextStatus: "read", onlyStatus: "unread", receipt: "已标为已读" },
      { key: "to_note", label: "存入 Note", primary: false, receipt: "已沉淀到 Note" }
    ],
    msg: [
      { key: "mark_read", label: "收到", primary: false, nextStatus: "read", onlyStatus: "unread", receipt: "已签收" }
    ]
  };

  // 工作区初始 blocks（用于演示「Hero 后台 Bot → 一键打开 TUI 会话」双模式）
  const INITIAL_WORKSPACE_BLOCKS = [
    {
      id: "blk-term-main",
      kind: "term",
      title: "snorkeling · 主终端",
      cwd: "E:/code/snorkeling",
      lines: [
        "$ git status --short",
        " M pkg/commontextstore/commontext_store.go",
        "?? design/prototypes/commontext/data-driven-hub/",
        "$ wsh hero list --short",
        "✈️ steward        pi/deepseek-v4.1-flash (warm)",
        "🛎️ duty-relay     pi/deepseek-v4.1-flash (gate-wait)",
        "🏥 hnode-release  codex/gpt-5.2-codex (tui)"
      ]
    },
    {
      id: "blk-tui-hnode",
      kind: "tui-agent",
      heroId: "hnode-release",
      title: "🏥 H-Node 管家",
      provider: "codex",
      model: "gpt-5.2-codex",
      cwd: "E:/code/hnode-demo",
      injectedWorkdir: "E:/code/hnode-demo",
      lines: [
        "[TUI Session · 已绑定 hero=hnode-release]",
        "user: 帮我把 7799 控制台最后一条间距问题修完并重测。",
        "assistant: 已定位到 panel.css:84，正在跑本地构建验证..."
      ]
    }
  ];

  const INITIAL_AUDIT = [
    { seq: 1, time: "08:35", actor: "🧹 磁盘保洁Hero", action: "写入提议", target: "rec-prop-2", detail: "写入 .hero/MEMORY/inbox.md（原文件挂载投影）" },
    { seq: 2, time: "09:00", actor: "✈️ Copilot 副驾", action: "生成晨报", target: "rec-rep-1", detail: "跨源扫描 snorkeling/INBOX.md + hnode/docs/INBOX.md" },
    { seq: 3, time: "09:30", actor: "📋 偏好审查官", action: "wsh data create", target: "rec-text-pending-1", detail: "新建 CommonText 卡，PendingReview=true 锁死等人批" },
    { seq: 4, time: "10:42", actor: "🛎️ Duty Relay", action: "触发门禁", target: "rec-gate-1", detail: "verify-runs 目录授权卡停，推入唯一审批口" }
  ];

  function clone(x) {
    return JSON.parse(JSON.stringify(x));
  }

  function nowHHMM() {
    const d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function createStore() {
    let state = buildInitialState();
    const listeners = [];

    function buildInitialState() {
      return {
        stageTab: "hub",          // "hub" | "workspace"
        hubMode: "experience",    // "experience" | "data"
        activeViewId: "v-approval",
        approvalSubMode: "list",  // "list" | "deck" (牌桌逐条决断)
        inboxProjectFilter: "ALL",
        inboxSourceFilter: "ALL",
        selectedNoteId: "rec-note-1",
        peekRecordId: null,
        auditOpen: false,
        // 右侧两个保留的快捷入口浮层
        heroDrawerOpen: false,
        activeHeroId: "steward",
        heroTuiLauncherOpen: false,
        heroTuiChip: "pi",
        heroTuiModel: "",
        heroTuiInjectWorkdir: true,
        textQuickOpen: false,
        textQuickQuery: "",
        newViewModalOpen: false,
        deckOffset: 0,            // 牌桌模式「跳过」游标
        armed: null,              // 二次确认：{ key, until }（高风险批准 / 批量批准）
        noteMode: "edit",         // "edit" | "preview"
        // 数据底座
        sources: clone(INITIAL_SOURCES),
        schema: clone(INITIAL_SCHEMA),
        views: clone(INITIAL_VIEWS),
        heroes: clone(INITIAL_HEROES),
        records: clone(INITIAL_RECORDS),
        actions: clone(INITIAL_ACTIONS),
        workspaceBlocks: clone(INITIAL_WORKSPACE_BLOCKS),
        audit: clone(INITIAL_AUDIT),
        // 演示状态标记
        agentMountProposed: false,
        agentMountApproved: false,
        toast: null,
        pulseApproval: false
      };
    }

    function emit() {
      listeners.forEach((fn) => fn(state));
    }

    function subscribe(fn) {
      listeners.push(fn);
      return () => {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    }

    let toastSeq = 0;
    function showToast(msg, kind) {
      toastSeq += 1;
      state.toast = { msg, kind: kind || "ok", id: toastSeq };
      emit();
    }

    function pushAudit(actor, action, target, detail) {
      state.audit.unshift({
        seq: state.audit.length + 1,
        time: nowHHMM(),
        actor,
        action,
        target,
        detail
      });
    }

    function getSource(id) {
      return state.sources.find((s) => s.id === id) || state.sources[0];
    }

    function getHero(id) {
      return state.heroes.find((h) => h.id === id) || null;
    }

    function getTypeMeta(key) {
      return state.schema.types.find((t) => t.key === key) || { key, label: key, icon: "•", color: "#999" };
    }

    function isPendingApproval(rec) {
      if (!rec) return false;
      if (rec.status !== "pending") return false;
      return rec.type === "proposal" || rec.type === "gate" || rec.type === "schema_mount" || (rec.type === "text" && rec.pendingReview);
    }

    function pendingApprovals() {
      return state.records.filter(isPendingApproval);
    }

    function heroPendingCount(heroId) {
      return state.records.filter((r) => r.heroId === heroId && isPendingApproval(r)).length;
    }

    function heroUnreadCount(heroId) {
      return state.records.filter((r) => r.heroId === heroId && r.status === "unread").length;
    }

    function actionsFor(rec) {
      if (!rec) return [];
      const defs = state.actions[rec.type] || [];
      return defs.filter((a) => {
        if (a.onlyStatus && rec.status !== a.onlyStatus) return false;
        if (a.onlyNotStatus && rec.status === a.onlyNotStatus) return false;
        if (!a.onlyStatus && !a.onlyNotStatus && (rec.type === "proposal" || rec.type === "gate" || rec.type === "schema_mount")) {
          return rec.status === "pending";
        }
        return true;
      });
    }

    // 核心能力：数据动作反驱 Hero（模拟 pkg/agentrun 后台静默唤醒）
    function wakeHeroFromData(heroId, reasonText, sourceRecord) {
      const h = getHero(heroId);
      if (!h) return;
      const prevMode = h.execMode;
      if (h.execMode === "idle") {
        h.execMode = "headless";
      }
      h.runtimeNote = "agentrun streaming · 正在响应数据驱动事件…";
      h.chat.push({
        who: "sys",
        time: nowHHMM(),
        text: "⚡ 数据驱动唤醒：" + reasonText
      });
      emit();

      // 短延迟模拟后台流式完成并回写回执
      setTimeout(() => {
        const currentH = getHero(heroId);
        if (!currentH) return;
        currentH.runtimeNote = prevMode === "tui" ? "已在工作区打开 TUI 块" : "agentrun warm · 刚完成响应";
        const reply = sourceRecord
          ? "已收到「" + sourceRecord.title + "」的状态变化，后台已执行完成，结果写回 " + (sourceRecord.sourceUri || "记录") + "。"
          : "后台已执行完毕，进度已写回数据中心。";
        currentH.chat.push({
          who: "hero",
          time: nowHHMM(),
          text: reply
        });
        pushAudit(currentH.emoji + " " + currentH.name, "数据驱动执行完成", sourceRecord ? sourceRecord.id : heroId, reply);
        emit();
      }, 650);
    }

    // 执行记录动作（审批中心 / Hero 抽屉 / 跨项目 Inbox / Text 浮窗全部走这一个口！）
    function executeAction(recordId, actKey, editedText) {
      const rec = state.records.find((r) => r.id === recordId);
      if (!rec) return null;
      const act = actionsFor(rec).find((a) => a.key === actKey);
      if (!act) return null;

      const src = getSource(rec.sourceId);

      // 特殊动作：插入到当前焦点（工作区终端或 Hero 输入框）
      if (actKey === "insert") {
        const term = state.workspaceBlocks.find((b) => b.kind === "term");
        if (term) {
          term.lines.push("$ # [插入 CommonText] " + rec.title);
          term.lines.push("$ " + (rec.body || rec.sum));
        }
        pushAudit("👤 我", "插入常用文本", rec.id, "已插入到工作区终端：" + rec.title);
        showToast("已插入「" + rec.title + "」到当前终端");
        return rec;
      }

      // 特殊动作：存入 Note
      if (actKey === "to_note") {
        const targetNote = state.records.find((r) => r.id === state.selectedNoteId && r.type === "note")
          || state.records.find((r) => r.type === "note");
        if (targetNote) {
          targetNote.body += "\n- [" + nowHHMM() + " 引用自 " + src.short + "] **" + rec.title + "**：" + rec.sum + "（`" + rec.sourceUri + "`）";
          targetNote.rev += 1;
          targetNote.time = nowHHMM();
          pushAudit("👤 我", "沉淀进 Note", targetNote.id, "引用 " + rec.id + " (" + rec.sourceUri + ")");
          showToast("已将「" + rec.title + "」引用追加到 Note《" + targetNote.title + "》");
        }
        return rec;
      }

      // 特殊动作：批准 Agent 挂载新项目源 + 新建自定义视图！
      if (actKey === "approve_mount") {
        rec.status = "done";
        rec.rev += 1;
        rec.decided = { act: actKey, label: act.receipt, at: nowHHMM() };
        applyAgentMountExtension();
        pushAudit("👤 我", "批准挂载项目源", rec.id, "新增挂载 E:/code/vault-notes/INBOX.md + 视图「🚀 发版检查单」");
        showToast("已挂载 vault-notes/INBOX.md，并启用 Agent 扩展视图「🚀 发版检查单」！");
        if (rec.triggerHero) {
          wakeHeroFromData(rec.triggerHero, "已批准你的项目源挂载与发版检查视图扩展", rec);
        }
        emit();
        return rec;
      }

      // 通用状态流转
      if (act.nextStatus) rec.status = act.nextStatus;
      if (actKey === "approve_text") {
        rec.pendingReview = false;
      }
      if (actKey === "edit_approve" && editedText && editedText.trim()) {
        rec.sum = editedText.trim();
        if (rec.diff) rec.diff.after = editedText.trim();
      }
      rec.rev += 1;
      rec.decided = { act: actKey, label: act.receipt || act.label, at: nowHHMM() };

      // 信任预算可视化加一
      if (rec.heroId && (actKey === "approve" || actKey === "authorize" || actKey === "approve_text")) {
        const h = getHero(rec.heroId);
        if (h && h.trustBudget && h.trustBudget.used < h.trustBudget.max) {
          h.trustBudget.used += 1;
        }
      }

      // 写审计与回写说明
      const wbNote = src.ownership === "external"
        ? "已回写原文件 " + rec.sourceUri + "（未接管数据）"
        : "已更新内置库 " + rec.sourceUri;
      pushAudit("👤 我", act.label, rec.id, wbNote);
      showToast(act.receipt + " · " + (src.ownership === "external" ? "已回写原文件" : "已同步中枢"));

      // 数据变化反驱 Hero 执行！
      if (act.triggersHero && rec.triggerHero) {
        wakeHeroFromData(rec.triggerHero, rec.triggerPrompt || act.receipt, rec);
      }

      emit();
      return rec;
    }

    // 真正挂载 Agent 提议的项目源 + 业务视图（无需改任何页面代码，全靠数据驱动渲染！）
    function applyAgentMountExtension() {
      if (state.agentMountApproved) return;
      state.agentMountApproved = true;

      // 1. 新增外部项目文件挂载源
      state.sources.push({
        id: "src-proj-vault",
        name: "vault-notes · 项目 Inbox",
        short: "vault-notes/INBOX.md",
        kind: "project-file",
        ownership: "external",
        icon: "📚",
        color: "#f472b6",
        path: "E:/code/vault-notes/INBOX.md",
        parser: "markdown-inbox",
        writeback: "原地回写 Markdown，归原仓库管理",
        project: "vault-notes",
        mounted: true,
        syncedAt: "刚刚（Agent 挂载）"
      });

      // 2. 扩展 Schema 新实体类型 + 动作
      state.schema.types.push({
        key: "release_check",
        label: "发版检查",
        icon: "🚀",
        color: "#38bdf8",
        group: "custom",
        createdBy: "snorkeling-release"
      });
      state.actions.release_check = [
        { key: "run_precheck", label: "驱动 Hero 跑预检", primary: true, nextStatus: "doing", onlyStatus: "unread", receipt: "已唤醒 Snorkeling Release 执行预检", triggersHero: true },
        { key: "mark_done", label: "通过放行", primary: false, nextStatus: "done", onlyNotStatus: "done", receipt: "该检查项已通过" }
      ];

      // 3. 在左侧视图导航里动态长出 Agent 自建视图！
      state.views.push({
        id: "v-release-check",
        name: "发版检查单",
        icon: "🚀",
        kind: "custom-type",
        filterType: "release_check",
        builtin: false,
        createdBy: "🚀 Snorkeling Release",
        desc: "由 Agent 声明 Schema + Action 自动生成的数据驱动视图"
      });

      // 4. 挂载进来的新项目 Inbox 记录 + 新业务视图记录
      state.records.unshift(
        {
          id: "rec-vault-1",
          title: "归并 3 篇重复的 Playwright 调研笔记",
          type: "inbox",
          sourceId: "src-proj-vault",
          project: "vault-notes",
          heroId: "steward",
          status: "unread",
          time: nowHHMM(),
          rev: 1,
          tags: ["Obsidian", "去重"],
          sourceUri: "E:/code/vault-notes/INBOX.md#L9",
          sum: "来自刚刚挂载的 vault-notes/INBOX.md，原文件留在该仓库，无需人工切过去找。",
          body: "挂载成功后自动索引到的条目。点击「交给 Hero 处理」会原地回写状态并唤醒 Copilot。",
          diff: {
            file: "E:/code/vault-notes/INBOX.md#L9",
            before: "- [ ] 合并 Playwright 调研重复笔记",
            after: "- [~] 合并 Playwright 调研重复笔记 (@steward 处理中)"
          },
          triggerHero: "steward",
          triggerPrompt: "请处理 E:/code/vault-notes/INBOX.md#L9 的重复笔记归并。"
        },
        {
          id: "rec-rel-1",
          title: "v0.14.6-beta.0.0.156 · 三平台 CI 与产物校验",
          type: "release_check",
          sourceId: "src-proj-snorkeling",
          project: "snorkeling",
          heroId: "snorkeling-release",
          status: "unread",
          time: nowHHMM(),
          rev: 1,
          tags: ["发版", "自动驱动"],
          sourceUri: "E:/code/snorkeling/RELEASE_CHECK.md#L5",
          sum: "点右侧按钮即可直接从数据视图反向驱动 Snorkeling Release 跑预检脚本。",
          body: "这是由 Agent 声明 Schema 后自动渲染出的业务记录，不写一行定制前端页面代码。",
          triggerHero: "snorkeling-release",
          triggerPrompt: "请对 v0.14.6-beta.0.0.156 执行发版前 bump / tag 冲突 / 单测预检，并回报结果。"
        }
      );
    }

    // 演示 1：Agent 提议挂载新项目源 + 新视图（走审批闸门！）
    function demoProposeAgentMount() {
      if (state.agentMountProposed) {
        state.stageTab = "hub";
        state.activeViewId = "v-approval";
        showToast("该挂载提议已在审批中心里，点击「批准挂载 & 启用视图」即可体验", "info");
        emit();
        return;
      }
      state.agentMountProposed = true;
      const rec = {
        id: "rec-mount-1",
        title: "挂载项目源 vault-notes/INBOX.md + 启用「🚀 发版检查单」视图",
        type: "schema_mount",
        sourceId: "src-commontext",
        project: "vault-notes",
        heroId: "snorkeling-release",
        status: "pending",
        risk: "低",
        time: nowHHMM(),
        rev: 1,
        tags: ["Agent扩展", "联邦挂载"],
        sourceUri: "E:/code/vault-notes/INBOX.md (只读挂载 + 写回适配器)",
        sum: "Snorkeling Release 发现新项目 INBOX.md，提议按只读+回写方式挂载进中枢，并声明自定义类型 release_check 供数据驱动发版。",
        body: "Agent 提议声明：\n1. 新增外部数据源：E:/code/vault-notes/INBOX.md（不搬移文件）\n2. 新增实体类型：release_check（含动作「驱动 Hero 跑预检」）\n3. 左侧导航自动挂载视图：「🚀 发版检查单」",
        diff: {
          file: "Hub Registry (sources + schema + views)",
          before: "4 个数据源 · 6 个视图",
          after: "5 个数据源 (+vault-notes/INBOX.md) · 7 个视图 (+🚀 发版检查单)"
        },
        triggerHero: "snorkeling-release",
        triggerPrompt: "已启用你提议的联邦数据源与发版检查视图。"
      };
      state.records.unshift(rec);
      state.stageTab = "hub";
      state.activeViewId = "v-approval";
      state.pulseApproval = true;
      pushAudit("🚀 Snorkeling Release", "提议挂载源与视图", rec.id, "需人批准后生效（防垃圾视图污染）");
      showToast("新提议已进审批中心：点击「批准挂载 & 启用视图」查看实时扩展效果！");
      emit();
    }

    // 演示 2：Agent 通过 wsh data create 新建一条待批准 CommonText 卡片
    function demoAgentCreateText() {
      const id = "rec-text-agent-" + Date.now().toString(36).slice(-4);
      const rec = {
        id,
        title: "CDP 真机样式取证脚本模板（Agent 新建）",
        type: "text",
        sourceId: "src-commontext",
        project: "snorkeling",
        heroId: "prefs-auditor",
        status: "pending",
        pendingReview: true,
        createdBy: "agent:prefs-auditor",
        risk: "低",
        time: nowHHMM(),
        rev: 1,
        tags: ["electron", "cdp", "待批"],
        sourceUri: "db_common_text#" + id + " (PendingReview)",
        sum: "node scripts/inspect-electron-ui.mjs state && node scripts/inspect-electron-ui.mjs screenshot",
        body: "node scripts/inspect-electron-ui.mjs state\nnode scripts/inspect-electron-ui.mjs style \"Common Text\"\nnode scripts/inspect-electron-ui.mjs screenshot",
        diff: {
          file: "db_common_text (SQLite)",
          before: "pending_review = true（未同步）",
          after: "pending_review = false（批准转正进常用文本库）"
        },
        triggerHero: "prefs-auditor",
        triggerPrompt: "你创建的 CDP 速查卡片已批准入库。"
      };
      state.records.unshift(rec);
      state.pulseApproval = true;
      pushAudit("📋 偏好审查官", "wsh data create", id, "新建 PendingReview 常用文本卡，同步出现在审批中心与 Text 面板");
      showToast("Agent 新建了 1 条待批文本卡（审批中心与右侧 Text 同步 +1）");
      emit();
    }

    // 演示 3：模拟 Hero 突然触发一个门禁卡点
    function demoTriggerGate() {
      const id = "rec-gate-" + Date.now().toString(36).slice(-4);
      const rec = {
        id,
        title: "推送门禁 · 向 origin/main 推送 2 个测试隔离修复 commit",
        type: "gate",
        sourceId: "src-proj-snorkeling",
        project: "snorkeling",
        heroId: "snorkeling-release",
        status: "pending",
        risk: "高",
        time: nowHHMM(),
        rev: 1,
        tags: ["git-push", "门禁"],
        sourceUri: "E:/code/snorkeling/INBOX.md#L79",
        sum: "测试全绿，推送远端前需要你手动放行。",
        body: "涉及分支：main（2 commits）。放行后将唤醒 Snorkeling Release 完成推送并更新原 INBOX.md。",
        diff: {
          file: "E:/code/snorkeling/INBOX.md#L79",
          before: "- [ ] [GATE] git push origin main (blocked)",
          after: "- [x] [GATE] git push origin main (authorized)"
        },
        triggerHero: "snorkeling-release",
        triggerPrompt: "推送门禁已放行，请执行 git push 并回写结果。"
      };
      state.records.unshift(rec);
      const h = getHero("snorkeling-release");
      if (h) {
        h.execMode = "headless";
        h.runtimeNote = "agentrun · 卡在推送门禁";
        h.chat.push({ who: "hero", time: nowHHMM(), text: "2 个 commit 已准备好，我在等推送门禁放行（审批中心或这里直接点都可以）。" });
      }
      state.pulseApproval = true;
      pushAudit("🚀 Snorkeling Release", "触发推送门禁", id, "已推送到审批中心与右侧 Hero 抽屉");
      showToast("Snorkeling Release 触发了一条推送门禁（审批中心 +1）");
      emit();
    }

    // 人在 Hero Bot 抽屉里发消息（默认走后台 agentrun，无需先开 TUI！）
    function sendHeroMessage(heroId, text) {
      const h = getHero(heroId);
      const clean = String(text || "").trim();
      if (!h || !clean) return;
      h.chat.push({ who: "me", time: nowHHMM(), text: clean });
      if (h.execMode === "idle") h.execMode = "headless";
      h.runtimeNote = "agentrun streaming · 思考并检索中…";

      // 同步落一条交代记录到数据中心
      const msgRec = {
        id: "rec-msg-" + Date.now().toString(36).slice(-4),
        title: "交代给 " + h.name + "：" + clean.slice(0, 28),
        type: "msg",
        sourceId: "src-commontext",
        project: "即时调度",
        heroId: h.id,
        status: "doing",
        time: nowHHMM(),
        rev: 1,
        tags: ["Bot对话", h.name],
        sourceUri: "db_common_text#hero-thread-" + h.id,
        sum: clean,
        body: "发自 👤 我 → " + h.emoji + " " + h.name + "（后台 agentrun 自动接话，无需手动开 TUI 会话）。"
      };
      state.records.unshift(msgRec);
      pushAudit("👤 我", "发消息给 Hero", msgRec.id, h.emoji + " " + h.name + "：" + clean.slice(0, 36));
      emit();

      setTimeout(() => {
        const cur = getHero(heroId);
        if (!cur) return;
        cur.runtimeNote = cur.tuiBlockId ? "已在工作区打开 TUI 块" : "agentrun warm · 后台待命中";
        cur.chat.push({
          who: "hero",
          time: nowHHMM(),
          text: "收到「" + clean + "」。我已经在后台静默跑完初步核查，结果同步写回跨项目 Inbox。如果你要看终端细节或深度结对改代码，点右上角「↗ 打开 TUI 会话」即可无缝接管。"
        });
        msgRec.status = "done";
        emit();
      }, 600);
    }

    // Hero 双模式切换：从 Bot 轻对话一键升级/新建工作区 TUI 会话块！
    function launchHeroTui(heroId, provider, modelOverride, injectWorkdir) {
      const h = getHero(heroId);
      if (!h) return;
      const existing = state.workspaceBlocks.find((b) => b.heroId === heroId);
      if (existing) {
        state.stageTab = "workspace";
        state.heroTuiLauncherOpen = false;
        showToast("已切换到 " + h.name + " 的工作区 TUI 会话块");
        emit();
        return;
      }
      const blkId = "blk-tui-" + heroId;
      const usedModel = (modelOverride || "").trim() || h.model || "default";
      const usedProvider = provider || h.provider || "pi";
      state.workspaceBlocks.push({
        id: blkId,
        kind: "tui-agent",
        heroId: h.id,
        title: h.emoji + " " + h.name,
        provider: usedProvider,
        model: usedModel,
        cwd: h.homePath,
        injectedWorkdir: injectWorkdir ? "E:/code/snorkeling" : "",
        lines: [
          "[TUI Session · wsh agent resume / launch · hero=" + h.id + "]",
          "provider=" + usedProvider + "  model=" + usedModel + (injectWorkdir ? "  workdir=E:/code/snorkeling" : ""),
          "已自动承接 Bot 最近对话上下文，现在可直接像传统终端一样深度交互。"
        ]
      });
      h.execMode = "tui";
      h.tuiBlockId = blkId;
      h.runtimeNote = "已在工作区打开 TUI 块";
      h.chat.push({
        who: "sys",
        time: nowHHMM(),
        text: "↗ 已在工作区打开 TUI 会话（" + usedProvider + " / " + usedModel + (injectWorkdir ? " · 已注入主工作目录" : "") + "）"
      });
      state.heroTuiLauncherOpen = false;
      state.stageTab = "workspace";
      pushAudit("👤 我", "打开 TUI 会话", blkId, h.emoji + " " + h.name + " 升级为工作区 TUI 块");
      showToast("已在工作区为 " + h.name + " 打开 TUI 会话（Bot 与 Session 双模式互通）");
      emit();
    }

    // 自定义新建数据驱动视图
    function createCustomView(name, filterType) {
      const clean = String(name || "").trim();
      if (!clean) return;
      const tm = getTypeMeta(filterType);
      const id = "v-custom-" + Date.now().toString(36).slice(-4);
      state.views.push({
        id,
        name: clean,
        icon: tm.icon || "🔖",
        kind: "custom-type",
        filterType,
        builtin: false,
        createdBy: "👤 我",
        desc: "自定义数据驱动视图（type = " + filterType + "）"
      });
      state.activeViewId = id;
      state.newViewModalOpen = false;
      pushAudit("👤 我", "新建视图", id, "「" + clean + "」筛选类型=" + filterType);
      showToast("已新建数据视图「" + clean + "」");
      emit();
    }

    function updateNote(noteId, body) {
      const rec = state.records.find((r) => r.id === noteId && r.type === "note");
      if (!rec) return;
      rec.body = body;
      const firstLine = String(body).split("\n").map((s) => s.replace(/^#+\s*/, "").trim()).find(Boolean) || rec.title;
      rec.sum = firstLine.slice(0, 60);
      rec.rev += 1;
      rec.time = nowHHMM();
      emit();
    }

    // 牌桌模式：把当前顶牌挪到队尾（不做决定）
    function deckSkip() {
      state.deckOffset += 1;
      emit();
    }

    // 可批量的只有「低风险提议 / 低风险待批文本」；门禁、高/中风险、源扩展一律逐条看
    function lowRiskBulkCandidates() {
      return pendingApprovals().filter((r) =>
        r.risk === "低" && (r.type === "proposal" || (r.type === "text" && r.pendingReview))
      );
    }

    function bulkApproveLowRisk() {
      const list = lowRiskBulkCandidates();
      list.forEach((r) => {
        executeAction(r.id, r.type === "text" ? "approve_text" : "approve");
      });
      state.armed = null;
      if (list.length) showToast("已批量批准 " + list.length + " 条低风险项 · 门禁与高风险仍需逐条拍板");
      return list.length;
    }

    function resetAll() {
      state = buildInitialState();
      showToast("已重置全部演示数据");
      emit();
    }

    return {
      CHIPS,
      getState: () => state,
      subscribe,
      emit,
      showToast,
      getSource,
      getHero,
      getTypeMeta,
      isPendingApproval,
      pendingApprovals,
      heroPendingCount,
      heroUnreadCount,
      actionsFor,
      executeAction,
      demoProposeAgentMount,
      demoAgentCreateText,
      demoTriggerGate,
      sendHeroMessage,
      launchHeroTui,
      createCustomView,
      updateNote,
      resetAll,
      deckSkip,
      lowRiskBulkCandidates,
      bulkApproveLowRisk
    };
  }

  global.HUB_STORE = createStore();
})(window);
