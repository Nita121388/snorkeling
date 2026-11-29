/* Settings 统一双模式原型 — 核心渲染
 *
 * 依赖 panels-1.js / panels-2.js 先加载（定义全局 PANELS 数组）。
 *
 * 数据模型：每个面板有一个 model（键 → 值）。可视化表单和 JSON 编辑器
 * 读写同一份 model，两个方向都实时同步 —— 这是"统一双模式"的核心演示。
 */

"use strict";

/* ---------- 工具 ---------- */

const $ = (sel, root) => (root || document).querySelector(sel);

const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function getPath(obj, path) {
    return String(path).split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function setPath(obj, path, val) {
    const segs = String(path).split(".");
    let o = obj;
    for (let i = 0; i < segs.length - 1; i++) {
        if (typeof o[segs[i]] !== "object" || o[segs[i]] === null) o[segs[i]] = {};
        o = o[segs[i]];
    }
    o[segs[segs.length - 1]] = val;
}

function debounce(fn, ms) {
    let t = null;
    return (...args) => {
        clearTimeout(t);
        t = setTimeout(() => fn(...args), ms);
    };
}

/* ---------- 状态 ---------- */

const state = { panel: (PANELS.find((p) => p.id === "general") || PANELS[0]).id, mode: "visual", theme: "dark", search: "" };
let stampTimer = null;

const panelById = (id) => PANELS.find((p) => p.id === id) || PANELS[0];
const currentPanel = () => panelById(state.panel);

PANELS.forEach((p) => {
    p._dirty = new Set();
    p._rev = new Set();
    p._sel = null;
});

/* ---------- 侧栏 ---------- */

function chipHtml(p) {
    let text = null;
    if (typeof p.chip === "function") text = p.chip(p);
    else if (p.chip != null) text = p.chip;
    if (!text) return "";
    return `<span class="sb-chip">${esc(text)}</span>`;
}

function renderSidebar() {
    const hadFocus = document.activeElement && document.activeElement.id === "sbSearch";
    const caret = hadFocus ? document.activeElement.selectionStart : null;
    const q = state.search.trim().toLowerCase();
    const groups = [];
    for (const p of PANELS) {
        const hay = (p.group + " " + p.name + " " + p.id + " " + p.desc + " " + Object.keys(p.model).join(" ")).toLowerCase();
        if (q && !hay.includes(q)) continue;
        let g = groups.find((x) => x.title === p.group);
        if (!g) {
            g = { title: p.group, items: [] };
            groups.push(g);
        }
        g.items.push(p);
    }
    const body = groups.length
        ? groups
              .map(
                  (g) =>
                      `<div class="sb-label">${esc(g.title)}</div>` +
                      g.items
                          .map(
                              (p) =>
                                  `<div class="sb-item ${p.id === state.panel ? "on" : ""}" data-panel="${p.id}" role="button" tabindex="0"><span class="sb-name">${esc(p.name)}</span>${chipHtml(p)}</div>`
                          )
                          .join("")
              )
              .join("")
        : `<div class="sb-empty">没有匹配「${esc(state.search)}」的设置项<br/><span style="font-size:11px">试试键名，如 osnotify</span></div>`;
    $("#sidebar").innerHTML =
        `<div class="sb-search"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10.4 10.4L14 14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg><input id="sbSearch" placeholder="搜索设置项或键名" value="${esc(state.search)}" /><kbd>⌘K</kbd></div>` + body;
    if (hadFocus) {
        const inp = $("#sbSearch");
        inp.focus();
        try {
            inp.setSelectionRange(caret, caret);
        } catch (e) {}
    }
}

/* ---------- 头部 ---------- */

function renderHeader(p) {
    $("#pheader").innerHTML = `
        <div class="ph-left">
            <div class="ph-title"><h1>${esc(p.name)}</h1><span class="ph-path">${esc(p.path)}</span></div>
            <p class="ph-desc">${esc(p.desc)}</p>
        </div>
        <div class="ph-right">
            <span class="stamp" id="stamp"></span>
            <div class="seg-mode" role="group" aria-label="编辑模式">
                <button data-mode="visual" aria-pressed="${state.mode === "visual"}"><i>▤</i>可视化</button>
                <button data-mode="json" aria-pressed="${state.mode === "json"}"><i>{ }</i>JSON</button>
            </div>
        </div>`;
    renderStamp(p);
}

function renderStamp(p) {
    const el = document.getElementById("stamp");
    if (!el) return;
    if (p && p.save === "draft" && p._dirty.size > 0) {
        el.className = "stamp draft";
        el.innerHTML = `<span class="dot"></span>${p._dirty.size} 处未保存`;
    } else {
        el.className = "stamp";
        el.innerHTML = `<span class="dot"></span>已保存`;
    }
}

function flashStamp() {
    const el = document.getElementById("stamp");
    if (!el) return;
    el.className = "stamp show";
    el.innerHTML = `<span class="dot"></span>已保存 · 刚刚`;
    clearTimeout(stampTimer);
    stampTimer = setTimeout(() => {
        const e = document.getElementById("stamp");
        if (e) e.className = "stamp";
    }, 2400);
}

/* ---------- 行渲染器 ---------- */

function rowText(r) {
    return `<div class="r-txt"><div class="r-title">${esc(r.title)}</div>${r.desc ? `<div class="r-desc">${r.desc}</div>` : ""}</div>`;
}

function renderRow(r, p) {
    switch (r.type) {
        case "switch": {
            const on = !!getPath(p.model, r.key);
            return `<div class="row">${rowText(r)}<div class="r-ctrl"><button class="switch" role="switch" aria-checked="${on}" data-toggle="${esc(r.key)}" aria-label="${esc(r.title)}"><span class="thumb"></span></button></div></div>`;
        }
        case "number": {
            const raw = getPath(p.model, r.key);
            const scale = r.scale || 1;
            const val = Number.isFinite(raw) ? Math.round(raw / scale) : 0;
            return `<div class="row">${rowText(r)}<div class="r-ctrl"><div class="stepper"><button data-step="${esc(r.key)}" data-dir="-1" aria-label="减小">−</button><span class="val">${val}</span><button data-step="${esc(r.key)}" data-dir="1" aria-label="增大">+</button></div><span class="hint">${esc(r.unit || "")}</span></div></div>`;
        }
        case "select": {
            const cur = getPath(p.model, r.key);
            const disabled = r.disabledIf && getPath(p.model, r.disabledIf[0]) === r.disabledIf[1];
            return `<div class="row">${rowText(r)}<div class="r-ctrl"><select class="sel" data-select="${esc(r.key)}"${disabled ? " disabled" : ""}>${r.options.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div></div>`;
        }
        case "text": {
            const cur = getPath(p.model, r.key);
            return `<div class="row">${rowText(r)}<div class="r-ctrl"><input class="txt${r.wide ? " wide" : ""}" data-text="${esc(r.key)}" value="${esc(cur ?? "")}" placeholder="${esc(r.placeholder || "")}"${r.password ? ' type="password"' : ""} /></div></div>`;
        }
        case "cards": {
            const cur = getPath(p.model, r.key);
            return `<div class="row block">${rowText(r)}<div class="r-ctrl"><div class="cards${r.cols === 2 ? " cols2" : r.cols === 4 ? " cols4" : ""}" role="radiogroup">${r.options
                .map(
                    (o) => `<button class="cardopt" role="radio" aria-checked="${o.value === cur}" data-card="${esc(r.key)}" data-value="${esc(o.value)}"><span class="co-check"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2L5 8.6L9.6 3.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="co-title">${esc(o.title)}</span>${o.desc ? `<span class="co-desc">${esc(o.desc)}</span>` : ""}${o.key ? `<span class="co-key">${esc(o.key)}</span>` : ""}</button>`
                )
                .join("")}</div></div></div>`;
        }
        case "static": {
            return `<div class="row">${rowText(r)}<div class="r-ctrl"><span class="chip mono">${esc(r.value || getPath(p.model, r.key))}</span></div></div>`;
        }
        case "html":
            return r.html;
        default:
            return "";
    }
}

function renderGroup(g, p) {
    if (!g.rows.length) return "";
    return `<section class="group"><h2>${esc(g.title)}${g.extra ? `<span class="g-extra">${g.extra}</span>` : ""}</h2><div class="card">${g.rows.map((r) => renderRow(r, p)).join("")}</div></section>`;
}

function advancedBlock(p) {
    if (p.adv === false) return "";
    const keys = Object.keys(p.model);
    return `<details class="adv"><summary>高级 · 这一屏对应 ${keys.length} 个键</summary><div class="keys">${keys
        .map((k) => `<span class="chip mono" data-act="gotjson" data-key="${esc(k)}" role="button" tabindex="0">${esc(k)}</span>`)
        .join("")}</div><div class="keys-note">${p.advNote || "表单只覆盖高频项；点键名跳到 JSON 标签直接编辑，其余键都在那里。"}</div></details>`;
}

/* ---------- 可视化模式 ---------- */

function renderVisual(p) {
    const groups = typeof p.groups === "function" ? p.groups(p) : p.groups || [];
    const bodyHtml = typeof p.body === "function" ? p.body(p) : p.body || "";
    const sideHtml = typeof p.side === "function" ? p.side(p) : p.side || "";
    const top = [];
    if (p.intro) top.push(`<p class="lead">${p.intro}</p>`);
    if (p.note)
        top.push(`<div class="callout"><span class="ci">i</span><div>${p.note}</div></div>`);
    const inner = groups.map((g) => renderGroup(g, p)).join("") + bodyHtml + advancedBlock(p);
    const draftBar =
        p.save === "draft"
            ? `<div class="savebar"><span class="sb-msg">${p._dirty.size ? `${p._dirty.size} 处未保存的修改` : "没有未保存的修改"}</span><button class="btn" data-act="discard" ${p._dirty.size ? "" : "disabled"}>放弃</button><button class="btn primary" data-act="save" ${p._dirty.size ? "" : "disabled"}>保存</button></div>`
            : "";
    if (sideHtml) {
        return `<div class="content split ${p.wide ? "wide" : ""}"><div>${top.join("")}${inner}${draftBar}</div><aside class="side-col">${sideHtml}</aside></div>`;
    }
    return `<div class="content ${p.wide ? "wide" : ""}">${top.join("")}${inner}${draftBar}</div>`;
}

/* ---------- JSON 模式 ---------- */

function maskModel(model) {
    const out = {};
    for (const [k, v] of Object.entries(model)) {
        out[k] = typeof v === "string" ? "••••••••••••" : maskModel(v);
    }
    return out;
}

function jsonText(p) {
    const src = p.jsonMask ? maskModel(p.model) : p.model;
    return JSON.stringify(src, null, 2);
}

function highlightJson(t) {
    const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
    let out = "";
    let last = 0;
    let m;
    while ((m = re.exec(t))) {
        out += esc(t.slice(last, m.index));
        if (m[1] != null) {
            out += `<span class="${m[2] != null ? "t-key" : "t-str"}">${esc(m[1])}</span>`;
            if (m[2] != null) out += `<span class="t-pun">${esc(m[2])}</span>`;
        } else if (m[3]) {
            out += `<span class="t-kw">${m[3]}</span>`;
        } else if (m[4]) {
            out += `<span class="t-num">${esc(m[4])}</span>`;
        }
        last = m.index + m[0].length;
    }
    out += esc(t.slice(last));
    return out;
}

function lineNos(text) {
    const n = text.split("\n").length;
    const lines = [];
    for (let i = 1; i <= n; i++) lines.push(i);
    return lines.join("\n");
}

function renderJson(p) {
    const text = jsonText(p);
    const banner =
        p.kind === "file"
            ? `<b>${esc(p.path)}</b> · ${Object.keys(p.model).length} 个键 · JSON 编辑按草稿处理，保存后写回文件`
            : `<b>${esc(p.name)}</b> 没有独立配置文件 — 下面是这一屏写入的设置键（投影）`;
    return `<div class="jsonwrap">
        <div class="jsonbanner" id="jsonBanner"><div class="jb-txt">${banner}</div><div class="jb-actions"><button class="btn mini" data-act="fmt">格式化</button><button class="btn mini" data-act="copy">复制</button><button class="btn mini primary" data-act="save">保存 ⌘S</button></div></div>
        <div class="editor">
            <pre class="gutter"><div id="gutterInner" style="white-space:pre">${lineNos(text)}</div></pre>
            <div class="codewrap"><pre class="hl"><code id="hlCode">${highlightJson(text)}</code></pre><textarea class="ta" id="jsonTa" spellcheck="false" aria-label="原始 JSON"${p.jsonMask ? " readonly" : ""}>${esc(text)}</textarea></div>
        </div>
    </div>`;
}

function refreshJsonView(text) {
    const hl = document.getElementById("hlCode");
    const gt = document.getElementById("gutterInner");
    if (!hl) return;
    hl.innerHTML = highlightJson(text);
    if (gt) gt.textContent = lineNos(text);
}

function jsonError(err, text) {
    const m = /position (\d+)/.exec(String(err));
    if (m) {
        const pos = Number(m[1]);
        const line = text.slice(0, pos).split("\n").length;
        return `${String(err).replace(/\s+in JSON at position \d+.*/, "")}（第 ${line} 行）`;
    }
    return String(err);
}

const parseJsonInput = debounce((p) => {
    const ta = document.getElementById("jsonTa");
    if (!ta) return;
    const text = ta.value;
    const banner = document.getElementById("jsonBanner");
    try {
        const parsed = JSON.parse(text);
        if (typeof parsed !== "object" || parsed == null || Array.isArray(parsed)) throw new Error("顶层必须是对象 {}");
        p.model = parsed;
        p._jsonValid = true;
        if (banner) {
            banner.classList.remove("err");
            banner.querySelector(".jb-txt").innerHTML = `<b>${esc(p.path)}</b> · ${Object.keys(p.model).length} 个键 · JSON 合法，切回可视化即时生效`;
        }
        renderSidebar();
    } catch (err) {
        p._jsonValid = false;
        if (banner) {
            banner.classList.add("err");
            banner.querySelector(".jb-txt").textContent = `${jsonError(err, text)}`;
        }
    }
}, 220);

function bindJson(p) {
    const ta = document.getElementById("jsonTa");
    if (!ta) return;
    ta.addEventListener("input", () => {
        refreshJsonView(ta.value);
        parseJsonInput(p);
    });
    ta.addEventListener("scroll", () => {
        const hl = document.getElementById("hlCode");
        const gt = document.getElementById("gutterInner");
        if (hl) hl.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`;
        if (gt) gt.style.transform = `translateY(${-ta.scrollTop}px)`;
    });
}

/* ---------- 主渲染 ---------- */

function renderBody() {
    const p = currentPanel();
    const body = $("#pbody");
    const scroll = body.scrollTop;
    body.innerHTML = state.mode === "json" ? renderJson(p) : renderVisual(p);
    if (state.mode === "json") bindJson(p);
    else body.scrollTop = scroll;
    document.body.dataset.panel = p.id;
}

function renderAll() {
    document.documentElement.dataset.theme = state.theme;
    renderSidebar();
    renderHeader(currentPanel());
    renderBody();
}

/* ---------- 变更写回 ---------- */

function setValue(p, key, value, rerender) {
    setPath(p.model, key, value);
    if (p.save === "instant") {
        p._dirty.clear();
        flashStamp();
    } else {
        p._dirty.add(key);
        renderStamp(p);
    }
    renderSidebar();
    if (rerender || (p.rerenderOn && p.rerenderOn.includes(key))) renderBody();
    else updateDraftUI(p);
}

function updateDraftUI(p) {
    const msg = document.querySelector(".savebar .sb-msg");
    if (msg) msg.textContent = p._dirty.size ? `${p._dirty.size} 处未保存的修改` : "没有未保存的修改";
    for (const b of document.querySelectorAll('.savebar [data-act]')) {
        if (b.dataset.act === "save" || b.dataset.act === "discard") b.disabled = p._dirty.size === 0;
    }
}

function savePanel(p) {
    p._dirty.clear();
    flashStamp();
    renderStamp(p);
    updateDraftUI(p);
}

/* ---------- 事件 ---------- */

function findNumSpec(p, key) {
    const groups = typeof p.groups === "function" ? p.groups(p) : p.groups || [];
    for (const g of groups)
        for (const r of g.rows) if (r.type === "number" && r.key === key) return r;
    return null;
}

function handleAct(p, act, el) {
    switch (act) {
        case "gotjson":
            state.mode = "json";
            renderAll();
            break;
        case "save":
        case "save-access":
            savePanel(p);
            break;
        case "discard":
            if (p._revert) p._revert(p);
            p._dirty.clear();
            renderAll();
            break;
        case "fmt": {
            const ta = document.getElementById("jsonTa");
            if (!ta) break;
            try {
                const obj = JSON.parse(ta.value);
                const text = JSON.stringify(obj, null, 2);
                ta.value = text;
                refreshJsonView(text);
            } catch (e) {}
            break;
        }
        case "copy": {
            const ta = document.getElementById("jsonTa");
            const text = ta ? ta.value : jsonText(p);
            (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).catch(() => {});
            el.textContent = "已复制";
            setTimeout(() => (el.textContent = "复制"), 1400);
            break;
        }
        default:
            if (p.act) p.act(p, act, el, renderBody, savePanel);
    }
}

function onBodyClick(e) {
    const p = currentPanel();
    const t = e.target;

    const tog = t.closest(".switch[data-toggle]");
    if (tog) {
        const key = tog.dataset.toggle;
        const v = !getPath(p.model, key);
        setValue(p, key, v);
        tog.setAttribute("aria-checked", String(v));
        return;
    }
    const card = t.closest("[data-card]");
    if (card) {
        setValue(p, card.dataset.card, card.dataset.value, true);
        return;
    }
    const themePick = t.closest("[data-theme-pick]");
    if (themePick) {
        setValue(p, "app:theme", themePick.dataset.themePick, true);
        return;
    }
    const langPick = t.closest("[data-lang]");
    if (langPick) {
        setValue(p, "app:locale", langPick.dataset.lang, true);
        return;
    }
    const step = t.closest("[data-step]");
    if (step) {
        const key = step.dataset.step;
        const spec = findNumSpec(p, key) || {};
        const scale = spec.scale || 1;
        const min = spec.min != null ? spec.min : -Infinity;
        const max = spec.max != null ? spec.max : Infinity;
        const cur = Math.round((getPath(p.model, key) || 0) / scale);
        const next = Math.min(max, Math.max(min, cur + Number(step.dataset.dir)));
        if (next !== cur) {
            setValue(p, key, next * scale);
            const valEl = step.parentElement.querySelector(".val");
            if (valEl) valEl.textContent = next;
        }
        return;
    }
    const mdItem = t.closest("[data-md-sel]");
    if (mdItem) {
        p._sel = mdItem.dataset.mdSel;
        renderBody();
        return;
    }
    const scope = t.closest("[data-scope]");
    if (scope) {
        toggleScope(p, scope.dataset.scope);
        return;
    }
    const act = t.closest("[data-act]");
    if (act) {
        handleAct(p, act.dataset.act, act);
        return;
    }
}

function toggleScope(p, id) {
    const cur = getPath(p.model, "agent:access:defaultscopes") || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    setPath(p.model, "agent:access:defaultscopes", next);
    if (p.save === "instant") flashStamp();
    else {
        p._dirty.add("agent:access:defaultscopes");
        renderStamp(p);
    }
    renderBody();
}

function onBodyChange(e) {
    const p = currentPanel();
    const t = e.target;
    const sel = t.closest("select[data-select]");
    if (sel) {
        setValue(p, sel.dataset.select, sel.value);
        return;
    }
    const txt = t.closest("[data-text],[data-path]");
    if (txt) {
        const path = txt.dataset.text || txt.dataset.path;
        // 以 _ 开头的是一次性表单字段（不写进配置模型，也不进 JSON）
        if (path.startsWith("_")) {
            p._form = p._form || {};
            p._form[path] = txt.value;
            return;
        }
        setPath(p.model, path, txt.value);
        if (p.save === "instant") flashStamp();
        else {
            p._dirty.add(path);
            renderStamp(p);
        }
        renderBody();
        renderSidebar();
    }
}

function onBodyInput(e) {
    const t = e.target;
    if (t.matches("textarea[data-path]")) return; // 由 change 提交，避免打字中重渲染
}

/* ---------- 全局事件 ---------- */

function wireGlobal() {
    $("#sidebar").addEventListener("click", (e) => {
        const item = e.target.closest("[data-panel]");
        if (item) {
            state.panel = item.dataset.panel;
            renderAll();
        }
    });
    $("#sidebar").addEventListener("input", (e) => {
        if (e.target.id !== "sbSearch") return;
        state.search = e.target.value;
        renderSidebar();
    });
    $("#pheader").addEventListener("click", (e) => {
        const modeBtn = e.target.closest("[data-mode]");
        if (modeBtn) {
            state.mode = modeBtn.dataset.mode;
            renderAll();
        }
    });
    $("#themeSeg").addEventListener("click", (e) => {
        const b = e.target.closest("[data-theme-val]");
        if (!b) return;
        state.theme = b.dataset.themeVal;
        renderAll();
    });
    const body = $("#pbody");
    body.addEventListener("click", onBodyClick);
    body.addEventListener("change", onBodyChange);
    body.addEventListener("input", onBodyInput);

    window.addEventListener("keydown", (e) => {
        const mod = e.metaKey || e.ctrlKey;
        if (mod && e.shiftKey && e.key.toLowerCase() === "j") {
            e.preventDefault();
            state.mode = state.mode === "json" ? "visual" : "json";
            renderAll();
        } else if (mod && e.key.toLowerCase() === "k") {
            e.preventDefault();
            const inp = $("#sbSearch");
            if (inp) {
                inp.focus();
                inp.select();
            }
        } else if (mod && e.key.toLowerCase() === "s") {
            e.preventDefault();
            savePanel(currentPanel());
        }
    });
}

/* ---------- hash 路由 ---------- */

function parseHash() {
    const h = new URLSearchParams(location.hash.replace(/^#/, ""));
    const panel = h.get("panel");
    if (panel && panelById(panel).id === panel) state.panel = panel;
    if (h.get("mode") === "json") state.mode = "json";
    if (h.get("mode") === "visual") state.mode = "visual";
    if (h.get("theme") === "light" || h.get("theme") === "dark") state.theme = h.get("theme");
}

function updateHash() {
    try {
        const h = new URLSearchParams({ panel: state.panel, mode: state.mode, theme: state.theme });
        history.replaceState(null, "", `#${h}`);
    } catch (e) {}
}

const _renderAll = renderAll;
renderAll = function () {
    _renderAll();
    updateHash();
};

/* ---------- 启动 ---------- */

parseHash();
wireGlobal();
renderAll();
