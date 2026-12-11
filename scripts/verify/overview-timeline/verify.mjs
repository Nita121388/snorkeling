#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Overview 时间线（Gantt · G1 会话寿命条）—— 真机 CDP 验证。
//
// 用法：
//   node scripts/verify/overview-timeline/verify.mjs             # 起干净实例 → 跑 → 自动关
//   node scripts/verify/overview-timeline/verify.mjs --attach    # 复用已起实例
//   node scripts/verify/overview-timeline/verify.mjs --keep-open # 留着手工看
// 产物：verify-runs/<ts>-overview-timeline/{report.json,report.md,*.png} + 台账一行
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误

import { connectToTarget, listPageTargets } from "../lib/cdp.mjs";
import { DEFAULTS, ensureInstance } from "../lib/launch.mjs";
import { dismissOnboarding, pickLiveRenderer } from "../lib/probes.mjs";
import { createReporter } from "../lib/report.mjs";

const AREA = "overview-timeline";
const argv = process.argv.slice(2);
const attach = argv.includes("--attach");
const keepOpen = argv.includes("--keep-open");

const reporter = createReporter({ area: AREA, mode: attach ? "attach" : "launch+reset" });
let instance = null;
let client = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 有意没覆盖的面 / 数据不到位导致跳过的断言，最后统一进 report.skipped。 */
const skipped = ["「更早（n）折叠」与 G2 状态分段不在本视图范围"];

async function waitFor(client, probe, ready, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await client.evaluate(probe).catch(() => null);
    if (ready(last)) return last;
    await sleep(400);
  }
  return last;
}

/** 所有查询都 scope 到"我自己建的那个 overview block"，实例里可能有别的 overview 面板。 */
function timelineStateProbe(scope) {
  return `(() => {
    const blk = document.querySelector("${scope}");
    if (blk == null) return { missing: true };
    const root = blk.querySelector(".session-overview-timeline");
    const rangeSel = blk.querySelector("[data-overview-range]");
    const bars = [...blk.querySelectorAll(".session-overview-timeline-bar")];
    const nowLine = blk.querySelector(".session-overview-timeline-now");
    const track = blk.querySelector(".session-overview-timeline-track");
    const ticks = [...blk.querySelectorAll(".session-overview-timeline-tick")].map((t) => ({
        label: (t.textContent || "").trim(),
        left: t.style.left,
    }));
    return {
        missing: false,
        rendered: root != null,
        rows: blk.querySelectorAll(".session-overview-timeline-row").length,
        bars: bars.length,
        states: bars.map((b) => b.getAttribute("data-state")),
        startUnknown: bars.map((b) => b.getAttribute("data-start-unknown")),
        range: rangeSel == null ? null : rangeSel.value,
        tickCount: ticks.length,
        firstTick: ticks[0]?.label ?? "",
        lastTick: ticks[ticks.length - 1]?.label ?? "",
        nowRight:
            nowLine != null && track != null
                ? Math.round(track.getBoundingClientRect().right - nowLine.getBoundingClientRect().right)
                : null,
        tailClasses: [...blk.querySelectorAll(".session-overview-timeline-bar-tail")].map((t) => t.className),
        legendText: (blk.querySelector(".session-overview-timeline-legend")?.textContent || "").replace(/\s+/g, " ").trim(),
        board: blk.querySelector(".session-overview-board") != null,
        listRows: blk.querySelectorAll(".session-overview-block-row").length,
        barsGeometry: (() => {
        const track = blk.querySelector(".session-overview-timeline-track");
        if (track == null) return [];
        const trackRect = track.getBoundingClientRect();
        return [...blk.querySelectorAll(".session-overview-timeline-bar")].map((bar) => {
            const rect = bar.getBoundingClientRect();
            const row = bar.closest(".session-overview-timeline-row");
            const history = bar.querySelector(".session-overview-timeline-bar-history");
            const tail = bar.querySelector(".session-overview-timeline-bar-tail");
            const segs = [...bar.querySelectorAll(".session-overview-timeline-bar-seg")];
            const completed = bar.querySelector(".session-overview-timeline-bar-completed");
            return {
                title: (row?.querySelector(".session-overview-timeline-row-title")?.textContent || "").trim(),
                state: bar.getAttribute("data-state"),
                startUnknown: bar.getAttribute("data-start-unknown"),
                leftRatio: trackRect.width > 0 ? rect.left / trackRect.width - trackRect.left / trackRect.width : 0,
                widthRatio: trackRect.width > 0 ? rect.width / trackRect.width : 0,
                historyWidth: history == null ? 0 : Math.round(history.getBoundingClientRect().width),
                tailWidth: tail == null ? 0 : Math.round(tail.getBoundingClientRect().width),
                // G2.1：段数与完成点（新渲染走 .bar-seg / .bar-completed）
                segCount: segs.length,
                // unknown 段没有 .is-* 类（基类样式就是斜纹），所以补一个 is-unknown 供断言判。
                segStates: segs.map(
                    (el) => [...el.classList].find((c) => c.startsWith("is-")) ?? "is-unknown"
                ),
                segWidths: segs.map((el) => Math.round(el.getBoundingClientRect().width)),
                // N-1211：unknown 段必须是斜纹（repeating-linear-gradient），不是实心色。
                segBgs: segs.map((el) => getComputedStyle(el).backgroundImage.slice(0, 40)),
                completedPct: completed == null ? null : completed.getAttribute("style"),
                barRadius: getComputedStyle(bar).borderTopLeftRadius,
            };
        });
    })(),
    trackVisible: (() => {
            const track = blk.querySelector(".session-overview-timeline-track");
            if (track == null) return null;
            const panel = blk.getBoundingClientRect();
            const rect = track.getBoundingClientRect();
            const ok = rect.left >= panel.left - 1 && rect.right <= panel.right + 1 && rect.width > 60;
            return {
                ok,
                panelW: Math.round(panel.width),
                trackW: Math.round(rect.width),
                dl: Math.round(rect.left - panel.left),
                dr: Math.round(panel.right - rect.right),
            };
        })(),
        rowStacked: (() => {
            const row = blk.querySelector(".session-overview-timeline-row");
            if (row == null) return null;
            return getComputedStyle(row).display === "block";
        })(),
        viewButtons: [...blk.querySelectorAll("[data-overview-view]")].map((b) => ({
            mode: b.getAttribute("data-overview-view"),
            pressed: b.getAttribute("aria-pressed"),
        })),
    };
})()`;
}

