// 随手记原型 —— 五个形态的可交互渲染。
// 约定：state 是唯一真相；render() 全量重绘；交互走 #stage 上的事件委托（data-act / data-bind）。
// 这里刻意不引任何框架：原型要能被 open 直接打开，也要能被 verify 脚本用 CDP 断言。

const state = {
    form: "overview",
    theme: "dark",
    // 当前所在面：模拟「你现在站在哪」，B/D/E 用它决定默认归属
    ctx: { kind: "session", id: "s-1" },
    scopeSel: "all",
    selectedId: "n-1",
    q: "",
    tagFilter: null,
    notes: NOTES.map((n) => ({ ...n, tags: [...n.tags], scope: { ...n.scope } })),
    // 默认只让「挂在具体面」的笔记可读：全局弹药库默认不进上下文（隐私边界的默认值，见 README D3）
    readable: new Set(NOTES.filter((n) => n.scope.kind !== "global").map((n) => n.id)),
    inboxFilter: "unread",
    captureDraft: "",
    captureTags: [],
    bridge: { showDiff: true, promoted: false, referenced: false },
    composer: { text: "参考 ", refs: [] },
    pickerOpen: false,
    stickerDraft: "",
    // F 一框流：唯一面向用户的形态。A–E 的取舍在这里全部退成默认值。
    fDraft: "",
    fOpenId: null,
    fScope: "all", // all | global | session | agent | tab
    fFilterOpen: false,
    fInboxOpen: false,
    fReviewOpen: false,
    toasts: [],
};
let newNoteSeq = 0;
// 给 verify 脚本留一个只读观察点（原型专用，不参与渲染）：冒烟测试要用它断言数据而不是数 DOM。
window.__protoState = state;

const stage = document.getElementById("stage");
const toastWrap = document.getElementById("toastWrap");
const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ── 数据 helper ─────────────────────────────────────────────
function noteLabel(n) {
    const titled = (n.title || "").trim();
    if (titled) return titled;
    const first = (n.text || "").split("\n").map((l) => l.trim()).find(Boolean) || "未命名";
    return first.length > 46 ? first.slice(0, 44) + "…" : first;
}
function notePreview(n, len = 62) {
    const s = (n.text || "").replace(/\s*\n+\s*/g, " · ").replace(/\s+/g, " ").trim();
    return s.length > len ? s.slice(0, len) + "…" : s;
}
function sessionById(id) {
    return SESSIONS.find((s) => s.id === id);
}
function agentById(id) {
    return AGENTS.find((a) => a.id === id);
}
function tabById(id) {
    return TABS.find((t) => t.id === id);
}
function ctxLabel(ctx = state.ctx) {
    if (ctx.kind === "global") return "全局 · 不属于任何会话";
    if (ctx.kind === "session") {
        const s = sessionById(ctx.id) || SESSIONS[0];
        return `${s.label} · ${s.project}`;
    }
    if (ctx.kind === "agent") {
        const a = agentById(ctx.id) || AGENTS[0];
        return `${a.label}`;
    }
    const t = tabById(ctx.id) || TABS[0];
    return `${t.label}`;
}
function ctxShort(ctx = state.ctx) {
    if (ctx.kind === "global") return "全局";
    if (ctx.kind === "session") return sessionById(ctx.id)?.label || "会话";
    if (ctx.kind === "agent") return agentById(ctx.id)?.label || "Agent";
    return tabById(ctx.id)?.label || "Tab";
}
function scopeChip(scope, withDot = true) {
    const label =
        scope.kind === "global"
            ? "全局"
            : scope.kind === "session"
              ? sessionById(scope.id)?.label || "会话"
              : scope.kind === "agent"
                ? agentById(scope.id)?.label || "Agent"
                : tabById(scope.id)?.label || "Tab";
    return `<span class="chip scope-${scope.kind}">${withDot ? '<i class="dot"></i>' : ""}<span class="truncate">${esc(
        label
    )}</span></span>`;
}
function tagChips(tags, { active = null, act = "tag-filter", extra = "" } = {}) {
    return tags
        .map(
            (t) =>
                `<button class="chip tag ${active === t ? "on" : ""}" data-act="${act}" data-tag="${esc(t)}" aria-pressed="${
                    active === t
                }">#${esc(t)}</button>`
        )
        .join("");
}
function syncChip(n) {
    if (n.syncstate === "pending") return `<span class="chip" style="color:var(--warn-color)">◐ 待上传</span>`;
    return `<span class="chip" style="color:var(--accent-ink)"><i class="dot"></i>已同步</span>`;
}
function createdChip(n) {
    return n.createdby === "agent"
        ? `<span class="chip" style="color:var(--agent-color)"><i class="dot"></i>agent 写</span>`
        : `<span class="chip"><i class="dot"></i>人写</span>`;
}

