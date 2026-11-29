/* Settings 统一双模式原型 — 面板数据 · 外观 / 工作区
 * （在 script.js 之前加载；定义全局 PANELS 的前半部分）
 */

"use strict";

/* ---------- 通用小组件 ---------- */

function themeBody(p) {
    const cur = p.model["app:theme"];
    return `<div class="swatches">${THEMES.map(
        (t) => `<button class="swatch" data-theme-pick="${t.id}" aria-checked="${t.id === cur}">
        <span class="sw-prev" style="background:${t.bg};color:${t.fg}">
            <span class="sw-bar" style="background:${t.bar}"><i></i><i></i><i></i></span>
            <span class="sw-body">
                <span class="sw-side" style="border-color:${t.border}"><span></span><span></span><span></span></span>
                <span class="sw-main"><span class="sw-line" style="width:70%"></span><span class="sw-line short"></span><span class="sw-line" style="width:46%"></span></span>
            </span>
        </span>
        <span class="sw-name">${esc(t.name)}${t.id === cur ? `<span class="chip soft">当前</span>` : ""}</span>
        <span class="sw-sub">${t.id}</span>
    </button>`
    ).join("")}</div>`;
}

const THEMES = [
    { id: "default-dark", name: "Default Dark", bg: "#222222", fg: "#f7f7f7", bar: "#2b2b2b", border: "rgba(255,255,255,0.12)" },
    { id: "default-light", name: "Default Light", bg: "#f2eee5", fg: "#3a3227", bar: "#e9e4d8", border: "rgba(0,0,0,0.1)" },
    { id: "midnight", name: "Midnight", bg: "#0f1620", fg: "#d7e3f4", bar: "#182231", border: "rgba(255,255,255,0.1)" },
    { id: "monokai", name: "Monokai", bg: "#272822", fg: "#f8f8f2", bar: "#32332c", border: "rgba(255,255,255,0.1)" },
    { id: "nord", name: "Nord", bg: "#2e3440", fg: "#d8dee9", bar: "#3b4252", border: "rgba(216,222,233,0.15)" },
    { id: "solarized-light", name: "Solarized Light", bg: "#fdf6e3", fg: "#586e75", bar: "#eee8d5", border: "rgba(0,0,0,0.12)" },
];

const LANGS = [
    ["zh-CN", "简体中文", "跟随系统显示日期与相对时间"],
    ["en-US", "English (US)", "dates in en-US locale"],
    ["ja-JP", "日本語", "日付は ja ロケール"],
    ["de-DE", "Deutsch", "Datumsformat de-DE"],
    ["fr-FR", "Français", "format de date fr-FR"],
    ["es-ES", "Español", "fechas en es-ES"],
];

const WIDGET_META = {
    sysinfo: { name: "系统信息", desc: "CPU / 内存 / 网络实时曲线" },
    vcs: { name: "VCS 状态", desc: "当前 workspace 的分支与改动" },
    aistats: { name: "AI 统计", desc: "本周 token 用量与调用数" },
    scheduledtasks: { name: "定时任务", desc: "下一次触发时间与执行历史" },
    hero: { name: "Hero 活动", desc: "常驻 agent 的最新一条动态" },
};

const BG_META = {
    aurora: { name: "aurora", css: "linear-gradient(135deg,#0b3d2e 0%,#116466 45%,#2d8f8f 100%)" },
    dusk: { name: "dusk", css: "linear-gradient(160deg,#2b1055 0%,#7597de 100%)" },
    ember: { name: "ember", css: "linear-gradient(120deg,#200122 0%,#6f0000 100%)" },
    deep: { name: "deep", css: "linear-gradient(200deg,#0f2027 0%,#203a43 50%,#2c5364 100%)" },
    moss: { name: "moss", css: "linear-gradient(140deg,#134e5e 0%,#71b280 100%)" },
    mono: { name: "mono", css: "linear-gradient(120deg,#1f1f1f 0%,#3a3a3a 100%)" },
};