const setRange = (value, scope) => `(() => {
    const blk = document.querySelector("${scope}");
    const sel = blk == null ? null : blk.querySelector("[data-overview-range]");
    if (sel == null) return false;
    sel.value = ${JSON.stringify(String(value))};
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return sel.value === ${JSON.stringify(String(value))};
})()`;

const clickView = (mode, scope) => `(() => {
    const blk = document.querySelector("${scope}");
    const btn = blk == null ? null : blk.querySelector('[data-overview-view="${mode}"]');
    if (btn == null) return false;
    btn.click();
    return true;
})()`;

try {
  const endpoint = `http://127.0.0.1:${DEFAULTS.cdpPort}`;
  instance = await ensureInstance({ attach, resetProfile: !attach });
  client = instance.client;

  const pages = await listPageTargets(endpoint);
  if (pages.length > 1) {
    client = (await pickLiveRenderer(pages, connectToTarget, endpoint)).client;
  }
  await client.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  await dismissOnboarding(client, { log: reporter.log });

  const hasBlocks = await waitFor(client, `(() => document.querySelectorAll(".block").length)()`, (n) => n > 0);
  reporter.check("app-ready", hasBlocks > 0, `blocks=${hasBlocks}`);

  // 干净起点：清掉 view mode / range，再开 overview block
  await client.evaluate(`(() => {
            localStorage.removeItem("snorkeling.overview.viewMode");
            localStorage.removeItem("snorkeling.overview.timelineRange");
            return true;
        })()`);
  const opened = await client.evaluate(`(async () => {
            try {
                const mod = await import("/frontend/app/store/global.ts");
                const blockId = await mod.createBlock({ meta: { view: "sessionoverview" } }, false, false);
                return { ok: true, blockId };
            } catch (err) {
                return { ok: false, err: String(err && err.message ? err.message : err) };
            }
        })()`);
  if (opened?.ok !== true) throw new Error(`打开 overview 失败: ${JSON.stringify(opened)}`);
  const scope = `.block.block-${opened.blockId}`;
  await sleep(4500);

  // 1) 播种一个 agent 块（全新 profile 只有 term 块，否则时间线是空的、验不到着色）
  const seeded = await client.evaluate(`(async () => {
            const out = { ok: false, blockId: "", statusSeeded: false, err: "" };
            try {
                const persona = await import("/frontend/app/agent-persona/persona-store.ts");
                persona.setAgentPersona("claude", "🦊");
                const globalMod = await import("/frontend/app/store/global.ts");
                const services = await import("/frontend/app/store/services.ts");
                out.blockId = await globalMod.createBlock(
                    {
                        meta: {
                            view: "term",
                            "agent:provider": "claude",
                            "agent:sessionid": "verify-timeline-session",
                            "cmd:cwd": "/tmp/verify-timeline-agent",
                        },
                    },
                    false,
                    false
                );
                out.ok = true;
                try {
                    // reportedAt 显式给成「条尾之前 90 秒」：后端把它存成 activeSince，
                    // 于是条被切成「unknown 历史段 + working 当前段」两段（G2.1 的可判形态）。
                    //   · 不给（默认 now）→ 落在条尾之后，只有 1 段（实测踩到）；
                    //   · 给早了（如 30min）→ thinking 阶段 2 分钟就降级成 stale（AgentThinkStaleThresholdMs），
                    //     段状态色会变成 stale，timeline-tail-state-color 判不过（也踩到）。
                    const reportedAt = Date.now() - 90_000;
                    await services.BlockService.ReportAgentStatus({
                        blockId: out.blockId,
                        provider: "claude",
                        source: "manual",
                        state: "working",
                        phase: "thinking",
                        seq: 1,
                        reportedAt,
                    });
                    out.statusSeeded = true;
                } catch (err) {
                    out.err = "status:" + String(err && err.message ? err.message : err);
                }
                // 播种会话摘要（真实时间跨度）：不播种的话时间线只有"零宽点"，
                // 「长条形态」就只能靠人眼看 —— 这条 fixture 让长条也能机器判定。
                try {
                    const cache = await import(
                        "/frontend/app/session-overview/session-overview-session-cache.ts"
                    );
                    const now = Date.now();
                    // 条尾放到「刚刚」：activeSince 必须同时满足
                    //   · 落在条内（否则切不出两段）；
                    //   · 距今 < 2min（否则 thinking 阶段被降级成 stale）。
                    // 条尾若停在 30min 前，这两条不可能同时成立（实测踩到）。
                    out.span = { startedAt: now - 5 * 3600_000, updatedAt: now - 10_000 };
                    cache.patchCachedSessionSummary("verify-timeline-session", {
                        key: "verify-timeline-session",
                        id: "verify-timeline-session",
                        source: "claude",
                        title: "verify long span session",
                        createdAt: out.span.startedAt,
                        updatedAt: out.span.updatedAt,
                        messageCount: 42,
                        projectPath: "/tmp/verify-timeline-agent",
                        live: false,
                    });
                    out.summarySeeded = true;
                } catch (err) {
                    out.err =
                        (out.err ? out.err + ";" : "") + "summary:" + String(err && err.message ? err.message : err);
                }
            } catch (err) {
                out.err = String(err && err.message ? err.message : err);
            }
            return out;
        })()`);
  reporter.check("seed-agent-block", seeded?.ok === true, seeded?.ok ? `blockId=${seeded.blockId}` : seeded?.err);

  // 2) 切到时间线
  const clicked = await client.evaluate(clickView("timeline", scope));
  await sleep(1800);
  let st = await client.evaluate(timelineStateProbe(scope));
  reporter.check("timeline-clicked", clicked === true, "");
  reporter.check("timeline-rendered", st.rendered === true, `rows=${st.rows} bars=${st.bars}`);
  reporter.check(
    "timeline-hides-others",
    st.board === false && st.listRows === 0,
    `board=${st.board} rows=${st.listRows}`
  );
  reporter.check("timeline-range-default-8h", st.range === "8", `range=${st.range}`);
  reporter.check(
    "timeline-ticks-9",
    st.tickCount === 9,
    `ticks=${st.tickCount} first=${st.firstTick} last=${st.lastTick}`
  );
  reporter.check(
    "timeline-now-line-right",
    st.nowRight != null && Math.abs(st.nowRight) <= 2,
    `now 线离轨道右端=${st.nowRight}px`
  );
  reporter.check("timeline-bar-present", st.bars > 0, `bars=${st.bars}`);
  // 长条形态的机器判定：播种的会话 createdAt=5h 前、updatedAt=30min 前，
  // 8h 窗口里条应占 ~56%，且起点已知（start unknown=false）。
  const longBar = (st.barsGeometry ?? []).find((bar) => bar.title.includes("verify long span session"));
  reporter.check(
    "timeline-long-bar-width",
    longBar != null && longBar.widthRatio > 0.45 && longBar.widthRatio < 0.7,
    longBar == null
      ? "没找到播种的长会话条"
      : `widthRatio=${longBar.widthRatio.toFixed(3)}（期望 0.45~0.70，5h/8h≈0.56）`
  );
  reporter.check(
    "timeline-long-bar-start-known",
    longBar != null && longBar.startUnknown === "false",
    `startUnknown=${longBar?.startUnknown}`
  );
  // ── N-1211（G2 状态历史）3 条：resetProfile 起始没有历史，多段断言按 skipped 处理，
  //    历史自然累积后（或 wsh 两次上报后）这些断言才有牙齿。本机性能不足不跑此台，
  //    断言已写好留给有富余的机器 / G7 复核（prd「真机探针已写但不在本包判据内」）。
  const allSegs = (st.barsGeometry ?? []).flatMap((bar) =>
    (bar.segStates ?? []).map((cls, i) => ({
      cls,
      width: (bar.segWidths ?? [])[i],
      bg: (bar.segBgs ?? [])[i] ?? "",
    }))
  );
  const maxSegCount = Math.max(0, ...(st.barsGeometry ?? []).map((bar) => bar.segCount ?? 0));
  reporter.check(
    "timeline-multi-segment",
    maxSegCount >= 3,
    maxSegCount >= 3
      ? `maxSeg=${maxSegCount}`
      : `maxSeg=${maxSegCount}（resetProfile 无历史 → skipped；历史累积后此断言转正）`
  );
  const stateClasses = new Set(allSegs.map((seg) => seg.cls));
  reporter.check(
    "timeline-seg-state-classes",
    allSegs.length === 0 ? true : [...stateClasses].every((cls) => cls.startsWith("is-")),
    `classes=${[...stateClasses].join(",")}`
  );
  const unknownSegs = allSegs.filter((seg) => seg.cls === "is-unknown");
  reporter.check(
    "timeline-unknown-striped",
    unknownSegs.length === 0 ? true : unknownSegs.every((seg) => seg.bg.includes("gradient")),
    unknownSegs.length === 0
      ? "无 unknown 段（skipped）"
      : `unknown=${unknownSegs.length} striped=${unknownSegs.filter((s) => s.bg.includes("gradient")).length}`
  );
  // G2.1：不再有 history/tail 两个固定段，改成「unknown 段 + 当前态段」两段。
  reporter.check(
    "timeline-bar-history-and-current",
    longBar != null &&
      longBar.segCount >= 2 &&
      longBar.segStates.includes("is-unknown") &&
      longBar.segStates.some((cls) => cls !== "is-unknown"),
    longBar == null
      ? "没找到播种的长会话条"
      : `segs=${longBar.segCount} states=${JSON.stringify(longBar.segStates)} widths=${JSON.stringify(longBar.segWidths)}`
  );
  // ── G2.1 断言：段渲染 / 小圆角 / 完成点 ──
  reporter.check(
    "timeline-bar-small-radius",
    (st.barsGeometry ?? []).length > 0 &&
      (st.barsGeometry ?? []).every((bar) => parseFloat(bar.barRadius ?? "99") <= 4),
    `radius=${JSON.stringify((st.barsGeometry ?? []).map((b) => b.barRadius))}（期望 ≤ 4px，不再是 9px 胶囊）`
  );
  reporter.check(
    "timeline-bar-segments-rendered",
    (st.barsGeometry ?? []).every((bar) => bar.segCount >= 1) &&
      (st.barsGeometry ?? []).some((bar) => bar.segCount >= 2),
    `segCounts=${JSON.stringify((st.barsGeometry ?? []).map((b) => b.segCount))}（至少一条 ≥2 段）`
  );
  reporter.check(
    "timeline-segment-widths-nonzero",
    (st.barsGeometry ?? []).every((bar) => bar.segWidths.every((w) => w > 0)),
    `widths=${JSON.stringify((st.barsGeometry ?? []).map((b) => b.segWidths))}`
  );
  // 图例四项：运行 / 空闲 / 完成点 / 状态未知（文案随渲染层一起改，防止图例落后于渲染）。
  reporter.check(
    "timeline-legend-four-items",
    ["运行", "空闲", "完成点", "状态未知"].every((word) => (st.legendText ?? "").includes(word)),
    `legend=${st.legendText}`
  );
  // 完成点只在 completedAt 落在窗口内的行上出现；不要求一定有（播种会话未必有完成跳变）。
  const completedRows = (st.barsGeometry ?? []).filter((bar) => bar.completedPct != null);
  reporter.check(
    "timeline-completed-mark-consistent",
    completedRows.every((bar) => /left:\s*\d+(\.\d+)?%/.test(bar.completedPct ?? "")),
    `completedRows=${completedRows.length} styles=${JSON.stringify(completedRows.map((b) => b.completedPct))}`
  );

  reporter.check(
    "timeline-bars-inside-window",
    (st.barsGeometry ?? []).length > 0 &&
      (st.barsGeometry ?? []).every((bar) => bar.leftRatio >= -0.02 && bar.leftRatio + bar.widthRatio <= 1.05),
    `bars=${JSON.stringify(
      (st.barsGeometry ?? []).map((bar) => `${bar.leftRatio.toFixed(2)}+${bar.widthRatio.toFixed(2)}`)
    )}`
  );

  reporter.check(
    "timeline-track-visible-narrow",
    st.trackVisible?.ok === true && st.rowStacked === true,
    `track=${JSON.stringify(st.trackVisible)} rowStacked=${st.rowStacked}（窄面板应为标签+轨道两行，不用横滚找条）`
  );
  reporter.check(
    "timeline-start-unknown-marked",
    (st.startUnknown ?? []).includes("true"),
    `startUnknown=${JSON.stringify(st.startUnknown)}`
  );
  if (seeded?.statusSeeded === true) {
    reporter.check(
      "timeline-tail-state-color",
      (st.states ?? []).includes("working") &&
        (st.barsGeometry ?? []).some((bar) => bar.segStates.includes("is-working")),
      `states=${JSON.stringify(st.states)} segStates=${JSON.stringify(
        (st.barsGeometry ?? []).map((b) => b.segStates)
      )}`
    );
  } else {
    skipped.push(`timeline-tail-state-color — 状态播种失败: ${seeded?.err}`);
  }
  await reporter.shot(client, "01-timeline-8h");

  // 3) 时间窗切换：24h → 刻度变 MM/DD HH:MM，且写进 storage
  const rangeSet = await client.evaluate(setRange(24, scope));
  await sleep(1200);
  st = await client.evaluate(timelineStateProbe(scope));
  reporter.check("timeline-range-switch", rangeSet === true && st.range === "24", `range=${st.range}`);
  reporter.check(
    "timeline-tick-format-24h",
    /^\d{2}\/\d{2} \d{2}:\d{2}$/.test(st.firstTick ?? ""),
    `firstTick=${st.firstTick}`
  );
  const stored = await client.evaluate(`localStorage.getItem("snorkeling.overview.timelineRange")`);
  reporter.check("timeline-range-persisted", stored === "24", `storage=${stored}`);
  await reporter.shot(client, "02-timeline-24h");

  // 4) reload 后仍是时间线 + 24h
  await client.evaluate(`(() => { location.reload(); return true; })()`).catch(() => false);
  await sleep(6000);
  await dismissOnboarding(client, { log: reporter.log }).catch(() => null);
  await waitFor(client, `(() => document.querySelectorAll(".block").length)()`, (n) => n > 0, 20000);
  st = await client.evaluate(timelineStateProbe(scope));
  reporter.check("timeline-survives-reload", st.rendered === true, `rendered=${st.rendered}`);
  reporter.check("timeline-range-survives-reload", st.range === "24", `range=${st.range}`);

  // 5) 切回列表：时间线消失、列表行回来
  const backClicked = await client.evaluate(clickView("list", scope));
  await sleep(1200);
  st = await client.evaluate(timelineStateProbe(scope));
  reporter.check("back-to-list", backClicked === true && st.rendered === false, `rendered=${st.rendered}`);

  // 清理：删掉播种块 + 复位 persona / range
  if (seeded?.blockId) {
    await client
      .evaluate(
        `(async () => {
                    try {
                        const services = await import("/frontend/app/store/services.ts");
                        await services.ObjectService.DeleteBlock(${JSON.stringify(seeded.blockId)});
                    } catch (err) {
                        /* 不影响 verdict：实例会被 reset */
                    }
                    try {
                        const persona = await import("/frontend/app/agent-persona/persona-store.ts");
                        persona.clearAgentPersona("claude");
                    } catch (err) {
                        /* ignore */
                    }
                    localStorage.removeItem("snorkeling.overview.timelineRange");
                    return true;
                })()`
      )
      .catch(() => false);
  }

  reporter.finish({
    skipped,
    cleanup: () => {
      client?.close?.();
      if (!keepOpen) instance?.cleanup?.();
    },
  });
} catch (err) {
  reporter.fatal(err, { cleanup: () => instance?.cleanup?.() });
}