// ── toast ───────────────────────────────────────────────────
function toast(msg) {
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<i class="dot"></i><span>${esc(msg)}</span>`;
    toastWrap.appendChild(el);
    setTimeout(() => {
        el.style.transition = "opacity .2s ease";
        el.style.opacity = "0";
        setTimeout(() => el.remove(), 220);
    }, 1700);
}

// ── 视图：对比总览 ───────────────────────────────────────────
const FORMS = [
    {
        k: "A",
        name: "统一库",
        en: "SCOPED LIBRARY",
        p: "一套数据模型，每条笔记带 scope：全局 / 会话 / Agent / Tab。Session Note 只是 scope=会话 的视图。",
        cost: "改动 L · 一劳永逸",
        sketch: `<i style="width:26px"></i><i class="acc" style="flex:1"></i><i style="flex:1.4"></i>`,
    },
    {
        k: "B",
        name: "收件箱",
        en: "INBOX / CAPTURE",
        p: "任何地方一键捕获，先丢未整理区，之后再归类或转成常用文本。捕获时自动带上下文。",
        cost: "改动 S · 可先落地",
        sketch: `<div style="display:flex;flex-direction:column;gap:4px;width:100%"><i class="acc" style="height:20px"></i><i style="height:12px"></i><i style="height:12px"></i><i style="height:12px"></i></div>`,
    },
    {
        k: "C",
        name: "双轨桥接",
        en: "BRIDGE",
        p: "存储不动，只统一编辑器 / tag / 搜索，并给两端加互转动作。最低风险。",
        cost: "改动 S · 只收口 UI",
        sketch: `<i style="flex:1"></i><i style="flex:1"></i>`,
    },
    {
        k: "D",
        name: "便笺贴纸",
        en: "SCRATCHPAD",
        p: "记在哪就是关于哪：Tab / 会话 / Agent 各有一张随手贴，可「揭下来」变成全局贴纸。",
        cost: "改动 M · 入口多",
        sketch: `<div style="display:flex;gap:4px;width:100%"><div style="display:flex;flex-direction:column;gap:4px;flex:1"><i style="height:22px"></i><i style="height:30px"></i></div><div style="display:flex;flex-direction:column;gap:4px;flex:1"><i class="acc" style="height:34px"></i><i style="height:18px"></i></div><div style="display:flex;flex-direction:column;gap:4px;flex:1"><i style="height:26px"></i><i style="height:26px"></i></div></div>`,
    },
    {
        k: "E",
        name: "AI 备忘流",
        en: "NOTE AS MEMORY",
        p: "笔记的第一用途是给 agent 当上下文：可检索、可 @ 引用、agent 也能写。",
        cost: "改动 M · 依赖检索",
        sketch: `<div style="display:flex;flex-direction:column;gap:4px;flex:1.2"><i class="acc" style="height:16px"></i><i style="height:16px"></i><i class="acc" style="height:16px"></i></div><i style="flex:.7"></i>`,
    },
];
const MATRIX = [
    ["数据模型", "全新统一（scope 字段）", "新增 Inbox 状态位", "两端不动", "新增 surface 归属", "新增可读开关"],
    ["Session Note 归属", "迁移成 scope=会话", "留在 session metadata", "留在 session metadata", "会话贴纸即 Note", "同 Note + 可读"],
    ["云同步", "一条管道全覆盖", "仅全局条目可同步", "仅 CommonText 可同步", "同上", "同上"],
    ["上手成本", "中（概念变了）", "低（一个框）", "低（无新概念）", "低（位置即归类）", "中（要懂检索）"],
    ["主要风险", "会话删除时孤儿笔记", "永远不整理", "用户仍感觉两个功能", "全局概览弱", "检索质量 / 隐私"],
    ["和现状距离", "远", "近", "最近", "中", "中"],
];

function viewOverview() {
    return `
    <div class="form-head">
        <div>
            <div class="tagline">BRAINSTORM · 1 个用户面 + 5 个内部参考</div>
            <h1>随手记：CommonText × Session Note 融合</h1>
        </div>
    </div>
    <div class="f-hero">
        <div class="fh-l">
            <div class="tagline">推荐形态 · F</div>
            <h2>一框流：一个框 + 一条时间流</h2>
            <p>市面随手记产品（flomo / Google Keep / Apple 备忘录）的公共形态：<strong>零决策捕获</strong>、归属自动盖章、组织只有时间与标签。A–E 不再是并列方案，而是 F 背后的能力分层。</p>
        </div>
        <button class="btn accent" data-act="go" data-form="F">打开 F 一框流 →</button>
    </div>
    <p class="sub" style="margin:14px 0 10px">两者在数据形态上已经同构（文本 + tags + emoji + AI 生成 + 编辑器），差异只在<strong>挂载点</strong>与<strong>生命周期</strong>。A–E 保留为<strong>内部决策参考</strong>（每个都在验证一个取舍），不作为用户可选形态。</p>
    <div class="cards5">
        ${FORMS.map(
            (f) => `
            <button class="fcard" data-act="go" data-form="${f.k}">
                <div class="k"><b>${f.k} · ${f.name}</b><span>${f.en}</span></div>
                <div class="sketch">${f.sketch}</div>
                <p>${f.p}</p>
                <div class="cost">${f.cost}</div>
            </button>`
        ).join("")}
    </div>
    <div class="path">
        <span class="proto-note" style="margin-right:2px">落地分级</span>
        <span class="step on">F0 一框流（会话 Note 只读投影）</span><span class="arrow">→</span>
        <span class="step">F1 自动归属盖章</span><span class="arrow">→</span>
        <span class="step">F2 回顾抽屉</span><span class="arrow">→</span>
        <span class="step">F3 agent 可读 + # 引用</span>
        <span class="dim" style="font-size:11px">（F0 不需要改数据模型；A–E 的能力按此顺序分批退成默认值）</span>
    </div>
    <div class="pane">
        <div class="pane-hd"><span class="t">对比矩阵</span><span class="count">按形态看取舍，不按优劣打分</span></div>
        <div class="pane-bd" style="padding:0">
            <table class="matrix">
                <thead><tr><th></th>${FORMS.map((f) => `<th>${f.k} ${f.name}</th>`).join("")}</tr></thead>
                <tbody>
                    ${MATRIX.map((row) => `<tr><td>${row[0]}</td>${row.slice(1).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}
                </tbody>
            </table>
        </div>
    </div>
    <div class="verdict">
        <div><div class="k">三个必须拍板的点</div><div class="v">① 会话删除时笔记跟着删还是降级为全局留存？<br>② 随手记主入口：全局快捷键 / 右侧 widget / 两者都要？<br>③ 名字换不换（牵动 i18n + 同步键 + wsh CLI）？</div></div>
        <div><div class="k">不建议做的一件事</div><div class="v">不要为了「都有编辑器」去各自加功能。两种编辑器的漂移是现在 note / commontext 已经付过的代价（两边都在 import <code>session-tags.ts</code>）。</div></div>
        <div><div class="k">本原型的边界</div><div class="v">只有前端、假数据、无网络。用来对齐形态与交互，不是落地规范；落地方案需另开 Trellis 任务并写 design.md。</div></div>
    </div>`;
}

// ── 视图 A：统一库（scope 三栏） ─────────────────────────────
function aList() {
    let list = state.notes;
    if (state.scopeSel === "global") list = list.filter((n) => n.scope.kind === "global");
    else if (state.scopeSel === "inbox") list = list.filter((n) => n.inbox);
    else if (state.scopeSel !== "all") {
        const [k, id] = state.scopeSel.split(":");
        list = list.filter((n) => n.scope.kind === k && n.scope.id === id);
    }
    const q = state.q.trim().toLowerCase();
    if (q) list = list.filter((n) => `${n.title} ${n.text} ${n.tags.join(" ")}`.toLowerCase().includes(q));
    if (state.tagFilter) list = list.filter((n) => n.tags.includes(state.tagFilter));
    return list;
}

function viewA() {
    const list = aList();
    const selected = list.find((n) => n.id === state.selectedId) || list[0] || null;
    if (selected && selected.id !== state.selectedId) state.selectedId = selected.id;
    const counts = {
        all: state.notes.length,
        global: state.notes.filter((n) => n.scope.kind === "global").length,
        inbox: state.notes.filter((n) => n.inbox).length,
    };
    const scopeItems = [
        { sel: "all", icon: "all", label: "全部笔记", n: counts.all },
        { sel: "global", icon: "global", label: "全局", n: counts.global },
        { sel: "inbox", icon: "inbox", label: "未整理", n: counts.inbox },
    ];
    const groups = [
        { kind: "session", label: "会话", items: SESSIONS.map((s) => ({ sel: `session:${s.id}`, icon: "session", label: s.label })) },
        { kind: "agent", label: "Agent", items: AGENTS.map((a) => ({ sel: `agent:${a.id}`, icon: "agent", label: a.label })) },
        { kind: "tab", label: "Tab", items: TABS.map((t) => ({ sel: `tab:${t.id}`, icon: "tab", label: t.label })) },
    ];
    const scopeKindCount = (kind, id) => state.notes.filter((n) => n.scope.kind === kind && n.scope.id === id).length;

    const detail = selected
        ? `
        <div class="pane detail-pane">
            <div class="pane-hd">
                <span class="t">笔记</span>
                <span class="count">${esc(selected.id)}</span>
                <span class="grow"></span>
                ${syncChip(selected)}
                <button class="icon-btn" data-act="toast" data-msg="原型：删除未接" title="删除">×</button>
            </div>
            <div class="pane-bd stack" style="gap:11px">
                <div class="detail-hd">
                    <div class="detail-emoji">${selected.emoji ? esc(selected.emoji) : `<i class="sq" data-kind="${selected.scope.kind}"></i>`}</div>
                    <div class="grow">
                        <h2 class="detail-title">${esc(noteLabel(selected))}</h2>
                        <div class="detail-meta">更新 ${esc(selected.updated)} · 用过 ${selected.usage || 0} 次 · ${
                            selected.createdby === "agent" ? "agent 写入" : "人写"
                        }</div>
                    </div>
                    <button class="btn sm ghost" data-act="pin" data-id="${selected.id}">${selected.pinned ? "取消置顶" : "置顶"}</button>
                </div>
                <div class="props">
                    <span class="k">归属</span>
                    <span class="row" style="gap:6px">
                        <i class="sq" data-kind="${selected.scope.kind}"></i>
                        <select class="input" data-act="scope-change" data-id="${selected.id}" style="width:210px;height:26px;padding:0 6px">
                            <option value="global" ${selected.scope.kind === "global" ? "selected" : ""}>全局</option>
                            ${SESSIONS.map(
                                (s) =>
                                    `<option value="session:${s.id}" ${
                                        selected.scope.kind === "session" && selected.scope.id === s.id ? "selected" : ""
                                    }>${esc(s.label)}</option>`
                            ).join("")}
                            ${AGENTS.map(
                                (a) =>
                                    `<option value="agent:${a.id}" ${
                                        selected.scope.kind === "agent" && selected.scope.id === a.id ? "selected" : ""
                                    }>${esc(a.label)}</option>`
                            ).join("")}
                            ${TABS.map(
                                (t) =>
                                    `<option value="tab:${t.id}" ${
                                        selected.scope.kind === "tab" && selected.scope.id === t.id ? "selected" : ""
                                    }>${esc(t.label)}</option>`
                            ).join("")}
                        </select>
                    </span>
                    <span class="k">标签</span>
                    <span class="row wrap" style="gap:4px">
                        ${selected.tags.map((t) => `<span class="chip tag">#${esc(t)}</span>`).join("")}
                        <button class="btn sm ghost" data-act="add-tag" data-id="${selected.id}">＋ 标签</button>
                    </span>
                    ${selected.inbox ? `<span class="k">状态</span><span class="row"><span class="chip" style="color:var(--warn-color)">未整理</span><button class="btn sm" data-act="tidy" data-id="${selected.id}">整理完成</button></span>` : ""}
                </div>
                <div class="edwrap">
                    <div class="row" style="margin-bottom:5px">
                        <span class="proto-note">正文</span><span class="grow"></span>
                        <span class="mono">${(selected.text || "").length} 字</span>
                    </div>
                    <textarea class="input" data-bind="detail-text" data-id="${selected.id}" style="min-height:170px;font-size:12.5px;line-height:1.72">${esc(
                        selected.text
                    )}</textarea>
                </div>
                <div class="row wrap">
                    <button class="btn accent" data-act="toast" data-msg="原型：发送到 Agent（原文走 commontext-send-button 管线）">发送到 Agent</button>
                    <button class="btn" data-act="toast" data-msg="原型：插入到聚焦目标">插入</button>
                    <button class="btn ghost" data-act="toast" data-msg="原型：复制到剪贴板">复制</button>
                    <span class="grow"></span>
                    <span class="mono">scope 是新字段，其余字段与现状一致</span>
                </div>
                ${
                    selected.scope.kind !== "global"
                        ? `<div class="notice warn">归属变更时的迁移问题：如果这个会话被删除，这条笔记是<span style="color:var(--main-text-color)">跟着删</span>还是<span style="color:var(--main-text-color)">降级为全局</span>？原型里点「归属 → 全局」可预览降级结果。</div>`
                        : `<div class="notice">这条笔记不依赖任何会话生命周期，全局永久留存（与现状 CommonText 一致）。</div>`
                }
            </div>
        </div>`
        : `<div class="pane detail-pane"><div class="pane-bd" style="align-items:center;justify-content:center;display:flex"><span class="dim">没有匹配的笔记</span></div></div>`;

    return `
    <div class="form-head">
        <div class="tagline">A · SCOPED LIBRARY</div>
        <h1>统一库：一套模型，四种归属</h1>
        <p class="sub">Session Note 不再单独存在，它是 scope=会话 的视图；AISessions 的筛选就是在查 scope。</p>
    </div>
    <div class="shell-a">
        <aside class="pane">
            <div class="pane-hd"><span class="t">归属</span><span class="count">${state.notes.length}</span></div>
            <div class="pane-bd" style="padding:6px">
                ${scopeItems
                    .map(
                        (i) => `<button class="scope-item" data-act="scope-sel" data-sel="${i.sel}" aria-selected="${state.scopeSel === i.sel}">
                        <i class="sq" data-kind="${i.icon}"></i><span class="truncate">${esc(i.label)}</span><span class="n">${i.n}</span></button>`
                    )
                    .join("")}
                ${groups
                    .map(
                        (g) => `<div class="scope-group">${g.label}</div>
                        ${g.items
                            .map((i) => {
                                const n = scopeKindCount(g.kind, i.sel.split(":")[1]);
                                return `<button class="scope-item" data-act="scope-sel" data-sel="${i.sel}" aria-selected="${
                                    state.scopeSel === i.sel
                                }"><i class="sq" data-kind="${i.icon}"></i><span class="truncate">${esc(i.label)}</span><span class="n" style="${
                                    n === 0 ? "opacity:.4" : ""
                                }">${n}</span></button>`;
                            })
                            .join("")}`
                    )
                    .join("")}
            </div>
        </aside>
        <section class="pane">
            <div class="pane-hd">
                <span class="t">列表</span><span class="count">${list.length} 条</span><span class="grow"></span>
                <button class="btn sm" data-act="toast" data-msg="原型：新建笔记（默认归属 = 当前所在面）">＋ 新建</button>
            </div>
            <div class="pane-bd stack" style="gap:7px">
                <input class="input" data-bind="q" placeholder="搜索标题 / 正文 / 标签" value="${esc(state.q)}" />
                <div class="row wrap" style="gap:4px">
                    ${tagChips(TAG_PRESETS, { active: state.tagFilter })}
                    ${state.tagFilter ? `<button class="btn sm ghost" data-act="tag-clear">清空筛选</button>` : ""}
                </div>
                <div class="dim" style="font-size:11px">排序：置顶 → 更新时间（与 CommonText 现状同一套 sort key）</div>
                <div class="stack" style="gap:2px">
                    ${list
                        .map(
                            (n) => `
                        <button class="note-row" data-act="select" data-id="${n.id}" aria-selected="${n.id === state.selectedId}">
                            <div class="h">
                                ${n.emoji ? `<span>${esc(n.emoji)}</span>` : `<i class="sq" data-kind="${n.scope.kind}"></i>`}
                                <span class="ti grow">${esc(noteLabel(n))}</span>
                                ${n.pinned ? `<span class="chip">置顶</span>` : ""}
                            </div>
                            <div class="p">${esc(notePreview(n))}</div>
                            <div class="m">
                                ${scopeChip(n.scope)}
                                ${n.tags.slice(0, 2).map((t) => `<span class="chip tag">#${esc(t)}</span>`).join("")}
                                ${n.inbox ? `<span class="chip" style="color:var(--warn-color)">未整理</span>` : ""}
                                <span class="grow"></span>
                                <span class="mono">${esc(n.updated)}</span>
                            </div>
                        </button>`
                        )
                        .join("") || `<div class="dim" style="padding:14px;text-align:center">没有匹配结果</div>`}
                </div>
            </div>
        </section>
        ${detail}
    </div>
    <div class="verdict">
        <div><div class="k">这个方案在赌</div><div class="v">用户能接受「一切都是笔记，只是挂在不同地方」这一层抽象。接受之后，未来挂文件、挂人格、挂看板卡都不用再造一套功能。</div></div>
        <div><div class="k">最适合</div><div class="v">笔记量会持续增长、且希望 agent 能统一检索的场景。和 Persona 记忆、@ 引用是同一个方向。</div></div>
        <div><div class="k">代价</div><div class="v">session 删除策略、AISessions 筛选链路、云同步的 scope 归属与冲突都要重想；迁移不是纯字段搬移。</div></div>
    </div>`;
}

