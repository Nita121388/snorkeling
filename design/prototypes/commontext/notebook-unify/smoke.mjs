#!/usr/bin/env node
// notebook-unify 原型冒烟：无头 Chrome + CDP（复用 design-taste-frontend 的 lib，不写第二份 client）
// 用法（任意 cwd 都行）: node design/prototypes/commontext/notebook-unify/smoke.mjs
// 全部通过 exit 0；任一断言失败 exit 1。
//
// 断言分两块：
//   1) F 一框流 —— 唯一面向用户的形态，必须覆盖「零决策捕获 / 自动归属 / # 标签 / 未整理弱计数 /
//      筛选器 / 可读开关 / 回顾抽屉 / 点开编辑」。
//   2) A–E —— 内部决策参考，保留原有断言，确保没被 F 的改动打坏。

import { Browser, sleep } from "/Users/nita/.pi/agent/skills/design-taste-frontend/scripts/lib/cdp.mjs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pageUrl = "file://" + resolve(here, "index.html");

let pass = 0;
let fail = 0;
const failures = [];
function ok(cond, label) {
    if (cond) {
        pass++;
        console.log(`  ✓ ${label}`);
    } else {
        fail++;
        failures.push(label);
        console.log(`  ✕ ${label}`);
    }
}

const browser = await Browser.launch({ width: 1440, height: 900 });
const page = await browser.newPage({ width: 1440, height: 900 });

const click = (sel) =>
    page.eval((s) => {
        const el = document.querySelector(s);
        if (!el) throw new Error("missing " + s);
        el.click();
    }, sel);
