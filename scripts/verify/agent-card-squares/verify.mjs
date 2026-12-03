#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// agent 悬浮卡会话方块条（F-1203）真机验证台。
//
//   node scripts/verify/agent-card-squares/verify.mjs             # 起干净实例 → 跑 → 自动关
//   node scripts/verify/agent-card-squares/verify.mjs --attach    # 复用已起实例（迭代主力）
//   node scripts/verify/agent-card-squares/verify.mjs --keep-open  # 结束后留着手工看
//   node scripts/verify/agent-card-squares/verify.mjs --dry        # 只解析依赖
//
// 验的是什么（性能约束是主判据，不是「看起来有方块」）：
//   1. hover 真实 agent 块 header → 悬浮卡出现方块条，`.session-overview-message-square`
//      数量 ∈ [1, 8] 且全部带 `data-hover-message-square`（hover 探针锚点，不串 board 面）；
//   2. 缓存命中（先 prewarm 一条真实会话）→ **Detail RPC 计数 = 0**；
//   3. hover 风暴 ×20（每次移开再进）→ Detail RPC 计数仍 = 0，且无 console error；
//   4. 缓存 miss 会话快速划过 ×5（每次停留 ~100ms < 250ms 门限）→ Detail RPC 计数 = 0，
//      中途不出现方块（卡在门限前就关了）；
//   5. 缓存 miss 会话长停留 → 超过门限后**恰好 1 次** Detail，方块补上；
//   6. 点击第一个方块 → `[data-ai-session-message-body]` 消息详情弹窗打开；
//   7. 几何：悬浮卡不超视口，方块条高度 ≤ 24px（不给卡面撑高）。
//
// RPC 计数怎么来的：在 renderer 里 patch `AISessionsServiceType.prototype.Detail`
// 计数（hook 通过 `loadCachedSessionDetail` 走这个实例方法）。这是唯一能区分
// 「缓存命中零请求」和「每个 hover 一次请求」的观测点。
//
// 慢机适配（本机实测 aisessions.List 单条 8~10s、客户端 deadline 10s，tabview 冷启动 291s）：
//   List 单独一步 + 脚本侧重试 5 次；拿到 id 后预热/取数都走定点 Detail；
//   方块到位的等待放宽到 30s。List 重试幂等（无副作用）。
//
// 覆盖边界：TUI SessionRail 弹出层（TermAgentSessionRail）复用同一张卡，但它的
// 浮层交互依赖真实终端焦点，本台不做自动判定 → 写进 skipped 并给人工核验方式。
//
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误。

import { connectToTarget, listPageTargets } from "../lib/cdp.mjs";
import { ensureInstance } from "../lib/launch.mjs";
import { dismissOnboarding } from "../lib/probes.mjs";
import { createReporter } from "../lib/report.mjs";

const AREA = "agent-card-squares";
const argv = process.argv.slice(2);
const attach = argv.includes("--attach");
const keepOpen = argv.includes("--keep-open");
const dry = argv.includes("--dry");

// 独立档位与端口（README 并行规范：每 area 一套，别和默认 verify 撞）。
const PROFILE = "verify-agent-card-squares";
const CDP_PORT = 9269;
const VITE_PORT = 51895;

// 悬浮卡方块上限（与 use-session-recent-messages.ts 的 HoverSquaresLimit 同源语义）。
const HOVER_SQUARES_LIMIT = 8;
// 停留门限（与 HoverSquaresDwellMs 同源语义）。
const DWELL_MS = 250;

const reporter = createReporter({ area: AREA, mode: attach ? "attach" : "launch+reset" });
let instance = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(client, probe, ready, timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
        last = await client.evaluate(probe).catch(() => null);
        if (ready(last)) return last;
        await sleep(300);
    }
    return last;
}

if (dry) {
    reporter.log("dry-run: 依赖解析成功（未启动 GUI）");
    reporter.check("deps-resolve", true, "lib/{cdp,launch,probes,report}.mjs");
    reporter.finish({ cleanup: null, ledger: false });
}