// ── 视图 B：收件箱 ───────────────────────────────────────────
function bVisible() {
    if (state.inboxFilter === "unread") return state.notes.filter((n) => n.inbox);
    if (state.inboxFilter === "done") return state.notes.filter((n) => !n.inbox);
    return state.notes;
}

function viewB() {
    const list = bVisible();
    const pending = state.notes.filter((n) => n.inbox).length;
    const bars = [4, 9, 6, 13, 8, 15, 11];
    return `
    <div class="form-head">
        <div class="tagline">B · INBOX / CAPTURE</div>
        <h1>收件箱：先捕获，再整理</h1>
        <p class="sub">一个快捷键、一个框；默认带上「你现在在哪」。整理动作只有四个，不发明分类体系。</p>
    </div>
    <div class="shell-b">
        <section class="pane">
            <div class="pane-bd stack" style="gap:10px">
                <div class="capture">
                    <textarea class="input" data-bind="capture" placeholder="想到什么就先写下来…（Enter 捕获，Shift+Enter 换行）">${esc(
                        state.captureDraft
                    )}</textarea>
                    <div class="capture-foot">
                        <span class="chip scope-${state.ctx.kind}"><i class="dot"></i>将记录到：${esc(ctxShort())}</span>
                        <button class="btn sm ghost" data-act="ctx-cycle" title="切换归属面">切换</button>
                        <span class="grow"></span>
                        ${TAG_PRESETS.slice(0, 4)
                            .map(
                                (t) =>
                                    `<button class="chip tag ${
                                        state.captureTags.includes(t) ? "on" : ""
                                    }" data-act="capture-tag" data-tag="${esc(t)}">#${esc(t)}</button>`
                            )
                            .join("")}
                        <span class="kbd">⌘⇧N</span>
                        <button class="btn accent" data-act="capture">捕获 → 收件箱</button>
                    </div>
                </div>

                <div class="row">
                    <div class="seg" style="background:transparent;border-color:transparent;padding:0">
                        <button data-act="inbox-filter" data-v="unread" aria-pressed="${state.inboxFilter === "unread"}">未整理 ${pending}</button>
                        <button data-act="inbox-filter" data-v="all" aria-pressed="${state.inboxFilter === "all"}">全部 ${
                            state.notes.length
                        }</button>
                        <button data-act="inbox-filter" data-v="done" aria-pressed="${state.inboxFilter === "done"}">已整理</button>
                    </div>
                    <span class="grow"></span>
                    <span class="mono">整理动作：加标签 · 挂到会话 · 转常用 · 丢弃</span>
                </div>

                <div class="stack" style="gap:7px">
                    ${list
                        .map(
                            (n) => `
                        <div class="inbox-item">
                            <div class="row" style="margin-bottom:3px">
                                ${scopeChip(n.scope)}
                                ${n.tags.map((t) => `<span class="chip tag">#${esc(t)}</span>`).join("")}
                                <span class="grow"></span>
                                <span class="mono">${esc(n.updated)}</span>
                                ${n.inbox ? `<span class="chip" style="color:var(--warn-color)">未整理</span>` : ""}
                            </div>
                            <div class="txt">${esc(n.text || noteLabel(n))}</div>
                            <div class="acts">
                                <button class="btn sm" data-act="b-tag" data-id="${n.id}">＋ 标签</button>
                                <button class="btn sm" data-act="b-attach" data-id="${n.id}">挂到会话</button>
                                <button class="btn sm" data-act="b-promote" data-id="${n.id}">转常用</button>
                                <button class="btn sm ghost" data-act="b-drop" data-id="${n.id}">丢弃</button>
                                <span class="grow"></span>
                                <span class="mono">id ${esc(n.id)}</span>
                            </div>
                        </div>`
                        )
                        .join("") || `<div class="dim" style="padding:20px;text-align:center">收件箱空了。捕获框在上面，⌘⇧N 随时可用。</div>`}
                </div>
            </div>
        </section>
        <aside class="pane">
            <div class="pane-hd"><span class="t">收件箱健康度</span></div>
            <div class="pane-bd stack" style="gap:12px">
                <div class="row" style="gap:18px">
                    <div class="stat"><b>${pending}</b><span>待整理</span></div>
                    <div class="stat"><b>23</b><span>本周捕获</span></div>
                    <div class="stat"><b>9</b><span>转常用</span></div>
                </div>
                <div>
                    <div class="proto-note" style="margin-bottom:2px">近 7 天捕获</div>
                    <div class="bars">${bars.map((h) => `<i style="height:${(h / 15) * 100}%"></i>`).join("")}</div>
                </div>
                <div class="notice">捕获时自动记：<strong>所在面</strong>（会话/Agent/Tab/全局）、时间、可选选中片段。整理时这些都不用重填。</div>
                <div class="notice warn">这个方案的唯一风险：<strong>永远不整理</strong>。缓解是「未整理区默认就是 agent 可检索的」，不整理也不丢价值。</div>
                <div class="proto-note">不做的事</div>
                <div class="dim" style="font-size:11px;line-height:1.7">
                    不做文件夹、不做多级分类、不做「先选项目再记」。<br />
                    分类只靠 tag + 归属两个维度，其余靠搜索。
                </div>
            </div>
        </aside>
    </div>
    <div class="verdict">
        <div><div class="k">这个方案在赌</div><div class="v">「记下来」的门槛必须接近零。归类可以晚，甚至可以不归——只要之后能被搜到、被 agent 读到。</div></div>
        <div><div class="k">最适合</div><div class="v">现在就要一个能用的随手记，且不想等数据模型重构。也是唯一能几周内落地并开始积累真实数据的方案。</div></div>
        <div><div class="k">代价</div><div class="v">多一个「未整理」状态要长期维护；如果没有 agent 检索兜底，收件箱会变成垃圾场。</div></div>
    </div>`;
}

// ── 视图 C：双轨桥接 ─────────────────────────────────────────
function viewC() {
    const left = state.notes.find((n) => n.id === "n-2");
    const right = state.notes.find((n) => n.id === "n-3");
    const q = state.q.trim().toLowerCase();
    const hits = state.notes.filter((n) => (q ? `${n.title} ${n.text} ${n.tags.join(" ")}`.toLowerCase().includes(q) : true)).slice(0, 7);
    const dm = (on, text) => (on && state.bridge.showDiff ? `class="diffmark" data-diff="${text}"` : "");
    return `
    <div class="form-head">
        <div class="tagline">C · BRIDGE</div>
        <h1>双轨桥接：存储不动，只统一交互</h1>
        <p class="sub">两个入口、两份数据、同一个编辑器组件与同一套 tag/搜索；两端各加一个互转动作。</p>
    </div>
    <div class="shell-c">
        <div class="row wrap">
            <button class="btn ${state.bridge.showDiff ? "accent" : ""}" data-act="c-diff" aria-pressed="${state.bridge.showDiff}">显示两端的真实差异</button>
            <span class="mono">虚线框 = 两端不同的地方（不是设计差异，是现状差异）</span>
            <span class="grow"></span>
            <span class="chip">共用：编辑器 · tag 解析 · AI 生成 · 搜索</span>
        </div>
        <div class="tracks">
            <section class="pane">
                <div class="track-hd">
                    <i class="sq" data-kind="global"></i><b style="font-size:12px">常用文本</b>
                    <span class="mono">commontext:items · 云同步</span>
                    <span class="grow"></span>
                    <span class="chip">永久</span>
                </div>
                <div class="pane-bd" style="padding:10px">
                    <div class="mock-modal">
                        <div class="mm-hd">
                            <i class="sq" data-kind="global"></i>
                            <b style="font-size:12px">常用文本</b>
                            <span class="grow"></span>
                            <span class="mono">${state.bridge.promoted ? "3 条" : "2 条"}</span>
                        </div>
                        <div class="mm-bd">
                            <div ${dm(true, "标题 + emoji 页头")}>
                                <input class="input" value="给 agent 的评审提示词模板" readonly />
                            </div>
                            <div ${dm(true, "tags 从正文抽")}>
                                <div class="row wrap" style="gap:4px">
                                    <span class="chip tag">#prompt</span><span class="chip tag">#review</span>
                                    <button class="chip tag" data-act="toast" data-msg="原型：新建标签">＋</button>
                                </div>
                            </div>
                            <textarea class="input" readonly style="min-height:120px;font-size:12.5px;line-height:1.7">${esc(
                                left.text
                            )}</textarea>
                            ${
                                state.bridge.promoted
                                    ? `<div class="inbox-item"><div class="row"><span class="chip tag on">#design</span><span class="mono">刚从会话 Note 转存</span></div><div class="dim" style="font-size:11.5px;margin-top:4px">${esc(
                                          noteLabel(right)
                                      )}</div></div>`
                                    : ""
                            }
                        </div>
                        <div class="mm-ft">
                            <button class="btn accent" data-act="toast" data-msg="原型：发送到 Agent">发送到 Agent</button>
                            <button class="btn sm" data-act="toast" data-msg="原型：插入到聚焦目标">插入</button>
                            <span class="grow"></span>
                            <span class="mono">shortcut · usagecount</span>
                        </div>
                    </div>
                </div>
            </section>

            <section class="pane">
                <div class="track-hd">
                    <i class="sq" data-kind="session"></i><b style="font-size:12px">会话 Note</b>
                    <span class="mono">session metadata · 本地</span>
                    <span class="grow"></span>
                    <span class="chip">随会话</span>
                </div>
                <div class="pane-bd" style="padding:10px">
                    <div class="mock-modal">
                        <div class="mm-hd">
                            <i class="sq" data-kind="session"></i>
                            <b style="font-size:12px">会话笔记</b>
                            <span class="grow"></span>
                            <span class="mono" style="color:var(--accent-ink)">已保存</span>
                        </div>
                        <div class="mm-bd">
                            <div ${dm(true, "没有标题/emoji")}>
                                <textarea class="input" readonly style="min-height:120px;font-size:12.5px;line-height:1.7">${esc(
                                    right.text
                                )}</textarea>
                            </div>
                            <div ${dm(true, "tags 是会话筛选维度")}>
                                <div class="row wrap" style="gap:4px">
                                    <span class="chip tag">#commontext</span><span class="chip tag">#design</span>
                                    ${state.bridge.referenced ? `<span class="chip" style="color:var(--accent-ink)">🔗 引用 1 条常用文本</span>` : ""}
                                    <button class="chip tag" data-act="toast" data-msg="原型：新建标签">＋</button>
                                </div>
                            </div>
                            <div ${dm(true, "AI 生成入口在这里")}>
                                <div class="row"><button class="btn sm" data-act="toast" data-msg="原型：AI 生成 note/tags">AI 生成</button><span class="mono">note-ai-controls</span></div>
                            </div>
                        </div>
                        <div class="mm-ft">
                            <button class="btn sm" data-act="c-reference">引用常用文本</button>
                            <button class="btn sm accent" data-act="c-promote">转存为常用文本</button>
                            <span class="grow"></span>
                            <span class="mono">autosave 3000ms · session-note-autosave.ts</span>
                        </div>
                    </div>
                </div>
            </section>
        </div>

        <div class="pane">
            <div class="pane-hd"><span class="t">统一搜索</span><span class="count">两个来源同框，标注出处</span></div>
            <div class="pane-bd stack" style="gap:8px">
                <div class="searchbox">
                    <span class="dim">搜索</span>
                    <input data-bind="q" placeholder="搜两边的全部笔记…" value="${esc(state.q)}" />
                    ${state.q ? `<button class="icon-btn" data-act="c-clear-q">×</button>` : ""}
                </div>
                <div class="stack" style="gap:0">
                    ${hits
                        .map(
                            (n) => `
                        <div class="hit">
                            <span class="src">${n.scope.kind === "global" ? "常用文本" : "会话 Note"}</span>
                            <div class="grow" style="min-width:0">
                                <div style="font-size:12px;font-weight:550">${esc(noteLabel(n))}</div>
                                <div class="dim" style="font-size:11px">${esc(notePreview(n, 74))}</div>
                            </div>
                            <span class="row" style="gap:4px">
                                ${scopeChip(n.scope, false)}
                                <button class="btn sm" data-act="c-cross" data-id="${n.id}">${
                                    n.scope.kind === "global" ? "引用到会话" : "转存常用"
                                }</button>
                            </span>
                        </div>`
                        )
                        .join("") || `<div class="dim" style="padding:14px;text-align:center">没有匹配结果</div>`}
                </div>
                <div class="notice">统一搜索结果里的「出处」不是标签装饰：它决定点击后是走 <code>commontext-insert</code> 还是 <code>session.NoteAndTags</code>。</div>
            </div>
        </div>
    </div>
    <div class="verdict">
        <div><div class="k">这个方案在赌</div><div class="v">用户不需要「一个功能」，只需要「一次不用想在哪记」。编辑器一致 + 互转存在，心智负担就够了。</div></div>
        <div><div class="k">最适合</div><div class="v">不想动数据模型、又不想继续维护两份漂移的编辑器。也是 A 的必经前置：先把组件收口，A 才只是搬数据。</div></div>
        <div><div class="k">代价</div><div class="v">治标：用户仍会问「这两个有什么区别」。如果长期只做 C，功能数量没减少，只是变整齐。</div></div>
    </div>`;
}