const text = (sel) => page.eval((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel);
const count = (sel) => page.eval((s) => document.querySelectorAll(s).length, sel);
const fill = (sel, value) =>
    page.eval(
        (s, v) => {
            const el = document.querySelector(s);
            if (!el) throw new Error("missing " + s);
            el.value = v;
            el.dispatchEvent(new Event("input", { bubbles: true }));
        },
        sel,
        value
    );
// F 与 A–E 在两个 seg 里，统一按 data-form 找
const goForm = async (f) => {
    await click(`[data-form="${f}"]`);
    await sleep(140);
};
const st = (fn) => page.eval(fn);

try {
    await page.goto(pageUrl, { settleMs: 800 });

    console.log("— 加载与控制条 —");
    ok(page.consoleErrors.length === 0, `无 JS 异常${page.consoleErrors.length ? "：" + page.consoleErrors[0] : ""}`);
    ok((await count("#formSeg button")) === 2, "主控条 2 个视图（对比 + F）");
    ok((await count("#refSeg button")) === 5, "内部参考 5 个形态（A–E）");

    console.log("— 对比总览 —");
    ok((await count(".f-hero")) === 1, "F 是顶部推荐形态");
    ok((await count(".fcard")) === 5, "5 张 A–E 参考卡");
    ok((await count(".matrix tbody tr")) === 6, "对比矩阵 6 行");
    ok((await text(".path .step.on"))?.startsWith("F0") === true, "落地分级第一站是 F0");
    await click('.f-hero [data-form="F"]');
    await sleep(140);
    ok((await count(".f-capture")) === 1, "从推荐卡进入 F");

    console.log("— F 一框流：零决策捕获 —");
    const notes0 = await st(() => window.__protoState.notes.length);
    const untagged0 = await st(() => window.__protoState.notes.filter((n) => n.tags.length === 0).length);
    ok((await count(".f-capture textarea")) === 1, "只有一个捕获框（无归属/类型选择器）");
    ok((await count(".f-capture select")) === 0, "捕获区没有下拉：零决策");
    await fill('[data-bind="f-draft"]', "原型断言：一框流能记\n第二行保留");
    await click('[data-act="f-capture"]');
    await sleep(170);
    const notes1 = await st(() => window.__protoState.notes.length);
    ok(notes1 === notes0 + 1, `记下 +1（${notes0} → ${notes1}）`);
    const newest = await st(() => {
        const n = window.__protoState.notes[0];
        return { kind: n.scope.kind, id: n.scope.id, updated: n.updated, text: n.text };
    });
    ok(newest.kind === "session" && newest.id === "s-1", `自动归属当前所在面（${newest.kind}:${newest.id}）`);
    ok(newest.updated === "刚刚", `新条目落在「今天」桶（${newest.updated}）`);
    ok((await text(".f-gh"))?.startsWith("今天") === true, "时间流首组是「今天」");
    ok((await count(".f-stream .fnote")) >= 1, "时间流渲染出卡片");
    ok((await text(".f-capture-foot .f-auto"))?.includes("自动记到") === true, "归属以灰字元数据呈现");

    console.log("— F：# 标签自动抽取 —");
    await fill('[data-bind="f-draft"]', "原型断言 #f标签测试 正文");
    ok((await count(".f-draft-tags .chip")) === 1, "输入时 # 词即时预览成标签");
    await click('[data-act="f-capture"]');
    await sleep(170);
    const tagCap = await st(() => window.__protoState.notes[0].tags);
    ok(tagCap.includes("f标签测试"), `# 词自动成标签（${tagCap.join(",")}）`);
    const untagged1 = await st(() => window.__protoState.notes.filter((n) => n.tags.length === 0).length);
    ok(untagged1 === untagged0, "带标签捕获不增加未整理");

    console.log("— F：搜索与筛选 —");
    const allRows = await count(".f-stream .fnote");
    await fill('.f-bar [data-bind="q"]', "空格");
    await sleep(170);
    const hitRows = await count(".f-stream .fnote");
    ok(hitRows >= 1 && hitRows < allRows, `搜索收窄（${allRows} → ${hitRows}）`);
    await click('[data-act="c-clear-q"]');
    await sleep(160);
    ok((await count(".f-stream .fnote")) === allRows, "清空搜索恢复全量");
    await click('[data-act="f-filter"]');
    await sleep(140);
    ok((await count(".f-pop")) === 1, "筛选器点开才出现（不常驻左栏）");
    await click('.f-pop [data-act="f-filter-scope"][data-v="global"]');
    await sleep(160);
    const globalRows = await count(".f-stream .fnote");
    const globalMetas = await st(
        () => [...document.querySelectorAll(".f-stream .fnote .f-meta")].filter((e) => e.textContent.trim().startsWith("全局")).length
    );
    ok(globalRows > 0 && globalMetas === globalRows, `归属筛选生效且每行都是全局（${globalMetas}/${globalRows}）`);
    await click('[data-act="f-filter"]');
    await sleep(140);
    await click('.f-pop [data-act="f-filter-scope"][data-v="all"]');
    await sleep(150);

    console.log("— F：未整理弱计数与整理 —");
    const beforeTidy = await st(() => window.__protoState.notes.filter((n) => n.tags.length === 0).length);
    await click('[data-act="f-inbox"]');
    await sleep(150);
    ok((await count(".f-drawer .drow")) === beforeTidy, `未整理抽屉条目数 = 无标签数（${beforeTidy}）`);
    await click(".f-drawer .drow [data-act='add-tag']");
    await sleep(160);
    const afterTidy = await st(() => window.__protoState.notes.filter((n) => n.tags.length === 0).length);
    ok(afterTidy === beforeTidy - 1, `加标签即「整理」（${beforeTidy} → ${afterTidy}）`);
    await click('[data-act="f-inbox"]');
    await sleep(140);

    console.log("— F：可读开关与回顾 —");
    const readBefore = await st(() => window.__protoState.readable.size);
    const firstEyePressed = await st(() => document.querySelector(".fnote .eye").getAttribute("aria-pressed"));
    await click(".fnote .eye");
    await sleep(150);
    const readAfter = await st(() => window.__protoState.readable.size);
    ok(readAfter !== readBefore, `可读开关切换（${readBefore} → ${readAfter}）`);
    ok((await st(() => document.querySelector(".fnote .eye").getAttribute("aria-pressed"))) !== firstEyePressed, "可读按钮视觉状态翻转");
    await click('[data-act="f-review"]');
    await sleep(150);
    ok((await count(".f-review .f-rc")) === 3, "回顾抽屉给 3 条（系统挑的）");
    await click('[data-act="f-review"]');
    await sleep(140);
    ok((await count(".f-review")) === 0, "回顾可关闭");

    console.log("— F：点开编辑 / 改归属 / 删除 —");
    await click(".fnote .fh");
    await sleep(150);
    ok((await count(".fnote.open textarea")) === 1, "点开卡片出现正文编辑框");
    ok((await count(".fnote.open select[data-act='f-scope-change']")) === 1, "归属下拉只在点开后出现");
    await page.eval(() => {
        const sel = document.querySelector('.fnote.open select[data-act="f-scope-change"]');
        sel.value = "global";
        sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await sleep(170);
    const openScope = await st(() => {
        const id = document.querySelector(".fnote.open")?.dataset.id;
        const n = window.__protoState.notes.find((x) => x.id === id);
        return n ? n.scope.kind : null;
    });
    ok(openScope === "global", `点开后改归属生效（${openScope}）`);
    const notesBeforeDel = await st(() => window.__protoState.notes.length);
    await click(".fnote.open [data-act='f-del']");
    await sleep(170);
    const notesAfterDel = await st(() => window.__protoState.notes.length);
    ok(notesAfterDel === notesBeforeDel - 1, `删除卡片生效（${notesBeforeDel} → ${notesAfterDel}）`);

    console.log("— A 统一库（内部参考） —");
    await goForm("A");
    ok((await count(".shell-a")) === 1, "进入 A");
    ok((await count(".scope-item")) === 13, `归属树 13 项（实际 ${await count(".scope-item")}）`);
    const rowsAll = await count(".note-row");
    await click('.scope-item[data-sel="global"]');
    await sleep(140);
    const rowsGlobal = await count(".note-row");
    const globalChips = await count(".note-row .chip.scope-global");
    ok(rowsGlobal > 0 && rowsGlobal < rowsAll, `「全局」筛选生效（${rowsAll} → ${rowsGlobal}）`);
    ok(globalChips === rowsGlobal, "筛选后每行都是全局归属");

    await click('.scope-item[data-sel="all"]');
    await sleep(140);
    await click(".note-row");
    await sleep(140);
    const beforeTitle = await text(".detail-title");
    ok(!!beforeTitle, `详情渲染（${beforeTitle}）`);

    await page.eval(() => {
        const sel = document.querySelector('select[data-act="scope-change"]');
        sel.value = "global";
        sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await sleep(160);
    const detailScope = await page.eval(() => document.querySelector('select[data-act="scope-change"]').value);
    ok(detailScope === "global", `归属下拉改成全局 → select 回显 global（${detailScope}）`);
    ok((await text(".detail-pane .notice"))?.includes("全局永久留存") === true, "改全局后提示改成「永久留存」");

    console.log("— B 收件箱（内部参考） —");
    await goForm("B");
    const unreadBefore = await count(".inbox-item");
    await click('[data-act="capture"]');
    await sleep(170);
    const unreadAfter = await count(".inbox-item");
    ok(unreadAfter === unreadBefore + 1, `捕获 +1（${unreadBefore} → ${unreadAfter}）`);
    ok((await count(".toast")) >= 1, "捕获后有 toast");
    const capturedScope = await st(() => {
        const n = window.__protoState.notes[0];
        return { kind: n.scope.kind, id: n.scope.id, inbox: n.inbox };
    });
    ok(
        capturedScope.kind === "session" && capturedScope.id === "s-1" && capturedScope.inbox === true,
        `B 捕获仍按当前面归属 + 进收件箱（${capturedScope.kind}:${capturedScope.id}）`
    );

    const pendingBefore = await text('.seg button[data-v="unread"]');
    await click('[data-act="b-promote"]');
    await sleep(170);
    const pendingAfter = await text('.seg button[data-v="unread"]');
    ok(pendingBefore !== pendingAfter, `转常用后待整理数下降（${pendingBefore} → ${pendingAfter}）`);
    ok((await text(".toast:last-child"))?.includes("常用文本"), "转常用有回执");

    console.log("— C 双轨桥接（内部参考） —");
    await goForm("C");
    ok((await count(".tracks .mock-modal")) === 2, "左右两个轨道并存");
    const diffOn = await count(".diffmark");
    ok(diffOn >= 3, `差异标记可见（${diffOn} 处）`);
    await click('[data-act="c-diff"]');
    await sleep(140);
    ok((await count(".diffmark")) === 0, "关掉差异 → 0 处标记");
    await click('[data-act="c-promote"]');
    await sleep(150);
    ok((await text(".tracks section:first-child .pane-bd"))?.includes("刚从会话 Note 转存") === true, "会话 Note → 常用文本 转存可见");

    await fill('[data-bind="q"]', "空格");
    await sleep(180);
    const hitCount = await count(".hit");
    ok(hitCount >= 1 && hitCount < 7, `统一搜索过滤（命中 ${hitCount} 条）`);

    console.log("— D 贴纸墙（内部参考） —");
    await goForm("D");
    const wallCount = await count(".sticker");
    const notesCount = await st(() => window.__protoState.notes.length);
    ok(wallCount === notesCount, `贴纸墙覆盖全部笔记（${wallCount}/${notesCount}）`);
    await click('[data-act="ctx-set"][data-kind="session"]');
    await sleep(150);
    const onCount = await st(() => {
        const stt = window.__protoState;
        const inCtx = stt.notes.filter((n) => n.scope.kind === stt.ctx.kind && n.scope.id === stt.ctx.id).length;
        return { inCtx, domOn: document.querySelectorAll(".wall .sticker:not(.off)").length };
    });
    const firstOn = await st(() => {
        const s = document.querySelector(".wall .sticker");
        return { off: s.classList.contains("off"), scope: s.dataset.scope };
    });
    ok(
        firstOn.scope === "session" && !firstOn.off && onCount.domOn === onCount.inCtx,
        `切到会话面 → 会话贴纸浮到最前（非淡出 ${onCount.domOn} 张 = 当前面 ${onCount.inCtx} 张）`
    );

    await fill('[data-bind="sticker"]', "原型断言：贴纸能贴");
    await click('[data-act="d-add"]');
    await sleep(170);
    ok((await count(".sticker")) === wallCount + 1, `贴纸 +1（${wallCount} → ${await count(".sticker")}）`);
    ok((await text(".toast:last-child"))?.includes("已贴到"), "贴纸回执带归属");
    const globalBefore = await count('.wall .sticker[data-scope="global"]');
    await click('[data-act="d-detach"]');
    await sleep(160);
    const globalAfter = await count('.wall .sticker[data-scope="global"]');
    ok(globalAfter === globalBefore + 1, `「揭下来」→ 多一张全局贴纸（${globalBefore} → ${globalAfter}）`);

    console.log("— E AI 备忘流（内部参考） —");
    await goForm("E");
    const memoCount = await count(".memo");
    const notesNow = await st(() => window.__protoState.notes.length);
    ok(memoCount === notesNow, `备忘流覆盖全部笔记（${memoCount}/${notesNow}）`);
    const hitsBefore = await st(() => document.querySelectorAll(".hitrow").length);
    ok(hitsBefore >= 1, `检索预览有命中（${hitsBefore} 条）`);
    const firstReadableId = await st(() => document.querySelector('.toggle[aria-pressed="true"]').dataset.id);
    await page.eval((id) => document.querySelector(`.toggle[data-id="${id}"]`).click(), firstReadableId);
    await sleep(160);
    const hitsAfter = await st(() => document.querySelectorAll(".hitrow").length);
    ok(hitsAfter < hitsBefore, `关掉一条可读笔记 → 命中下降（${hitsBefore} → ${hitsAfter}）`);

    await click('[data-act="e-picker"]');
    await sleep(140);
    ok((await count(".picker .pi")) >= 2, "引用选择器打开");
    await click(".picker .pi[data-act='e-ref']");
    await sleep(150);
    ok((await count(".refchip")) === 1, "选中后 composer 出现 1 个引用 chip");

    console.log("— 主题与 hash 路由 —");
    await click('#themeSeg [data-theme-val="light"]');
    await sleep(140);
    const theme = await st(() => document.documentElement.dataset.theme);
    ok(theme === "light", `浅色主题生效（${theme}）`);
    const accent = await st(() => getComputedStyle(document.documentElement).getPropertyValue("--accent-color").trim());
    ok(accent === "#9e60c5", `浅色 accent 镜像 theme.scss（${accent}）`);

    console.log("— hash 直链 —");
    await page.goto(pageUrl + "#form=F", { settleMs: 700 });
    ok((await count(".f-capture")) === 1, "#form=F 直链进入一框流");
    await page.goto(pageUrl + "#form=F&ctx=agent", { settleMs: 700 });
    const ctxAgent = await st(() => window.__protoState.ctx.kind);
    ok(ctxAgent === "agent", `#ctx=agent 覆盖「当前所在」（${ctxAgent}）`);
    ok(page.consoleErrors.length === 0, "全流程无 JS 异常");
} catch (e) {
    fail++;
    failures.push("异常：" + e.message);
    console.log("  ✕ 异常：" + e.message);
} finally {
    await browser.close?.();
}

console.log(`\n${pass} PASS, ${fail} FAIL`);
if (fail) {
    console.log("失败项：\n- " + failures.join("\n- "));
    process.exit(1);
}
process.exit(0);
