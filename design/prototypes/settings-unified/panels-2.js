/* Settings 统一双模式原型 — 面板数据 · Agents / 同步与云端 / 安全
 * （在 panels-1.js 之后、script.js 之前加载；把剩余面板追加进 PANELS）
 */

"use strict";

/* ---------- Wave AI Modes ---------- */

function waveaiBody(p) {
    const keys = Object.keys(p.model);
    if (!p._sel || !p.model[p._sel]) p._sel = keys[0];
    const sel = p._sel;
    const m = p.model[sel] || {};
    const f = (path, label, keyName, opts) =>
        `<div class="field ${opts && opts.full ? "full" : ""}"><label>${label}${keyName ? `<span class="mono">${keyName}</span>` : ""}</label>${opts && opts.area ? `<textarea data-path="${esc(path)}">${esc(m[opts.field] ?? "")}</textarea>` : `<input class="txt" data-path="${esc(path)}" value="${esc(m[opts.field] ?? "")}"${opts && opts.password ? ' type="password"' : ""} />`}</div>`;
    return `<div class="md">
    <div>
        <div class="md-list">${keys
            .map(
                (k) => `<button class="md-item" data-md-sel="${esc(k)}" aria-current="${k === sel}">
            <span class="mi-name">${esc(p.model[k]["display:name"] || k)}<span class="mi-dot ${p.model[k]["ai:apikey"] ? "" : "off"}"></span></span>
            <span class="mi-sub">${esc(k)} · ${esc(p.model[k]["ai:model"] || "—")}</span>
        </button>`
            )
            .join("")}</div>
        <button class="btn mini" data-act="add-mode" style="margin-top:10px;width:100%">＋ 新建模式</button>
    </div>
    <div class="md-pane">
        <div class="mp-head"><h3>${esc(m["display:name"] || sel)}</h3><span class="chip mono">${esc(sel)}</span><span class="chip ${m["ai:apikey"] ? "ok" : "bad"}">${m["ai:apikey"] ? "已配置密钥" : "缺少密钥"}</span></div>
        <div class="fieldgrid">
            ${f(sel + ".display:name", "显示名", "display:name", { field: "display:name" })}
            ${f(sel + ".ai:model", "模型", "ai:model", { field: "ai:model" })}
            ${f(sel + ".display:order", "排序", "display:order", { field: "display:order" })}
            ${f(sel + ".ai:baseurl", "Base URL（可选）", "ai:baseurl", { field: "ai:baseurl" })}
            ${f(sel + ".ai:apikey", "API Key", "ai:apikey", { field: "ai:apikey", password: true, full: true })}
        </div>
        <div style="display:flex;gap:8px;margin-top:16px;align-items:center">
            <button class="btn mini" data-act="test-mode">测试连接</button>
            <button class="btn mini danger" data-act="del-mode">删除模式</button>
            <span id="testResult" style="margin-left:auto;font-size:11.5px;color:var(--grey-text-color)"></span>
        </div>
    </div>
</div>`;
}

function waveaiAct(p, act, el) {
    if (act === "add-mode") {
        let i = 1;
        while (p.model[`my-ai-${i}`]) i++;
        p.model[`my-ai-${i}`] = { "display:name": "My AI", "display:order": Object.keys(p.model).length + 1, "ai:model": "", "ai:apikey": "" };
        p._sel = `my-ai-${i}`;
    } else if (act === "del-mode" && p._sel) {
        if (Object.keys(p.model).length <= 1) return;
        delete p.model[p._sel];
        p._sel = Object.keys(p.model)[0];
    } else if (act === "test-mode") {
        const out = document.getElementById("testResult");
        if (out) out.textContent = "连接中…";
        el.disabled = true;
        setTimeout(() => {
            el.disabled = false;
            const ok = p.model[p._sel] && p.model[p._sel]["ai:apikey"];
            if (out) {
                out.textContent = ok ? "连接成功 · 拉到 12 个模型" : "需要 API Key";
                out.style.color = ok ? "var(--success-color)" : "var(--error-color)";
            }
        }, 800);
        return;
    } else return;
    flashStamp();
    renderSidebar();
    renderBody();
}

/* ---------- AI Prompts ---------- */

