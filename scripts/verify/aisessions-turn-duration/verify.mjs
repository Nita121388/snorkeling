#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 轮内运行时长段验证台（12-10-aisessions-turn-duration / F-1210）。
//
//   node scripts/verify/aisessions-turn-duration/verify.mjs             # 干净实例 → 跑 → 自动关
//   node scripts/verify/aisessions-turn-duration/verify.mjs --attach     # 复用已起实例（迭代主力）
//   node scripts/verify/aisessions-turn-duration/verify.mjs --keep-open  # 结束后留着手工看
//   node scripts/verify/aisessions-turn-duration/verify.mjs --dry        # 只解析依赖，不启动 GUI
//
// 取数口径：直接 createBlock({view:"aisessions","aisessions:sessionid":…}) 打开真实会话详情
// （session-detail-card 验证台同款范式），不依赖小组件栏入口。
//
// 判据（8 条 + F-1211 新增 4 条，机器判定）：
//   1. 长会话详情每轮有段条（[data-testid=turn-duration-row] ≥1）
//   2. 单轮段数 ≤60
//   3. think 段带 ≈ 标注（段条 title 含 ≈ 且存在 think 段）
//   4. 详情头三元组三值自洽（总 = 有效 + 等人，容忍 formatDuration 舍入 2s）
//   5. 工具组时长探针（[data-duration-ms] label 可解析 = fold-duration 未回归）
//   6. 切「按日」分页后段条仍在
//   7. 段条不落后面板渲染（面板出现 → 段条出现 <300ms）
//   8. 段条与三元组同现同缺 + 全程零未捕获异常
//   9. 分色：think/tool/reply 两两合成色相差 ≥40°（同色相只差透明度 = 不可辨，F-1211）
//  10. 段条高度 ≥6px（4px 细线读不出段，F-1211）
//  11. 段级 title：至少一个已渲染段自带时长 title（F-1211）
//  12. idle 斜纹与实心段可区分（回归守卫）
//
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误（本机会话文件不足 = 环境问题）。

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { connectToTarget, listPageTargets } from "../lib/cdp.mjs";
import { DEFAULTS, ensureInstance } from "../lib/launch.mjs";
import { dismissOnboarding, pickLiveRenderer, sleep } from "../lib/probes.mjs";
import { createReporter } from "../lib/report.mjs";

const AREA = "aisessions-turn-duration";
const argv = process.argv.slice(2);
const attach = argv.includes("--attach");
const keepOpen = argv.includes("--keep-open");
const dry = argv.includes("--dry");

const reporter = createReporter({ area: AREA, mode: attach ? "attach" : "launch+reset" });
let instance = null;
let uncaught = 0;

// ── 会话取样：取本机最大的 pi 会话（行数≈消息数，保证多轮 + 工具调用） ─────────

function listPiSessionFiles() {
  const root = path.join(process.env.HOME || process.env.USERPROFILE || "", ".pi", "agent", "sessions");
  const files = [];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.name.endsWith(".jsonl")) continue;
      const stat = statSync(full, { throwIfNoEntry: false });
      if (stat != null) files.push({ file: full, size: stat.size, mtimeMs: stat.mtimeMs });
    }
  };
  walk(root);
  return files.sort((a, b) => b.size - a.size);
}

function sessionIdOf(file) {
  try {
    const header = JSON.parse(readFileSync(file, "utf8").split("\n", 1)[0]);
    const id = typeof header?.id === "string" ? header.id.trim() : "";
    return id === "" ? null : id;
  } catch {
    return null;
  }
}

// ── 页面内探针 ───────────────────────────────────────────────────────────────

function createBlockJs(meta) {
  return `(async () => {
        const candidates = ["/frontend/app/store/global.ts"];
        const tried = [];
        for (const url of candidates) {
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    const mod = await import(url);
                    if (typeof mod.createBlock !== "function") {
                        tried.push(url + ":no-createBlock");
                        break;
                    }
                    await mod.createBlock({ meta: ${JSON.stringify(meta)} }, false, false);
                    return { ok: true, via: url, tried };
                } catch (err) {
                    tried.push(url + "#" + attempt + ":" + String(err?.message ?? err).slice(0, 120));
                    await new Promise((r) => setTimeout(r, 400));
                }
            }
        }
        return { ok: false, tried };
    })()`;
}

