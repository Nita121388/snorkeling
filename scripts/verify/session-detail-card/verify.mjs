#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 会话详情悬浮卡 agent-card 同构化 —— 真机 CDP 验证（无人值守）。
//
// 为什么要有这个台子：SessionDetailInfoCard 改成渲染 .info-card.agent-card（同一段
// CSS / 同一套类名 / 同一个 SessionNoteSection variant="hover"），判据是「悬浮时它与
// agent 卡并排看不出是两种组件」+ chip 主题化后的 computed 颜色。单测锁不住真实
// CSS 变量在主题下的解析值，只能在真机上读 computed style。
//
// 跑的链路：
//   1. 找一个真实 pi 会话 → createBlock({ view:"aisessions", "aisessions:sessionid":… })
//   2. hover 块框头 → 悬浮卡出现在 .info-card-portal
//   3. 断言（全部机器判定）：
//      · 卡片类名含 agent-card（同构骨架），定宽 340 / 圆角 9px（与 agent 卡同值）
//      · 头部有来源名 + 副行；右上角 star / expand；**无状态 chip**
//      · 标题引用块恰好 1 个、无 marquee、无 .session-detail-card-meta 裸 meta
//      · .property-list--agent 存在；Path 行有 property-list__mono + title 全路径
//      · footer（+ Add property / session id / copy）在
//      · 有色调 chip 的 computed background 不再是 Notion 硬编码浅色（#d3e5ef 等）
//
// 用法：
//   node scripts/verify/session-detail-card/verify.mjs              # 起干净实例 → 跑 → 自动关
//   node scripts/verify/session-detail-card/verify.mjs --attach     # 复用已起实例
//   node scripts/verify/session-detail-card/verify.mjs --keep-open  # 结束后留实例
//   node scripts/verify/session-detail-card/verify.mjs --dry        # 只解析依赖
//
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { connectToTarget, listPageTargets, waitFor } from "../lib/cdp.mjs";
import { ensureInstance } from "../lib/launch.mjs";
import { dismissOnboarding, hoverUntil, pickLiveRenderer, sleep } from "../lib/probes.mjs";
import { createReporter } from "../lib/report.mjs";

const AREA = "session-detail-card";
const argv = process.argv.slice(2);
const attach = argv.includes("--attach");
const keepOpen = argv.includes("--keep-open");
const dry = argv.includes("--dry");

// 独立 profile + 独立端口：不与别的 area 抢默认实例。
const PROFILE = "verify-session-detail-card";
const CDP_PORT = 9271;
const VITE_PORT = 51809;
const ENDPOINT = `http://127.0.0.1:${CDP_PORT}`;

const reporter = createReporter({
  area: AREA,
  endpoint: ENDPOINT,
  mode: attach ? "attach" : "launch+reset",
});
const { log, check, shot } = reporter;
const skipped = [];
let instance = null;

if (dry) {
  log("dry-run: 依赖解析成功（未启动 GUI）");
  check("deps-resolve", true, "lib/{cdp,launch,report,probes}.mjs");
  reporter.finish({ cleanup: null, ledger: false });
}

// ── 页面内探针 ──────────────────────────────────────────────────────────────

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

const headerCenterProbe = (blockId) => `(() => {
    const block = document.querySelector('.block[data-blockid="' + ${JSON.stringify(blockId)} + '"]');
    const header = block?.querySelector(".block-frame-default-header");
    if (header == null) return null;
    const r = header.getBoundingClientRect();
    if (r.width < 40 || r.height < 5) return null;
    return { x: Math.round(r.x + 30), y: Math.round(r.y + r.height / 2) };
})()`;

const clean = (s) => (s || "").replace(/[\u200b-\u200f\ufeff]/g, "").trim();