// ── 视图 D：贴纸墙 ───────────────────────────────────────────
function viewD() {
    const same = state.notes.filter((n) => n.scope.kind === state.ctx.kind && n.scope.id === state.ctx.id);
    const others = state.notes.filter((n) => !(n.scope.kind === state.ctx.kind && n.scope.id === state.ctx.id));
    const wall = [...same, ...others];
    const count = (kind) => state.notes.filter((n) => n.scope.kind === kind).length;
    return `
    <div class="form-head">
        <div class="tagline">D · SCRATCHPAD</div>
        <h1>便笺贴纸：记在哪，就是关于哪</h1>
        <p class="sub">每个面（Tab / 会话 / Agent）背后一张隐形便笺；「揭下来」就变成全局贴纸。当前所在：<strong>${esc(
            ctxLabel()
        )}</strong></p>
    </div>
    <div class="shell-d">
        <section class="pane">
            <div class="pane-hd">
                <span class="t">贴纸墙</span><span class="count">${wall.length} 张 · 当前面 ${same.length} 张</span>
                <span class="grow"></span>
                <span class="mono">淡出 = 不属于当前面</span>
            </div>
            <div class="pane-bd">
                <div class="wall">
                    ${wall
                        .map((n) => {
                            const on = n.scope.kind === state.ctx.kind && n.scope.id === state.ctx.id;
                            return `<article class="sticker ${on ? "" : "off"}" data-scope="${n.scope.kind}">
                                <div class="row" style="gap:5px">
                                    ${n.emoji ? `<span style="font-size:12px">${esc(n.emoji)}</span>` : `<i class="sq" data-kind="${n.scope.kind}"></i>`}
                                    ${scopeChip(n.scope, false)}
                                    <span class="grow"></span>
                                    ${n.pinned ? `<span class="chip">置顶</span>` : ""}
                                </div>
                                <div class="txt">${esc(n.text || noteLabel(n))}</div>
                                <div class="ft">
                                    ${n.tags.map((t) => `<span class="chip tag">#${esc(t)}</span>`).join("")}
                                    <span class="grow"></span>
                                    <button class="btn sm ghost" data-act="d-detach" data-id="${n.id}" title="揭下来 → 全局贴纸">揭下</button>
                                    <button class="btn sm ghost" data-act="toast" data-msg="原型：复制这张贴纸">复制</button>
                                    <button class="btn sm ghost" data-act="d-drop" data-id="${n.id}" title="撕掉">撕掉</button>
                                </div>
                            </article>`;
                        })
                        .join("")}
                </div>
            </div>
        </section>
        <aside class="stack">
            <div class="scratch">
                <div class="ax">当前所在</div>
                <div class="where">${esc(ctxLabel())}</div>
                <textarea class="input" data-bind="sticker" placeholder="在这里写 = 贴在这里…" style="min-height:78px">${esc(
                    state.stickerDraft
                )}</textarea>
                <div class="row" style="margin-top:7px">
                    <button class="btn accent" data-act="d-add">贴到当前面</button>
                    <span class="grow"></span>
                    <span class="mono">⌘⇧N</span>
                </div>
            </div>
            <div class="pane">
                <div class="pane-hd"><span class="t">贴纸分布</span></div>
                <div class="pane-bd stack" style="gap:5px">
                    <button class="scope-item" data-act="ctx-set" data-kind="global" aria-selected="${state.ctx.kind === "global"}">
                        <i class="sq" data-kind="global"></i><span>全局</span><span class="n">${count("global")}</span></button>
                    <button class="scope-item" data-act="ctx-set" data-kind="session" aria-selected="${state.ctx.kind === "session"}">
                        <i class="sq" data-kind="session"></i><span>会话</span><span class="n">${count("session")}</span></button>
                    <button class="scope-item" data-act="ctx-set" data-kind="agent" aria-selected="${state.ctx.kind === "agent"}">
                        <i class="sq" data-kind="agent"></i><span>Agent</span><span class="n">${count("agent")}</span></button>
                    <button class="scope-item" data-act="ctx-set" data-kind="tab" aria-selected="${state.ctx.kind === "tab"}">
                        <i class="sq" data-kind="tab"></i><span>Tab</span><span class="n">${count("tab")}</span></button>
                    <div class="notice" style="margin-top:5px">切换「当前所在」后，墙上的贴纸会自动重排：属于当前面的浮到前面，其余淡出。</div>
                </div>
            </div>
        </aside>
    </div>
    <div class="verdict">
        <div><div class="k">这个方案在赌</div><div class="v">用户不想「先决定这条记在哪」。位置就是分类：在哪个会话里写的，天然关于那个会话。</div></div>
        <div><div class="k">最适合</div><div class="v">会话密集的工作流（一个人同时开 10 个 agent）。也是 Session Note 的自然升级：不用新增编辑器。</div></div>
        <div><div class="k">代价</div><div class="v">全局视角弱，容易「记完就找不着」；揭下来/贴回去的语义需要清楚的视觉反馈，否则用户不知道贴纸现在属于谁。</div></div>
    </div>`;
}