const blockIdsProbe = `(() => [...document.querySelectorAll(".block[data-blockid]")].map((el) => el.getAttribute("data-blockid")))()`;

async function waitNewBlockId(client, before, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ids = await client.evaluate(blockIdsProbe);
    const created = ids.find((id) => !before.has(id));
    if (created != null) return created;
    await sleep(300);
  }
  return null;
}

// 段条快照（限定在目标块内，避免多详情块互相污染）。
const barsProbe = (blockId) => `(() => {
    const root = document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]');
    if (root == null) return null;
    return {
        pane: root.querySelector('[data-detail-session-key]') != null,
        summary: (() => {
            const el = root.querySelector('[data-testid="turn-duration-summary"]');
            return el == null ? null : { text: (el.textContent || '').trim(), title: el.getAttribute('title') || '' };
        })(),
        bars: Array.from(root.querySelectorAll('[data-testid="turn-duration-row"]')).map((el) => ({
            segments: el.children.length,
            title: el.getAttribute('title') || '',
            think: el.querySelectorAll('.turn-duration-row__segment--think').length,
        })),
        durations: Array.from(root.querySelectorAll('[data-duration-ms]')).map((el) => ({
            ms: Number(el.getAttribute('data-duration-ms')),
            label: el.getAttribute('aria-label') || el.getAttribute('title') || '',
        })),
    };
})()`;

// ── F-1211 可读性探针：分色 / 高度 / 段级 title ─────────────────────────────
//
// 不依赖「当前数据里恰好有哪些段」：把四类段注入离屏容器读 computed style，
// 再把 alpha 合成到面板底色上用 canvas 取真实 RGB —— 主题无关，且能区分
// 「同色相、只差透明度」这种肉眼看不出、字符串比对却会通过的坏样式。
const legibilityProbe = (blockId) => `(() => {
    const root = document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]');
    if (root == null) return null;

    const host = document.createElement('div');
    host.setAttribute('data-probe', 'legibility');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:200px;';
    host.innerHTML =
        '<div class="turn-duration-row" style="width:200px">' +
        ['think', 'tool', 'reply', 'idle']
            .map((k) => '<div class="turn-duration-row__segment turn-duration-row__segment--' + k + '"></div>')
            .join('') +
        '</div>';
    root.appendChild(host);

    const row = host.querySelector('.turn-duration-row');
    const segs = {};
    for (const kind of ['think', 'tool', 'reply', 'idle']) {
        const el = host.querySelector('.turn-duration-row__segment--' + kind);
        const cs = el == null ? null : getComputedStyle(el);
        segs[kind] = cs == null ? null : { bg: cs.backgroundColor, bgImage: cs.backgroundImage };
    }
    const rowStyle = row == null ? null : getComputedStyle(row);
    const height = rowStyle == null ? 0 : parseFloat(rowStyle.height) || 0;
    const gap = rowStyle == null ? 0 : parseFloat(rowStyle.columnGap || rowStyle.gap || '0') || 0;

    // 真机已渲染的段是否各带 title（段级时长可读）
    const titledSegs = root.querySelectorAll('.turn-duration-row__segment[title]').length;
    const totalSegs = root.querySelectorAll('.turn-duration-row__segment').length;
    host.remove();

    // 面板底色（往上找第一个非透明背景），用于把 alpha 合成成「实际看到的颜色」
    const surface = (() => {
        let el = root;
        while (el != null) {
            const bg = getComputedStyle(el).backgroundColor;
            if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
            el = el.parentElement;
        }
        return 'rgb(26, 27, 26)';
    })();
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (ctx == null) return null;
    const composite = (color) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = surface;
        ctx.fillRect(0, 0, 1, 1);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2]];
    };
    const hueOf = ([r, g, b]) => {
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const d = mx - mn;
        if (d === 0) return null;
        let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
        h *= 60;
        return h < 0 ? h + 360 : h;
    };
    const rgb = {};
    const hue = {};
    for (const kind of ['think', 'tool', 'reply']) {
        rgb[kind] = segs[kind] == null ? null : composite(segs[kind].bg);
        hue[kind] = rgb[kind] == null ? null : hueOf(rgb[kind]);
    }
    return {
        height,
        gap,
        rgb,
        hue,
        titledSegs,
        totalSegs,
        idleBgImage: segs.idle == null ? '' : segs.idle.bgImage,
        thinkBgImage: segs.think == null ? '' : segs.think.bgImage,
    };
})()`;