const PROMPT_FEATURES = {
    title: { name: "会话标题", hint: "生成 6-14 字标题，输出一行纯文本。" },
    note: { name: "会话 Note", hint: "三行以内要点，用动词开头。" },
    tags: { name: "会话标签", hint: "3-5 个短标签，空格分隔，不加 #。" },
    emoji: { name: "会话 emoji", hint: "只输出一个 emoji。" },
    summarize: { name: "长文摘要", hint: "用于 Hero 日志压缩。" },
    translate: { name: "翻译", hint: "保持 markdown 结构。" },
};

function promptsBody(p) {
    const keys = Object.keys(PROMPT_FEATURES);
    if (!p._sel || !(p._sel in p.model)) p._sel = keys[0];
    const sel = p._sel;
    return `<div class="md">
    <div>
        <div class="md-list">${keys
            .map(
                (k) => `<button class="md-item" data-md-sel="${k}" aria-current="${k === sel}">
            <span class="mi-name">${esc(PROMPT_FEATURES[k].name)}</span>
            <span class="mi-sub">${p.model[k] ? `${p.model[k].length} 字` : "未自定义"}</span>
        </button>`
            )
            .join("")}</div>
        <p style="font-size:11.5px;color:var(--grey-text-color);padding:6px 10px;line-height:1.5">空值 = 使用内置默认提示词。全部特性共用当前默认 AI 模式。</p>
    </div>
    <div class="md-pane">
        <div class="mp-head"><h3>${esc(PROMPT_FEATURES[sel].name)}</h3><span class="chip mono">${esc(sel)}</span></div>
        <div class="field" style="padding-top:8px">
            <label>提示词<span class="mono">${sel} prompt</span></label>
            <textarea data-path="${esc(sel)}" style="min-height:170px">${esc(p.model[sel] || "")}</textarea>
            <span class="fhint">${esc(PROMPT_FEATURES[sel].hint)}</span>
        </div>
    </div>
</div>`;
}

/* ---------- Agent 通知 ---------- */

function notifySide(p) {
    const on = p.model["agentstatus:osnotify"];
    return `<div class="preview-card">
    <div class="pc-label">✦ 通知预览</div>
    <div class="toast ${on ? "" : "off"}">
        <div class="t-ico">◆</div>
        <div style="flex:1;min-width:0"><div class="t-title">Claude Code · 已完成</div><div class="t-body">snorkeling — settings 双模式外壳 · 用时 4m12s</div></div>
        <div class="t-time">现在</div>
    </div>
    <div class="preview-note">${on ? "这是实际会弹出的 macOS 通知（长任务完成时）。关掉任意时机，这里实时反映。" : "总开关已关：应用不再弹任何 agent 通知，下面的节奏设置也一并失效。"}</div>
</div>`;
}

/* ---------- Agent Access ---------- */

const SCOPES = [
    ["observe", "只读"],
    ["blocklist", "块列表"],
    ["blockread", "读块内容"],
    ["blockwrite", "写块"],
    ["termwrite", "写终端"],
];

