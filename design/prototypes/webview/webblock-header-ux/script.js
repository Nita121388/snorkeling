// 原型 · Web Block URL 栏四方案 —— design/prototypes/webview/webblock-header-ux
// 结构镜像真实组件：frontend/app/view/webview/webview.tsx（viewText / endIconButtons）
// 与 frontend/app/block/blockframe-header.tsx（start/reveal/pinned 分区）。
// 这里只做静态复刻 + 方案渲染，不引入任何真实业务逻辑。

/* ── 图标（真实组件用 FontAwesome，原型用等价 inline SVG） ── */
const I = {
    globe: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 2.5 15.4 0 18M12 3c-2.5 2.6-2.5 15.4 0 18"/>`,
    chevronLeft: `<path d="M15 5l-7 7 7 7"/>`,
    chevronRight: `<path d="M9 5l7 7-7 7"/>`,
    house: `<path d="M4 11l8-7 8 7"/><path d="M6 10v9h12v-9"/>`,
    rotateRight: `<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4h-4"/>`,
    xmark: `<path d="M6 6l12 12M18 6L6 18"/>`,
    ellipsis: `<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>`,
    maximize: `<path d="M4 9V4h5M20 15v5h-5M15 4h5v5M9 20H4v-5"/>`,
    external: `<path d="M14 4h6v6"/><path d="M20 4l-8 8"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>`,
    folder: `<path d="M3 7a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>`,
    file: `<path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z"/><path d="M14 3v4h4"/>`,
    lock: `<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>`,
    copy: `<rect x="9" y="9" width="11" height="11" rx="1.5"/><path d="M6 15H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v1"/>`,
    note: `<path d="M4 5h16v11l-4 4H4z"/><path d="M16 20v-4h4"/>`,
};

const svg = (name, cls = "hdr-glyph", size = 13.5) =>
    `<span class="${cls}"><svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"
        aria-hidden="true">${I[name]}</svg></span>`;

const btn = (icon, { disabled = false, title = "", cls = "", data = "" } = {}) =>
    `<div class="wave-iconbutton ${cls}${disabled ? " disabled" : ""}" title="${title}" ${data}>${svg(icon, "glyph")}</div>`;

/* ── 场景数据（file 场景 URL 取自用户截图） ── */
const SCENES = {
    file: {
        url: "file:///E:/primary/heros/steward/work/board/steward-board.html?v=1796545914",
        kind: "file",
        root: "E:",
        segs: ["primary", "heros", "steward", "work", "board"],
        leaf: "steward-board.html",
        query: "v=1796545914",
        title: "Steward 看板",
        short: "E:/…/work/board",
        back: false,
        forward: true,
        loading: false,
        homepage: null,
    },
    web: {
        url: "https://github.com/wavetermdev/waveterm/pull/3084",
        kind: "http",
        root: "github.com",
        segs: ["wavetermdev", "waveterm", "pull"],
        leaf: "3084",
        query: null,
        title: "switch /wave/stream-file to use new modern streams · #3084",
        short: "/wavetermdev/waveterm/pull/3084",
        back: false,
        forward: true,
        loading: false,
        homepage: "https://github.com",
    },
    loading: {
        url: "https://docs.snorkeling.dev/guide/web-blocks?from=board",
        kind: "http",
        root: "docs.snorkeling.dev",
        segs: ["guide"],
        leaf: "web-blocks",
        query: "from=board",
        title: "正在加载 web blocks 文档…",
        short: "/guide/web-blocks",
        back: false,
        forward: true,
        loading: true,
        homepage: "https://docs.snorkeling.dev",
    },
};

const state = { mode: "A", scene: "file", width: 900 };

/* ── 片段裁剪：段数多时保留首段 + … + 末两段（面包屑不塌成一行乱码） ── */
function crumbSegs(s) {
    const segs = s.segs;
    if (segs.length <= 3) return { list: segs, more: false };
    return { list: [...segs.slice(0, 1), null, ...segs.slice(-2)], more: true };
}

/* ── 四种 URL 显示方案 ── */
function renderDisplay(s, variant, narrow) {
    const rootIcon = s.kind === "file" ? "folder" : s.kind === "http" ? "lock" : "globe";
    const leafIcon = s.kind === "file" ? "file" : "globe";

    if (variant === "A") {
        // 智能文本：名称 600 + 路径中段省略 + query 灰 chip
        const primary = s.kind === "file" ? s.leaf : s.root;
        const secondary = s.kind === "file" ? s.short : s.short;
        return `
            ${svg(leafIcon, "glyph-sm", 11.5)}
            <span class="url-name">${primary}</span>
            <span class="url-path">${secondary}</span>
            ${s.query ? `<span class="url-query">${s.query}</span>` : ""}`;
    }

    if (variant === "B" || variant === "C") {
        // 分段 Omnibox / 面包屑：根块 + 段 + 末段强调 + query chip
        const { list } = crumbSegs(s);
        const crumbs = list
            .map((seg, i) => {
                if (seg == null) return `<span class="url-more">…</span>`;
                const isLastSeg = i === list.length - 1;
                return `<span class="url-crumb${isLastSeg ? "" : ""}">${seg}</span>`;
            })
            .join(`<span class="crumb-sep">/</span>`);
        return `
            <span class="url-root">${svg(rootIcon, "glyph-sm", 11.5)}${s.root}</span>
            <span class="crumb-sep">/</span>
            ${crumbs}
            <span class="crumb-sep">/</span>
            <span class="url-crumb last">${s.leaf}</span>
            ${s.query ? `<span class="url-query">${s.query}</span>` : ""}`;
    }

    // D · 页面身份：标题为主，地址退到右侧
    return `
        ${svg(leafIcon, "id-glyph", 12)}
        <span class="id-title">${s.title}</span>
        <span class="id-loc" title="${s.url}">
            <span class="loc-name">${s.kind === "file" ? s.leaf : s.root}</span>
            <span>·</span>
            <span>${s.short}</span>
        </span>`;
}