/** 悬浮卡快照：类名 / 几何 / 头部槽位 / 行骨架 / chip computed 颜色。 */
const cardProbe = `(() => {
    const card = document.querySelector(".info-card-portal .info-card.session-detail-card");
    if (card == null) return { present: false };
    const cs = getComputedStyle(card);
    const rect = card.getBoundingClientRect();
    const name = card.querySelector(".agent-card-name");
    const sub = card.querySelector(".agent-card-sub");
    const pathRow = card.querySelector('[data-detail-row="path"]');
    const pathVal = pathRow?.querySelector(".property-text");
    const chip = card.querySelector(".property-chip[class*='property-chip--']");
    const chipCs = chip == null ? null : {
        bg: getComputedStyle(chip).backgroundColor,
        shadow: getComputedStyle(chip).boxShadow,
        color: getComputedStyle(chip).color,
        cls: chip.className,
    };
    return {
        present: true,
        classes: card.className,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        radius: cs.borderRadius,
        name: (name?.textContent ?? "").trim(),
        sub: (sub?.textContent ?? "").replace(/\\s+/g, " ").trim(),
        statusChip: card.querySelector(".agent-status-chip, .agent-card-status-chip") != null,
        starBtn: card.querySelector(".agent-card-icon-btn.is-star") != null,
        expandBtn: card.querySelector(".agent-card-expand-btn") != null,
        titleBlocks: card.querySelectorAll(".agent-card-title-block").length,
        marquee: card.querySelector(".info-card-marquee") != null,
        bareMeta: card.querySelector(".session-detail-card-meta") != null,
        agentList: card.querySelector(".property-list--agent") != null,
        rows: [...card.querySelectorAll("[data-detail-row]")].map((el) => el.getAttribute("data-detail-row")),
        pathMono: pathVal?.classList.contains("property-list__mono") ?? false,
        pathText: (pathVal?.textContent ?? "").trim(),
        pathTitle: pathVal?.getAttribute("title") ?? "",
        footer: card.querySelector(".property-footer") != null,
        chip: chipCs,
    };
})()`;

// ── 环境助手 ────────────────────────────────────────────────────────────────

/** 取一个真实存在的 pi 会话 id（读文件首行 header.id，与后端解析口径一致）。 */
function findPiSessionId() {
  const root = path.join(process.env.HOME || process.env.USERPROFILE || "", ".pi", "agent", "sessions");
  let newest = null;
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
      if (stat == null) continue;
      if (newest == null || stat.mtimeMs > newest.mtimeMs) newest = { file: full, mtimeMs: stat.mtimeMs };
    }
  };
  walk(root);
  if (newest == null) return null;
  try {
    const header = JSON.parse(readFileSync(newest.file, "utf8").split("\n", 1)[0]);
    const id = typeof header?.id === "string" ? header.id.trim() : "";
    return id === "" ? null : { id, file: newest.file };
  } catch {
    return null;
  }
}

async function waitNewBlockId(client, before, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ids = await client.evaluate(blockIdsProbe);
    const created = ids.find((id) => !before.has(id));
    if (created != null) return created;
    await sleep(400);
  }
  return null;
}