function accessBody(p) {
    const tokens = [
        { name: "obsidian-mcp", scopes: "observe · blockread", exp: "2026-12-08", state: "ok" },
        { name: "ios-shortcut", scopes: "observe · blocklist", exp: "2026-11-30", state: "warn" },
    ];
    return `<div class="group"><h2>已签发的 Token<span class="g-extra"><span class="chip">2 个活跃</span></span></h2>
    <div class="card" style="padding:4px 12px 10px"><table class="tbl">
        <tr><th>名称</th><th>权限</th><th>到期</th><th></th></tr>
        ${tokens
            .map(
                (t) => `<tr><td class="tbl-name">${esc(t.name)}</td><td class="mono">${esc(t.scopes)}</td><td class="mono">${esc(t.exp)}</td><td style="text-align:right"><button class="btn mini danger" data-act="revoke-token" data-name="${esc(t.name)}">吊销</button></td></tr>`
            )
            .join("")}
    </table></div></div>
<div class="group"><h2>签发新 Token</h2>
    <div class="card" style="padding:16px 20px">
        <div class="fieldgrid">
            <div class="field"><label>名称<span class="mono">外部 agent 标识</span></label><input class="txt" data-text="_grantName" value="external-agent" /></div>
            <div class="field"><label>有效期（秒）</label><input class="txt" data-text="_grantTtl" value="1800" /></div>
            <div class="field full"><label>权限范围<span class="mono">scope</span></label>
                <div class="scopegrid">${SCOPES.map(
                    ([id, label]) => `<button class="scope" data-scope="${id}" aria-checked="${p.model["agent:access:defaultscopes"].includes(id)}"><span class="mono">${esc(id)}</span>${esc(label)}</button>`
                ).join("")}</div>
            </div>
            <div class="field full"><label>写入路径</label><input class="txt" data-text="_grantPath" value="~/.config/snorkel/agent-tokens/external-agent.jwt" /></div>
        </div>
        <div style="display:flex;gap:10px;align-items:center;margin-top:14px">
            <button class="btn primary" data-act="grant-token">生成并写入文件（0600）</button>
            <span style="font-size:11.5px;color:var(--grey-text-color)">token 只写进文件，不经过剪贴板历史</span>
        </div>
    </div>
</div>
<div class="group"><h2>接入片段（MCP）</h2>
    <div class="card" style="padding:14px 20px">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:2px">
            <select class="sel" data-text="_mcpHost" style="min-width:120px"><option>claude</option><option>codex</option><option>cursor</option></select>
            <span style="font-size:12px;color:var(--grey-text-color)">把这个配置贴进宿主的 mcpServers</span>
            <button class="btn mini" data-act="copy-mcp" style="margin-left:auto">复制</button>
        </div>
        <div class="codeblk">{
  "mcpServers": {
    "snorkel": {
      "url": "http://127.0.0.1:7419/mcp",
      "headers": { "Authorization": "Bearer $SNORKEL_AGENT_TOKEN" }
    }
  }
}</div>
    </div>
</div>`;
}

function accessAct(p, act, el) {
    if (act === "revoke-token") {
        el.closest("tr").style.opacity = "0.35";
        el.disabled = true;
        el.textContent = "已吊销";
        return;
    }
    if (act === "grant-token") {
        const btn = el;
        btn.textContent = "生成中…";
        btn.disabled = true;
        setTimeout(() => {
            btn.textContent = "已写入文件";
            renderBody();
            flashStamp();
        }, 600);
        return;
    }
    if (act === "copy-mcp") {
        el.textContent = "已复制";
        setTimeout(() => (el.textContent = "复制"), 1300);
    }
}

/* ---------- Sync ---------- */

function syncGroups(p) {
    const t = p.model["commontext:sync:transport"];
    const groups = [
        {
            title: "传输方式",
            extra: `<span class="chip">两套数据相遇时必须明说哪边赢</span>`,
            rows: [
                {
                    type: "cards",
                    key: "commontext:sync:transport",
                    cols: 4,
                    title: "Common Text 云同步走哪条路",
                    desc: "选完立即展开对应的后端字段；关 = 只存在本机。",
                    options: [
                        { value: "none", title: "关闭", desc: "仅本机", key: "none" },
                        { value: "folder", title: "共享文件夹", desc: "网盘 / SMB", key: "folder" },
                        { value: "git", title: "Git 仓库", desc: "私有远端", key: "git" },
                        { value: "server", title: "自托管服务", desc: "实时推送", key: "server" },
                    ],
                },
            ],
        },
    ];
    if (t === "none") {
        groups.push({
            title: "关闭状态",
            rows: [
                { type: "html", html: `<div style="padding:14px 0;font-size:13px;color:var(--secondary-text-color)">Common Text 只存在本机。<b>历史与回收站仍在</b>，随时可以再开 —— 换传输方式时会出现基线选择卡。</div>` },
            ],
        });
    }
    if (t === "folder") {
        groups.push({
            title: "共享文件夹",
            rows: [
                { type: "text", key: "commontext:sync:folder:path", title: "文件夹路径", desc: "网盘同步目录里的 CommonText 子目录。", placeholder: "~/Sync/CommonText" },
                { type: "switch", key: "commontext:sync:folder:watch", title: "监视变化", desc: "外部改动 3 秒内拉回；关掉只按固定间隔轮询。" },
            ],
        });
    }
    if (t === "git") {
        groups.push({
            title: "Git 仓库",
            rows: [
                { type: "text", key: "commontext:sync:git:remote", title: "远端地址", desc: "SSH 或 https 私有远端。", placeholder: "git@github.com:me/ct-sync.git" },
                { type: "select", key: "commontext:sync:git:interval", title: "同步间隔", desc: "拉取 + 推送合并执行。", options: [["30s", "30 秒"], ["1m", "1 分钟"], ["5m", "5 分钟"], ["15m", "15 分钟"]] },
            ],
        });
    }
    if (t === "server") {
        groups.push({
            title: "自托管服务",
            rows: [
                { type: "text", key: "commontext:sync:server:url", title: "服务地址", desc: "wsh commontext-sync serve 部署的实例。", placeholder: "https://ct.example.dev" },
                { type: "select", key: "commontext:sync:server:pushmode", title: "推送模式", desc: "realtime 需要 WebSocket；不可用时自动降级 interval。", options: [["realtime", "实时"], ["interval", "定时"]] },
                { type: "switch", key: "commontext:sync:server:allowinsecure", title: "允许自签名证书", desc: "仅限内网自签部署，公网不要开。" },
            ],
        });
    }
    if (t !== "none") {
        groups.push({
            title: "本机身份",
            rows: [
                { type: "text", key: "commontext:sync:devicename", title: "设备名", desc: "出现在冲突面板和同步日志里。", placeholder: "nita-mbp" },
                { type: "static", key: "commontext:sync:deviceid", title: "设备 ID", desc: "只读，用于冲突仲裁时的稳定标识。" },
            ],
        });
    }
    return groups;
}

