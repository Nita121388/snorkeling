(function () {
  "use strict";

  const S = window.HUB_STORE;
  let editRecordId = null;
  let toastTimer = 0;
  let lastToastId = 0;

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function statusLabel(st) {
    return st === "pending" ? "待批"
      : st === "doing" ? "处理中"
      : st === "done" ? "已完成"
      : st === "read" ? "已阅"
      : st === "unread" ? "未读"
      : st === "rejected" ? "已拒绝"
      : st;
  }

  function isArmed(key) {
    const a = S.getState().armed;
    return Boolean(a && a.key === key && a.until > Date.now());
  }

  function armAction(key, hintMsg) {
    const st = S.getState();
    st.armed = { key, until: Date.now() + 5000 };
    S.showToast(hintMsg, "warn");
  }

  function provenanceBar(rec, src) {
    if (!src) return "";
    const isExt = src.ownership === "external";
    return '<div class="provenance-bar">' +
      '<span class="prov-tag ' + (isExt ? "external" : "managed") + '">' +
        src.icon + ' ' + (isExt ? "外部原文件 · 不接管" : "CommonText 内置库") +
      '</span>' +
      '<span class="uri-chip" title="数据原文件位置">' + esc(rec.sourceUri) + '</span>' +
    '</div>';
  }

  function renderActionButtons(rec) {
    const acts = S.actionsFor(rec);
    if (!acts.length) {
      if (rec.decided) {
        return '<span class="rc-receipt">✓ ' + esc(rec.decided.label) + ' · ' + esc(rec.decided.at) + '</span>';
      }
      return "";
    }
    return acts.map((a) => {
      const highRiskApprove = rec.risk === "高" && (a.key === "approve" || a.key === "authorize");
      const armKey = "rec:" + rec.id + ":" + a.key;
      const armedNow = highRiskApprove && isArmed(armKey);
      const cls = "btn sm" + (armedNow ? " armed" : (a.primary ? " primary" : "") + (a.danger ? " danger" : ""));
      const label = armedNow ? "再点确认（高风险）" : a.label;
      return '<button type="button" class="' + cls + '" data-act="rec-action" data-rec="' + esc(rec.id) + '" data-key="' + esc(a.key) + '">' + esc(label) + "</button>";
    }).join("");
  }

  function renderInlineEdit(rec) {
    if (editRecordId !== rec.id) return "";
    return '<div style="margin:8px 0;display:flex;flex-direction:column;gap:8px">' +
      '<label class="dim" style="font-size:11px" for="inlineEditBox">修改摘要后再批准回写：</label>' +
      '<textarea id="inlineEditBox" style="width:100%;min-height:56px;border-radius:6px;border:1px solid var(--border);background:rgba(0,0,0,.35);padding:8px;font-size:12px">' + esc(rec.sum) + '</textarea>' +
      '<div style="display:flex;gap:8px">' +
        '<button type="button" class="btn sm primary" data-act="confirm-edit-approve" data-rec="' + esc(rec.id) + '">保存修改并批准</button>' +
        '<button type="button" class="btn sm" data-act="cancel-edit">取消</button>' +
      '</div></div>';
  }

  function renderRecordCard(rec, opts) {
    const src = S.getSource(rec.sourceId);
    const tm = S.getTypeMeta(rec.type);
    const h = rec.heroId ? S.getHero(rec.heroId) : null;
    const isPend = S.isPendingApproval(rec);
    const showDiff = (opts && opts.showDiff) || isPend;

    // 精简头行：类型 + 关联 Hero + 中/高风险（或 PendingReview），不再把原文件 pill 重复堆在头行
    const riskPill = rec.risk === "高"
      ? '<span class="pill danger">高风险</span>'
      : rec.risk === "中"
        ? '<span class="pill warn">中风险</span>'
        : "";

    return '<article class="rec-card t-' + esc(rec.type) + (isPend ? " is-pending" : "") + (rec.status === "done" ? " is-done" : "") + '" data-rec-card="' + esc(rec.id) + '">' +
      '<div class="rc-top">' +
        '<span class="pill">' + tm.icon + ' ' + esc(tm.label) + '</span>' +
        (rec.pendingReview ? '<span class="pill warn">PendingReview</span>' : "") +
        riskPill +
        (h ? '<button type="button" class="pill" data-act="open-hero" data-hero="' + esc(h.id) + '" title="打开 ' + esc(h.name) + ' Bot 抽屉">' + h.emoji + ' ' + esc(h.name) + '</button>' : "") +
        '<span class="grow"></span>' +
        '<span class="dim mono tnum" style="font-size:10.5px">' + esc(rec.time) + ' · v' + rec.rev + '</span>' +
      '</div>' +
      '<button type="button" class="rc-title-btn" data-act="peek-rec" data-rec="' + esc(rec.id) + '">' + esc(rec.title) + '</button>' +
      '<div class="rc-sum">' + esc(rec.sum) + '</div>' +
      provenanceBar(rec, src) +
      (showDiff && rec.diff
        ? '<div class="diff-box">' +
            '<div class="diff-file">写回目标：' + esc(rec.diff.file) + '</div>' +
            '<div class="diff-old">- ' + esc(rec.diff.before) + '</div>' +
            '<div class="diff-new">+ ' + esc(rec.diff.after) + '</div>' +
          '</div>'
        : "") +
      renderInlineEdit(rec) +
      '<div class="rc-acts">' +
        renderActionButtons(rec) +
        (rec.tags || []).slice(0, 2).map((t) => '<span class="dim" style="font-size:10.5px">#' + esc(t) + '</span>').join("") +
      '</div>' +
    '</article>';
  }

  /* 简易安全 Markdown 预览（用于 Note 视图预览模式） */
  function renderMarkdownPreview(md) {
    const lines = String(md || "").split("\n");
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      let line = esc(lines[i]);
      line = line
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      if (/^#\s+/.test(line)) out.push("<h1>" + line.replace(/^#\s+/, "") + "</h1>");
      else if (/^##\s+/.test(line)) out.push("<h2>" + line.replace(/^##\s+/, "") + "</h2>");
      else if (/^- \[x\]\s+/i.test(line)) out.push("<li>☑ " + line.replace(/^- \[x\]\s+/i, "") + "</li>");
      else if (/^- \[ \]\s+/.test(line)) out.push("<li>☐ " + line.replace(/^- \[ \]\s+/, "") + "</li>");
      else if (/^(-|\d+\.)\s+/.test(line)) out.push("<li>" + line.replace(/^(-|\d+\.)\s+/, "") + "</li>");
      else if (line.trim() === "") out.push("<div style='height:6px'></div>");
      else out.push("<p>" + line + "</p>");
    }
    return out.join("");
  }

  /* ---------------- 1. 顶栏 ---------------- */
  function renderWinbar(st) {
    const pendCount = S.pendingApprovals().length;
    const tuiCount = st.workspaceBlocks.filter((b) => b.kind === "tui-agent").length;
    document.getElementById("winbar").innerHTML =
      '<div class="tl-group" aria-hidden="true"><span class="tl r"></span><span class="tl y"></span><span class="tl g"></span></div>' +
      '<button type="button" class="stage-tab' + (st.stageTab === "hub" ? " on" : "") + '" data-act="stage-tab" data-tab="hub">' +
        '<span aria-hidden="true">💠</span><span>数据中枢</span>' +
        (pendCount ? '<span class="tab-cnt" id="topPendingCnt">⚡ ' + pendCount + '</span>' : '<span class="pill ok" style="font-size:10px">已清空</span>') +
      '</button>' +
      '<button type="button" class="stage-tab' + (st.stageTab === "workspace" ? " on" : "") + '" data-act="stage-tab" data-tab="workspace">' +
        '<span aria-hidden="true">🖥️</span><span>工作区</span>' +
        '<span class="pill" style="font-size:10px" id="wsBlockCnt">' + st.workspaceBlocks.length + ' 块 · ' + tuiCount + ' TUI</span>' +
      '</button>' +
      '<div class="winbar-right">' +
        '<span class="pill external" title="外部项目与 Hero 原文件全部原地保留">挂载 ' + st.sources.filter((x) => x.ownership === "external").length + ' 源</span>' +
        '<button type="button" class="audit-pill" id="auditToggleBtn" data-act="toggle-audit">📜 审计 (' + st.audit.length + ')</button>' +
      '</div>';
  }

  /* ---------------- 2. 中枢左侧导航 ---------------- */
  function viewBadge(st, v) {
    if (v.kind === "approval") {
      const n = S.pendingApprovals().length;
      return n ? '<span class="ni-badge warn" id="navApprovalCnt">' + n + '</span>' : '<span class="ni-badge acc" id="navApprovalCnt">0</span>';
    }
    if (v.kind === "inbox") {
      const n = st.records.filter((r) => (r.type === "inbox" || r.type === "report" || r.type === "msg") && r.status === "unread").length;
      return n ? '<span class="ni-badge acc">' + n + '</span>' : "";
    }
    if (v.kind === "text") {
      const p = st.records.filter((r) => r.type === "text" && r.pendingReview && r.status === "pending").length;
      return p ? '<span class="ni-badge warn">+' + p + '</span>' : '<span class="ni-badge">' + st.records.filter((r) => r.type === "text" && !r.pendingReview).length + '</span>';
    }
    if (v.kind === "note") {
      return '<span class="ni-badge">' + st.records.filter((r) => r.type === "note").length + '</span>';
    }
    if (v.kind === "sources") {
      return '<span class="ni-badge">' + st.sources.length + '</span>';
    }
    if (v.kind === "custom-type") {
      const c = st.records.filter((r) => r.type === v.filterType).length;
      return '<span class="ni-badge purple">' + c + '</span>';
    }
    return "";
  }

  function renderHubNav(st) {
    const builtins = st.views.filter((v) => v.builtin);
    const customs = st.views.filter((v) => !v.builtin);

    return '<nav class="hub-nav" aria-label="数据驱动视图导航">' +
      '<div class="nav-sec-label"><span>数据驱动视图</span><span class="mono">' + st.records.length + ' 条</span></div>' +
      builtins.map((v) =>
        '<button type="button" class="nav-item' + (st.activeViewId === v.id && st.hubMode === "experience" ? " on" : "") + '" data-act="select-view" data-view="' + esc(v.id) + '">' +
          '<span class="ni-ic" aria-hidden="true">' + v.icon + '</span>' +
          '<span class="ni-name">' + esc(v.name) + '</span>' +
          viewBadge(st, v) +
        '</button>'
      ).join("") +
      '<div class="nav-sec-label" style="margin-top:8px"><span>Agent 扩展 / 自定义</span><span>' + customs.length + '</span></div>' +
      (customs.length
        ? customs.map((v) =>
            '<button type="button" class="nav-item' + (st.activeViewId === v.id && st.hubMode === "experience" ? " on" : "") + '" data-act="select-view" data-view="' + esc(v.id) + '">' +
              '<span class="ni-ic" aria-hidden="true">' + v.icon + '</span>' +
              '<span class="ni-name">' + esc(v.name) + '</span>' +
              viewBadge(st, v) +
            '</button>'
          ).join("")
        : '<div class="dim" style="font-size:11px;padding:4px 10px">暂无扩展视图</div>') +
      '<button type="button" class="nav-add" id="newViewBtn" data-act="open-new-view">＋ 新建自定义视图…</button>' +
      '<div class="nav-sources-mini">' +
        '<div class="nav-sec-label"><span>已挂载数据源</span><span>' + st.sources.length + '</span></div>' +
        st.sources.map((src) =>
          '<button type="button" class="ns-row" data-act="filter-source" data-src="' + esc(src.id) + '" title="按 ' + esc(src.path) + ' 筛选">' +
            '<span class="ns-dot" style="background:' + esc(src.color) + '"></span>' +
            '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(src.short) + '</span>' +
            '<span class="mono" style="font-size:9.5px">' + (src.ownership === "external" ? "原文件" : "内置") + '</span>' +
          '</button>'
        ).join("") +
      '</div>' +
    '</nav>';
  }

  /* ---------------- 3. 各业务视图内容 ---------------- */
  function renderApprovalView(st) {
    const pend = S.pendingApprovals();
    const gates = pend.filter((r) => r.type === "gate");
    const recent = st.records.filter((r) => r.decided && (r.type === "proposal" || r.type === "gate" || r.type === "schema_mount" || r.type === "text")).slice(0, 6);

    let html = "";
    if (gates.length) {
      const gateArmKey = "rec:" + gates[0].id + ":authorize";
      const gateArmed = gates[0].risk === "高" && isArmed(gateArmKey);
      html += '<div class="gate-banner">' +
        '<span>⏸ <b>' + gates.length + ' 条门禁</b> · ' + esc(gates[0].title) + '</span>' +
        '<span class="grow"></span>' +
        '<button type="button" class="btn sm ' + (gateArmed ? "armed" : "primary") + '" data-act="rec-action" data-rec="' + esc(gates[0].id) + '" data-key="authorize">' + (gateArmed ? "再点确认放行（高风险）" : "立刻放行") + '</button>' +
      '</div>';
    }

    if (!pend.length) {
      html += '<div class="empty-box">' +
        '<div style="font-size:26px;margin-bottom:8px" aria-hidden="true">✨</div>' +
        '<b style="color:var(--text)">全部待批已清空</b><br/>' +
        '<div style="margin-top:12px;display:flex;gap:8px;justify-content:center">' +
          '<button type="button" class="btn sm" data-act="demo-mount">🤖 模拟 Agent 挂载项目源</button>' +
          '<button type="button" class="btn sm" data-act="demo-text">📝 模拟 Agent 新建文本卡</button>' +
        '</div></div>';
    } else if (st.approvalSubMode === "deck") {
      const idx = st.deckOffset % pend.length;
      const top = pend[idx];
      const src = S.getSource(top.sourceId);
      const tm = S.getTypeMeta(top.type);
      const h = S.getHero(top.heroId);
      const totalHandled = recent.length;
      const pct = Math.round((totalHandled / Math.max(1, totalHandled + pend.length)) * 100);
      html += '<div class="deck-wrap">' +
        '<div class="deck-prog">' +
          '<span class="deck-label">🃏 牌桌逐条拍板</span>' +
          '<span class="deck-counter tnum"><b>' + (idx + 1) + '</b>/' + pend.length + '</span>' +
          '<div class="deck-bar"><i style="width:' + pct + '%"></i></div>' +
          '<span class="deck-done tnum">已批 ' + totalHandled + '</span>' +
        '</div>' +
        '<div class="deck-stack">' +
        '<div class="deck-card" data-deck="' + (idx + 1) + ' / ' + pend.length + '">' +
          '<div class="rc-top">' +
            '<span class="pill">' + tm.icon + ' ' + esc(tm.label) + '</span>' +
            (top.risk === "高" ? '<span class="pill danger">高风险 · 需二次确认</span>' : top.risk === "中" ? '<span class="pill warn">中风险</span>' : "") +
            (h ? '<span class="pill">' + h.emoji + ' ' + esc(h.name) + '</span>' : "") +
            '<span class="grow"></span>' +
            '<span class="dim mono tnum" style="font-size:10.5px">' + esc(top.time) + ' · v' + top.rev + '</span>' +
          '</div>' +
          '<h3>' + esc(top.title) + '</h3>' +
          '<p class="rc-sum">' + esc(top.sum) + '</p>' +
          provenanceBar(top, src) +
          (top.diff
            ? '<div class="diff-box"><div class="diff-file">写回目标：' + esc(top.diff.file) + '</div>' +
              '<div class="diff-old">- ' + esc(top.diff.before) + '</div>' +
              '<div class="diff-new">+ ' + esc(top.diff.after) + '</div></div>'
            : "") +
          renderInlineEdit(top) +
          '<div class="deck-acts">' +
            renderActionButtons(top) +
            (pend.length > 1 ? '<button type="button" class="btn ghost" id="deckSkipBtn" data-act="deck-skip">跳过此张 →</button>' : "") +
          '</div>' +
          '<div class="deck-kbd">' +
            '<span><kbd>A</kbd> 批准 / 放行</span>' +
            '<span><kbd>S</kbd> 跳过</span>' +
            '<span><kbd>R</kbd> 拒绝</span>' +
          '</div>' +
        '</div>' +
        '</div>' +
      '</div>';
    } else {
      html += '<div class="rec-list">' + pend.map((r) => renderRecordCard(r, { showDiff: true })).join("") + '</div>';
    }

    if (recent.length) {
      html += '<div style="margin-top:20px">' +
        '<div class="nav-sec-label" style="padding-left:0"><span>已处理</span></div>' +
        '<div class="rec-list">' + recent.map((r) => renderRecordCard(r, { showDiff: false })).join("") + '</div>' +
      '</div>';
    }
    return html;
  }

  function renderInboxView(st) {
    const items = st.records.filter((r) => r.type === "inbox" || r.type === "report" || r.type === "msg");
    const projects = ["ALL"].concat(Array.from(new Set(items.map((r) => r.project))));
    const filtered = items.filter((r) => {
      if (st.inboxProjectFilter !== "ALL" && r.project !== st.inboxProjectFilter) return false;
      if (st.inboxSourceFilter !== "ALL" && r.sourceId !== st.inboxSourceFilter) return false;
      return true;
    });

    return (st.inboxSourceFilter !== "ALL"
      ? '<div style="margin-bottom:12px;display:flex;justify-content:flex-end"><button type="button" class="btn sm" data-act="clear-src-filter">清除数据源筛选</button></div>'
      : "") +
    '<div class="filter-bar">' +
      projects.map((p) => {
        const cnt = p === "ALL" ? items.length : items.filter((r) => r.project === p).length;
        return '<button type="button" class="fchip' + (st.inboxProjectFilter === p ? " on" : "") + '" data-act="inbox-proj" data-proj="' + esc(p) + '">' +
          (p === "ALL" ? "全部项目" : esc(p)) + ' (' + cnt + ')</button>';
      }).join("") +
    '</div>' +
    (filtered.length
      ? '<div class="rec-list">' + filtered.map((r) => renderRecordCard(r, { showDiff: false })).join("") + '</div>'
      : '<div class="empty-box">当前筛选条件下暂无 Inbox 记录。</div>');
  }

  function renderStudioView(st) {
    return '<div class="studio-grid">' +
      st.heroes.map((h) => {
        const pend = S.heroPendingCount(h.id);
        const unread = S.heroUnreadCount(h.id);
        const pct = Math.round((h.trustBudget.used / h.trustBudget.max) * 100);
        return '<div class="hero-card' + (pend ? " has-pending" : "") + '">' +
          '<div class="hc-head">' +
            '<div class="hc-emoji" aria-hidden="true">' + h.emoji + '</div>' +
            '<div style="flex:1;min-width:0">' +
              '<div class="hc-name">' + esc(h.name) + '</div>' +
              '<div class="dim mono" style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(h.provider + "/" + h.model) + '</div>' +
            '</div>' +
            (pend ? '<span class="pill warn">⚡ 待批 ' + pend + '</span>' : '<span class="pill ok">顺畅</span>') +
          '</div>' +
          '<div class="hc-role">' + esc(h.role) + '</div>' +
          '<div class="hc-runtime">' +
            '<span class="mode-dot ' + esc(h.execMode) + '"></span>' +
            '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(h.runtimeNote) + '</span>' +
            (unread ? '<span class="pill managed">' + unread + ' 未读</span>' : "") +
          '</div>' +
          '<div class="budget-row">' +
            '<span>信任预算</span>' +
            '<div class="budget-bar"><i style="width:' + pct + '%"></i></div>' +
            '<span class="mono">' + h.trustBudget.used + '/' + h.trustBudget.max + '</span>' +
          '</div>' +
          '<div class="hc-foot">' +
            '<button type="button" class="btn sm' + (pend ? " primary" : "") + '" style="flex:1" data-act="open-hero" data-hero="' + esc(h.id) + '">' + (pend ? "⚡ 去审批 & 对话" : "💬 Bot 对话") + '</button>' +
            '<button type="button" class="btn sm info" data-act="quick-tui" data-hero="' + esc(h.id) + '">' + (h.tuiBlockId ? "↗ 切去 TUI" : "↗ 开 TUI") + '</button>' +
          '</div>' +
        '</div>';
      }).join("") +
    '</div>';
  }

  function renderNoteView(st) {
    const notes = st.records.filter((r) => r.type === "note");
    const active = notes.find((n) => n.id === st.selectedNoteId) || notes[0];
    if (!active) return '<div class="empty-box">暂无 Note。</div>';

    return '<div class="note-layout">' +
      '<div class="note-list">' +
        notes.map((n) =>
          '<button type="button" class="note-item' + (n.id === active.id ? " on" : "") + '" data-act="select-note" data-rec="' + esc(n.id) + '">' +
            '<div style="font-weight:600;font-size:12.5px;margin-bottom:4px">🗒 ' + esc(n.title) + '</div>' +
            '<div class="dim" data-note-sum="' + esc(n.id) + '" style="font-size:11px;line-height:1.45">' + esc(n.sum) + '</div>' +
            '<div class="dim mono tnum" style="font-size:10px;margin-top:4px">' + esc(n.time) + ' · v' + n.rev + '</div>' +
          '</button>'
        ).join("") +
      '</div>' +
      '<div class="note-editor-card">' +
        '<div class="note-editor-head">' +
          '<span style="font-weight:600;font-size:13.5px">' + esc(active.title) + '</span>' +
          '<span class="uri-chip">' + esc(active.sourceUri) + '</span>' +
          '<span class="grow"></span>' +
          '<div class="seg">' +
            '<button type="button" class="' + (st.noteMode === "edit" ? "on" : "") + '" data-act="note-mode" data-mode="edit">编辑</button>' +
            '<button type="button" class="' + (st.noteMode === "preview" ? "on" : "") + '" data-act="note-mode" data-mode="preview">预览</button>' +
          '</div>' +
          '<button type="button" class="btn sm primary" data-act="note-dispatch-hero" data-rec="' + esc(active.id) + '">✈️ @Copilot 推进</button>' +
        '</div>' +
        (st.noteMode === "preview"
          ? '<div class="note-preview">' + renderMarkdownPreview(active.body) + '</div>'
          : '<textarea class="note-textarea" id="noteTextarea" aria-label="Note Markdown 正文" data-note-id="' + esc(active.id) + '">' + esc(active.body) + '</textarea>') +
      '</div>' +
    '</div>';
  }

  function renderTextView(st) {
    const pendingTexts = st.records.filter((r) => r.type === "text" && r.pendingReview && r.status === "pending");
    const activeTexts = st.records.filter((r) => r.type === "text" && (!r.pendingReview || r.status === "done"));

    let html = '<div style="margin-bottom:12px;display:flex;justify-content:flex-end">' +
      '<button type="button" class="btn sm" data-act="toggle-text-quick">↗ Text 浮窗</button>' +
    '</div>';

    if (pendingTexts.length) {
      html += '<div class="nav-sec-label" style="padding-left:0"><span>待批准 ' + pendingTexts.length + '</span></div>' +
        '<div class="rec-list" style="margin-bottom:16px">' + pendingTexts.map((r) => renderRecordCard(r, { showDiff: true })).join("") + '</div>';
    }

    html += '<div class="nav-sec-label" style="padding-left:0"><span>常用文本 ' + activeTexts.length + '</span></div>' +
      '<div class="text-grid">' +
      activeTexts.map((r) =>
        '<div class="rec-card" style="display:flex;flex-direction:column;gap:8px">' +
          '<div style="display:flex;align-items:center;gap:8px">' +
            '<b style="font-size:13px;flex:1">' + esc(r.title) + '</b>' +
            '<span class="dim mono" style="font-size:10px">' + esc(r.time) + '</span>' +
          '</div>' +
          '<div class="diff-box" style="margin:0;color:var(--text2);white-space:pre-wrap">' + esc(r.body) + '</div>' +
          '<div style="display:flex;gap:4px;flex-wrap:wrap">' + (r.tags || []).map((t) => '<span class="pill">#' + esc(t) + '</span>').join("") + '</div>' +
          '<div class="rc-acts" style="margin-top:auto;padding-top:4px">' +
            '<button type="button" class="btn sm primary" data-act="rec-action" data-rec="' + esc(r.id) + '" data-key="insert">插入工作区终端</button>' +
            '<button type="button" class="btn sm" data-act="send-text-to-hero" data-rec="' + esc(r.id) + '">发给当前 Hero</button>' +
          '</div>' +
        '</div>'
      ).join("") +
    '</div>';
    return html;
  }

  function renderSourcesView(st) {
    return (st.agentMountApproved
      ? '<div style="margin-bottom:12px;display:flex;justify-content:flex-end"><span class="pill purple">✓ vault-notes/INBOX.md</span></div>'
      : '<div style="margin-bottom:12px;display:flex;justify-content:flex-end"><button type="button" class="btn sm primary" data-act="demo-mount">🤖 挂载新项目源</button></div>') +
    '<div class="source-grid">' +
      st.sources.map((src) => {
        const cnt = st.records.filter((r) => r.sourceId === src.id).length;
        return '<div class="source-card ' + esc(src.ownership) + '">' +
          '<div style="display:flex;align-items:center;gap:8px">' +
            '<span style="font-size:18px" aria-hidden="true">' + src.icon + '</span>' +
            '<b style="font-size:13.5px;flex:1;min-width:0;line-height:1.4">' + esc(src.name) + '</b>' +
            '<span class="pill ' + (src.ownership === "external" ? "external" : "managed") + '">' + (src.ownership === "external" ? "外部原文件 · 不接管" : "中心内置托管") + '</span>' +
          '</div>' +
          '<div class="provenance-bar" style="margin:0"><span class="uri-chip">' + esc(src.path) + '</span></div>' +
          '<div style="font-size:11.5px;color:var(--text2)"><b>解析器</b>：<span class="mono">' + esc(src.parser) + '</span> · <b>写回</b>：' + esc(src.writeback) + '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;margin-top:4px;font-size:11px;color:var(--muted)">' +
            '<span>已聚合 <b style="color:var(--text)">' + cnt + '</b> 条</span>' +
            '<span>· 最近扫描：' + esc(src.syncedAt) + '</span>' +
            '<span class="grow"></span>' +
            '<button type="button" class="btn sm" data-act="filter-source" data-src="' + esc(src.id) + '">查看记录 →</button>' +
          '</div>' +
        '</div>';
      }).join("") +
    '</div>';
  }

  function renderCustomTypeView(st, view) {
    const items = st.records.filter((r) => r.type === view.filterType);
    return (items.length
      ? '<div class="rec-list">' + items.map((r) => renderRecordCard(r, { showDiff: true })).join("") + '</div>'
      : '<div class="empty-box">该视图下暂无记录。</div>');
  }

  function renderDataModeView(st) {
    return '<div class="data-mode-grid">' +
      '<div class="schema-panel">' +
        '<h4>Schema 字段 (' + st.schema.fields.length + ')</h4>' +
        st.schema.fields.map((f) =>
          '<div class="schema-row"><span>' + esc(f.label) + ' <span class="dim mono">(' + esc(f.key) + ')</span></span><span class="dim mono" style="font-size:10px">' + esc(f.type) + '</span></div>'
        ).join("") +
        '<h4 style="margin-top:16px">实体类型 (' + st.schema.types.length + ')</h4>' +
        st.schema.types.map((t) =>
          '<div class="schema-row"><span>' + t.icon + ' ' + esc(t.label) + '</span><span class="dim mono" style="font-size:10px">' + esc(t.key) + '</span></div>'
        ).join("") +
      '</div>' +
      '<div class="tbl-wrap">' +
        '<table class="data-tbl"><thead><tr>' +
          '<th>标题</th><th>类型</th><th>数据源（真源位置）</th><th>状态</th><th>关联 Hero</th><th>动作（f(type, status)）</th>' +
        '</tr></thead><tbody>' +
        st.records.map((r) => {
          const src = S.getSource(r.sourceId);
          const tm = S.getTypeMeta(r.type);
          const h = r.heroId ? S.getHero(r.heroId) : null;
          return '<tr>' +
            '<td><button type="button" class="rc-title-btn" style="font-size:12px;margin:0" data-act="peek-rec" data-rec="' + esc(r.id) + '">' + esc(r.title) + '</button></td>' +
            '<td><span class="pill">' + tm.icon + ' ' + esc(tm.label) + '</span></td>' +
            '<td><span class="prov-tag ' + (src.ownership === "external" ? "external" : "managed") + '">' + esc(src.short) + '</span><div class="dim mono" style="font-size:10px;margin-top:2px">' + esc(r.sourceUri) + '</div></td>' +
            '<td><span class="pill ' + (r.status === "pending" ? "warn" : r.status === "done" ? "ok" : "") + '">' + esc(statusLabel(r.status)) + '</span></td>' +
            '<td>' + (h ? h.emoji + ' ' + esc(h.name) : '<span class="dim">—</span>') + '</td>' +
            '<td><div class="rc-acts">' + renderActionButtons(r) + '</div></td>' +
          '</tr>';
        }).join("") +
        '</tbody></table>' +
      '</div>' +
    '</div>';
  }

  function renderHub(st) {
    const activeView = st.views.find((v) => v.id === st.activeViewId) || st.views[0];
    let bodyHtml = "";
    if (st.hubMode === "data") {
      bodyHtml = renderDataModeView(st);
    } else if (activeView.kind === "approval") {
      bodyHtml = renderApprovalView(st);
    } else if (activeView.kind === "inbox") {
      bodyHtml = renderInboxView(st);
    } else if (activeView.kind === "studio") {
      bodyHtml = renderStudioView(st);
    } else if (activeView.kind === "note") {
      bodyHtml = renderNoteView(st);
    } else if (activeView.kind === "text") {
      bodyHtml = renderTextView(st);
    } else if (activeView.kind === "sources") {
      bodyHtml = renderSourcesView(st);
    } else {
      bodyHtml = renderCustomTypeView(st, activeView);
    }

    let subControl = "";
    if (st.hubMode === "experience" && activeView.kind === "approval") {
      const bulkList = S.lowRiskBulkCandidates();
      const bulkArmed = isArmed("bulk:low");
      const bulkBtn = bulkList.length
        ? '<button type="button" class="btn sm ' + (bulkArmed ? "armed" : "") + '" id="bulkApproveBtn" data-act="bulk-approve-low">' +
            (bulkArmed ? "再点确认批量批准 (" + bulkList.length + ")" : "批量批准低风险 (" + bulkList.length + ")") +
          '</button>'
        : "";
      subControl = bulkBtn +
        '<div class="seg">' +
          '<button type="button" class="' + (st.approvalSubMode === "list" ? "on" : "") + '" data-act="approval-sub" data-sub="list">列表</button>' +
          '<button type="button" class="' + (st.approvalSubMode === "deck" ? "on" : "") + '" data-act="approval-sub" data-sub="deck">🃏 牌桌</button>' +
        '</div>';
    }

    return '<div class="hub-shell">' +
      renderHubNav(st) +
      '<div class="hub-main">' +
        '<div class="hub-topbar">' +
          '<div class="hub-title-wrap">' +
            '<div class="hub-title">' + (st.hubMode === "data" ? "📊 数据与 Schema" : activeView.icon + " " + esc(activeView.name)) + '</div>' +
          '</div>' +
          '<span class="grow"></span>' +
          subControl +
          '<div class="seg">' +
            '<button type="button" class="' + (st.hubMode === "experience" ? "on" : "") + '" id="modeExpBtn" data-act="hub-mode" data-mode="experience">体验视角</button>' +
            '<button type="button" class="' + (st.hubMode === "data" ? "on" : "") + '" id="modeDataBtn" data-act="hub-mode" data-mode="data">数据 &amp; Schema</button>' +
          '</div>' +
        '</div>' +
        '<div class="hub-body" data-scroll="hubBody">' + bodyHtml + '</div>' +
      '</div>' +
    '</div>';
  }

  /* ---------------- 4. 工作区 ---------------- */
  function renderWorkspace(st) {
    return '<div class="hub-topbar">' +
      '<div class="hub-title-wrap">' +
        '<div class="hub-title">🖥️ 工作区</div>' +
      '</div>' +
      '<span class="grow"></span>' +
      '<button type="button" class="btn sm" data-act="stage-tab" data-tab="hub">← 数据中枢</button>' +
    '</div>' +
    '<div class="ws-grid">' +
      st.workspaceBlocks.map((b) =>
        '<section class="blk' + (b.kind === "tui-agent" ? " is-tui" : "") + '" data-blk="' + esc(b.id) + '">' +
          '<div class="blk-head">' +
            '<b>' + esc(b.title) + '</b>' +
            (b.kind === "tui-agent"
              ? '<span class="pill external">TUI Session · ' + esc(b.provider + "/" + b.model) + '</span>'
              : '<span class="pill">Shell</span>') +
            (b.injectedWorkdir ? '<span class="pill managed">注入目录: ' + esc(b.injectedWorkdir) + '</span>' : "") +
            '<span class="grow"></span>' +
            (b.heroId ? '<button type="button" class="btn sm" data-act="open-hero" data-hero="' + esc(b.heroId) + '">切回 Bot 抽屉</button>' : "") +
          '</div>' +
          '<div class="blk-body">' + esc(b.lines.join("\n")) + '</div>' +
        '</section>'
      ).join("") +
    '</div>';
  }

  /* ---------------- 5. 右侧 WidgetsBar（减少重复数字角标噪音） ---------------- */
  function renderWidgetsBar(st) {
    const pend = S.pendingApprovals().length;
    const pendTexts = st.records.filter((r) => r.type === "text" && r.pendingReview && r.status === "pending").length;
    document.getElementById("widgetsBar").innerHTML =
      '<button type="button" class="wg' + (st.stageTab === "workspace" ? " on" : "") + '" data-act="stage-tab" data-tab="workspace" aria-label="终端工作区" title="终端工作区">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-term"/></svg><span class="lbl">终端</span>' +
      '</button>' +
      '<button type="button" class="wg' + (st.heroDrawerOpen ? " on" : "") + '" id="wgHeroBtn" data-act="toggle-hero-drawer" aria-label="Hero Bot 双模式抽屉" title="Hero Bot 双模式抽屉（对话/审批/开 TUI）">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-shield"/></svg><span class="lbl">hero</span>' +
        (pend ? '<span class="wg-badge">' + pend + '</span>' : "") +
      '</button>' +
      '<button type="button" class="wg' + (st.stageTab === "hub" && !st.heroDrawerOpen && !st.textQuickOpen ? " on" : "") + '" id="wgHubBtn" data-act="open-hub-default" aria-label="CommonText 数据中枢" title="CommonText 联邦数据驱动中枢">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-hub"/></svg><span class="lbl">中枢</span>' +
        (pend && st.stageTab !== "hub" ? '<span class="wg-dot" aria-hidden="true"></span>' : "") +
      '</button>' +
      '<button type="button" class="wg' + (st.textQuickOpen ? " on" : "") + '" id="wgTextBtn" data-act="toggle-text-quick" aria-label="Text 极速常用文本" title="Text 极速常用文本浮窗（与中枢同源）">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-quote"/></svg><span class="lbl">text</span>' +
        (pendTexts ? '<span class="wg-badge">' + pendTexts + '</span>' : "") +
      '</button>' +
      '<button type="button" class="wg' + (st.stageTab === "hub" && st.activeViewId === "v-note" ? " on" : "") + '" data-act="open-note-view" aria-label="Note 笔记视图" title="Note 视图（中枢内 type=note 投影）">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-note"/></svg><span class="lbl">note</span>' +
      '</button>' +
      '<div class="wg-gap"></div>' +
      '<button type="button" class="wg" data-act="select-view-hub" data-view="v-inbox" aria-label="跨项目 Inbox" title="跨项目 Inbox">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-folder"/></svg><span class="lbl">inbox</span>' +
      '</button>' +
      '<button type="button" class="wg" data-act="select-view-hub" data-view="v-sources" aria-label="联邦数据源" title="联邦数据源">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-comments"/></svg><span class="lbl">数据源</span>' +
      '</button>' +
      '<button type="button" class="wg" data-act="toggle-audit" aria-label="审计与回写链" title="审计与回写链">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-clock"/></svg><span class="lbl">审计</span>' +
      '</button>';
  }

  /* ---------------- 6. 浮层：Hero Bot 双模式抽屉 + Text 极速浮窗 ---------------- */
  function renderHeroDrawer(st) {
    const h = S.getHero(st.activeHeroId) || st.heroes[0];
    const heroPending = st.records.filter((r) => r.heroId === h.id && S.isPendingApproval(r));

    const tuiPanel = st.heroTuiLauncherOpen
      ? '<div class="hd-tui-panel">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;font-size:12px">' +
            '<b>↗ 切换到 TUI 会话</b>' +
            '<button type="button" class="btn sm" data-act="toggle-tui-launcher">收起</button>' +
          '</div>' +
          '<div class="chips">' + S.CHIPS.map((c) =>
            '<button type="button" class="chip' + (st.heroTuiChip === c.key ? " on" : "") + '" data-act="tui-chip" data-chip="' + esc(c.key) + '">' +
              '<span style="color:' + c.color + '">' + c.glyph + '</span> ' + esc(c.label) +
            '</button>'
          ).join("") + '</div>' +
          '<div style="display:flex;gap:8px;align-items:center">' +
            '<input id="tuiModelInput" aria-label="模型名称" autocomplete="off" spellcheck="false" value="' + esc(st.heroTuiModel || h.model) + '" placeholder="模型（默认 hero.json）…" style="flex:1;height:28px;border-radius:6px;border:1px solid var(--border);background:rgba(0,0,0,.35);padding:0 8px;font-size:11.5px" />' +
            '<label style="font-size:11.5px;display:flex;align-items:center;gap:4px;white-space:nowrap;cursor:pointer">' +
              '<input type="checkbox" id="tuiInjectCb"' + (st.heroTuiInjectWorkdir ? " checked" : "") + ' /> 注入主工作目录' +
            '</label>' +
            '<button type="button" class="btn sm primary" id="confirmLaunchTuiBtn" data-act="confirm-launch-tui" data-hero="' + esc(h.id) + '">打开 TUI 块</button>' +
          '</div>' +
        '</div>'
      : "";

    return '<div class="pop hero-drawer" id="heroDrawer" role="dialog" aria-label="' + esc(h.name) + ' Bot 抽屉">' +
      '<div class="hd-roster">' +
        '<div class="hd-roster-title">Hero Bot 名册</div>' +
        st.heroes.map((item) => {
          const p = S.heroPendingCount(item.id);
          return '<button type="button" class="hr-row' + (item.id === h.id ? " on" : "") + '" data-act="pick-hero" data-hero="' + esc(item.id) + '">' +
            '<span aria-hidden="true">' + item.emoji + '</span>' +
            '<span class="hr-name">' + esc(item.name) + '</span>' +
            '<span class="mode-dot ' + esc(item.execMode) + '" title="' + esc(item.runtimeNote) + '"></span>' +
            (p ? '<span class="pill warn" style="padding:0 5px;font-size:10px">⚡' + p + '</span>' : "") +
          '</button>';
        }).join("") +
      '</div>' +
      '<div class="hd-chat-col">' +
        '<div class="hd-head">' +
          '<span style="font-size:21px;line-height:1" aria-hidden="true">' + h.emoji + '</span>' +
          '<div style="flex:1;min-width:0">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<b style="font-size:13.5px">' + esc(h.name) + '</b>' +
              '<span class="pill ' + (h.execMode === "tui" ? "external" : "managed") + '" style="font-size:10px">' + esc(h.runtimeNote) + '</span>' +
            '</div>' +
            '<div class="hd-role-line" title="' + esc(h.role) + '">' + esc(h.role) + '</div>' +
          '</div>' +
          '<button type="button" class="btn sm info" id="openTuiToggleBtn" data-act="toggle-tui-launcher">' + (h.tuiBlockId ? "↗ 切到 TUI" : "↗ 打开 TUI 会话") + '</button>' +
          '<button type="button" class="btn sm" data-act="close-hero-drawer" aria-label="关闭 Hero 抽屉" title="关闭（Esc）">✕</button>' +
        '</div>' +
        tuiPanel +
        '<div class="hd-stream" data-scroll="heroStream">' +
          heroPending.map((rec) =>
            '<div style="border-radius:8px;background:var(--surface-soft);padding:8px 12px">' +
              '<div style="font-size:11px;color:var(--warn);font-weight:600;margin-bottom:4px">⚡ 待你批准（与审批中心同源 · ' + esc(rec.sourceUri) + '）</div>' +
              '<div style="font-size:12.5px;font-weight:600;margin-bottom:4px">' + esc(rec.title) + '</div>' +
              '<div style="font-size:11.5px;color:var(--text2);margin-bottom:8px">' + esc(rec.sum) + '</div>' +
              '<div class="rc-acts">' + renderActionButtons(rec) + '</div>' +
            '</div>'
          ).join("") +
          h.chat.map((m) => {
            if (m.who === "sys") return '<div class="chat-sys">' + esc(m.text) + '</div>';
            return '<div class="chat-msg ' + (m.who === "me" ? "me" : "hero") + '">' +
              '<span class="chat-av" aria-hidden="true">' + (m.who === "me" ? "👤" : h.emoji) + '</span>' +
              '<div class="chat-bubble">' +
                '<div>' + esc(m.text) + '</div>' +
                '<div class="dim mono tnum" style="font-size:9.5px;text-align:right;margin-top:3px">' + esc(m.time) + '</div>' +
              '</div>' +
            '</div>';
          }).join("") +
        '</div>' +
        '<div class="hd-composer">' +
          '<input id="heroChatInput" aria-label="给 ' + esc(h.name) + ' 发消息" autocomplete="off" placeholder="给 ' + esc(h.name) + ' 发消息…" />' +
          '<button type="button" class="btn sm primary" id="heroChatSendBtn" data-act="send-hero-msg" data-hero="' + esc(h.id) + '">发送</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderTextQuick(st) {
    const q = st.textQuickQuery.trim().toLowerCase();
    const texts = st.records.filter((r) => {
      if (r.type !== "text") return false;
      if (r.status === "rejected") return false;
      if (!q) return true;
      return (r.title + " " + r.body + " " + (r.tags || []).join(" ")).toLowerCase().includes(q);
    });
    return '<div class="pop text-quick" id="textQuickPop" role="dialog" aria-label="Text 极速常用文本">' +
      '<div class="tq-head">' +
        '<b style="font-size:13px">💬 Text 极速常用文本</b>' +
        '<span class="pill managed" style="font-size:10px">同源</span>' +
        '<span class="grow"></span>' +
        '<button type="button" class="btn sm" data-act="open-text-in-hub">↗ 中枢打开</button>' +
        '<button type="button" class="btn sm" data-act="close-text-quick" aria-label="关闭 Text 浮窗">✕</button>' +
      '</div>' +
      '<div style="padding:8px 10px 4px">' +
        '<input class="tq-search" id="tqSearchInput" aria-label="搜索常用文本" autocomplete="off" value="' + esc(st.textQuickQuery) + '" placeholder="搜标题 / 内容 / 标签…" />' +
      '</div>' +
      '<div class="tq-list">' +
        (texts.length
          ? texts.map((r) =>
              '<div class="tq-item' + (r.pendingReview && r.status === "pending" ? " pending" : "") + '">' +
                '<div style="display:flex;align-items:center;gap:8px">' +
                  '<b style="font-size:12px;flex:1">' + esc(r.title) + '</b>' +
                  (r.pendingReview && r.status === "pending" ? '<span class="pill warn" style="font-size:9.5px">PendingReview</span>' : "") +
                '</div>' +
                '<div class="dim mono" style="font-size:11px;white-space:pre-wrap;max-height:52px;overflow:hidden">' + esc(r.body) + '</div>' +
                '<div class="rc-acts">' +
                  (r.pendingReview && r.status === "pending"
                    ? renderActionButtons(r)
                    : '<button type="button" class="btn sm primary" data-act="rec-action" data-rec="' + esc(r.id) + '" data-key="insert">插入终端</button>' +
                      '<button type="button" class="btn sm" data-act="send-text-to-hero" data-rec="' + esc(r.id) + '">发给 Hero</button>') +
                '</div>' +
              '</div>'
            ).join("")
          : '<div class="empty-box" style="padding:16px">未匹配到常用文本。</div>') +
      '</div>' +
    '</div>';
  }

  /* ---------------- 7. 模态详情 / 新建视图 / 审计抽屉 / Toast ---------------- */
  function renderModals(st) {
    const host = document.getElementById("modalHost");
    if (st.peekRecordId) {
      const rec = st.records.find((r) => r.id === st.peekRecordId);
      if (rec) {
        const src = S.getSource(rec.sourceId);
        const tm = S.getTypeMeta(rec.type);
        host.innerHTML = '<div class="modal-ov" data-act="close-modal">' +
          '<div class="modal-card" role="dialog" aria-modal="true" aria-label="记录详情" onclick="event.stopPropagation()">' +
            '<div class="rc-top">' +
              '<span class="pill">' + tm.icon + ' ' + esc(tm.label) + '</span>' +
              '<span class="pill">项目：' + esc(rec.project) + '</span>' +
              '<span class="grow"></span>' +
              '<button type="button" class="btn sm" data-act="close-modal" aria-label="关闭详情">✕</button>' +
            '</div>' +
            '<h3 style="margin:8px 0 8px;font-size:16px">' + esc(rec.title) + '</h3>' +
            provenanceBar(rec, src) +
            '<div style="font-size:12.5px;color:var(--text2);white-space:pre-wrap;line-height:1.65;margin:10px 0">' + esc(rec.body || rec.sum) + '</div>' +
            (rec.diff
              ? '<div class="diff-box"><div class="diff-file">回写预览（' + esc(rec.diff.file) + '）</div>' +
                '<div class="diff-old">- ' + esc(rec.diff.before) + '</div>' +
                '<div class="diff-new">+ ' + esc(rec.diff.after) + '</div></div>'
              : "") +
            '<div class="rc-acts" style="margin-top:12px">' + renderActionButtons(rec) + '</div>' +
          '</div>' +
        '</div>';
        return;
      }
    }
    if (st.newViewModalOpen) {
      host.innerHTML = '<div class="modal-ov" data-act="close-modal">' +
        '<div class="modal-card" style="width:420px" role="dialog" aria-modal="true" aria-label="新建数据驱动视图" onclick="event.stopPropagation()">' +
          '<h3 style="margin:0 0 10px;font-size:15px">＋ 新建数据驱动视图</h3>' +
          '<div style="display:flex;flex-direction:column;gap:8px">' +
            '<label style="font-size:12px">视图名称<input id="newViewName" autocomplete="off" placeholder="例如：高优项目 Inbox / 发版跟踪…" style="margin-top:4px;width:100%;height:32px;border-radius:6px;border:1px solid var(--border);background:rgba(0,0,0,.35);padding:0 9px" /></label>' +
            '<label style="font-size:12px">按 Schema 实体类型筛选<select id="newViewType" style="margin-top:4px;width:100%;height:32px;border-radius:6px;border:1px solid var(--border);padding:0 8px">' +
              st.schema.types.map((t) => '<option value="' + esc(t.key) + '">' + t.icon + ' ' + esc(t.label) + ' (' + esc(t.key) + ')</option>').join("") +
            '</select></label>' +
            '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px">' +
              '<button type="button" class="btn" data-act="close-modal">取消</button>' +
              '<button type="button" class="btn primary" id="saveNewViewBtn" data-act="save-new-view">创建视图</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
      return;
    }
    host.innerHTML = "";
  }

  function renderAudit(st) {
    const host = document.getElementById("auditHost");
    if (!st.auditOpen) { host.innerHTML = ""; return; }
    host.innerHTML = '<div class="audit-drawer" id="auditDrawer" role="dialog" aria-label="审计与原文件回写链">' +
      '<div class="hd-head">' +
        '<b style="font-size:13px">📜 审计 (' + st.audit.length + ')</b>' +
        '<span class="grow"></span>' +
        '<button type="button" class="btn sm" data-act="toggle-audit" aria-label="关闭审计抽屉">✕</button>' +
      '</div>' +
      '<div style="flex:1;overflow-y:auto">' +
        st.audit.map((a) =>
          '<div class="audit-row">' +
            '<div style="display:flex;align-items:center;gap:8px;margin-bottom:2px">' +
              '<span class="dim mono tnum">#' + a.seq + '</span>' +
              '<b>' + esc(a.actor) + '</b>' +
              '<span class="pill" style="font-size:10px">' + esc(a.action) + '</span>' +
              '<span class="grow"></span>' +
              '<span class="dim mono tnum" style="font-size:10px">' + esc(a.time) + '</span>' +
            '</div>' +
            '<div class="dim" style="font-size:11px">' + esc(a.detail) + '</div>' +
          '</div>'
        ).join("") +
      '</div>' +
    '</div>';
  }

  function renderToast(st) {
    const host = document.getElementById("toastHost");
    if (!st.toast) { host.innerHTML = ""; return; }
    if (st.toast.id === lastToastId) return;
    lastToastId = st.toast.id;
    host.innerHTML = '<div class="toast">' + esc(st.toast.msg) + '</div>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (S.getState().toast && S.getState().toast.id === lastToastId) {
        S.getState().toast = null;
        host.innerHTML = "";
      }
    }, 3200);
  }

  /* ---------------- 8. 主渲染函数 ---------------- */
  function render(st) {
    const scrollMap = {};
    document.querySelectorAll("[data-scroll]").forEach((el) => {
      scrollMap[el.getAttribute("data-scroll")] = el.scrollTop;
    });
    const activeId = document.activeElement && document.activeElement.id;
    const activeVal = activeId && (activeId === "tqSearchInput" || activeId === "heroChatInput")
      ? document.activeElement.value : null;

    renderWinbar(st);
    renderWidgetsBar(st);
    document.getElementById("mainArea").innerHTML = st.stageTab === "hub" ? renderHub(st) : renderWorkspace(st);

    let layersHtml = "";
    if (st.heroDrawerOpen || st.textQuickOpen) {
      layersHtml += '<div class="layer-scrim" data-act="close-overlays" aria-hidden="true"></div>';
    }
    if (st.heroDrawerOpen) layersHtml += renderHeroDrawer(st);
    if (st.textQuickOpen) layersHtml += renderTextQuick(st);
    document.getElementById("layers").innerHTML = layersHtml;

    renderModals(st);
    renderAudit(st);
    renderToast(st);

    document.querySelectorAll("[data-scroll]").forEach((el) => {
      const k = el.getAttribute("data-scroll");
      if (scrollMap[k] != null) el.scrollTop = scrollMap[k];
    });
    if (activeId) {
      const restored = document.getElementById(activeId);
      if (restored) {
        if (activeVal != null && restored.value !== activeVal) restored.value = activeVal;
        restored.focus();
      }
    }
  }

  /* ---------------- 9. 事件委派 ---------------- */
  function handleRecordAction(recId, key) {
    const st = S.getState();
    const rec = st.records.find((r) => r.id === recId);
    if (!rec) return;
    if (key === "edit_approve") {
      editRecordId = recId;
      S.emit();
      return;
    }
    // 高风险项批准/放行强制二次确认
    if (rec.risk === "高" && (key === "approve" || key === "authorize")) {
      const armKey = "rec:" + rec.id + ":" + key;
      if (!isArmed(armKey)) {
        armAction(armKey, "高风险动作：请 5 秒内再点一次确认执行");
        return;
      }
      st.armed = null;
    }
    if (editRecordId === recId) editRecordId = null;
    S.executeAction(recId, key);
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.getAttribute("data-act");
    const st = S.getState();

    switch (act) {
      case "demo-mount": S.demoProposeAgentMount(); break;
      case "demo-text": S.demoAgentCreateText(); break;
      case "demo-gate": S.demoTriggerGate(); break;
      case "demo-reset": editRecordId = null; lastToastId = 0; S.resetAll(); break;

      case "stage-tab":
        st.stageTab = el.getAttribute("data-tab");
        S.emit();
        break;
      case "open-hub-default":
        st.stageTab = "hub";
        st.heroDrawerOpen = false;
        st.textQuickOpen = false;
        S.emit();
        break;
      case "open-note-view":
        st.stageTab = "hub";
        st.hubMode = "experience";
        st.activeViewId = "v-note";
        st.heroDrawerOpen = false;
        st.textQuickOpen = false;
        S.emit();
        break;
      case "select-view":
        st.hubMode = "experience";
        st.activeViewId = el.getAttribute("data-view");
        S.emit();
        break;
      case "select-view-hub":
        st.stageTab = "hub";
        st.hubMode = "experience";
        st.activeViewId = el.getAttribute("data-view");
        st.heroDrawerOpen = false;
        st.textQuickOpen = false;
        S.emit();
        break;
      case "hub-mode":
        st.hubMode = el.getAttribute("data-mode");
        S.emit();
        break;
      case "approval-sub":
        st.approvalSubMode = el.getAttribute("data-sub");
        S.emit();
        break;
      case "deck-skip":
        S.deckSkip();
        break;
      case "bulk-approve-low":
        if (!isArmed("bulk:low")) {
          armAction("bulk:low", "请再点一次确认批量批准低风险项（门禁与高风险不会被批量放行）");
        } else {
          S.bulkApproveLowRisk();
        }
        break;
      case "inbox-proj":
        st.inboxProjectFilter = el.getAttribute("data-proj");
        S.emit();
        break;
      case "filter-source":
        st.stageTab = "hub";
        st.hubMode = "experience";
        st.activeViewId = "v-inbox";
        st.inboxSourceFilter = el.getAttribute("data-src");
        st.inboxProjectFilter = "ALL";
        S.emit();
        break;
      case "clear-src-filter":
        st.inboxSourceFilter = "ALL";
        S.emit();
        break;
      case "select-note":
        st.selectedNoteId = el.getAttribute("data-rec");
        S.emit();
        break;
      case "note-mode":
        st.noteMode = el.getAttribute("data-mode");
        S.emit();
        break;
      case "note-dispatch-hero": {
        const note = st.records.find((r) => r.id === el.getAttribute("data-rec"));
        if (note) {
          st.heroDrawerOpen = true;
          st.activeHeroId = "steward";
          st.textQuickOpen = false;
          S.sendHeroMessage("steward", "请按 Note《" + note.title + "》的最新定调检查今日阻塞项。");
        }
        break;
      }
      case "rec-action":
        handleRecordAction(el.getAttribute("data-rec"), el.getAttribute("data-key"));
        break;
      case "confirm-edit-approve": {
        const recId = el.getAttribute("data-rec");
        const box = document.getElementById("inlineEditBox");
        const txt = box ? box.value : "";
        editRecordId = null;
        S.executeAction(recId, "edit_approve", txt);
        break;
      }
      case "cancel-edit":
        editRecordId = null;
        S.emit();
        break;
      case "peek-rec":
        st.peekRecordId = el.getAttribute("data-rec");
        S.emit();
        break;
      case "close-modal":
        st.peekRecordId = null;
        st.newViewModalOpen = false;
        S.emit();
        break;
      case "close-overlays":
        st.heroDrawerOpen = false;
        st.heroTuiLauncherOpen = false;
        st.textQuickOpen = false;
        S.emit();
        break;
      case "toggle-audit":
        st.auditOpen = !st.auditOpen;
        S.emit();
        break;
      case "open-new-view":
        st.newViewModalOpen = true;
        S.emit();
        break;
      case "save-new-view": {
        const nameEl = document.getElementById("newViewName");
        const typeEl = document.getElementById("newViewType");
        if (nameEl && typeEl) S.createCustomView(nameEl.value, typeEl.value);
        break;
      }

      // Hero 抽屉与双模式
      case "toggle-hero-drawer":
        st.heroDrawerOpen = !st.heroDrawerOpen;
        if (st.heroDrawerOpen) st.textQuickOpen = false;
        S.emit();
        break;
      case "close-hero-drawer":
        st.heroDrawerOpen = false;
        st.heroTuiLauncherOpen = false;
        S.emit();
        break;
      case "open-hero":
        st.activeHeroId = el.getAttribute("data-hero") || st.activeHeroId;
        st.heroDrawerOpen = true;
        st.textQuickOpen = false;
        S.emit();
        break;
      case "pick-hero":
        st.activeHeroId = el.getAttribute("data-hero");
        st.heroTuiLauncherOpen = false;
        S.emit();
        break;
      case "toggle-tui-launcher": {
        const h = S.getHero(st.activeHeroId);
        if (h && h.tuiBlockId) {
          st.stageTab = "workspace";
          st.heroDrawerOpen = false;
          S.showToast("已切到 " + h.name + " 的工作区 TUI 会话块");
        } else {
          st.heroTuiLauncherOpen = !st.heroTuiLauncherOpen;
          if (h) {
            st.heroTuiChip = h.provider || "pi";
            st.heroTuiModel = h.model || "";
          }
          S.emit();
        }
        break;
      }
      case "quick-tui": {
        const hid = el.getAttribute("data-hero");
        const h = S.getHero(hid);
        if (h) S.launchHeroTui(h.id, h.provider, h.model, true);
        break;
      }
      case "tui-chip":
        st.heroTuiChip = el.getAttribute("data-chip");
        S.emit();
        break;
      case "confirm-launch-tui": {
        const hid = el.getAttribute("data-hero");
        const mEl = document.getElementById("tuiModelInput");
        const cbEl = document.getElementById("tuiInjectCb");
        S.launchHeroTui(hid, st.heroTuiChip, mEl ? mEl.value : "", cbEl ? cbEl.checked : true);
        break;
      }
      case "send-hero-msg": {
        const hid = el.getAttribute("data-hero");
        const inp = document.getElementById("heroChatInput");
        if (inp && inp.value.trim()) {
          const val = inp.value;
          inp.value = "";
          S.sendHeroMessage(hid, val);
        }
        break;
      }

      // Text 极速浮窗
      case "toggle-text-quick":
        st.textQuickOpen = !st.textQuickOpen;
        if (st.textQuickOpen) st.heroDrawerOpen = false;
        S.emit();
        break;
      case "close-text-quick":
        st.textQuickOpen = false;
        S.emit();
        break;
      case "open-text-in-hub":
        st.stageTab = "hub";
        st.hubMode = "experience";
        st.activeViewId = "v-text";
        st.textQuickOpen = false;
        S.emit();
        break;
      case "send-text-to-hero": {
        const rec = st.records.find((r) => r.id === el.getAttribute("data-rec"));
        if (rec) {
          st.textQuickOpen = false;
          st.heroDrawerOpen = true;
          S.sendHeroMessage(st.activeHeroId, rec.body);
        }
        break;
      }
    }
  });

  document.addEventListener("input", (e) => {
    const st = S.getState();
    if (e.target.id === "tqSearchInput") {
      st.textQuickQuery = e.target.value;
      S.emit();
    } else if (e.target.id === "noteTextarea") {
      // 原位更新 Note 数据与左侧摘要，不重建 textarea DOM（防光标跳尾）
      const noteId = e.target.getAttribute("data-note-id");
      const rec = st.records.find((r) => r.id === noteId && r.type === "note");
      if (rec) {
        rec.body = e.target.value;
        const firstLine = String(rec.body).split("\n").map((s) => s.replace(/^#+\s*/, "").trim()).find(Boolean) || rec.title;
        rec.sum = firstLine.slice(0, 60);
        const sumEl = document.querySelector('[data-note-sum="' + noteId + '"]');
        if (sumEl) sumEl.textContent = rec.sum;
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    const st = S.getState();
    const tag = document.activeElement ? document.activeElement.tagName : "";
    const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if (e.key === "Escape") {
      if (st.peekRecordId || st.newViewModalOpen) {
        st.peekRecordId = null;
        st.newViewModalOpen = false;
        S.emit();
      } else if (st.auditOpen) {
        st.auditOpen = false;
        S.emit();
      } else if (st.heroDrawerOpen || st.textQuickOpen) {
        st.heroDrawerOpen = false;
        st.heroTuiLauncherOpen = false;
        st.textQuickOpen = false;
        S.emit();
      }
      return;
    }

    if (e.key === "Enter" && document.activeElement && document.activeElement.id === "heroChatInput") {
      const val = document.activeElement.value.trim();
      if (val) {
        document.activeElement.value = "";
        S.sendHeroMessage(st.activeHeroId, val);
      }
      return;
    }

    // 牌桌模式键盘快捷键（A 批准 / S 跳过 / R 拒绝）
    if (!inInput && st.stageTab === "hub" && st.hubMode === "experience" && st.activeViewId === "v-approval" && st.approvalSubMode === "deck" && !st.heroDrawerOpen && !st.textQuickOpen && !st.peekRecordId) {
      const pend = S.pendingApprovals();
      if (!pend.length) return;
      const top = pend[st.deckOffset % pend.length];
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        S.deckSkip();
      } else if (k === "a") {
        e.preventDefault();
        const primary = S.actionsFor(top).find((a) => a.primary);
        if (primary) handleRecordAction(top.id, primary.key);
      } else if (k === "r") {
        e.preventDefault();
        const rej = S.actionsFor(top).find((a) => a.key === "reject");
        if (rej) handleRecordAction(top.id, rej.key);
      }
    }
  });

  S.subscribe(render);
  render(S.getState());
})();
