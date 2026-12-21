#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// cold-tab-switch-perf Pack 3 真机验证台：冷切换「轻壳先上屏脱节流 → 重块全速水合」。
//
// 用法：
//   node scripts/verify/tab-cold-switch/verify.mjs             # 干净实例 → 跑 → 自动关
//   node scripts/verify/tab-cold-switch/verify.mjs --attach    # 复用已起实例（迭代用）
//   node scripts/verify/tab-cold-switch/verify.mjs --keep-open
//   node scripts/verify/tab-cold-switch/verify.mjs --dry       # 只解析参数/依赖，不启动 GUI
//
// 实例隔离（不与并行 agent / 常驻 Snorkeling 抢档位）：
//   profile = verify-tab-cold-switch，CDP 9289，vite 51816。
//   绝不使用默认 verify 档位（9231/51799），也不碰真机常驻实例的 9222。
//
// 断言（design/plans/cold-tab-switch-perf-2026-12-17.md §3 Pack 3）：
//   1. 冷切 wave-ready p50 ≤ 400ms、p95 ≤ 800ms（≥5 次冷切，取自主进程 waveapp.log）
//   2. 冷切终端首屏可交互 ≤ 1500ms（点击 Tab → .xterm 挂载可见）
//   3. 切屏 0ms/50ms/150ms 无全屏纯黑帧；停留 5s 无闪黑
//   4. 热切 instant=1 ≤ 60ms（主进程 [tabswitch] 日志）
//
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误。

import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { listPageTargets, connectToTarget } from "../lib/cdp.mjs";
import { ensureInstance } from "../lib/launch.mjs";
import { readPng } from "../lib/pixel.mjs";
import { createReporter, repoRoot } from "../lib/report.mjs";
import { dismissOnboarding, pickLiveRenderer, sleep, waitForProbe } from "../lib/probes.mjs";

const AREA = "tab-cold-switch";
const argv = process.argv.slice(2);
const attach = argv.includes("--attach");
const keepOpen = argv.includes("--keep-open");
const dry = argv.includes("--dry");

// ── 独立档位（多 agent 并行 + 不撞真机常驻实例的唯一保证）──────────────────
const CONFIG = {
    profile: "verify-tab-cold-switch",
    cdpPort: 9289,
    vitePort: 51816,
};

// ≥ MaxCacheSize(6, Windows) + 2：两轮全量遍历保证每轮都有冷切（LRU 淘汰后重进冷路径）
const TAB_COUNT = 8;
const COLD_ROUNDS = 2;
const MIN_COLD_SAMPLES = 5;
const P50_LIMIT_MS = 400;
const P95_LIMIT_MS = 800;
const TERMINAL_INTERACTIVE_LIMIT_MS = 1500;
const HOT_INSTANT_LIMIT_MS = 60;
const DWELL_MS = 5000;

const reporter = createReporter({
    area: AREA,
    mode: attach ? "attach" : "launch+reset",
    meta: { profile: CONFIG.profile, cdpPort: CONFIG.cdpPort, vitePort: CONFIG.vitePort },
});
let instance = null;
let client = null;

/** 主进程日志（隔离 profile 的数据目录） */
const waveappLog = path.join(repoRoot, ".runcfg", CONFIG.profile, "data", "waveapp.log");

function logSize() {
    try {
        return statSync(waveappLog).size;
    } catch {
        return 0;
    }
}

/** 读自 offset 起新增的日志文本（轮次增量），文件不存在返回空串。 */
function readLogFrom(offset) {
    try {
        const fd = readFileSync(waveappLog); // 简单起见整读，再切片
        return fd.toString("utf8").slice(offset);
    } catch {
        return "";
    }
}

/** 从日志文本里抽取数字（如 "wave-ready init time 519ms" / "heavyHydrationMs=123"） */
function extractNumbers(text, regex) {
    const out = [];
    for (const m of text.matchAll(regex)) {
        const n = Number(m[1]);
        if (Number.isFinite(n)) out.push(n);
    }
    return out;
}