function syncBody(p) {
    const t = p.model["commontext:sync:transport"];
    if (t === "none") return "";
    return `<div class="group"><h2>同步状态<span class="g-extra"><span class="chip ok">已连接</span></span></h2>
    <div class="statuscard">
        <div class="sc-row"><span class="sc-k">服务端</span><span class="signal" data-level="${t === "server" ? "4" : "3"}"><i></i><i></i><i></i><i></i></span><span class="sc-v">${t === "server" ? "ct.example.dev · app 0.14.6 · protocol v1" : t === "git" ? "git@github.com:me/ct-sync.git" : "~/Sync/CommonText"}</span></div>
        <div class="sc-row"><span class="sc-k">内容量</span><span class="sc-v">214 items · rev 3187</span></div>
        <div class="sc-row"><span class="sc-k">待上传</span><span class="chip">3</span></div>
        <div class="sc-row"><span class="sc-k">上次同步</span><span class="sc-v">2 分钟前</span><span style="margin-left:auto"><button class="btn mini" data-act="sync-now">立即同步</button></span></div>
    </div></div>`;
}

function syncAct(p, act, el) {
    if (act !== "sync-now") return;
    el.textContent = "同步中…";
    el.disabled = true;
    setTimeout(() => {
        el.textContent = "已同步";
        setTimeout(() => renderBody(), 900);
    }, 1100);
}

/* ---------- Hero ---------- */

function heroBody(p) {
    const total = 2230;
    const segs = [
        ["Archive", 980, "var(--accent-color)"],
        ["History", 640, "var(--warning-color)"],
        ["Dormant", 610, "var(--grey-text-color)"],
    ];
    const limit = p.model["hero:softlimitmb"];
    const over = total > limit;
    return `<div class="group"><h2>存储占用<span class="g-extra"><span class="chip">3 个 hero</span><button class="btn mini" data-act="refresh-stats">重新测量</button></span></h2>
    <div class="card" style="padding:18px 20px">
        <div class="storage">
            <div class="st-bar">${segs.map(([, v, c]) => `<div class="st-seg" style="width:${(v / total) * 100}%;background:${c}"></div>`).join("")}</div>
            <div class="st-legend">
                ${segs.map(([n, v, c]) => `<span><i style="background:${c}"></i>${n} ${(v / 1024).toFixed(2)} GB</span>`).join("")}
                <span class="mono" style="margin-left:auto">总计 ${(total / 1024).toFixed(2)} GB</span>
            </div>
        </div>
        ${over ? `<div class="callout warn" style="margin:14px 0 0"><span class="ci warn">!</span><div><b>已超软上限 ${Math.round(((total - limit) / limit) * 100)}%</b>（${limit} MB）。当前策略「${p.model["hero:softlimitaction"]}」会在下次轮转时${p.model["hero:softlimitaction"] === "readonly" ? "转为只读" : "先归档再蒸馏最旧会话"}。</div></div>` : ""}
    </div></div>`;
}