// ── 视图 E：AI 备忘流 ────────────────────────────────────────
const RETRIEVAL_TOKENS = ["Overview", "关块", "空格", "layout", "dangling", "修", "自愈"];

function readableNotes() {
    return state.notes.filter((n) => state.readable.has(n.id));
}
function retrievalHits() {
    return readableNotes()
        .map((n) => {
            const hay = `${n.title} ${n.text} ${n.tags.join(" ")}`;
            return { n, score: RETRIEVAL_TOKENS.filter((t) => hay.includes(t)).length };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);
}

function viewE() {
    const hits = retrievalHits();
    const readCount = state.readable.size;
    return `
    <div class="form-head">
        <div class="tagline">E · NOTE AS MEMORY</div>
        <h1>AI 备忘流：笔记就是 agent 的上下文</h1>
        <p class="sub">每条笔记带一个「agent 可读」开关；composer 里 <code>@</code> 引用；agent 写的笔记有来源标记。</p>
    </div>
    <div class="shell-e">
        <section class="pane">
            <div class="pane-hd">
                <span class="t">备忘流</span><span class="count">${state.notes.length} 条 · agent 可读 ${readCount}</span>
                <span class="grow"></span>
                <span class="mono">时间倒序</span>
            </div>
            <div class="pane-bd">
                <div class="stream">
                    ${state.notes
                        .map((n) => {
                            const readable = state.readable.has(n.id);
                            return `<article class="memo">
                                <div class="mh">
                                    ${n.emoji ? `<span>${esc(n.emoji)}</span>` : `<i class="sq" data-kind="${n.scope.kind}"></i>`}
                                    <span class="mt grow truncate">${esc(noteLabel(n))}</span>
                                    ${createdChip(n)}
                                </div>
                                <div class="mb">${esc(n.text || "（空）")}</div>
                                <div class="mf">
                                    ${scopeChip(n.scope)}
                                    ${n.tags.map((t) => `<span class="chip tag">#${esc(t)}</span>`).join("")}
                                    <span class="grow"></span>
                                    <span class="mono">${esc(n.createdby === "agent" ? "agent 可直接改写" : "人写")}</span>
                                    <button class="toggle" data-act="e-readable" data-id="${n.id}" aria-pressed="${readable}" title="agent 可读">
                                        <span class="sw"></span>agent 可读
                                    </button>
                                </div>
                            </article>`;
                        })
                        .join("")}
                </div>
            </div>
        </section>
        <aside class="stack">
            <div class="pane">
                <div class="pane-hd"><span class="t">Composer（模拟）</span></div>
                <div class="pane-bd stack" style="gap:8px">
                    <div class="composer">
                        <div class="cb">
                            ${esc(state.composer.text)}${state.composer.refs
                                .map((id) => {
                                    const n = state.notes.find((x) => x.id === id);
                                    return `<span class="refchip">引用 · ${esc(n ? noteLabel(n).slice(0, 18) : id)}</span>`;
                                })
                                .join("")}
                            <span style="opacity:.4">▍</span>
                        </div>
                        <div class="cf">
                            <button class="btn sm" data-act="e-picker">@ 引用笔记</button>
                            <span class="grow"></span>
                            <span class="mono">${state.composer.refs.length} 条引用</span>
                            <button class="btn sm accent" data-act="toast" data-msg="原型：发送给 agent">发送</button>
                        </div>
                    </div>
                    ${
                        state.pickerOpen
                            ? `<div class="picker">
                                <div class="pi" style="cursor:default;color:var(--muted-text-color)">选择要引用的笔记</div>
                                ${readableNotes()
                                    .map(
                                        (n) => `<button class="pi" data-act="e-ref" data-id="${n.id}">
                                        ${n.emoji ? `<span>${esc(n.emoji)}</span>` : `<i class="sq" data-kind="${n.scope.kind}"></i>`}
                                        <span class="grow truncate">${esc(noteLabel(n))}</span>
                                        ${scopeChip(n.scope, false)}
                                    </button>`
                                    )
                                    .join("")}
                            </div>`
                            : ""
                    }
                    <div class="notice">只有「agent 可读」的笔记会进检索。写的时候可以先关掉，等整理完再打开。</div>
                </div>
            </div>
            <div class="pane">
                <div class="pane-hd"><span class="t">检索预览</span><span class="count">${hits.length} 条命中</span></div>
                <div class="pane-bd stack" style="gap:7px">
                    <div class="retrieval">
                        <div class="dim" style="font-size:11px;margin-bottom:4px">用户问：</div>
                        <div style="font-size:12px">「${esc(RETRIEVAL_QUESTION)}」</div>
                    </div>
                    ${
                        hits.length
                            ? hits
                                  .slice(0, 4)
                                  .map(
                                      ({ n, score }) => `<div class="hitrow">
                                        <span class="sc">${score} 命中</span>
                                        <span>${esc(notePreview(n, 78))}</span>
                                    </div>`
                                  )
                                  .join("")
                            : `<div class="dim" style="padding:8px 0">没有可读笔记命中。把上面某条打开「agent 可读」试试。</div>`
                    }
                    <div class="notice">关掉任意一条可读笔记，这里的命中会立刻变化 —— 这是本方案最需要验证的地方：<strong>检索质量</strong>，而不是编辑器。</div>
                </div>
            </div>
        </aside>
    </div>
    <div class="verdict">
        <div><div class="k">这个方案在赌</div><div class="v">笔记的价值主要在「被 agent 用到」，而不是「被人翻看」。那么第一入口应该是捕获 + 引用，而不是列表浏览。</div></div>
        <div><div class="k">最适合</div><div class="v">agent 密集工作流，以及 Persona / 记忆系统的雏形。CommonText 天然是提示词库，Note 天然是历史上下文，两者本来就该汇进同一个检索。</div></div>
        <div><div class="k">代价</div><div class="v">检索质量与隐私边界。默认全开 = 密钥可能被捞进上下文；默认全关 = 功能等于不存在。必须逐条可控 + 来源可见。</div></div>
    </div>`;
}

// ── 视图 F：一框流（Single-box Flow） ────────────────────────
// 设计依据：flomo「无需格式、无需排版、无需分类」+ Google Keep 的单一输入框 +
// Apple 备忘录的「第一行即标题」+ Anki 的「回顾由系统排期，不是待办」。
// A–E 的能力在这里退成默认值：D→自动盖章，B→未整理弱计数，A→筛选器，E→可读开关。
const F_TAG_RE = "#([\\w\\u4e00-\\u9fff-]+)";

function fExtractTags(text) {
    const out = [];
    const re = new RegExp(F_TAG_RE, "g");
    let m;
    while ((m = re.exec(String(text || "")))) if (!out.includes(m[1])) out.push(m[1]);
    return out;
}
function fBucket(n) {
    const u = n.updated || "";
    if (/刚刚|分钟|小时|今天/.test(u)) return "今天";
    if (/昨天/.test(u)) return "昨天";
    return "更早";
}
function scopeShort(scope) {
    if (!scope || scope.kind === "global") return "全局";
    const label =
        scope.kind === "session"
            ? sessionById(scope.id)?.label
            : scope.kind === "agent"
              ? agentById(scope.id)?.label
              : tabById(scope.id)?.label;
    return `${SCOPE_LABEL[scope.kind] || scope.kind} · ${label || ""}`;
}
function scopeOptions(scope) {
    return [
        `<option value="global" ${scope.kind === "global" ? "selected" : ""}>全局</option>`,
        ...SESSIONS.map(
            (s) =>
                `<option value="session:${s.id}" ${
                    scope.kind === "session" && scope.id === s.id ? "selected" : ""
                }>${esc(s.label)}</option>`
        ),
        ...AGENTS.map(
            (a) =>
                `<option value="agent:${a.id}" ${
                    scope.kind === "agent" && scope.id === a.id ? "selected" : ""
                }>${esc(a.label)}</option>`
        ),
        ...TABS.map(
            (t) =>
                `<option value="tab:${t.id}" ${
                    scope.kind === "tab" && scope.id === t.id ? "selected" : ""
                }>${esc(t.label)}</option>`
        ),
    ].join("");
}
function fList() {
    let list = state.notes;
    if (state.fScope !== "all") list = list.filter((n) => n.scope.kind === state.fScope);
    const q = state.q.trim().toLowerCase();
    if (q) list = list.filter((n) => `${n.title} ${n.text} ${n.tags.join(" ")}`.toLowerCase().includes(q));
    if (state.tagFilter) list = list.filter((n) => n.tags.includes(state.tagFilter));
    return list;
}
function fUntagged() {
    return state.notes.filter((n) => n.tags.length === 0);
}
function fReviewPool() {
    const pool = state.notes.filter((n) => !n.pinned && fBucket(n) === "更早");
    const ordered = state.notes.filter((n) => !n.pinned);
    return (pool.length >= 3 ? pool : ordered).slice(-3).reverse();
}

function fCard(n) {
    const open = state.fOpenId === n.id;
    const readable = state.readable.has(n.id);
    return `
    <article class="fnote ${open ? "open" : ""}" data-id="${esc(n.id)}">
        <div class="fh" data-act="f-open" data-id="${esc(n.id)}">
            ${n.emoji ? `<span class="fe">${esc(n.emoji)}</span>` : `<i class="sq" data-kind="${n.scope.kind}"></i>`}
            <span class="fti grow truncate">${esc(noteLabel(n))}</span>
            ${n.pinned ? `<span class="chip">置顶</span>` : ""}
            <span class="f-meta"><i class="sq" data-kind="${n.scope.kind}"></i>${esc(scopeShort(n.scope))}<span class="sep">·</span>${esc(
                n.updated
            )}${n.usage ? `<span class="sep">·</span>用过 ${n.usage} 次` : ""}</span>
            <button class="eye" data-act="f-eye" data-id="${esc(n.id)}" aria-pressed="${readable}" title="agent 可读（${
                readable ? "开" : "关"
            }）">可读</button>
        </div>
        ${
            open
                ? `<div class="fb">
                    <textarea class="input" data-bind="f-text" data-id="${esc(n.id)}">${esc(n.text)}</textarea>
                    <div class="row wrap" style="gap:6px;margin-top:7px">
                        <select class="input" data-act="f-scope-change" data-id="${esc(
                            n.id
                        )}" style="width:210px;height:26px;padding:0 6px">${scopeOptions(n.scope)}</select>
                        <button class="btn sm ghost" data-act="add-tag" data-id="${esc(n.id)}">＋ 标签</button>
                        ${n.tags.length === 0 ? `<span class="chip" style="color:var(--warn-color)">未整理</span>` : ""}
                        <span class="grow"></span>
                        <button class="btn sm ghost" data-act="f-del" data-id="${esc(n.id)}">删除</button>
                    </div>
                </div>`
                : `<div class="fb preview">${esc(notePreview(n, 104))}</div>`
        }
        <div class="ft">
            ${n.tags
                .map(
                    (t) =>
                        `<button class="chip tag ${state.tagFilter === t ? "on" : ""}" data-act="tag-filter" data-tag="${esc(
                            t
                        )}">#${esc(t)}</button>`
                )
                .join("")}
            ${n.tags.length === 0 ? `<span class="proto-note">无标签 · 点开可加</span>` : ""}
            <span class="grow"></span>
            ${n.createdby === "agent" ? `<span class="chip" style="color:var(--agent-color)"><i class="dot"></i>agent 写</span>` : ""}
            ${n.syncstate === "pending" ? `<span class="chip" style="color:var(--warn-color)">待上传</span>` : ""}
        </div>
    </article>`;
}

function viewF() {
    const list = fList();
    const untagged = fUntagged();
    const review = fReviewPool();
    const depth = [
        ["all", "全部"],
        ["global", "全局"],
        ["session", "会话"],
        ["agent", "Agent"],
        ["tab", "Tab"],
    ];
    const groups = ["今天", "昨天", "更早"]
        .map((g) => ({ g, items: list.filter((n) => fBucket(n) === g) }))
        .filter((x) => x.items.length);
    const draftTags = fExtractTags(state.fDraft);

    return `
    <div class="f-wrap">
        <div class="form-head" style="max-width:820px;margin:0 auto 12px">
            <div class="tagline">F · SINGLE-BOX FLOW</div>
            <h1>一框流：一个框 + 一条时间流</h1>
            <p class="sub">参照 flomo / Google Keep / Apple 备忘录的公共形态：<strong>零决策捕获</strong>、归属自动盖章、组织只有时间与标签。A–E 的取舍全部退成默认值。</p>
        </div>
        <div class="f-capture">
            <textarea data-bind="f-draft" placeholder="写点什么…（以 # 开头的词会自动变成标签）">${esc(
                state.fDraft
            )}</textarea>
            <div class="f-capture-foot">
                <span class="f-auto" title="系统自动盖章，不需要你选"><i class="sq" data-kind="${
                    state.ctx.kind
                }"></i>自动记到 · ${esc(ctxShort())}</span>
                <span class="f-draft-tags">${draftTags.map((t) => `<span class="chip tag on">#${esc(t)}</span>`).join("")}</span>
                <span class="grow"></span>
                <span class="kbd">⌘⏎</span>
                <button class="btn accent" data-act="f-capture">记下</button>
            </div>
        </div>
        <div class="f-bar">
            <div class="searchbox grow">
                <span class="dim">搜</span>
                <input data-bind="q" placeholder="搜标题 / 正文 / 标签" value="${esc(state.q)}" />
                ${state.q ? `<button class="icon-btn" data-act="c-clear-q">×</button>` : ""}
            </div>
            <button class="btn sm" data-act="f-filter" aria-pressed="${state.fFilterOpen}">筛选${
                state.fScope !== "all" ? ` · ${SCOPE_LABEL[state.fScope]}` : ""
            } ▾</button>
            <button class="btn sm" data-act="f-inbox" aria-pressed="${state.fInboxOpen}">未整理 ${untagged.length}</button>
            <button class="btn sm" data-act="f-review" aria-pressed="${state.fReviewOpen}">回顾 ${review.length}</button>
        </div>
        ${
            state.fFilterOpen
                ? `<div class="f-pop">
                    <span class="proto-note">归属</span>
                    ${depth
                        .map(
                            ([v, l]) =>
                                `<button class="chip ${state.fScope === v ? "on" : ""}" data-act="f-filter-scope" data-v="${v}">${l} ${
                                    v === "all" ? state.notes.length : state.notes.filter((n) => n.scope.kind === v).length
                                }</button>`
                        )
                        .join("")}
                    ${
                        state.tagFilter
                            ? `<span class="grow"></span><button class="btn sm ghost" data-act="tag-clear">清空 #${esc(
                                  state.tagFilter
                              )}</button>`
                            : ""
                    }
                </div>`
                : ""
        }
        ${
            state.fInboxOpen
                ? `<div class="f-drawer">
                    <div class="dh"><b style="font-size:11.5px">未整理 · ${untagged.length}</b><span class="grow"></span><span class="proto-note">整理不是必须的：没标签的条目依然可搜、agent 可读</span></div>
                    ${
                        untagged
                            .map(
                                (n) => `<div class="drow">
                                    <i class="sq" data-kind="${n.scope.kind}"></i>
                                    <span class="grow truncate">${esc(notePreview(n, 68))}</span>
                                    <button class="btn sm ghost" data-act="add-tag" data-id="${esc(n.id)}">＋ 标签</button>
                                </div>`
                            )
                            .join("") || `<div class="dim" style="padding:10px 0">全部都有标签了。</div>`
                    }
                </div>`
                : ""
        }
        <div class="f-stream">
            ${
                groups
                    .map(
                        ({ g, items }) => `
                        <div class="f-group">
                            <div class="f-gh">${g}<span class="n">${items.length}</span></div>
                            ${items.map((n) => fCard(n)).join("")}
                        </div>`
                    )
                    .join("") || `<div class="dim" style="padding:26px;text-align:center">没有匹配的笔记</div>`
            }
        </div>
        ${
            state.fReviewOpen
                ? `<div class="f-review">
                    <div class="f-rh"><b style="font-size:11.5px">回头看 · ${review.length} 条</b><span class="grow"></span><span class="proto-note">系统挑的，不是你欠的</span></div>
                    ${review
                        .map(
                            (n) => `<div class="f-rc" data-act="f-open" data-id="${esc(n.id)}">
                                <div class="row" style="gap:6px">
                                    ${n.emoji ? `<span>${esc(n.emoji)}</span>` : `<i class="sq" data-kind="${n.scope.kind}"></i>`}
                                    <span class="grow truncate" style="font-size:11.5px">${esc(noteLabel(n))}</span>
                                    <span class="mono">${esc(n.updated)}</span>
                                </div>
                                <div class="dim" style="font-size:11px;margin-top:3px">${esc(notePreview(n, 86))}</div>
                            </div>`
                        )
                        .join("")}
                </div>`
                : ""
        }
    </div>
    <div class="verdict">
        <div><div class="k">这个方案在赌</div><div class="v">用户不需要理解任何模型。一个框、一条流、一个搜索；剩下的（归属 / 未整理 / 可读 / 回顾）都是系统默认值，只在点开时才看得见。</div></div>
        <div><div class="k">A–E 的能力去哪了</div><div class="v">D 的「记在哪就是关于哪」→ 自动盖章（灰字）；B 的收件箱 → 「未整理 N」弱计数；A 的 scope 树 → 筛选器；E 的可读开关 → 卡片右上「可读」；回顾 → 底部抽屉。</div></div>
        <div><div class="k">代价</div><div class="v">全局视角弱（靠筛选器补）；回顾依赖「更早」桶；跨会话复制内容时自动归属会盖错——所以点开后可改。</div></div>
    </div>`;
}

const VIEWS = { overview: viewOverview, F: viewF, A: viewA, B: viewB, C: viewC, D: viewD, E: viewE };

// ── 渲染 ────────────────────────────────────────────────────
function render() {
    const ae = document.activeElement;
    const bind = ae && ae.dataset ? ae.dataset.bind : null;
    const selStart = ae && "selectionStart" in ae ? ae.selectionStart : null;
    const selEnd = ae && "selectionEnd" in ae ? ae.selectionEnd : null;

    stage.innerHTML = VIEWS[state.form]();

    if (bind) {
        const el = document.querySelector(`[data-bind="${bind}"]`);
        if (el) {
            el.focus();
            if (selStart != null && el.setSelectionRange) {
                try {
                    el.setSelectionRange(selStart, selEnd);
                } catch {
                    /* textarea/input only */
                }
            }
        }
    }
    updateStrip();
}

function updateStrip() {
    document.documentElement.dataset.theme = state.theme;
    document.querySelectorAll("[data-form]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b.dataset.form === state.form));
    });
    document.querySelectorAll("#ctxSeg button").forEach((b) => {
        b.setAttribute("aria-pressed", String(b.dataset.ctx === state.ctx.kind));
    });
    document.querySelectorAll("#themeSeg button").forEach((b) => {
        b.setAttribute("aria-pressed", String(b.dataset.themeVal === state.theme));
    });
}

// ── 交互 ────────────────────────────────────────────────────
function selectNote(id) {
    state.selectedId = id;
    render();
}

function currentNote(id) {
    return state.notes.find((n) => n.id === id);
}

function localizeInput(el) {
    const bind = el.dataset.bind;
    if (!bind) return;
    if (bind === "detail-text") {
        const note = currentNote(el.dataset.id);
        if (note) note.text = el.value;
    } else if (bind === "q") {
        state.q = el.value;
    } else if (bind === "capture") {
        state.captureDraft = el.value;
    } else if (bind === "sticker") {
        state.stickerDraft = el.value;
    } else if (bind === "f-draft") {
        state.fDraft = el.value;
    } else if (bind === "f-text") {
        const note = currentNote(el.dataset.id);
        if (note) note.text = el.value;
    }
}

stage.addEventListener("input", (e) => {
    const el = e.target.closest("[data-bind]");
    if (!el) return;
    localizeInput(el);
    if (el.dataset.bind === "f-draft") {
        // 只局部更新 #标签预览，避免每击键全量重绘（textarea 丢焦点/光标）
        const chipEl = document.querySelector(".f-draft-tags");
        if (chipEl)
            chipEl.innerHTML = fExtractTags(el.value)
                .map((t) => `<span class="chip tag on">#${esc(t)}</span>`)
                .join("");
        return;
    }
    if (el.dataset.bind === "q" || el.dataset.bind === "detail-text") render();
});