function widgetBody(p) {
    const ids = Object.keys(p.model).sort((a, b) => p.model[a].order - p.model[b].order);
    return `<div class="group"><h2>小组件面板<span class="g-extra"><span class="chip">${ids.filter((i) => p.model[i].enabled).length}/${ids.length} 启用</span></span></h2>
    <div class="card"><div class="wlist">${ids
        .map((id) => {
            const m = WIDGET_META[id] || { name: id, desc: "" };
            const w = p.model[id];
            return `<div class="wrow">
            <div class="wr-ico">▣</div>
            <div class="wr-main"><div class="wr-name">${esc(m.name)} <span class="chip mono">${esc(id)}</span></div><div class="wr-desc">${esc(m.desc)}</div></div>
            <div class="wr-move"><button data-act="move-widget" data-id="${esc(id)}" data-dir="-1" aria-label="上移">▲</button><button data-act="move-widget" data-id="${esc(id)}" data-dir="1" aria-label="下移">▼</button></div>
            <button class="switch" role="switch" aria-checked="${w.enabled}" data-toggle="${esc(id)}.enabled" aria-label="${esc(m.name)}"><span class="thumb"></span></button>
        </div>`;
        })
        .join("")}</div></div></div>`;
}

function widgetAct(p, act, el) {
    if (act !== "move-widget") return;
    const id = el.dataset.id;
    const dir = Number(el.dataset.dir);
    const ids = Object.keys(p.model).sort((a, b) => p.model[a].order - p.model[b].order);
    const idx = ids.indexOf(id);
    const swap = ids[idx + dir];
    if (!swap) return;
    const a = p.model[id].order;
    p.model[id].order = p.model[swap].order;
    p.model[swap].order = a;
    p._dirty.add("order");
    renderStamp(p);
    renderBody();
}

function backgroundBody(p) {
    const ids = Object.keys(p.model);
    if (!p._sel || !p.model[p._sel]) p._sel = ids[0];
    return `<div class="group"><h2>背景定义<span class="g-extra"><span class="chip">${ids.length} 个背景</span></span></h2>
    <div class="gallery">${ids
        .map((id) => {
            const meta = BG_META[id];
            const css = meta ? meta.css : `linear-gradient(135deg,${(p.model[id].colors || ["#333", "#777"]).join(",")})`;
            return `<button class="tile" data-act="pick-bg" data-id="${esc(id)}" aria-checked="${id === p._sel}">
            <span class="tl-fill" style="background:${css}"></span>
            ${id === p._sel ? `<span class="tl-badge">编辑中</span>` : ""}
            <span class="tl-label">${esc(id)}</span>
        </button>`;
        })
        .join("")}
    <button class="tile add" data-act="add-bg">＋ 新建背景</button></div>
    <div style="display:flex;gap:8px;margin-top:14px;align-items:center">
        <span class="chip mono">${esc(p._sel)}</span>
        <span style="font-size:12px;color:var(--grey-text-color)">选中背景的名称/渐变定义在 JSON 标签里编辑</span>
        <button class="btn mini danger" data-act="del-bg" style="margin-left:auto">删除选中背景</button>
    </div></div>`;
}

function backgroundAct(p, act, el) {
    if (act === "pick-bg") {
        p._sel = el.dataset.id;
        renderBody();
        return;
    }
    if (act === "add-bg") {
        let i = 1;
        while (p.model[`custom-${i}`]) i++;
        p.model[`custom-${i}`] = { type: "linear-gradient", angle: 135, colors: ["#223", "#756"] };
        p._sel = `custom-${i}`;
        flashStamp();
        renderSidebar();
        renderBody();
    } else if (act === "del-bg" && p._sel) {
        if (Object.keys(p.model).length <= 1) return;
        delete p.model[p._sel];
        p._sel = Object.keys(p.model)[0];
        flashStamp();
        renderSidebar();
        renderBody();
    }
}

function connectionBody(p) {
    const entries = Object.entries(p.model);
    return `<div class="group"><h2>SSH 连接<span class="g-extra"><span class="chip">${entries.length} 个</span></span></h2>
    <div class="conn-list">${entries
        .map(
            ([name, c]) => `<div class="conn">
        <div class="cn-ico">⇄</div>
        <div class="cn-main">
            <div class="cn-name">${esc(name)}${c.default ? `<span class="chip soft">默认</span>` : ""}</div>
            <div class="cn-host">${esc(c.user)}@${esc(c.host)} <span style="opacity:.6">:${esc(c.port)}</span> · ${esc(c.authmode || "key")}</div>
        </div>
        <div class="cn-actions"><button class="btn mini" data-act="test-conn" data-name="${esc(name)}">测试</button><button class="btn mini danger" data-act="del-conn" data-name="${esc(name)}">删除</button></div>
    </div>`
        )
        .join("")}
    <button class="btn mini" data-act="add-conn">＋ 添加连接</button></div>
    <p style="font-size:12px;color:var(--grey-text-color);margin:12px 2px 0">连接也支持读写 <span class="chip mono">~/.ssh/config</span> —— 添加时可选导入现有配置。</p></div>`;
}