function heroAct(p, act, el) {
    if (act !== "refresh-stats") return;
    el.textContent = "测量中…";
    el.disabled = true;
    setTimeout(() => {
        el.textContent = "2.18 GB";
        setTimeout(() => renderBody(), 1000);
    }, 900);
}

/* ---------- Secrets ---------- */

function secretsBody(p) {
    const names = Object.keys(p.model);
    return `<div class="group"><h2>已存密钥<span class="g-extra"><span class="chip">${names.length} 个</span></span></h2>
    <div class="card"><div>${names
        .map((n) => {
            const shown = p._rev.has(n);
            const v = p.model[n];
            return `<div class="secretrow">
            <span class="sk-name">${esc(n)}</span>
            <span class="sk-val">${shown ? esc(v) : "••••••••••••••••"}</span>
            <div class="sk-actions">
                <button class="btn ghost mini" data-act="reveal-secret" data-name="${esc(n)}">${shown ? "隐藏" : "显示"}</button>
                <button class="btn ghost mini" data-act="copy-secret" data-name="${esc(n)}">复制</button>
                <button class="btn ghost mini danger" data-act="del-secret" data-name="${esc(n)}">删除</button>
            </div>
        </div>`;
        })
        .join("")}</div></div></div>
<div class="group"><h2>新增</h2>
    <div class="card" style="padding:14px 20px;display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap">
        <div class="field" style="flex:1;min-width:180px"><label>名称<span class="mono">[A-Za-z][A-Za-z0-9_]*</span></label><input class="txt" data-text="_newName" placeholder="MY_API_KEY" /></div>
        <div class="field" style="flex:2;min-width:220px"><label>值</label><input class="txt" data-text="_newVal" type="password" placeholder="不落日志，不进 JSON" /></div>
        <button class="btn primary" data-act="add-secret">添加</button>
    </div></div>`;
}

function secretsAct(p, act, el) {
    const name = el.dataset.name;
    if (act === "reveal-secret") {
        if (p._rev.has(name)) p._rev.delete(name);
        else p._rev.add(name);
        renderBody();
        return;
    }
    if (act === "copy-secret") {
        el.textContent = "已复制";
        setTimeout(() => (el.textContent = "复制"), 1300);
        return;
    }
    if (act === "del-secret") {
        delete p.model[name];
        flashStamp();
        renderSidebar();
        renderBody();
        return;
    }
    if (act === "add-secret") {
        const nameIn = document.querySelector('[data-text="_newName"]');
        const valIn = document.querySelector('[data-text="_newVal"]');
        const n = (nameIn && nameIn.value.trim()) || "";
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(n)) {
            el.textContent = "名称不合法";
            setTimeout(() => (el.textContent = "添加"), 1500);
            return;
        }
        p.model[n] = (valIn && valIn.value) || "";
        flashStamp();
        renderSidebar();
        renderBody();
    }
}

/* ---------- 面板注册 ---------- */