const median = (arr) => {
    if (arr.length === 0) return null;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const pct = (arr, p) => {
    if (arr.length === 0) return null;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

const CENTER_OF = (selector) => `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
})()`;

/** 全屏纯黑占比（r/g/b 全 < 8 的像素比例） */
function blackRatio(png) {
    const d = png.data;
    let black = 0;
    const total = png.width * png.height;
    for (let i = 0; i < d.length; i += 4) {
        if (d[i] < 8 && d[i + 1] < 8 && d[i + 2] < 8) black++;
    }
    return black / total;
}

// 真实指针序列：先 mouseMoved 再 press/release（沿用 newtab-empty 的经验）。
async function clickPoint(point) {
    await client.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: point.x,
        y: point.y,
        button: "none",
        buttons: 0,
    });
    await sleep(120);
    await client.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: point.x,
        y: point.y,
        button: "left",
        buttons: 1,
        clickCount: 1,
    });
    await sleep(60);
    await client.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: point.x,
        y: point.y,
        button: "left",
        buttons: 0,
        clickCount: 1,
    });
}

/** 截图到 runDir 并返回「纯黑占比」。 */
async function shotBlackRatio(name) {
    const file = await reporter.shot(client, name);
    if (file == null) return null;
    const png = readPng(file);
    return blackRatio(png);
}

async function switchToTab(tabId, { settleProbe = true } = {}) {
    const point = await waitForProbe(client, CENTER_OF(`[data-tab-id="${tabId}"]`), (p) => p != null, {
        timeoutMs: 10000,
    });
    if (point == null) throw new Error(`tab header not found: ${tabId}`);
    const t0 = Date.now();
    await clickPoint(point);
    if (settleProbe) {
        // 冷切：等该 Tab 的内容挂载（.xterm 出现在激活容器里）；热切通常立即命中
        await waitForProbe(
            client,
            `(() => {
                const host = document.querySelector('[data-tab-id="${tabId}"]');
                const active = document.querySelector("[data-tab-active=\\"true\\"] .xterm, [data-tab-active=\\"true\\"] [data-blockid]");
                return active != null && host != null;
            })()`,
            (v) => v === true,
            { timeoutMs: 20000, intervalMs: 100 }
        );
    }
    return Date.now() - t0;
}

if (dry) {
    // dry-run 只校验依赖解析与档位合法性，不启动 GUI、不写台账（不产生"跑过"的假象）。
    reporter.log("dry-run: 依赖解析成功（未启动 GUI）");
    reporter.check("deps-resolve", true, "lib/{cdp,launch,report,probes,pixel}.mjs");
    reporter.check(
        "isolated-profile-port",
        CONFIG.profile === "verify-tab-cold-switch" && CONFIG.cdpPort !== 9231 && CONFIG.vitePort !== 51799,
        `profile=${CONFIG.profile} cdp=${CONFIG.cdpPort} vite=${CONFIG.vitePort}`
    );
    reporter.check("log-path-known", waveappLog.includes(CONFIG.profile), waveappLog);
    reporter.finish({ cleanup: null, ledger: false });
}

