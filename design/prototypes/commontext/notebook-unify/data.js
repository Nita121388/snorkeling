// 随手记原型 —— 共享样例数据。
// 字段按真实两端合并：CommonTextItem（id/title/text/emoji/tags/pinned/createdby/updated/syncstate/usagecount）
// + SessionSummary（note/tags/source/project）。scope 是本原型要讨论的「新增字段」。

const SESSIONS = [
    { id: "s-1", label: "Overview 关块留空格二次修", project: "snorkeling", agent: "pi", when: "今天 11:04" },
    { id: "s-2", label: "CommonText 发送目标弹层紧凑化", project: "snorkeling", agent: "claude", when: "昨天 20:12" },
    { id: "s-3", label: "Snorkeling 0.14.6 发版与 tag", project: "snorkeling", agent: "codex", when: "11-28 17:40" },
    { id: "s-4", label: "英语学习数据库整理", project: "MyLife", agent: "pi", when: "11-27 09:12" },
];

const AGENTS = [
    { id: "a-1", label: "pi · 主线开发", project: "snorkeling" },
    { id: "a-2", label: "claude · 设计评审", project: "snorkeling" },
    { id: "a-3", label: "codex · 发版", project: "snorkeling" },
];

const TABS = [
    { id: "t-1", label: "snorkeling · Overview", project: "snorkeling" },
    { id: "t-2", label: "snorkeling · AISessions", project: "snorkeling" },
    { id: "t-3", label: "MyLife · 英语学习", project: "MyLife" },
];