PANELS.push(
    {
        id: "waveai",
        group: "Agents",
        name: "Wave AI 模式",
        desc: "各 AI 模式的模型、密钥与排序（waveai.json）—— 本原型双模式交互的参照面板。",
        path: "waveai.json",
        kind: "file",
        save: "instant",
        wide: true,
        chip: (p) => `${Object.keys(p.model).length} 模式`,
        model: {
            "claude-sonnet": { "display:name": "Claude Sonnet", "display:order": 1, "ai:provider": "anthropic", "ai:model": "claude-sonnet-4-5", "ai:apikey": "sk-ant-…" },
            "gpt-5": { "display:name": "GPT-5", "display:order": 2, "ai:provider": "openai", "ai:model": "gpt-5", "ai:apikey": "" },
            "local-qwen": { "display:name": "本地 Qwen", "display:order": 3, "ai:provider": "ollama", "ai:model": "qwen3:14b", "ai:baseurl": "http://127.0.0.1:11434/v1", "ai:apikey": "ollama" },
        },
        body: waveaiBody,
        act: waveaiAct,
        adv: false,
    },
    {
        id: "aiprompts",
        group: "Agents",
        name: "AI 提示词",
        desc: "标题 / Note / 标签 / emoji 等生成任务的提示词（aiprompts.json）。",
        path: "aiprompts.json",
        kind: "file",
        save: "instant",
        wide: true,
        chip: (p) => `${Object.keys(p.model).length} 项`,
        model: {
            title: "为下面的 AI 会话生成一个 6-14 字的中文标题。只输出标题一行，不要引号、不要句号。",
            note: "用三个动词开头的短句总结这个会话做了什么、改了什么、还差什么。",
            tags: "",
            emoji: "选一个最能代表这个会话主题的 emoji，只输出这一个字符。",
            summarize: "把这段 agent 日志压缩成五行要点，保留命令名和关键路径。",
            translate: "在中文与英文之间翻译，保持 markdown 结构与代码块不变。",
        },
        body: promptsBody,
        adv: false,
    },
    {
        id: "agentnotify",
        group: "Agents",
        name: "Agent 通知",
        desc: "agent 完成或需要你时弹系统通知（写入 settings.json 的 agentstatus:osnotify* 键）。",
        path: "agentnotifications",
        kind: "projection",
        save: "instant",
        wide: true,
        rerenderOn: ["agentstatus:osnotify"],
        chip: (p) => (p.model["agentstatus:osnotify"] ? "开" : "关"),
        model: {
            "agentstatus:osnotify": true,
            "agentstatus:osnotifydone": true,
            "agentstatus:osnotifyblocked": true,
            "agentstatus:osnotifywhenfocused": false,
            "agentstatus:osnotifyidleminms": 30000,
            "agentstatus:osnotifycooldownms": 120000,
        },
        side: notifySide,
        groups: [
            {
                title: "总开关",
                rows: [{ type: "switch", key: "agentstatus:osnotify", title: "Agent 系统通知", desc: "关掉后下面所有时机与节奏设置一并失效。" }],
            },
            {
                title: "何时通知",
                rows: [
                    { type: "switch", key: "agentstatus:osnotifydone", title: "任务完成", desc: "agent 从运行转入空闲时。" },
                    { type: "switch", key: "agentstatus:osnotifyblocked", title: "需要我处理", desc: "agent 请求审批 / 凭据 / 等你选择时。" },
                    { type: "switch", key: "agentstatus:osnotifywhenfocused", title: "窗口聚焦时也通知", desc: "默认聚焦时静默 —— 你正盯着它，不需要再喊你。" },
                ],
            },
            {
                title: "节奏",
                rows: [
                    { type: "number", key: "agentstatus:osnotifyidleminms", title: "空闲判定门槛", desc: "运行超过这段时间才算“做完”，避免中途误报。", unit: "秒", scale: 1000, min: 5, max: 600 },
                    { type: "number", key: "agentstatus:osnotifycooldownms", title: "同类通知冷却", desc: "同一会话两次通知的最小间隔。", unit: "秒", scale: 1000, min: 10, max: 1800 },
                ],
            },
        ],
        note: "这些开关没有独立文件 —— 它们直接合并进 <code>settings.json</code>；JSON 标签显示的是这些键的投影。",
    },
    {
        id: "agentaccess",
        group: "Agents",
        name: "Agent 访问",
        desc: "给外部 agent（MCP 宿主、快捷指令）签发受控 token。",
        path: "agentaccess",
        kind: "projection",
        save: "draft",
        chip: "2 tokens",
        model: {
            "agent:access:mcpenabled": true,
            "agent:access:defaultscopes": ["observe", "blocklist"],
            "agent:access:tokenfile": "~/.config/snorkel/agent-tokens/",
        },
        groups: [
            {
                title: "访问策略",
                rows: [
                    { type: "switch", key: "agent:access:mcpenabled", title: "MCP 服务端", desc: "在 127.0.0.1 暴露 mcpServers 入口，token 鉴权。" },
                    { type: "static", key: "agent:access:tokenfile", title: "Token 目录", desc: "新签发的 token 都写到这里（0600）。" },
                ],
            },
        ],
        body: accessBody,
        act: accessAct,
        advNote: "策略键写入 settings.json；token 本体在注册表文件里，永远不出现在 JSON 标签中。",
    },
    {
        id: "sync",
        group: "同步与云端",
        name: "Common Text 同步",
        desc: "Common Text 的跨设备同步；按所选传输方式渐进展开字段。",
        path: "commontextsync",
        kind: "projection",
        save: "draft",
        rerenderOn: ["commontext:sync:transport"],
        chip: (p) => ({ none: "关", folder: "文件夹", git: "Git", server: "服务" }[p.model["commontext:sync:transport"]] || "关"),
        model: {
            "commontext:sync:transport": "folder",
            "commontext:sync:conflictpolicy": "row-merge",
            "commontext:sync:devicename": "nita-mbp",
            "commontext:sync:deviceid": "0f3c9a…9121",
            "commontext:sync:folder:path": "~/Sync/CommonText",
            "commontext:sync:folder:watch": true,
            "commontext:sync:git:remote": "git@github.com:me/ct-sync.git",
            "commontext:sync:git:interval": "5m",
            "commontext:sync:server:url": "https://ct.example.dev",
            "commontext:sync:server:pushmode": "realtime",
            "commontext:sync:server:allowinsecure": false,
            "commontext:sync:synctombstones": true,
        },
        groups: syncGroups,
        body: syncBody,
        act: syncAct,
        adv: false,
    },
    {
        id: "hero",
        group: "同步与云端",
        name: "Hero 据点",
        desc: "常驻 agent 的根目录、休眠与容量策略（写入 settings.json 的 hero:* 键）。",
        path: "herosettings",
        kind: "projection",
        save: "instant",
        chip: "3 heroes",
        model: {
            "hero:rootdir": "~/Primary/obsidians/Hero",
            "hero:journalrotate": true,
            "hero:dormantdays": 90,
            "hero:softlimitmb": 2048,
            "hero:softlimitaction": "warn-distill",
        },
        groups: [
            {
                title: "据点（home base）",
                rows: [
                    { type: "text", key: "hero:rootdir", title: "根目录", desc: "留空 = 默认根；支持 <code>~</code> 前缀。", placeholder: "" },
                    { type: "switch", key: "hero:journalrotate", title: "日志轮转", desc: "按天切分 hero journal，避免单文件无限增长。" },
                ],
            },
            {
                title: "容量策略",
                rows: [
                    { type: "number", key: "hero:dormantdays", title: "休眠门槛", desc: "连续这么多天没有动态的 hero 转入休眠（不再常驻）。", unit: "天", min: 7, max: 365 },
                    { type: "number", key: "hero:softlimitmb", title: "软上限", desc: "超过后按下面的动作处理，硬上限 = 磁盘剩余 2GB。", unit: "MB", min: 256, max: 65536 },
                    {
                        type: "cards",
                        key: "hero:softlimitaction",
                        cols: 3,
                        title: "超限动作",
                        desc: "软上限触发时做什么。",
                        options: [
                            { value: "warn", title: "仅提醒", desc: "不动数据" },
                            { value: "warn-distill", title: "提醒 + 蒸馏", desc: "压缩最旧会话" },
                            { value: "readonly", title: "转只读", desc: "停止写入" },
                        ],
                    },
                ],
            },
        ],
        body: heroBody,
        act: heroAct,
        adv: false,
    },
    {
        id: "secrets",
        group: "安全",
        name: "Secrets",
        desc: "密钥保险箱：值永远只在点击“显示”时解密，JSON 标签里也只显示掩码。",
        path: "secrets",
        kind: "projection",
        save: "instant",
        jsonMask: true,
        chip: (p) => `${Object.keys(p.model).length} 个`,
        model: {
            OPENAI_API_KEY: "sk-proj-xxxxxxxxxxxxxxxxxxxx",
            GITHUB_TOKEN: "ghp_xxxxxxxxxxxxxxxxxxxx",
            SYNC_SERVER_TOKEN: "cts-2y1vxxxxxxxxxxxxxx",
            CLOUDFLARE_API_TOKEN: "cf-xxxxxxxxxxxxxxxxxx",
        },
        body: secretsBody,
        act: secretsAct,
        adv: false,
        note: "JSON 标签对这一屏做了<b>掩码投影</b>：键可见、值永远不可见 —— 即使切到原始模式也不会把密钥摊在屏幕上。",
    }
);