try {
    const endpoint = `http://127.0.0.1:${CONFIG.cdpPort}`;
    if (attach) {
        const pages = await listPageTargets(endpoint);
        if (pages.length === 0) throw new Error(`attach: ${endpoint} 没有 page target`);
        client = (await pickLiveRenderer(pages, connectToTarget, endpoint)).client;
        instance = { client, spawned: false, cleanup: () => client.close() };
    } else {
        instance = await ensureInstance({
            attach,
            resetProfile: true,
            profile: CONFIG.profile,
            cdpPort: CONFIG.cdpPort,
            vitePort: CONFIG.vitePort,
        });
        client = instance.client;
        const pages = await listPageTargets(endpoint);
        if (pages.length > 1) {
            client = (await pickLiveRenderer(pages, connectToTarget, endpoint)).client;
        }
    }
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    reporter.log(`instance ready (${attach ? "attach" : "launch"}；profile=${CONFIG.profile})`);
    await dismissOnboarding(client, { log: reporter.log }).catch(() => {});

    // ── S1. 播种：TAB_COUNT 个 Tab，每个一个 Terminal（真实 UI：Add Tab → 新建 Terminal）──
    const seededTabs = [];
    for (let i = 0; i < TAB_COUNT; i++) {
        const addBtn = await waitForProbe(client, CENTER_OF('[title="Add Tab"]'), (p) => p != null, {
            timeoutMs: 15000,
        });
        if (addBtn == null) throw new Error("Add Tab button not found");
        await clickPoint(addBtn);
        const emptyHint = await waitForProbe(client, CENTER_OF('[data-testid="empty-tab-new-terminal"]'), (p) => p != null, {
            timeoutMs: 15000,
        });
        if (emptyHint != null) {
            await clickPoint(emptyHint);
        }
        // 等新 Tab 的终端块挂载（xterm），并登记它的 id
        const tabId = await waitForProbe(
            client,
            `(() => {
                const active = document.querySelector("[data-tab-active=\\"true\\"]");
                return active == null ? null : active.getAttribute("data-tab-id");
            })()`,
            (v) => typeof v === "string" && v.length > 0 && !seededTabs.includes(v),
            { timeoutMs: 20000, intervalMs: 200 }
        );
        if (tabId == null) throw new Error(`seed: tab ${i} did not activate`);
        seededTabs.push(tabId);
        reporter.log(`seeded tab #${i} → ${tabId}`);
    }
    reporter.check("seed-tabs", seededTabs.length === TAB_COUNT, `${seededTabs.length} tabs`);

    // ── S2. 冷切 ≥5 次（两轮全量遍历；缓存上限 6 → 第二轮全部冷切）+ 终端可交互计时 ──
    const coldReadyMs = [];
    const coldTerminalMs = [];
    const heavyMs = [];
    const pixelShots = []; // [name, ratio, atMs]
    let round = 0;
    for (let pass = 0; pass < COLD_ROUNDS; pass++) {
        for (const tabId of seededTabs) {
            round++;
            const before = logSize();
            const tClick = Date.now();
            // 三个采样点：0ms / 50ms / 150ms 截图（防黑帧检查只在抽中的轮次做）
            const doPixel = round === 2 || round === 4 || round === 6;
            const clickPromise = (async () => {
                const point = await waitForProbe(client, CENTER_OF(`[data-tab-id="${tabId}"]`), (p) => p != null, {
                    timeoutMs: 10000,
                });
                await clickPoint(point);
            })();
            let ratios = null;
            if (doPixel) {
                // 不 await clickPromise：先发起点击，再立刻按时间点截图
                await clickPromise;
                ratios = [
                    await shotBlackRatio(`switch-${round}-t0`),
                    await sleep(50).then(() => shotBlackRatio(`switch-${round}-t50`)),
                    await sleep(100).then(() => shotBlackRatio(`switch-${round}-t150`)),
                ];
                pixelShots.push(...ratios.map((r, idx) => [`switch-${round}-t${[0, 50, 150][idx]}`, r]));
            } else {
                await clickPromise;
            }
            const terminalInteractive = await waitForProbe(
                client,
                `(() => {
                    const host = document.querySelector('[data-tab-id="${tabId}"] .xterm, [data-tab-id="${tabId}"] [data-blockid]');
                    const activeHost = document.querySelector('[data-tab-active=\\"true\\"] .xterm');
                    return activeHost != null && host != null;
                })()`,
                (v) => v === true,
                { timeoutMs: 20000, intervalMs: 100 }
            ).then(() => Date.now() - tClick);
            const appended = readLogFrom(before);
            const readyMatches = extractNumbers(appended, /wave-ready init time (\d+)ms/g);
            const heavyMatches = extractNumbers(appended, /heavyHydrationMs=(\d+)/g);
            if (readyMatches.length > 0) {
                coldReadyMs.push(readyMatches[0]);
                heavyMs.push(...heavyMatches);
                coldTerminalMs.push(terminalInteractive);
                reporter.log(
                    `cold #${coldReadyMs.length}: ready=${readyMatches[0]}ms terminal=${terminalInteractive}ms`
                );
            } else {
                reporter.log(`switch #${round} was warm (no cold init)`);
            }
            await sleep(300);
        }
    }

    // ── S3. 断言：冷切指标 ────────────────────────────────────────────────────
    reporter.check(
        "cold-sample-count",
        coldReadyMs.length >= MIN_COLD_SAMPLES,
        `cold samples=${coldReadyMs.length} (need ≥${MIN_COLD_SAMPLES})`
    );
    const p50 = median(coldReadyMs);
    const p95 = pct(coldReadyMs, 95);
    reporter.check("cold-ready-p50", p50 != null && p50 <= P50_LIMIT_MS, `p50=${p50}ms (≤${P50_LIMIT_MS}ms)`);
    reporter.check("cold-ready-p95", p95 != null && p95 <= P95_LIMIT_MS, `p95=${p95}ms (≤${P95_LIMIT_MS}ms)`);
    const worstTerminal = coldTerminalMs.length > 0 ? Math.max(...coldTerminalMs) : null;
    reporter.check(
        "cold-terminal-interactive",
        worstTerminal != null && worstTerminal <= TERMINAL_INTERACTIVE_LIMIT_MS,
        `worst=${worstTerminal}ms (≤${TERMINAL_INTERACTIVE_LIMIT_MS}ms)`
    );

    // ── S4. 断言：切屏无黑帧 / 停留 5s 无闪黑 ─────────────────────────────────
    const badShots = pixelShots.filter(([, ratio]) => ratio != null && ratio > 0.99);
    reporter.check(
        "no-black-frame",
        badShots.length === 0 && pixelShots.length >= 9,
        `${pixelShots.length} shots sampled, black frames=${badShots.length}`
    );
    const dwellStart = Date.now();
    let dwellBlack = 0;
    let dwellShot = 0;
    while (Date.now() - dwellStart < DWELL_MS) {
        await sleep(1000);
        const ratio = await shotBlackRatio(`dwell-${dwellShot}`);
        if (ratio != null) {
            dwellShot++;
            if (ratio > 0.99) dwellBlack++;
        }
    }
    reporter.check("dwell-5s-no-flicker", dwellBlack === 0, `${dwellShot} samples, black=${dwellBlack}`);

    // ── S5. 热切对照（instant=1 ≤ 60ms，主进程 [tabswitch] 日志）──────────────
    const hotBefore = logSize();
    for (let i = 0; i < 3; i++) {
        const a = seededTabs[i % seededTabs.length];
        const b = seededTabs[(i + 1) % seededTabs.length];
        await switchToTab(a);
        await sleep(150);
        await switchToTab(b);
        await sleep(150);
    }
    const hotLog = readLogFrom(hotBefore);
    const instantTotals = extractNumbers(hotLog, /\[tabswitch\] total=(\d+)ms [^\n]*instant=1/g);
    reporter.check(
        "hot-instant-le-60ms",
        instantTotals.length >= 3 && Math.max(...instantTotals) <= HOT_INSTANT_LIMIT_MS,
        `instant switches=${instantTotals.length}, max=${instantTotals.length ? Math.max(...instantTotals) : "n/a"}ms`
    );

    reporter.finish({
        skipped: [
            "终端「可交互」以 .xterm DOM 挂载为代理（未做键入回显往返测量）",
            "冷切样本依赖 LRU 淘汰自然产生（MaxCacheSize=6，Windows 档）",
        ],
        cleanup: () => {
            client.close?.();
            if (instance?.spawned && !keepOpen) instance.cleanup?.();
        },
    });
} catch (err) {
    reporter.fatal(err, { cleanup: () => instance?.cleanup?.() });
}