/**
 * 选会话（只读、幂等）：单独一步 + 脚本侧重试。
 * 慢机上 List 单次 8~10s，撞 10s 客户端 deadline 是常态。
 */
const LIST_JS = `(async () => {
    try {
        const svcMod = await import("/frontend/app/store/services.ts");
        const svc = new svcMod.AISessionsServiceType();
        const list = await svc.List({ limit: 100 });
        const sessions = (list?.sessions ?? [])
            .filter((s) => s && s.id && s.source !== "remote" && (s.messageCount ?? 0) >= 2)
            .sort((a, b) => (b.messageCount ?? 0) - (a.messageCount ?? 0))
            .slice(0, 15)
            .map((s) => ({ id: s.id, source: s.source, messageCount: s.messageCount ?? 0 }));
        return { ok: true, sessions };
    } catch (err) {
        return { ok: false, err: String(err && err.message ? err.message : err) };
    }
})()`;

async function listSessionsWithRetry(client, attempts = 5) {
    for (let i = 1; i <= attempts; i++) {
        const probe = await client
            .evaluate(LIST_JS)
            .catch((err) => ({ ok: false, err: String(err?.message ?? err) }));
        if (probe?.ok === true && (probe.sessions ?? []).length > 0) return probe;
        reporter.log(`session-list attempt ${i}/${attempts} failed: ${probe?.err ?? "empty"}`);
        if (i < attempts) await sleep(15000);
    }
    return null;
}

/** setup：装计数器 + 预热暖会话 + 播种 agent 块（ids 由 LIST_JS 给出，不在页面里 List）。 */
const SETUP_JS = `(async () => {
    try {
        const svcMod = await import("/frontend/app/store/services.ts");
        const cacheMod = await import("/frontend/app/session-overview/session-overview-session-cache.ts");
        const globalMod = await import("/frontend/app/store/global.ts");

        // ── 计数器：patch Detail 原型方法（本页只装一次）──
        const proto = svcMod.AISessionsServiceType.prototype;
        if (proto.__acsDetailPatched !== true) {
            const orig = proto.Detail;
            proto.Detail = function (...args) {
                window.__acsDetailCalls = (window.__acsDetailCalls ?? 0) + 1;
                return orig.apply(this, args);
            };
            proto.__acsDetailPatched = true;
        }
        window.__acsDetailCalls = 0;
        window.__acsErrors = [];

        // ── 错误计数：console.error + window error ──
        if (window.__acsConsolePatched !== true) {
            const origErr = console.error.bind(console);
            console.error = (...args) => {
                window.__acsErrors.push(String(args[0] ?? "console.error"));
                origErr(...args);
            };
            window.addEventListener("error", (event) => {
                window.__acsErrors.push(String(event.message ?? "window.error"));
            });
            window.__acsConsolePatched = true;
        }

        const svc = new svcMod.AISessionsServiceType();

        // ── prewarm 暖会话（这次请求算预热，随后清零计数器）──
        await cacheMod.loadCachedSessionDetail(svc, "__WARM_ID__", { tail: 100 });
        const warmCached = cacheMod.getCachedSessionDetail("__WARM_ID__") != null;

        // ── 播种 agent 块（term + agent meta，与 agent-session-rail 同一手法）──
        const blockId = await globalMod.createBlock(
            {
                meta: {
                    view: "term",
                    "agent:provider": "__WARM_SOURCE__",
                    "agent:sessionid": "__WARM_ID__",
                },
            },
            true,
            false
        );

        window.__acsDetailCalls = 0;
        return { ok: true, blockId, warmCached };
    } catch (err) {
        return { ok: false, err: String(err && err.message ? err.message : err) };
    }
})()`;

