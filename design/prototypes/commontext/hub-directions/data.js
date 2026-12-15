/**
 * hub-directions 共享底层数据引擎（只做数据、schema 与动作原语，不碰界面）
 * 证明：三种截然不同的审美与交互，底下跑的是同一份数据结构。
 */
(function (global) {
  var SCHEMA = {
    fields: [
      { key: "name",   label: "名称", type: "text",        scope: "w" },
      { key: "type",   label: "类型", type: "select",      scope: "r" },
      { key: "src",    label: "来源", type: "person",      scope: "r" },
      { key: "status", label: "状态", type: "select",      scope: "p", options: ["pending", "doing", "done", "read", "edit"] },
      { key: "time",   label: "时间", type: "date",        scope: "r" },
      { key: "tags",   label: "标签", type: "multiselect", scope: "w" },
      { key: "rev",    label: "版本", type: "number",      scope: "p" },
      { key: "sum",    label: "摘要", type: "text",        scope: "w" },
      { key: "body",   label: "正文", type: "longtext",    scope: "w" }
    ],
    types: [
      { key: "proposal", label: "提议",     icon: "⚡", color: "#D97706" },
      { key: "gate",     label: "门禁",     icon: "⏸", color: "#2563EB" },
      { key: "report",   label: "汇报",     icon: "📰", color: "#64748B" },
      { key: "run",      label: "运行",     icon: "✅", color: "#15803D" },
      { key: "memory",   label: "记忆",     icon: "📓", color: "#7C3AED" },
      { key: "note",     label: "笔记",     icon: "🗒", color: "#0F766E" },
      { key: "msg",      label: "传话",     icon: "✉", color: "#0284C7" }
    ]
  };

  var AGENTS = [
    {
      id: "steward",
      name: "steward",
      role: "巡检管家",
      monogram: "ST",
      color: "#E05A2B",
      softBg: "#FFF1EB",
      mood: "正在巡检 32 个运行块 · 刚刚写了一条经验等你点头",
      station: { x: 14, y: 18 },
      seatAngle: -135
    },
    {
      id: "copilot",
      name: "copilot",
      role: "晨报副驾",
      monogram: "CP",
      color: "#7C3AED",
      softBg: "#F4F0FF",
      mood: "整理完今日晨报 · 想把早报时间提前半小时",
      station: { x: 60, y: 16 },
      seatAngle: -45
    },
    {
      id: "pi",
      name: "pi 巡检",
      role: "代码哨兵",
      monogram: "PI",
      color: "#2563EB",
      softBg: "#EEF4FF",
      mood: "跑测试卡在目录授权 · 举手等你放行",
      station: { x: 18, y: 60 },
      seatAngle: 135
    },
    {
      id: "cron",
      name: "定时任务",
      role: "夜班收尾",
      monogram: "CR",
      color: "#15803D",
      softBg: "#ECFDF3",
      mood: "待命到 18:00 · 到点自动帮你提交并推送代码",
      station: { x: 64, y: 60 },
      seatAngle: 45
    },
    {
      id: "me",
      name: "我",
      role: "掌舵人",
      monogram: "ME",
      color: "#0F766E",
      softBg: "#EBF9F7",
      mood: "桌面随时可交代一句话，或翻开《接班蓝图》",
      station: { x: 39, y: 40 },
      seatAngle: 90
    }
  ];

  var INITIAL_RECORDS = [
    {
      id: "r1",
      name: "写入 lessons · 内存阈值时机",
      type: "proposal",
      src: "steward",
      status: "pending",
      time: "09:03",
      hour: 9.05,
      project: "随人走底座",
      tags: ["经验", "内存"],
      rev: 7,
      humanTitle: "steward 想把一条踩坑经验写进长期记忆",
      sum: "把 GOMEMLIMIT 调到 spawn 之前注入，避免子进程刚起就爆内存",
      patch: { field: "规则正文", from: "GOMEMLIMIT 在 spawn 后设置", to: "GOMEMLIMIT 要在 spawn 前设" },
      body: "昨晚连续拉起 4 个终端块时触发过一次 OOM。把环境变量写入 spawn 前置钩子后恢复稳定，建议沉淀进 steward/lessons.md。"
    },
    {
      id: "r2",
      name: "CHARTER 修订 · 晨报时间",
      type: "proposal",
      src: "copilot",
      status: "pending",
      time: "07:31",
      hour: 7.52,
      project: "日常节奏",
      tags: ["作息", "晨报"],
      rev: 4,
      humanTitle: "copilot 想把每日晨报提前半小时",
      sum: "最近一周你都在 07:10 前后看工作台，晨报从 07:30 挪到 07:00 更顺手",
      patch: { field: "触发时间", from: "每天 07:30 发送晨报", to: "每天 07:00 发送晨报" },
      body: "修改位置：copilot/CHARTER.md 第 2 节。改完明早开始生效，不会打扰休息时段。"
    },
    {
      id: "r3",
      name: "目录信任 · 跑通端到端测试",
      type: "gate",
      src: "pi 巡检",
      status: "pending",
      time: "10:42",
      hour: 10.7,
      project: "消息中枢",
      tags: ["权限", "卡住了"],
      rev: 2,
      humanTitle: "pi 巡检卡在目录权限，等你点头才能继续跑",
      sum: "需要读取 E:\\code\\snorkeling\\verify-runs\\ 生成回归截图对比",
      patch: { field: "权限范围", from: "仅读取源码目录", to: "允许读写 verify-runs/ 截图目录" },
      body: "命令已排队等待 18 分钟。你放行后它会把最新三套原型的验证图补齐，不碰任何系统配置。"
    },
    {
      id: "r5",
      name: "copilot 今日晨报",
      type: "report",
      src: "copilot",
      status: "read",
      time: "07:30",
      hour: 7.5,
      project: "日常节奏",
      tags: ["晨报"],
      rev: 3,
      humanTitle: "早间交接：昨晚 6 件事已收尾，1 件事卡在权限",
      sum: "6 项已完成 · 1 项等权限 · 当前分支干净可随时切换设备",
      body: "1. 昨夜定时任务已于 23:10 完成自动提交。\n2. steward 修复了 2 个无响应看板块。\n3. 今日建议优先拍板 pi 巡检的目录权限。"
    },
    {
      id: "r6",
      name: "steward 全盘巡检",
      type: "report",
      src: "steward",
      status: "doing",
      time: "14:03",
      hour: 14.05,
      project: "随人走底座",
      tags: ["巡检", "进行中"],
      rev: 5,
      humanTitle: "steward 正在盯着 32 个运行块",
      sum: "当前全部健康 · 已自动唤醒 1 个超时子代理 · 下次汇总 16:00",
      body: "实时心跳正常。如果 17:45 前检测到仍有未提交改动，会通知「定时任务」在 18:00 一并收尾。"
    },
    {
      id: "r7",
      name: "lessons · spawn 前置注入",
      type: "memory",
      src: "steward",
      status: "done",
      time: "11:20",
      hour: 11.33,
      project: "随人走底座",
      tags: ["记忆", "golang"],
      rev: 12,
      humanTitle: "已归档经验：环境变量注入顺序",
      sum: "子进程环境变量必须在 cmd.Start() 前组装完毕",
      body: "这条规则已在 pkg/agentdata 中验证通过，作为后续多机拉起的基线规范。"
    },
    {
      id: "r4",
      name: "下班前自动提交推送",
      type: "run",
      src: "定时任务",
      status: "done",
      time: "18:00",
      hour: 18.0,
      project: "随人走",
      tags: ["收尾", "git"],
      rev: 9,
      humanTitle: "下班护航：自动整理工作区并 push 到远端",
      sum: "commit a91a02a · 已推送 origin/main，到家可直接拉起继续",
      body: "触发条件：18:00 定时 / 检测到离开工位。已顺手通知手机端准备「到家后是否继续」提示。"
    },
    {
      id: "r9",
      name: "给 copilot 递话：带上晚间未推分支",
      type: "msg",
      src: "steward",
      to: "copilot",
      status: "done",
      time: "16:40",
      hour: 16.67,
      project: "随人走",
      tags: ["协同"],
      rev: 2,
      humanTitle: "steward 给 copilot 发了条便签",
      sum: "明天 07:00 晨报记得把「消息中枢三方向对比」放第一条",
      body: "发自 steward → copilot（已签收）。"
    },
    {
      id: "r8",
      name: "接班蓝图 v2",
      type: "note",
      src: "我",
      status: "edit",
      time: "12:44",
      hour: 12.73,
      project: "消息中枢",
      tags: ["笔记", "核心定调"],
      rev: 6,
      humanTitle: "我的随手笔记：消息中枢只要做好四件事",
      sum: "回来一眼看清 · 拍板两步搞定 · 随时交代一句话 · 点一下拉出全貌",
      body: "定调一 · 审批只有一个口，不分散在两处。\n定调二 · 数据驱动退到后台，首屏只留人看懂的画面和有手感的交互。\n定调三 · 下班收尾与到家接续，要能在桌面和手机之间顺滑交接。\n\n待决定：从工作室 / 一天的河 / 牌桌里挑一个做主力，或者把 A/B 当全貌、C 当拍板。"
    }
  ];

  // 动作由 (type, status) 派生 —— 与旧引擎保持同一抽象
  var ACTIONS = {
    proposal: [
      { key: "approve", label: "同意",   primary: true,  nextStatus: "done", receipt: "已采纳并写入" },
      { key: "edit",    label: "改两笔", primary: false, nextStatus: "done", receipt: "按修改后采纳" },
      { key: "reject",  label: "暂不",   primary: false, nextStatus: "read", receipt: "已搁置" }
    ],
    gate: [
      { key: "authorize", label: "放行",   primary: true,  nextStatus: "done", receipt: "已放行，继续跑" },
      { key: "seen",      label: "先停着", primary: false, nextStatus: "read", receipt: "已收到，暂不放行" }
    ],
    report: [
      { key: "markread", label: "记下了", primary: false, nextStatus: "read", receipt: "已阅", onlyStatus: "doing" }
    ],
    note: [
      { key: "open", label: "翻开写", primary: false }
    ]
  };

  var QUICK_PROMPTS = [
    { label: "下班提交", text: "18:00 前把今天改动检查一遍，没问题就 commit + push" },
    { label: "到家提醒", text: "检测到我到家后，把未完任务发手机问我要不要继续" },
    { label: "汇总进度", text: "用 3 句话总结各项目今天的推进和卡点" },
    { label: "记进笔记", text: "把刚刚的决定追加到《接班蓝图 v2》" }
  ];

  var STORAGE_KEY = "snorkeling_hub_directions_v1";

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function loadRecords() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch (e) {}
    return clone(INITIAL_RECORDS);
  }

  function saveRecords(records) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(records)); } catch (e) {}
  }

  function resetRecords() {
    var fresh = clone(INITIAL_RECORDS);
    saveRecords(fresh);
    return fresh;
  }

  function actionsFor(rec) {
    if (!rec) return [];
    var list = ACTIONS[rec.type] || [];
    return list.filter(function (a) {
      if (rec.type === "proposal" || rec.type === "gate") return rec.status === "pending";
      if (a.onlyStatus) return rec.status === a.onlyStatus;
      return true;
    });
  }

  function getAgent(nameOrId) {
    for (var i = 0; i < AGENTS.length; i++) {
      if (AGENTS[i].id === nameOrId || AGENTS[i].name === nameOrId) return AGENTS[i];
    }
    return AGENTS[0];
  }

  function typeMeta(typeKey) {
    for (var i = 0; i < SCHEMA.types.length; i++) {
      if (SCHEMA.types[i].key === typeKey) return SCHEMA.types[i];
    }
    return { key: typeKey, label: typeKey, icon: "•", color: "#64748B" };
  }

  function formatNow() {
    var d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function actOnRecord(records, id, actKey, editedText) {
    var target = null;
    for (var i = 0; i < records.length; i++) {
      if (records[i].id === id) { target = records[i]; break; }
    }
    if (!target) return null;
    var acts = actionsFor(target);
    var act = null;
    for (var j = 0; j < acts.length; j++) {
      if (acts[j].key === actKey) { act = acts[j]; break; }
    }
    if (!act) return null;
    if (act.nextStatus) target.status = act.nextStatus;
    target.rev = (target.rev || 1) + 1;
    if (actKey === "edit" && editedText) {
      if (target.patch) target.patch.to = editedText;
      target.sum = editedText;
    }
    target.decided = { act: actKey, label: act.receipt || act.label, at: formatNow() };
    saveRecords(records);
    return target;
  }

  function addInstruction(records, toAgentName, text) {
    var now = formatNow();
    var rec = {
      id: "r" + Date.now().toString(36),
      name: "交代给 " + toAgentName,
      type: "msg",
      src: "我",
      to: toAgentName,
      status: "doing",
      time: now,
      hour: 15.2,
      project: "即时调度",
      tags: ["交代", toAgentName],
      rev: 1,
      humanTitle: "你给 " + toAgentName + " 交代了一件事",
      sum: text,
      body: "发自 我 → " + toAgentName + " · " + now + "\n\n" + text
    };
    records.unshift(rec);
    saveRecords(records);
    return rec;
  }

  function updateNoteBody(records, id, newBody) {
    for (var i = 0; i < records.length; i++) {
      if (records[i].id === id) {
        records[i].body = newBody;
        var first = String(newBody).split("\n").filter(Boolean)[0] || "";
        records[i].sum = first.slice(0, 48);
        records[i].rev = (records[i].rev || 1) + 1;
        records[i].time = formatNow();
        saveRecords(records);
        return records[i];
      }
    }
    return null;
  }

  function pendingItems(records) {
    return records.filter(function (r) {
      return (r.type === "proposal" || r.type === "gate") && r.status === "pending";
    });
  }

  global.HUB = {
    SCHEMA: SCHEMA,
    AGENTS: AGENTS,
    QUICK_PROMPTS: QUICK_PROMPTS,
    loadRecords: loadRecords,
    saveRecords: saveRecords,
    resetRecords: resetRecords,
    actionsFor: actionsFor,
    getAgent: getAgent,
    typeMeta: typeMeta,
    actOnRecord: actOnRecord,
    addInstruction: addInstruction,
    updateNoteBody: updateNoteBody,
    pendingItems: pendingItems
  };
})(window);