stage.addEventListener("keydown", (e) => {
    const el = e.target.closest("[data-bind]");
    if (!el) return;
    if (el.dataset.bind === "capture" && e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        capture();
    }
    if (el.dataset.bind === "sticker" && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        addSticker();
    }
    if (el.dataset.bind === "f-draft" && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        fCapture();
    }
});

function capture() {
    let text = state.captureDraft.trim();
    if (!text) {
        text = SAMPLE_CAPTURES[newNoteSeq % SAMPLE_CAPTURES.length];
        newNoteSeq++;
        toast("捕获框是空的 —— 用了一条样例文本（原型）");
    }
    state.notes.unshift({
        id: `n-new-${Date.now()}-${newNoteSeq++}`,
        emoji: "",
        title: "",
        text,
        tags: [...state.captureTags],
        scope: { kind: state.ctx.kind, id: state.ctx.id },
        pinned: false,
        createdby: "human",
        updated: "刚刚",
        usage: 0,
        syncstate: "pending",
        inbox: true,
    });
    state.captureDraft = "";
    state.captureTags = [];
    state.inboxFilter = "unread";
    render();
    toast(`已捕获 → 收件箱（归属 ${ctxShort()}）`);
}

// F：零决策捕获。归属由「你现在在哪」自动盖章，标签只从正文里的 # 词抽。
function fCapture() {
    let text = state.fDraft.trim();
    if (!text) {
        text = SAMPLE_CAPTURES[newNoteSeq % SAMPLE_CAPTURES.length];
        newNoteSeq++;
        toast("框是空的 —— 用了一条样例文本（原型）");
    }
    const tags = fExtractTags(text);
    state.notes.unshift({
        id: `n-new-${Date.now()}-${newNoteSeq++}`,
        emoji: "",
        title: "",
        text,
        tags,
        scope: { kind: state.ctx.kind, id: state.ctx.id },
        pinned: false,
        createdby: "human",
        updated: "刚刚",
        usage: 0,
        syncstate: "pending",
        inbox: false,
    });
    state.fDraft = "";
    render();
    toast(`已记下 · 自动归属 ${ctxShort()}`);
}