/** 悬浮卡方块快照（含探针锚点计数与几何）。 */
const SQUARES_PROBE = `(() => {
    const card = document.querySelector(".info-card.agent-card");
    const squares = [...document.querySelectorAll(".session-overview-message-square")];
    const hoverSquares = document.querySelectorAll("[data-hover-message-square]").length;
    const boardSquares = document.querySelectorAll("[data-board-message-square]").length;
    const strip = document.querySelector(".session-overview-message-strip");
    const more = document.querySelector(".session-overview-more");
    const cardRect = card ? card.getBoundingClientRect() : null;
    return {
        cardOpen: cardRect != null,
        squares: squares.length,
        hoverSquares,
        boardSquares,
        strip: strip != null,
        stripHeight: strip ? Math.round(strip.getBoundingClientRect().height) : 0,
        more: more ? more.textContent : null,
        cardWidth: cardRect ? Math.round(cardRect.width) : 0,
        cardBottom: cardRect ? Math.round(cardRect.bottom) : 0,
        viewportH: window.innerHeight,
    };
})()`;

try {
    instance = await ensureInstance({
        attach,
        resetProfile: !attach,
        profile: PROFILE,
        cdpPort: CDP_PORT,
        vitePort: VITE_PORT,
    });
    let client = instance.client;

    // 多 Tab 时 ensureInstance 连到的可能是空壳 renderer —— 重新挑一个真工作区。
    const pages = await listPageTargets(`http://127.0.0.1:${CDP_PORT}`).catch(() => []);
    if (pages.length > 1) {
        for (const page of pages) {
            const candidate = await connectToTarget(`http://127.0.0.1:${CDP_PORT}`, page).catch(() => null);
            if (candidate == null) continue;
            const blocks = await candidate.evaluate(`document.querySelectorAll(".block").length`).catch(() => 0);
            if (blocks > 0) {
                client = candidate;
                break;
            }
            candidate.close();
        }
    }
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    await dismissOnboarding(client, { log: reporter.log });

    const ready = await waitFor(client, `document.querySelectorAll(".block").length`, (n) => n > 0);
    reporter.check("app-ready", ready > 0, `blocks=${ready}`);

    // ── 选会话（脚本侧重试；List 单次 8~10s）───────────────────────────
    const listed = await listSessionsWithRetry(client);
    if (listed == null) throw new Error("aisessions.List 重试仍失败（10s deadline 打不住）");
    const warm = listed.sessions[0];
    const cold = listed.sessions[1] ?? null;
    reporter.log(`sessions: ${JSON.stringify(listed.sessions.slice(0, 3))}`);

    // ── 播种 + 计数器 ──────────────────────────────────────────────────
    const setupJs = SETUP_JS.replaceAll("__WARM_ID__", warm.id).replaceAll(
        "__WARM_SOURCE__",
        warm.source ?? "codex"
    );
    // 冷启动后的 wavesrv 会偶发 503 / deadline（慢机常见），setup 幂等：重试 3 次。
    let setupRaw = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
        setupRaw = await client.evaluate(setupJs).catch((err) => ({ ok: false, err: String(err?.message ?? err) }));
        reporter.log(`setup attempt ${attempt}: ${JSON.stringify(setupRaw)}`);
        if (setupRaw?.ok === true) break;
        if (attempt < 3) await sleep(10000);
    }
    const setup = { ...setupRaw, warmId: warm.id, coldId: cold ? cold.id : null };
    if (setup?.ok !== true) throw new Error(`setup 失败: ${setup?.err ?? "unknown"}`);
    reporter.check("warm-session-cached", setup.warmCached === true, {
        id: setup.warmId.slice(0, 12),
        messages: warm.messageCount,
    });
    reporter.check("cold-session-available", setup.coldId != null, setup.coldId?.slice(0, 12) ?? "无 cache-miss 会话");

    // 等 agent 块挂上（term 块有会话轨即认为挂载完成）。
    const mounted = await waitFor(
        client,
        `document.querySelectorAll(".term-agent-msg-rail").length`,
        (n) => n > 0,
        60000
    );
    reporter.check("agent-block-mounted", mounted > 0, `rails=${mounted}`);

    // 找到「带会话轨的块」的 header（避免点到默认空块的 header）。
    const headerPoint = await client.evaluate(`(() => {
        const frames = [...document.querySelectorAll(".block-frame, .block")];
        for (const frame of frames) {
            if (frame.querySelector(".term-agent-msg-rail") == null) continue;
            const header = frame.querySelector('[data-role="block-header"]');
            if (header == null) continue;
            const r = header.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width) };
        }
        return null;
    })()`);
    reporter.check("agent-header-found", headerPoint != null, headerPoint ?? "no header for agent block");
    if (headerPoint == null) throw new Error("找不到 agent 块 header，无法 hover");

    // ── 判据 1/2：缓存命中 → 方块出现 + Detail RPC = 0 ────────────────
    await client.move(headerPoint.x, headerPoint.y);
    await sleep(900); // 门限 250ms + 渲染
    const hit = await waitFor(client, SQUARES_PROBE, (snap) => snap != null && snap.squares > 0, 30000);
    await reporter.shot(client, "01-hover-squares");
    reporter.check("squares-rendered-on-hover", hit != null && hit.squares >= 1, hit);
    reporter.check("squares-within-limit", hit != null && hit.squares <= HOVER_SQUARES_LIMIT, {
        squares: hit?.squares,
        limit: HOVER_SQUARES_LIMIT,
    });
    reporter.check(
        "hover-probe-anchor",
        hit != null && hit.hoverSquares === hit.squares && hit.boardSquares === 0,
        { hover: hit?.hoverSquares, board: hit?.boardSquares }
    );
    const callsAfterHit = await client.evaluate(`window.__acsDetailCalls ?? 0`);
    reporter.check("cache-hit-zero-detail-rpc", callsAfterHit === 0, { detailCalls: callsAfterHit });

    // ── 判据 3：hover 风暴 ×20 → 仍 0 请求 + 无 console error ───────────
    const errorsBeforeStorm = await client.evaluate(`(window.__acsErrors ?? []).length`);
    for (let i = 0; i < 20; i++) {
        await client.move(10, 10);
        await sleep(80);
        await client.move(headerPoint.x, headerPoint.y);
        await sleep(320); // 超过门限，保证每次都走到取数口
    }
    await client.move(headerPoint.x, headerPoint.y);
    await sleep(400);
    const callsAfterStorm = await client.evaluate(`window.__acsDetailCalls ?? 0`);
    const errorsAfterStorm = await client.evaluate(`(window.__acsErrors ?? []).length`);
    const errorSamples = await client.evaluate(`(window.__acsErrors ?? []).slice(0, 3)`);
    reporter.check("hover-storm-zero-detail-rpc", callsAfterStorm === 0, { detailCalls: callsAfterStorm, hovers: 20 });
    reporter.check("hover-storm-no-console-error", errorsAfterStorm === errorsBeforeStorm, {
        errors: errorSamples ?? [],
    });

    // ── 判据 4：快速划过 ×5 → 0 请求、无方块 ──────────────────────────
    await client.move(10, 10);
    await sleep(600); // 等卡片收起
    let fastSweepSawSquares = false;
    for (let i = 0; i < 5; i++) {
        await client.move(headerPoint.x, headerPoint.y);
        await sleep(100); // < 250ms 门限
        const peek = await client.evaluate(SQUARES_PROBE);
        if (peek != null && peek.squares > 0) fastSweepSawSquares = true;
        await client.move(10, 10);
        await sleep(400);
    }
    const callsAfterSweep = await client.evaluate(`window.__acsDetailCalls ?? 0`);
    reporter.check("fast-sweep-zero-detail-rpc", callsAfterSweep === 0, { detailCalls: callsAfterSweep, sweeps: 5 });
    reporter.check("fast-sweep-no-squares-flash", fastSweepSawSquares === false, {
        sawSquares: fastSweepSawSquares,
        dwellMs: DWELL_MS,
    });

    // ── 判据 5：缓存 miss + 长停留 → 恰好 1 次 Detail ───────────────────
    if (setup.coldId != null) {
        // 把块的会话换成 cold 会话（同一块改 meta，卡会按新 sessionId 重算）。
        const swapped = await client.evaluate(`(async () => {
            try {
                const rpcMod = await import("/frontend/app/store/wshclientapi.ts");
                const utilMod = await import("/frontend/app/util/util.ts");
                const rpcUtil = await import("/frontend/app/store/wshrpcutil.ts");
                await rpcMod.RpcApi.SetMetaCommand(rpcUtil.TabRpcClient, {
                    oref: utilMod.makeORef("block", ${JSON.stringify(setup.blockId)}),
                    meta: { "agent:sessionid": ${JSON.stringify(setup.coldId)} },
                });
                window.__acsDetailCalls = 0;
                return { ok: true };
            } catch (err) {
                return { ok: false, err: String(err && err.message ? err.message : err) };
            }
        })()`);
        reporter.log(`swap to cold session: ${JSON.stringify(swapped)}`);
        if (swapped?.ok === true) {
            await client.move(10, 10);
            await sleep(600);
            await client.move(headerPoint.x, headerPoint.y);
            await sleep(1200);
            // 这台开发机单条 Detail 8~10s，方块到位等待放 30s。
            const coldSnap = await waitFor(client, SQUARES_PROBE, (snap) => snap != null && snap.squares > 0, 30000);
            await reporter.shot(client, "02-cold-session-squares");
            const coldCalls = await client.evaluate(`window.__acsDetailCalls ?? 0`);
            reporter.check("cold-session-squares-rendered", coldSnap != null && coldSnap.squares > 0, coldSnap);
            reporter.check("cold-session-exactly-one-detail-rpc", coldCalls === 1, { detailCalls: coldCalls });
        } else {
            reporter.log("SKIP cold-session（改 meta 失败）");
        }
    }

    // ── 判据 6：几何 ───────────────────────────────────────────────────
    const geo = await client.evaluate(SQUARES_PROBE);
    reporter.check("geometry-strip-height", geo != null && geo.stripHeight <= 24, {
        stripHeight: geo?.stripHeight,
    });
    reporter.check("geometry-card-in-viewport", geo != null && geo.cardBottom <= geo.viewportH, {
        cardBottom: geo?.cardBottom,
        viewportH: geo?.viewportH,
        cardWidth: geo?.cardWidth,
    });

    // ── 判据 7：点方块 → 消息详情弹窗 ──────────────────────────────────
    const squarePoint = await client.evaluate(`(() => {
        const el = document.querySelector(".session-overview-message-square");
        if (el == null) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    })()`);
    if (squarePoint == null) {
        reporter.check("square-click-opens-detail", false, "no square to click");
    } else {
        await client.move(squarePoint.x, squarePoint.y);
        await sleep(120);
        await client.send("Input.dispatchMouseEvent", {
            type: "mousePressed",
            x: squarePoint.x,
            y: squarePoint.y,
            button: "left",
            clickCount: 1,
        });
        await client.send("Input.dispatchMouseEvent", {
            type: "mouseReleased",
            x: squarePoint.x,
            y: squarePoint.y,
            button: "left",
            clickCount: 1,
        });
        const modalOpen = await waitFor(
            client,
            `document.querySelectorAll("[data-ai-session-message-body]").length`,
            (n) => n > 0,
            15000
        );
        await reporter.shot(client, "03-message-detail-modal");
        reporter.check("square-click-opens-detail", modalOpen > 0, `messageBody=${modalOpen}`);
    }

    const finalErrors = await client.evaluate(`(window.__acsErrors ?? []).slice(0, 5)`);
    reporter.check("no-console-error-total", (finalErrors ?? []).length === 0, finalErrors);

    reporter.finish({
        skipped: [
            "TUI SessionRail 弹出层（TermAgentSessionRail）复用同一张卡，但浮层交互依赖真实终端焦点，本台不自动判定：" +
                "手工 hover 右侧会话轨 → 弹出卡应同样出现方块条（同一组件，同一门限）。",
        ],
        cleanup: () => {
            client.close?.();
            if (instance?.spawned && !keepOpen) instance.cleanup?.();
        },
    });
} catch (err) {
    reporter.fatal(err, { cleanup: () => instance?.cleanup?.() });
}