try {
  const session = findPiSessionId();
  if (session == null) {
    reporter.fatal(new Error("no pi session found in ~/.pi/agent/sessions"), { cleanup: null });
  }
  log(`session: ${session.id}`);

  instance = await ensureInstance({
    attach,
    resetProfile: !attach,
    profile: PROFILE,
    cdpPort: CDP_PORT,
    vitePort: VITE_PORT,
  });
  let client = instance.client;
  const pages = await listPageTargets(ENDPOINT);
  if (pages.length > 1) {
    client = (await pickLiveRenderer(pages, connectToTarget, ENDPOINT)).client;
  }
  await client.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  await dismissOnboarding(client, { log });

  // 1) 建详情块（meta 与 sessionDetailBlockMeta 同构）。
  const beforeIds = new Set(await client.evaluate(blockIdsProbe));
  const created = await client.evaluate(
    createBlockJs({
      view: "aisessions",
      "frame:title": "Session Details",
      "aisessions:sessionid": session.id,
      "aisessions:sessionlistcollapsed": true,
      icon: "comments",
    })
  );
  check("block-created", created?.ok === true, JSON.stringify(created?.tried ?? created));
  const blockId = await waitNewBlockId(client, beforeIds);
  if (blockId == null) throw new Error("session detail block did not mount");
  log(`blockId: ${blockId}`);

  // 2) hover 块框头 → 悬浮卡（summary 异步到，等标题引用块出现）。
  const header = await waitFor(client, headerCenterProbe(blockId), {
    timeoutMs: 20000,
    intervalMs: 400,
    label: "block header",
  });
  if (header == null) throw new Error("block header not found");
  const card = await hoverUntil(
    client,
    { x: header.x, y: header.y },
    cardProbe,
    (snap) => snap?.present === true && snap.titleBlocks === 1,
    { tries: 16, waitMs: 700 }
  );

  check("card-open", card?.present === true, "hover 后 .info-card.session-detail-card 未出现");
  if (card?.present === true) {
    // 同构骨架：类名 / 定宽 / 圆角与 agent 卡同一组值。
    check("skeleton-agent-card", card.classes.includes("agent-card"), card.classes);
    check("width-340", card.width >= 339 && card.width <= 341, `width=${card.width}`);
    check("radius-9", card.radius === "9px", `radius=${card.radius}`);
    // 头部：来源名 + 副行；star / expand；无状态 chip。
    check("head-identity", card.name !== "" && card.sub !== "", `name="${card.name}" sub="${card.sub}"`);
    check("no-status-chip", card.statusChip === false, "会话详情卡不应有状态 chip");
    check("actions-star-expand", card.starBtn && card.expandBtn, `star=${card.starBtn} expand=${card.expandBtn}`);
    // 标题只说一遍：引用块 1 个、无 marquee、无裸 meta。
    check(
      "title-once",
      card.titleBlocks === 1 && card.marquee === false,
      `blocks=${card.titleBlocks} marquee=${card.marquee}`
    );
    check("no-bare-meta", card.bareMeta === false, ".session-detail-card-meta 不应存在");
    // 行骨架：agent 布局 + Path 行（mono + title 全路径）。
    check("agent-rows", card.agentList === true && card.rows.includes("path"), `rows=${JSON.stringify(card.rows)}`);
    check(
      "path-mono-title",
      card.pathMono === true && card.pathTitle.length > card.pathText.length,
      `mono=${card.pathMono} title="${card.pathTitle.slice(0, 40)}…" text="${card.pathText}"`
    );
    // footer（+ Add property / session id / copy）。
    check("footer", card.footer === true, ".property-footer 未渲染");
    // chip 主题化：computed 颜色不再是 Notion 硬编码浅色。
    if (card.chip == null) {
      skipped.push("chip-computed-color（本会话没有带色 tag chip，无 chip 可读）");
    } else {
      const oldHexes = ["rgb(211, 229, 239)", "rgb(219, 237, 219)", "rgb(227, 226, 224)"];
      check(
        "chip-themed",
        !oldHexes.includes(card.chip.bg) && card.chip.bg !== "rgba(0, 0, 0, 0)",
        `${card.chip.cls} bg=${card.chip.bg}`
      );
    }
    await shot(client, "01-hover-card");
  }

  skipped.push("Connection 行（本机 pi 会话无 connection，远程面靠 jsdom 用例）");
  skipped.push("AgentCardModal 放大形态（详情块无 agent 身份，弹窗身份头为已知缺口，见任务 design.md §3.4）");

  reporter.finish({
    skipped,
    cleanup: () => {
      client.close?.();
      if (instance?.spawned && !keepOpen) instance.cleanup?.();
    },
  });
} catch (err) {
  reporter.fatal(err, { cleanup: () => instance?.cleanup?.() });
}