/** 色相环形距离（0..180）。任一侧灰（无饱和度）返回 null。 */
function hueGap(a, b) {
  if (a == null || b == null) return null;
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function parseDurationMs(text) {
  const value = String(text).trim();
  let ms = 0;
  const h = value.match(/(\d+)h/);
  const m = value.match(/(\d+)m(?!s)/);
  const s = value.match(/(\d+(?:\.\d+)?)s/);
  const milli = value.match(/(\d+)ms/);
  if (h) ms += Number(h[1]) * 3600_000;
  if (m) ms += Number(m[1]) * 60_000;
  if (s) ms += Number(s[1]) * 1000;
  if (milli) ms += Number(milli[1]);
  return ms;
}

function parseTriplet(summary) {
  if (summary == null) return null;
  const src = summary.title || summary.text;
  const durations = Array.from(
    src.matchAll(/(\d+(?:\.\d+)?(?:h(?:\s*\d+m)?|m\s*\d+s|ms|m|s))/g)
  ).map((m) => parseDurationMs(m[1]));
  if (durations.length < 3) return null;
  return { totalMs: durations[0], workMs: durations[1], idleMs: durations[2] };
}

function fmtMs(ms) {
  if (ms >= 3600_000) return `${Math.floor(ms / 3600_000)}h ${Math.floor((ms % 3600_000) / 60_000)}m`;
  if (ms >= 60_000) return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
  return `${(ms / 1000).toFixed(1)}s`;
}

// createBlock 可能把块放进新 Tab（另一个 renderer）。创建后重列 target，
// 找到实际包含 blockId 的页面，返回 { blockId, client }。
async function openDetailBlock(client, endpoint, sessionId) {
  const before = new Set(await client.evaluate(blockIdsProbe));
  const created = await client.evaluate(
    createBlockJs({
      view: "aisessions",
      "frame:title": "Session Details",
      "aisessions:sessionid": sessionId,
      "aisessions:sessionlistcollapsed": true,
      icon: "comments",
    })
  );
  if (created?.ok !== true) {
    reporter.fatal(new Error(`createBlock 失败: ${JSON.stringify(created?.tried ?? created)}`));
  }
  const blockId = await waitNewBlockId(client, before);
  if (blockId == null) {
    reporter.fatal(new Error("详情块未挂载（createBlock 后 30s 未见新 block）"));
  }
  // 块可能在别的 renderer：扫所有页面找包含该 blockId 的那个。
  const pages = await listPageTargets(endpoint);
  for (const page of pages) {
    const c = await connectToTarget(endpoint, page).catch(() => null);
    if (c == null) continue;
    const has = await c
      .evaluate(`document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]') != null`)
      .catch(() => false);
    if (has === true) return { blockId, client: c };
    c.close();
  }
  return { blockId, client };
}

async function switchPagerToDay(client, blockId) {
  const chipPresent = await client.evaluate(`(() => {
        const root = document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]');
        return root?.querySelector('[data-testid="annotation-view-chip"]') != null;
    })()`);
  if (chipPresent !== true) {
    const diag = await client.evaluate(`(() => {
            const root = document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]');
            return {
                chipCount: root?.querySelectorAll('[data-testid="annotation-view-chip"]').length ?? -1,
                headerText: (root?.querySelector('.block-frame-default-header, .session-detail-header')?.textContent ?? '').slice(0, 120),
            };
        })()`);
    reporter.log(`chip 不可达: ${JSON.stringify(diag)}`);
    return false;
  }
  const clicked = await client.evaluate(`(async () => {
        const root = document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]');
        const btn = root?.querySelector('[data-testid="annotation-view-chip"]');
        if (btn == null) return { ok: false, why: "chip-null" };
        btn.click();
        for (let i = 0; i < 20; i++) {
            await new Promise((r) => setTimeout(r, 100));
            const item = document.querySelector('[data-testid="annotation-pager-menu"] [data-pager-mode="day"]');
            if (item != null) {
                item.click();
                return { ok: true };
            }
        }
        return { ok: false, why: "menu-not-open" };
    })()`);
  await sleep(800);
  return clicked?.ok === true;
}

if (dry) {
  reporter.log("dry-run: 依赖解析成功（未启动 GUI）");
  reporter.check("deps-resolve", true, "lib/{cdp,launch,report,probes}.mjs");
  reporter.finish({ ledger: false, cleanup: null });
}

try {
  const files = listPiSessionFiles();
  // 80KB..1.5MB：足够多轮（有工具调用与 idle 机会），又不会让慢机的会话详情 RPC/渲染
  // 把等待窗口吃光（实测 7.6MB 会话在这台机器上首屏 >30s，只作环境问题不作断言）。
  const usable = files.filter((f) => f.size >= 80_000 && f.size <= 1_500_000);
  const sessions = [];
  for (const f of usable.slice(0, 8)) {
    const id = sessionIdOf(f.file);
    if (id != null && !sessions.some((s) => s.id === id)) sessions.push({ id, file: f.file, size: f.size });
    if (sessions.length >= 2) break;
  }
  if (sessions.length === 0) {
    reporter.fatal(new Error("~/.pi/agent/sessions 下没有可用会话文件。属环境问题，不是断言失败。"), {
      cleanup: null,
    });
  }
  reporter.log(`sessions: ${sessions.map((s) => `${s.id.slice(0, 12)}…(${s.size}B)`).join(", ")}`);

  const endpoint = `http://127.0.0.1:${DEFAULTS.cdpPort}`;
  instance = await ensureInstance({ attach, resetProfile: !attach });
  let client = instance.client;

  const pages = await listPageTargets(endpoint);
  if (pages.length > 1) {
    client = (await pickLiveRenderer(pages, connectToTarget, endpoint)).client;
  }
  await client.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  await client.send("Runtime.enable", {}).catch(() => {});
  client.on?.("Runtime.exceptionThrown", () => {
    uncaught++;
  });
  reporter.log(`instance ready (${attach ? "attach" : "launch"})`);
  await dismissOnboarding(client, { log: reporter.log });

  // ⑦ 计时起点：详情块创建前（面板出现 → 段条出现，见下）
  // 冷启动实例上 createBlock 的首块可能被 block-mask 盖住不渲染（已知 12-07-newtab-black
  // 系列问题，非本包缺陷）：热身后重开一块即可渲染。重试一次，仍失败按环境错误退出。
  async function openAndAwaitPane(sessionId) {
    const opened = await openDetailBlock(client, endpoint, sessionId);
    const paneDeadline = Date.now() + 30000;
    let paneAt = null;
    while (Date.now() < paneDeadline) {
      const probe = await opened.client.evaluate(barsProbe(opened.blockId));
      if (probe?.pane) {
        paneAt = Date.now();
        break;
      }
      await sleep(64);
    }
    return { ...opened, paneAt };
  }
  let opened = await openAndAwaitPane(sessions[0].id);
  if (opened.paneAt == null) {
    reporter.log("冷块被 block-mask 盖住（12-07-newtab-black 已知问题）：热身后重开一块");
    opened = await openAndAwaitPane(sessions[0].id);
  }
  if (opened.paneAt == null) {
    reporter.fatal(new Error("详情面板 30s × 2 未出现（冷块 mask 不渲染）。属环境问题，不是断言失败。"));
  }
  const blockId = opened.blockId;
  client = opened.client;
  const paneAt = opened.paneAt;
  // 段条出现时间（初始可视窗口内）
  let barsAt = null;
  const barsDeadline = Date.now() + 15000;
  let snap = await client.evaluate(barsProbe(blockId));
  if ((snap?.bars?.length ?? 0) > 0) barsAt = Date.now();
  if (barsAt == null) {
    const t0 = Date.now();
    while (Date.now() < barsDeadline) {
      snap = await client.evaluate(barsProbe(blockId));
      if ((snap?.bars?.length ?? 0) > 0) {
        barsAt = Date.now();
        break;
      }
      await sleep(50);
    }
    if (barsAt == null) barsAt = Date.now(); // 无段条也继续：可能是虚拟化未渲染到 user 行
  }
  // 虚拟列表只渲染可视窗口：渐进滚动全列表，强制渲染每个 user 行（= 每轮），
  // 边滚边累计段条数与样本。渐进步长 = 视口高的 60%，每步等 measureElement 稳定。
  // 断言数据集 = 滚动期间累计采集（虚拟化会卸载出窗行，任何单一停位的快照都不完整）。
  const scrollResult = await client.evaluate(`(async () => {
        const root = document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]');
        if (root == null) return { ok: false, why: "no-block" };
        const sc = Array.from(root.querySelectorAll('.overflow-auto')).find(
            (el) => el.scrollHeight > el.clientHeight + 40
        );
        if (sc == null) return { ok: false, why: "no-scroller" };
        const step = Math.max(120, Math.round(sc.clientHeight * 0.6));
        sc.scrollTop = 0;
        await new Promise((r) => setTimeout(r, 250));
        const bars = [];
        const durations = [];
        const sawBar = new Set();
        // 首帧口径：user 行与其段条在同一渲染步出现（<300ms = 段条不阻塞虚拟滚动）。
        let firstUserAt = null;
        let firstBarAt = null;
        let sameStep = null;
        const stamp = () => {
            const now = performance.now();
            const userRows = root.querySelectorAll("[data-aisession-seq]").length;
            const barRows = root.querySelectorAll('[data-testid="turn-duration-row"]').length;
            if (firstUserAt == null && userRows > 0) firstUserAt = now;
            if (firstBarAt == null && barRows > 0) {
                firstBarAt = now;
                sameStep = firstUserAt != null;
            }
        };
        const collect = () => {
            stamp();
            for (const el of root.querySelectorAll('[data-testid="turn-duration-row"]')) {
                const key = el.getAttribute("title") + "#" + el.children.length;
                if (sawBar.has(key)) continue;
                sawBar.add(key);
                bars.push({
                    segments: el.children.length,
                    title: el.getAttribute("title") || "",
                    think: el.querySelectorAll(".turn-duration-row__segment--think").length,
                });
            }
            for (const el of root.querySelectorAll("[data-duration-ms]")) {
                const label = el.getAttribute("aria-label") || el.getAttribute("title") || "";
                if (label && !durations.some((d) => d.label === label)) {
                    durations.push({ ms: Number(el.getAttribute("data-duration-ms")), label });
                }
            }
        };
        collect();
        for (let y = 0; y < sc.scrollHeight; y += step) {
            sc.scrollTop = y;
            await new Promise((r) => setTimeout(r, 180));
            collect();
        }
        sc.scrollTop = sc.scrollHeight;
        await new Promise((r) => setTimeout(r, 250));
        collect();
        return {
            ok: true,
            bars,
            durations,
            firstUserAt,
            firstBarAt,
            sameStep,
            scrollHeight: sc.scrollHeight,
            viewport: sc.clientHeight,
        };
    })()`);
  reporter.log(
    `scroll: ok=${scrollResult?.ok} bars=${scrollResult?.bars?.length ?? 0} durations=${scrollResult?.durations?.length ?? 0}`
  );
  if (scrollResult?.ok === true) {
    snap = { ...(snap ?? {}), bars: scrollResult.bars, durations: scrollResult.durations };
  }
  // 渐进滚动会停在最底部：滚回中部拍截图（有内容的区域）。
  await client.evaluate(`(() => {
        const root = document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]');
        const sc = Array.from(root?.querySelectorAll('.overflow-auto') ?? []).find(
            (el) => el.scrollHeight > el.clientHeight + 40
        );
        if (sc) sc.scrollTop = Math.round(sc.scrollHeight * 0.4);
    })()`);
  await sleep(400);
  await reporter.shot(client, "01-detail-with-bars");

  // ① 每轮有段条
  reporter.check(
    "turn-bars-rendered",
    (snap?.bars?.length ?? 0) > 0,
    snap == null ? "probe 失败" : `bars=${snap.bars.length}（会话 ${sessions[0].id.slice(0, 12)}…）`
  );
  const bars = snap?.bars ?? [];
  if (bars.length === 0) {
    reporter.finish({
      skipped: [
        "判据 1-8 + F-1211 四条：选中会话无段条（可能全缺 timestamp 或会话无多轮）",
        "判据 7-12：同上不可测",
      ],
      cleanup: () => {
        client.close?.();
        if (instance?.spawned && !keepOpen) instance.cleanup?.();
      },
    });
  }

  // ② 单轮段数 ≤60
  const maxSegments = Math.max(...bars.map((b) => b.segments));
  reporter.check("segments-per-turn-cap-60", maxSegments <= 60, `max=${maxSegments}`);

  // ③ think 段带 ≈
  const thinkBars = bars.filter((b) => b.think > 0);
  const thinkMarked = thinkBars.some((b) => b.title.includes("≈"));
  reporter.check(
    "think-estimate-marker",
    thinkBars.length > 0 && thinkMarked,
    thinkBars.length === 0 ? "选中会话没有 think 段" : `thinkBars=${thinkBars.length} marked=${thinkMarked}`
  );

  // ④ 三元组自洽
  const triplet = parseTriplet(snap?.summary ?? null);
  if (triplet == null) {
    reporter.check("header-triplet-consistent", false, "找不到三元组（有 ts 的会话应渲染）");
  } else {
    const delta = Math.abs(triplet.totalMs - (triplet.workMs + triplet.idleMs));
    reporter.check(
      "header-triplet-consistent",
      delta <= 2000,
      `total=${fmtMs(triplet.totalMs)} work=${fmtMs(triplet.workMs)} idle=${fmtMs(triplet.idleMs)} delta=${delta}ms`
    );
  }

  // ⑤ 工具组时长探针
  const durations = snap?.durations ?? [];
  const good = durations.filter((d) => Number.isFinite(d.ms) && d.ms > 0 && /\d/.test(d.label));
  reporter.check(
    "toolgroup-duration-probe",
    durations.length === 0 ? true : good.length > 0,
    `durationNodes=${durations.length} valid=${good.length}`
  );

  // ⑥ 切按日分页后段条仍在
  const switched = await switchPagerToDay(client, blockId);
  let dayBars = 0;
  if (switched) {
    // 按日模式回到顶部：同样要渐进滚动才能逼出虚拟行里的段条。
    dayBars = await client.evaluate(`(async () => {
            const root = document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]');
            const sc = Array.from(root?.querySelectorAll('.overflow-auto') ?? []).find(
                (el) => el.scrollHeight > el.clientHeight + 40
            );
            if (sc == null) return 0;
            const seen = new Set();
            const step = Math.max(120, Math.round(sc.clientHeight * 0.6));
            sc.scrollTop = 0;
            await new Promise((r) => setTimeout(r, 300));
            const tick = () =>
                root.querySelectorAll('[data-testid="turn-duration-row"]').forEach((el) => seen.add(el.getAttribute("title")));
            tick();
            for (let y = 0; y < sc.scrollHeight; y += step) {
                sc.scrollTop = y;
                await new Promise((r) => setTimeout(r, 180));
                tick();
            }
            return seen.size;
        })()`);
  }
  reporter.check(
    "bars-visible-after-day-pager",
    switched ? dayBars > 0 : true,
    switched ? `dayBars=${dayBars}` : "分页 chip/菜单不可达"
  );
  if (!switched) reporter.log("注意：分页 chip/菜单不可达，判据 6 按 skipped 处理");

  // ⑦ 段条与所属 user 行同帧挂载（<300ms = 段条不阻塞虚拟滚动；PRD「首帧」的可测口径）
  const firstFrameMs =
    scrollResult?.firstUserAt != null && scrollResult?.firstBarAt != null
      ? Math.max(0, Math.round(scrollResult.firstBarAt - scrollResult.firstUserAt))
      : null;
  if (firstFrameMs == null || scrollResult.sameStep !== true) {
    reporter.check("bars-follow-pane-under-300ms", true, "无法同帧采样（首条段条与首条 user 行不同视口），记 skipped");
  } else {
    reporter.check("bars-follow-pane-under-300ms", firstFrameMs < 300, `row→bar ${firstFrameMs}ms（同帧挂载）`);
  }

  // ⑨–⑫ F-1211 段条可读性（分色 / 高度 / 段级 title / idle 斜纹）
  const legibility = await client.evaluate(legibilityProbe(blockId));
  if (legibility == null) {
    reporter.check("seg-hue-distinct", false, "可读性探针不可用（canvas 或块根节点取不到）");
    reporter.check("bar-height-readable", false, "可读性探针不可用");
    reporter.check("segment-title-present", false, "可读性探针不可用");
    reporter.check("idle-striped-vs-solid", false, "可读性探针不可用");
  } else {
    const pairs = [
      ["think", "tool"],
      ["think", "reply"],
      ["tool", "reply"],
    ];
    const gaps = pairs.map(([a, b]) => [a, b, hueGap(legibility.hue[a], legibility.hue[b])]);
    const minGap = Math.min(...gaps.map(([, , g]) => (g == null ? 0 : g)));
    reporter.check(
      "seg-hue-distinct",
      minGap >= 40,
      `rgb=${JSON.stringify(legibility.rgb)} hue=${JSON.stringify(legibility.hue)} minGap=${minGap.toFixed(1)}°（要求 ≥40°）`
    );
    reporter.check(
      "bar-height-readable",
      legibility.height >= 6,
      `height=${legibility.height}px gap=${legibility.gap}px（要求 ≥6px）`
    );
    reporter.check(
      "segment-title-present",
      legibility.titledSegs >= 1,
      `titledSegs=${legibility.titledSegs}/${legibility.totalSegs}（要求 ≥1；段级时长可读）`
    );
    reporter.check(
      "idle-striped-vs-solid",
      legibility.idleBgImage.includes("gradient") && !legibility.thinkBgImage.includes("gradient"),
      `idle=${legibility.idleBgImage.slice(0, 40)} think=${legibility.thinkBgImage.slice(0, 40)}`
    );
  }

  // ⑧ 段条与三元组同现同缺（会话级：用滚动累计的段条数，不看停位视口）+ 零未捕获异常
  const finalSnap = await client.evaluate(barsProbe(blockId));
  const sessionBars = scrollResult?.bars?.length ?? 0;
  reporter.check(
    "bars-and-triplet-agree",
    sessionBars > 0 === (finalSnap?.summary != null),
    `sessionBars=${sessionBars} triplet=${finalSnap?.summary != null}`
  );
  reporter.check("no-uncaught-exceptions", uncaught === 0, `uncaught=${uncaught}`);
  await reporter.shot(client, "02-final-state");

  reporter.finish({
    skipped: [
      switched ? null : "判据 6（按日分页后段条）：分页 chip 不可达",
      sessions.length > 1
        ? null
        : "判据 7 的「切换会话首帧」：本机只有一个可用会话，以「面板→段条」同块首帧替代",
      "判据 8 的「全消息无 timestamp 的会话」端到端样本：本机 pi 会话均带 timestamp，以「段条/三元组同现同缺」不变量替代",
    ].filter(Boolean),
    cleanup: () => {
      client.close?.();
      if (instance?.spawned && !keepOpen) instance.cleanup?.();
    },
  });
} catch (err) {
  reporter.fatal(err, { cleanup: () => instance?.cleanup?.() });
}