/* ── 渲染 ── */
function renderHeader() {
    const s = SCENES[state.scene];
    const header = document.getElementById("header");
    const narrow = state.width < 470;
    const variant = state.mode;
    const isBefore = variant === "before";

    const nav = [
        btn("chevronLeft", { disabled: s.back, title: "Back" }),
        btn("chevronRight", { disabled: s.forward, title: "Forward" }),
    ];
    // 提案：没有 homepage 就不占位（现状恒渲染）
    if (isBefore || s.homepage != null) {
        nav.push(btn("house", { disabled: s.homepage == null, title: "Home" }));
    }

    const refreshIcon = s.loading ? "xmark" : "rotateRight";
    const refreshBtn = btn(refreshIcon, { title: s.loading ? "Stop" : "Refresh" });

    const barCls = `block-frame-div-url${isBefore ? " vBefore" : ""}${narrow ? " narrow" : ""}${s.loading ? " loading" : ""}`;

    const urlBar = isBefore
        ? `<div class="${barCls}">
               <input class="url-input" value="${s.url}" spellcheck="false" readonly>
               ${refreshBtn}
               <div class="url-progress"></div>
           </div>`
        : `<div class="${barCls}">
               <div class="url-display v${variant}" title="${s.url}" data-display>
                   ${renderDisplay(s, variant, narrow)}
               </div>
               ${btn("copy", { title: "复制完整 URL", cls: "url-copy", data: `data-copyurl="${s.url}"` })}
               ${refreshBtn}
               <div class="url-progress"></div>
           </div>`;

    const reveal = [];
    if (!isBefore && s.kind === "file") {
        reveal.push(btn("folder", { title: "打开所在目录", cls: "end-icon-reveal" }));
    }
    reveal.push(
        btn("ellipsis", { title: "More", cls: "end-icon-reveal" }),
        btn("maximize", { title: "Toggle Fullscreen", cls: "end-icon-reveal" }),
        btn("external", { title: "Open in External Browser", cls: "end-icon-pinned" }),
        btn("xmark", { title: "Close", cls: "end-icon-pinned block-frame-default-close" })
    );

    header.innerHTML = `
        <div class="block-frame-start-icons">${svg("globe", "hdr-glyph", 14)}</div>
        <div class="block-frame-textelems-wrapper">
            ${nav.join("")}
            ${urlBar}
        </div>
        <div class="block-frame-end-icons">${reveal.join("")}</div>`;

    document.getElementById("body-title").textContent = s.title;

    // 点显示区 → 编辑态（真实组件为 focus 行为，语义一致）
    const display = header.querySelector("[data-display]");
    if (display) display.addEventListener("click", () => enterEdit(display, s));

    // 方案 C：面包屑段可点击（原型只给 toast，真机接到 loadUrl）
    if (variant === "C") {
        header.querySelectorAll(".url-crumb, .url-root").forEach((el) => {
            el.addEventListener("click", (e) => {
                e.stopPropagation();
                const label = el.classList.contains("url-root") ? s.root : el.textContent;
                toast(`跳转 → ${label}（真机 loadUrl）`);
            });
        });
    }

    // 复制 URL
    const copyBtn = header.querySelector("[data-copyurl]");
    if (copyBtn) {
        copyBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            navigator.clipboard?.writeText(copyBtn.getAttribute("data-copyurl")).catch(() => {});
            toast("已复制 URL");
        });
    }
}

/* 编辑态：完整 URL 可选中/编辑 */
function enterEdit(displayNode, s) {
    const wrap = displayNode.closest(".block-frame-div-url");
    const input = document.createElement("input");
    input.className = "url-input";
    input.spellcheck = false;
    input.value = s.url;
    wrap.insertBefore(input, displayNode);
    displayNode.style.display = "none";
    wrap.classList.add("focused");
    input.focus();
    input.select();
    const restore = () => {
        if (!input.parentNode) return;
        input.remove();
        displayNode.style.display = "";
        wrap.classList.remove("focused");
    };
    input.addEventListener("blur", restore);
    input.addEventListener("keydown", (e) => {
        if (e.key === "Escape" || e.key === "Enter") {
            e.preventDefault();
            input.blur();
        }
    });
}

function toast(msg) {
    let el = document.querySelector(".toast");
    if (!el) {
        el = document.createElement("div");
        el.className = "toast";
        document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 1200);
}

/* ── 控制条 ── */
function bindSeg(id, key, after) {
    document.getElementById(id).addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        state[key] = b.dataset[key];
        [...b.parentNode.children].forEach((x) => x.classList.toggle("on", x === b));
        after?.(b);
        renderHeader();
    });
}

bindSeg("seg-mode", "mode");
bindSeg("seg-scene", "scene");
bindSeg("seg-theme", "theme", (b) => {
    document.documentElement.dataset.theme = b.dataset.theme;
});

const widthInput = document.getElementById("width");
widthInput.addEventListener("input", () => {
    state.width = Number(widthInput.value);
    document.getElementById("blockshell").style.width = state.width + "px";
    document.getElementById("widthval").textContent = state.width + "px";
    renderHeader();
});

renderHeader();