// scope.kind: global | session | agent | tab
const NOTES = [
    {
        id: "n-1",
        emoji: "🪸",
        title: "Overview 关块留空格：layout 没 prime + 空 tab 不自愈",
        text:
            "两个独立原因叠在一起：\n1) layout 未 prime 时关闭块只更新 model，尺寸仍按旧节点算 → 留下 dangling 占位；\n2) 空 tab 不会自愈，只有下一次 reinitWave 才回收。\n\n修法：关闭后强制 prime 一次 + 空 tab 触发自愈，带回滚开关。",
        tags: ["bug", "overview", "layout"],
        scope: { kind: "session", id: "s-1" },
        pinned: true,
        createdby: "human",
        updated: "2 小时前",
        usage: 3,
        syncstate: "synced",
        inbox: false,
    },
    {
        id: "n-2",
        emoji: "📮",
        title: "给 agent 的评审提示词模板",
        text:
            "你是资深前端评审。只报「会导致用户可感知故障」的问题，按严重度排序；每条给：现象 / 复现路径 / 最小修法。不要重写代码，不要提风格偏好。",
        tags: ["prompt", "review"],
        scope: { kind: "global" },
        pinned: true,
        createdby: "human",
        updated: "昨天",
        usage: 12,
        syncstate: "synced",
        inbox: false,
    },
    {
        id: "n-3",
        emoji: "🎯",
        title: "发送目标弹层：三个选择器常显",
        text:
            "A 档：目标卡 + Agent/模型/路径三个选择器常显；目录候选随 Tab 联动；后台执行与动态发送文案保留。B 档（折叠）先不做，等 A 档真机跑一段。",
        tags: ["commontext", "design"],
        scope: { kind: "session", id: "s-2" },
        pinned: false,
        createdby: "human",
        updated: "昨天",
        usage: 1,
        syncstate: "pending",
        inbox: false,
    },
    {
        id: "n-4",
        emoji: "🧪",
        title: "发版前必须跑的验证台",
        text:
            "node scripts/verify/index.mjs 先看 area 与最近结论；改 UI 必跑对应 area，出口 0/1/2；结论写 docs/project/verify-ledger.md 一行，明细进 verify-runs/。",
        tags: ["verify", "release"],
        scope: { kind: "global" },
        pinned: false,
        createdby: "human",
        updated: "11-28",
        usage: 6,
        syncstate: "synced",
        inbox: false,
    },
    {
        id: "n-5",
        emoji: "🤖",
        title: "本次会话结论：Note 与 CommonText 同构",
        text:
            "两者都是「文本 + tags + emoji + AI 生成 + 编辑器」，差异只在挂载点与生命周期。融合的真正难点是：session 删除时笔记的归属。",
        tags: ["note", "commontext", "brainstorm"],
        scope: { kind: "agent", id: "a-2" },
        pinned: false,
        createdby: "agent",
        updated: "3 小时前",
        usage: 0,
        syncstate: "synced",
        inbox: false,
    },
    {
        id: "n-6",
        emoji: "💡",
        title: "随手记：⌘⇧N 全局捕获",
        text: "想到什么先按 ⌘⇧N 丢进去，别管归类；晚上统一整理。考不考虑顺手带上下文（哪个会话/哪个 tab）？",
        tags: ["idea"],
        scope: { kind: "global" },
        pinned: false,
        createdby: "human",
        updated: "38 分钟前",
        usage: 0,
        syncstate: "pending",
        inbox: true,
    },
    {
        id: "n-7",
        emoji: "",
        title: "",
        text: "translate 那段工具返回的 JSON 别直接贴给模型，先抹掉 tool_use_id",
        tags: [],
        scope: { kind: "session", id: "s-2" },
        pinned: false,
        createdby: "human",
        updated: "12 分钟前",
        usage: 0,
        syncstate: "pending",
        inbox: true,
    },
    {
        id: "n-8",
        emoji: "📌",
        title: "",
        text: "MyLife 的英语笔记别放 Snorkeling 仓，跨库同步会把 token 带出去",
        tags: ["隐私"],
        scope: { kind: "tab", id: "t-3" },
        pinned: false,
        createdby: "human",
        updated: "1 小时前",
        usage: 0,
        syncstate: "synced",
        inbox: true,
    },
    {
        id: "n-9",
        emoji: "🗂",
        title: "会话父级回填：按项目分组归位",
        text: "父级 sessionId 缺失时按 cwd 反查项目，再挂到最近的父会话；找不到就留顶层，不要造一个假父节点。",
        tags: ["aisessions", "bug"],
        scope: { kind: "session", id: "s-1" },
        pinned: false,
        createdby: "human",
        updated: "今天 09:20",
        usage: 2,
        syncstate: "synced",
        inbox: false,
    },
    {
        id: "n-10",
        emoji: "🧭",
        title: "Persona 据点：常驻角色的记忆边界",
        text: "Persona 只读自己据点目录 + 被显式 @ 的笔记；不做全库检索，防止把别的项目的密钥捞出来。",
        tags: ["persona", "security"],
        scope: { kind: "agent", id: "a-1" },
        pinned: false,
        createdby: "agent",
        updated: "11-27",
        usage: 0,
        syncstate: "synced",
        inbox: false,
    },
    {
        id: "n-11",
        emoji: "🐚",
        title: "发版命令：bump → push → tag",
        text: "package.json 改 prerelease 号 → 确认远端号未占用 → commit + push → annotated tag → push tag 触发三平台构建。",
        tags: ["release"],
        scope: { kind: "global" },
        pinned: false,
        createdby: "human",
        updated: "11-28",
        usage: 4,
        syncstate: "synced",
        inbox: false,
    },
    {
        id: "n-13",
        emoji: "🧷",
        title: "Overview 空格复现步骤（3 步）",
        text:
            "1) 开两个 tab，第二个 tab 只放一个 agent 块；\n2) 在 Overview 看板关掉该块；\n3) 切回第一个 tab 再切回来 —— layout 没有 prime、空 tab 不自愈，残留 40px 占位。",
        tags: ["bug", "overview", "复现"],
        scope: { kind: "agent", id: "a-1" },
        pinned: false,
        createdby: "agent",
        updated: "今天 10:12",
        usage: 0,
        syncstate: "synced",
        inbox: false,
    },
    {
        id: "n-12",
        emoji: "",
        title: "",
        text: "回头看：Note 弹窗的 autosave 与「关闭时保存」两条路径其实会打架，得留一个权威路径",
        tags: [],
        scope: { kind: "session", id: "s-3" },
        pinned: false,
        createdby: "human",
        updated: "11-28",
        usage: 0,
        syncstate: "pending",
        inbox: true,
    },
];

const TAG_PRESETS = ["bug", "design", "prompt", "idea", "隐私", "release", "aisessions", "persona"];

const SCOPE_LABEL = { global: "全局", session: "会话", agent: "Agent", tab: "Tab" };
const SCOPE_ICON = { global: "🌐", session: "💬", agent: "🤖", tab: "🗂" };

const SAMPLE_CAPTURES = [
    "语音输入那个 3 秒静音判定太急，试 5 秒",
    "CommonText 里「随手记」这个说法比「常用文本」更好懂，但要改 i18n",
    "Overview 卡片的 seen 视觉和列表不一致，先记着",
    "问一下：Note 能不能引用 CommonText 条目（反向链接）",
];

const RETRIEVAL_QUESTION = "上次 Overview 关块留空格是怎么修的？";