function connectionAct(p, act, el) {
    if (act === "del-conn") {
        delete p.model[el.dataset.name];
    } else if (act === "add-conn") {
        let i = 1;
        while (p.model[`server-${i}`]) i++;
        p.model[`server-${i}`] = { type: "ssh", host: "", user: "", port: 22, authmode: "key" };
    } else if (act === "test-conn") {
        el.textContent = "…";
        setTimeout(() => (el.textContent = "可达"), 700);
        return;
    } else return;
    flashStamp();
    renderSidebar();
    renderBody();
}

/* ---------- 面板注册：外观 / 工作区 ---------- */

const PANELS = [
    {
        id: "apptheme",
        group: "外观",
        name: "主题",
        desc: "六套内置主题，切换即时全应用生效，不需要重启。",
        path: "apptheme",
        kind: "projection",
        save: "instant",
        model: { "app:theme": "default-dark" },
        body: themeBody,
        adv: false,
        chip: (p) => (THEMES.find((t) => t.id === p.model["app:theme"]) || {}).name,
        note: "主题选择器没有独立配置文件 —— 这一屏写入的是 <code>settings.json</code> 里的 <code>app:theme</code> 键。JSON 标签里可以看到这个投影。",
    },
    {
        id: "uilocale",
        group: "外观",
        name: "语言",
        desc: "界面语言与日期/时间格式，跟随所选 locale 渲染。",
        path: "uilocale",
        kind: "projection",
        save: "instant",
        model: { "app:locale": "zh-CN" },
        adv: false,
        chip: (p) => p.model["app:locale"],
        body: (p) =>
            `<div class="langlist">${LANGS.map(
                ([id, name, sub]) =>
                    `<button class="langopt" data-lang="${id}" aria-checked="${p.model["app:locale"] === id}"><span><span class="lo-name">${esc(name)}</span><div class="lo-sub">${esc(id)} · ${esc(sub)}</div></span>${p.model["app:locale"] === id ? `<span class="chip soft">当前</span>` : ""}</button>`
            ).join("")}</div>`,
        note: "语言键写入 <code>settings.json</code>（<code>app:locale</code>），空值 = 跟随系统。",
    },
    {
        id: "general",
        group: "工作区",
        name: "General",
        desc: "字体、默认打开行为、退出确认与自动更新 —— 全应用最高频的设置面，现在有可视化表单了。",
        path: "settings.json",
        kind: "file",
        save: "instant",
        chip: null,
        model: {
            "agent:defaultprofile": "claude",
            "term:fontsize": 13,
            "markdown:fontsize": 14,
            "app:showoverlayblocknums": true,
            "preview:defaultdirectorydisplay": "tree",
            "preview:defaultopentarget": "right",
            "window:confirmclose": true,
            "app:confirmquit": true,
            "autoupdate:enabled": true,
            "autoupdate:channel": "stable",
        },
        groups: [
            {
                title: "默认 Agent",
                rows: [
                    {
                        type: "cards",
                        key: "agent:defaultprofile",
                        title: "新建块时使用的 Agent",
                        desc: "只影响没有显式指定 profile 的新 agent 块。",
                        cols: 4,
                        options: [
                            { value: "claude", title: "Claude Code", desc: "Anthropic CLI", key: "claude" },
                            { value: "codex", title: "Codex", desc: "OpenAI CLI", key: "codex" },
                            { value: "opencode", title: "OpenCode", desc: "多厂商路由", key: "opencode" },
                            { value: "pi", title: "Pi", desc: "本地 agent 宿主", key: "pi" },
                        ],
                    },
                ],
            },
            {
                title: "字体与界面",
                rows: [
                    { type: "number", key: "term:fontsize", title: "终端字号", desc: "终端单元格高度随字号重排整屏。", unit: "px", min: 8, max: 28 },
                    { type: "number", key: "markdown:fontsize", title: "Markdown 字号", desc: "预览与笔记正文的基础字号。", unit: "px", min: 10, max: 24 },
                    { type: "switch", key: "app:showoverlayblocknums", title: "显示块序号角标", desc: "块右上角的 Ctrl+Shift+数字 序号，用于快速跳转。" },
                ],
            },
            {
                title: "预览默认值",
                rows: [
                    { type: "select", key: "preview:defaultdirectorydisplay", title: "目录默认视图", desc: "新建文件预览块时的初始形态。", options: [["tree", "树形"], ["flat", "平铺"]] },
                    { type: "select", key: "preview:defaultopentarget", title: "文件打开位置", desc: "双击文件时的落点。", options: [["right", "右侧新块"], ["below", "下方新块"], ["same", "当前块内替换"]] },
                ],
            },
            {
                title: "退出与更新",
                rows: [
                    { type: "switch", key: "window:confirmclose", title: "关闭 Tab 前确认", desc: "Tab 内有运行中的进程时先弹确认。" },
                    { type: "switch", key: "app:confirmquit", title: "退出应用前确认", desc: "避免误触 ⌘Q 丢掉整窗状态。" },
                    { type: "switch", key: "autoupdate:enabled", title: "自动检查更新", desc: "启动后静默检查，下载完成再提示重启。" },
                    { type: "select", key: "autoupdate:channel", title: "更新通道", desc: "Beta 更早拿到新功能，也更早踩坑。", options: [["stable", "Stable"], ["beta", "Beta"]], disabledIf: ["autoupdate:enabled", false] },
                ],
            },
        ],
        advNote: "General 的完整键集共 90+ 个。表单只放高频项，其余键全部在 JSON 标签里改 —— 点任意键名直接跳过去。",
    },
    {
        id: "connections",
        group: "工作区",
        name: "连接",
        desc: "SSH / 远程主机注册表（connections.json），可视化维护，不再手改 JSON。",
        path: "connections.json",
        kind: "file",
        save: "instant",
        wide: true,
        chip: (p) => `${Object.keys(p.model).length} 个`,
        model: {
            "prod-web": { type: "ssh", host: "10.0.3.11", user: "deploy", port: 22, authmode: "key", default: true },
            staging: { type: "ssh", host: "stg.example.dev", user: "nita", port: 2222, authmode: "key" },
            "win-build": { type: "ssh", host: "192.168.1.42", user: "nita", port: 22, authmode: "password" },
        },
        body: connectionBody,
        act: connectionAct,
        advNote: "每个连接是一个以名称为键的对象；type/user/host/port 之外的字段（代理、跳板、环境变量）在 JSON 标签里加。",
    },
    {
        id: "widgets",
        group: "工作区",
        name: "侧栏小组件",
        desc: "右侧 WidgetsBar 的内容、顺序与开关（widgets.json）。",
        path: "widgets.json",
        kind: "file",
        save: "instant",
        wide: true,
        chip: (p) => `${Object.values(p.model).filter((w) => w.enabled).length}/${Object.keys(p.model).length}`,
        model: {
            sysinfo: { enabled: true, order: 1, size: "small" },
            vcs: { enabled: true, order: 2, size: "small" },
            aistats: { enabled: false, order: 3, size: "small" },
            scheduledtasks: { enabled: true, order: 4, size: "small" },
            hero: { enabled: false, order: 5, size: "small" },
        },
        body: widgetBody,
        act: widgetAct,
        advNote: "widget 对象的完整字段（size / colSpan / 自定义渲染脚本）在 JSON 标签里编辑。",
    },
    {
        id: "backgrounds",
        group: "工作区",
        name: "Tab 背景",
        desc: "Tab 可引用的命名背景定义（backgrounds.json）。",
        path: "backgrounds.json",
        kind: "file",
        save: "instant",
        wide: true,
        chip: (p) => `${Object.keys(p.model).length} 个`,
        model: {
            aurora: { type: "linear-gradient", angle: 135, colors: ["#0b3d2e", "#116466", "#2d8f8f"] },
            dusk: { type: "linear-gradient", angle: 160, colors: ["#2b1055", "#7597de"] },
            ember: { type: "linear-gradient", angle: 120, colors: ["#200122", "#6f0000"] },
            deep: { type: "linear-gradient", angle: 200, colors: ["#0f2027", "#203a43", "#2c5364"] },
            moss: { type: "linear-gradient", angle: 140, colors: ["#134e5e", "#71b280"] },
            mono: { type: "linear-gradient", angle: 120, colors: ["#1f1f1f", "#3a3a3a"] },
        },
        body: backgroundBody,
        act: backgroundAct,
        advNote: "背景由 Tab 的 meta 引用（background: aurora）。渐变角度与色标在 JSON 标签里改。",
    },
];