function addSticker() {
    let text = state.stickerDraft.trim();
    if (!text) {
        text = SAMPLE_CAPTURES[newNoteSeq % SAMPLE_CAPTURES.length];
        newNoteSeq++;
        toast("贴纸是空的 —— 用了一条样例文本（原型）");
    }
    state.notes.unshift({
        id: `n-new-${Date.now()}-${newNoteSeq++}`,
        emoji: "",
        title: "",
        text,
        tags: [],
        scope: { kind: state.ctx.kind, id: state.ctx.id },
        pinned: false,
        createdby: "human",
        updated: "刚刚",
        usage: 0,
        syncstate: "pending",
        inbox: true,
    });
    state.stickerDraft = "";
    render();
    toast(`已贴到：${ctxShort()}`);
}

stage.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;
    const id = el.dataset.id;

    if (act === "go") {
        state.form = el.dataset.form;
        render();
        return;
    }
    if (act === "toast") {
        toast(el.dataset.msg || "原型未接");
        return;
    }
    if (act === "scope-sel") {
        state.scopeSel = el.dataset.sel;
        state.tagFilter = null;
        render();
        return;
    }
    if (act === "select") {
        selectNote(id);
        return;
    }
    if (act === "tag-filter") {
        const tag = el.dataset.tag;
        state.tagFilter = state.tagFilter === tag ? null : tag;
        render();
        return;
    }
    if (act === "tag-clear") {
        state.tagFilter = null;
        render();
        return;
    }
    if (act === "pin") {
        const n = currentNote(id);
        if (n) n.pinned = !n.pinned;
        render();
        toast(n && n.pinned ? "已置顶" : "已取消置顶");
        return;
    }
    if (act === "add-tag") {
        const n = currentNote(id);
        if (!n) return;
        const next = TAG_PRESETS.find((t) => !n.tags.includes(t));
        if (next) n.tags.push(next);
        render();
        toast(next ? `已加标签 #${next}` : "预设标签都用过了");
        return;
    }
    if (act === "tidy") {
        const n = currentNote(id);
        if (n) n.inbox = false;
        render();
        toast("已标记整理完成");
        return;
    }
    if (act === "ctx-cycle") {
        const order = ["session", "agent", "tab", "global"];
        const i = order.indexOf(state.ctx.kind);
        const kind = order[(i + 1) % order.length];
        state.ctx = { kind, id: kind === "session" ? "s-2" : kind === "agent" ? "a-2" : kind === "tab" ? "t-1" : undefined };
        render();
        toast(`归属改为：${ctxShort()}`);
        return;
    }
    if (act === "ctx-set") {
        const kind = el.dataset.kind;
        state.ctx = { kind, id: kind === "session" ? "s-1" : kind === "agent" ? "a-2" : kind === "tab" ? "t-1" : undefined };
        render();
        return;
    }
    // B
    if (act === "capture") {
        capture();
        return;
    }
    if (act === "capture-tag") {
        const tag = el.dataset.tag;
        state.captureTags = state.captureTags.includes(tag)
            ? state.captureTags.filter((t) => t !== tag)
            : [...state.captureTags, tag];
        render();
        return;
    }
    if (act === "inbox-filter") {
        state.inboxFilter = el.dataset.v;
        render();
        return;
    }
    if (act === "b-tag") {
        const n = currentNote(id);
        if (!n) return;
        const next = TAG_PRESETS.find((t) => !n.tags.includes(t));
        if (next) n.tags.push(next);
        render();
        toast(next ? `已加标签 #${next}` : "换个标签名吧");
        return;
    }
    if (act === "b-attach") {
        const n = currentNote(id);
        if (!n) return;
        n.scope = { kind: "session", id: "s-2" };
        n.inbox = false;
        render();
        toast(`已挂到会话：${sessionById("s-2").label}`);
        return;
    }
    if (act === "b-promote") {
        const n = currentNote(id);
        if (!n) return;
        n.scope = { kind: "global" };
        n.inbox = false;
        n.syncstate = "pending";
        render();
        toast("已转成常用文本（全局 · 待上传）");
        return;
    }
    if (act === "b-drop") {
        state.notes = state.notes.filter((n) => n.id !== id);
        render();
        toast("已丢弃（原型无撤销）");
        return;
    }
    // C
    if (act === "c-diff") {
        state.bridge.showDiff = !state.bridge.showDiff;
        render();
        return;
    }
    if (act === "c-promote") {
        state.bridge.promoted = true;
        render();
        toast("会话 Note 已转存为常用文本");
        return;
    }
    if (act === "c-reference") {
        state.bridge.referenced = true;
        render();
        toast("已在会话 Note 上引用一条常用文本");
        return;
    }
    if (act === "c-cross") {
        const n = currentNote(id);
        if (!n) return;
        if (n.scope.kind === "global") {
            n.scope = { kind: "session", id: "s-2" };
            toast("已引用到会话 s-2");
        } else {
            n.scope = { kind: "global" };
            n.syncstate = "pending";
            toast("已转存为常用文本");
        }
        render();
        return;
    }
    if (act === "c-clear-q") {
        state.q = "";
        render();
        return;
    }
    // D
    if (act === "d-add") {
        addSticker();
        return;
    }
    if (act === "d-detach") {
        const n = currentNote(id);
        if (!n) return;
        n.scope = { kind: "global" };
        n.syncstate = "pending";
        render();
        toast("已揭下来 → 全局贴纸");
        return;
    }
    if (act === "d-drop") {
        state.notes = state.notes.filter((n) => n.id !== id);
        render();
        toast("已撕掉这张贴纸");
        return;
    }
    // E
    if (act === "e-readable") {
        if (state.readable.has(id)) state.readable.delete(id);
        else state.readable.add(id);
        render();
        return;
    }
    if (act === "e-picker") {
        state.pickerOpen = !state.pickerOpen;
        render();
        return;
    }
    if (act === "e-ref") {
        if (!state.composer.refs.includes(id)) state.composer.refs.push(id);
        state.pickerOpen = false;
        render();
        toast("已插入引用");
        return;
    }
    // F
    if (act === "f-capture") {
        fCapture();
        return;
    }
    if (act === "f-open") {
        state.fOpenId = state.fOpenId === id ? null : id;
        render();
        return;
    }
    if (act === "f-eye") {
        if (state.readable.has(id)) state.readable.delete(id);
        else state.readable.add(id);
        render();
        return;
    }
    if (act === "f-filter") {
        state.fFilterOpen = !state.fFilterOpen;
        render();
        return;
    }
    if (act === "f-filter-scope") {
        state.fScope = el.dataset.v;
        render();
        return;
    }
    if (act === "f-inbox") {
        state.fInboxOpen = !state.fInboxOpen;
        render();
        return;
    }
    if (act === "f-review") {
        state.fReviewOpen = !state.fReviewOpen;
        render();
        return;
    }
    if (act === "f-del") {
        state.notes = state.notes.filter((n) => n.id !== id);
        if (state.fOpenId === id) state.fOpenId = null;
        render();
        toast("已删除");
        return;
    }
});

stage.addEventListener("change", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    if (el.dataset.act !== "scope-change" && el.dataset.act !== "f-scope-change") return;
    const n = currentNote(el.dataset.id);
    if (!n) return;
    const val = el.value;
    n.scope = val === "global" ? { kind: "global" } : { kind: val.split(":")[0], id: val.split(":")[1] };
    if (n.scope.kind === "global") n.syncstate = "pending";
    render();
    toast(`归属已改为：${ctxShort(n.scope)}${n.scope.kind === "global" ? "（脱离会话生命周期）" : ""}`);
});

// ── 控制条 ──────────────────────────────────────────────────
function bindFormSeg(id) {
    const seg = document.getElementById(id);
    if (!seg) return;
    seg.addEventListener("click", (e) => {
        const b = e.target.closest("[data-form]");
        if (!b) return;
        state.form = b.dataset.form;
        render();
    });
}
bindFormSeg("formSeg");
bindFormSeg("refSeg");
document.getElementById("ctxSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ctx]");
    if (!b) return;
    const kind = b.dataset.ctx;
    state.ctx = { kind, id: kind === "session" ? "s-1" : kind === "agent" ? "a-2" : kind === "tab" ? "t-1" : undefined };
    render();
});
document.getElementById("themeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-theme-val]");
    if (!b) return;
    state.theme = b.dataset.themeVal;
    render();
});

// ── hash 路由（逐面验收 / 截图） ─────────────────────────────
function applyHash() {
    const h = new URLSearchParams(location.hash.replace(/^#/, ""));
    if (h.get("form")) state.form = h.get("form");
    if (h.get("theme")) state.theme = h.get("theme");
    if (h.get("ctx")) {
        const kind = h.get("ctx");
        state.ctx = { kind, id: kind === "session" ? "s-1" : kind === "agent" ? "a-2" : kind === "tab" ? "t-1" : undefined };
    }
    if (h.get("q")) state.q = h.get("q");
}
window.addEventListener("hashchange", () => {
    applyHash();
    render();
});

applyHash();
render();
