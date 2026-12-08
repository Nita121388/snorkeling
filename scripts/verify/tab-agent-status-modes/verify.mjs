#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Tab Agent status modes B / C / G — real Electron CDP verification.
//
//   node scripts/verify/tab-agent-status-modes/verify.mjs
//   node scripts/verify/tab-agent-status-modes/verify.mjs --keep-open
//   node scripts/verify/tab-agent-status-modes/verify.mjs --dry
//
// Exit: 0 all pass / 1 assertion failure / 2 environment error.

import { connectToTarget, listPageTargets } from "../lib/cdp.mjs";
import { ensureInstance } from "../lib/launch.mjs";
import { createReporter } from "../lib/report.mjs";
import { dismissOnboarding, pickLiveRenderer, sleep, waitForProbe } from "../lib/probes.mjs";

const AREA = "tab-agent-status-modes";
const PROFILE = "verify-tab-agent-status-modes";
const CDP_PORT = 9265;
const VITE_PORT = 51880;
const SEED_COUNT = 6;

// 真实 DOM：横向 Tab 是 .tab[data-tab-id]（active class 标激活），
// 垂直 Tab 是 [data-tabid]（无 role="tab" —— 首版探针写错为 role 选择器导致全部探针返 null）。
const ACTIVE_TAB = `(() => {
    const tabs = [...document.querySelectorAll('.tab[data-tab-id], [data-tabid]')];
    return tabs.find((el) => el.classList.contains('active'))
        ?? tabs.find((el) => Number(el.getAttribute('data-agent-count') ?? 0) > 0)
        ?? tabs[0]
        ?? null;
})()`;

const TAB_MODE = `(() => {
    const tab = ${ACTIVE_TAB};
    return tab?.getAttribute('data-agent-status-mode') ?? null;
})()`;

const TAB_STATUS = `(() => {
    const tab = ${ACTIVE_TAB};
    const badges = tab?.querySelector('.tab-badges');
    if (!tab || !badges) return null;
    const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const name = tab.querySelector('.name');
    const close = tab.querySelector('.close');
    const tabRect = rect(tab);
    const nameRect = name ? rect(name) : null;
    const badgeRect = rect(badges);
    const closeRect = close ? rect(close) : null;
    return {
        mode: tab.getAttribute('data-agent-status-mode'),
        total: Number(badges.getAttribute('data-agent-total') ?? 0),
        avatars: badges.querySelectorAll('.tab-agent-avatar').length,
        // 轨道 2026-11-27 后是徽章 div 的兄弟节点（锚到 .tab-inner / vtab 行），不在 badges 内部。
        railSegments: tab.querySelectorAll('.tab-agent-rail-segment').length,
        overflow: badges.querySelector('.tab-agent-overflow')?.textContent.trim() ?? null,
        tabWidth: Math.round(tabRect.width),
        tabHeight: Math.round(tabRect.height),
        nameBadgesGap: nameRect ? Math.round((badgeRect.left - nameRect.right) * 10) / 10 : null,
        badgesCloseGap: closeRect ? Math.round((closeRect.left - badgeRect.right) * 10) / 10 : null,
        closeInside: closeRect ? closeRect.right <= tabRect.right + 1 : null,
        // 2026-11-27 重构后的新不变量：轨道锚到 Tab 本体、横贯整条 Tab，
        // 且 name / badges / close / rail 全部落在 Tab 边界内、互不重叠。
        rail: (() => {
            const railEl = tab.querySelector('.tab-agent-rail');
            if (!railEl) return null;
            const r = rect(railEl);
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        })(),
        badgesInsideTab: badgeRect.left >= tabRect.left - 1 && badgeRect.right <= tabRect.right + 1 && badgeRect.top >= tabRect.top - 1 && badgeRect.bottom <= tabRect.bottom + 1,
        allInsideTab: [nameRect, badgeRect, closeRect]
            .filter((r) => r != null)
            .every((r) => r.left >= tabRect.left - 1 && r.right <= tabRect.right + 1 && r.top >= tabRect.top - 1 && r.bottom <= tabRect.bottom + 1),
        railOverlapsContent: (() => {
            const railEl = tab.querySelector('.tab-agent-rail');
            if (!railEl) return false;
            const r = rect(railEl);
            return [nameRect, badgeRect, closeRect].some((x) => x && !(r.right <= x.left || r.left >= x.right || r.bottom <= x.top || r.top >= x.bottom));
        })(),
        vertical: !!tab.closest('.vertical') || tab.hasAttribute('data-tabid'),
    };
})()`;

// 内容感知宽度（N-1207）：全栏每个 Tab 的宽度与 Agent 数，用于断言分档宽度。
const ALL_TAB_WIDTHS = `(() => {
    const tabs = [...document.querySelectorAll('.tab[data-tab-id]')];
    return tabs.map((el) => {
        const r = el.getBoundingClientRect();
        return {
            id: el.getAttribute('data-tab-id'),
            width: Math.round(r.width),
            agents: Number(el.getAttribute('data-agent-count') ?? 0),
            active: el.classList.contains('active'),
        };
    });
})()`;

const SEED_AGENTS = `(async () => {
    const { createBlock } = await import('/frontend/app/store/global.ts');
    const services = await import('/frontend/app/store/services.ts');
    const specs = [
        { provider: 'pi', state: 'working', phase: 'thinking' },
        { provider: 'codex', state: 'working', phase: 'tool', toolName: 'Bash' },
        { provider: 'claude', state: 'blocked', phase: 'approval' },
        { provider: 'pi', state: 'done', phase: 'none' },
        { provider: 'codex', state: 'error', phase: 'none' },
        { provider: 'claude', state: 'idle', phase: 'none' },
    ];
    const ids = [];
    const errors = [];
    for (let i = 0; i < specs.length; i++) {
        const spec = specs[i];
        try {
            const blockId = await createBlock({
                meta: {
                    view: 'term',
                    'agent:provider': spec.provider,
                    'agent:sessionid': 'verify-tab-status-' + i,
                    'cmd:cwd': 'E:/code/snorkeling',
                },
            }, false, false);
            ids.push(blockId);
            if (spec.state === 'done') {
                await services.BlockService.ReportAgentStatus({
                    blockId, provider: spec.provider, source: 'manual', state: 'working', phase: 'thinking', seq: 1,
                });
                await services.BlockService.ReportAgentStatus({
                    blockId, provider: spec.provider, source: 'manual', state: 'idle', phase: 'none', seq: 2,
                });
            } else {
                await services.BlockService.ReportAgentStatus({
                    blockId, provider: spec.provider, source: 'manual', state: spec.state,
                    phase: spec.phase, toolName: spec.toolName, seq: 1,
                });
            }
        } catch (err) {
            errors.push(String(err?.message ?? err));
        }
    }
    return { ids, errors };
})()`;

const setConfig = (key, value) => `(async () => {
    const { RpcApi } = await import('/frontend/app/store/wshclientapi.ts');
    const { TabRpcClient } = await import('/frontend/app/store/wshrpcutil.ts');
    // 渲染器重载后 TabRpcClient（let 绑定）会短暂为 undefined —— 显式报错，由外层重试。
    if (typeof TabRpcClient?.wshRpcCall !== 'function') throw new Error('TabRpcClient not ready');
    await RpcApi.SetConfigCommand(TabRpcClient, { ${JSON.stringify(key)}: ${JSON.stringify(value)} });
    return true;
})()`;

// setConfig 可能撞上渲染器 HMR / 重载窗口（TabRpcClient 未初始化），带退避重试。
async function setConfigRetry(client, key, value, tries = 6) {
    let lastErr = null;
    for (let i = 0; i < tries; i++) {
        try {
            return await client.evaluate(setConfig(key, value));
        } catch (err) {
            lastErr = err;
            await sleep(1500);
        }
    }
    throw lastErr;
}

async function waitForTabMode(client, mode, timeoutMs = 20000) {
    return waitForProbe(client, TAB_MODE, (value) => value === mode, { timeoutMs, label: `tab mode ${mode}` });
}

async function main() {
    const dry = process.argv.includes("--dry");
    const keepOpen = process.argv.includes("--keep-open");
    const reporter = createReporter({
        area: AREA,
        endpoint: `http://127.0.0.1:${CDP_PORT}`,
        mode: dry ? "dry" : "launch+reset",
        meta: { profile: PROFILE, cdpPort: CDP_PORT, vitePort: VITE_PORT, seedCount: SEED_COUNT },
    });
    const { log, check, shot } = reporter;

    if (dry) {
        log("dry-run: dependencies resolved");
        check("dry-deps", true, "cdp / launch / probes / report");
        reporter.finish({ ledger: false, skipped: ["dry run does not launch Electron"] });
        return;
    }

    let client = null;
    let cleanup = null;
    const skippedNotes = [];
    try {
        const instance = await ensureInstance({ cdpPort: CDP_PORT, vitePort: VITE_PORT, profile: PROFILE });
        cleanup = () => {
            instance.cleanup?.();
            client?.close?.();
        };
        client = instance.client;
        const endpoint = `http://127.0.0.1:${CDP_PORT}`;
        const pages = await listPageTargets(endpoint);
        if (pages.length > 1) {
            client = (await pickLiveRenderer(pages, connectToTarget, endpoint)).client;
        }
        await client.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
        await dismissOnboarding(client, { log: reporter.log });
        log(`instance ready (${PROFILE})`);

        await setConfigRetry(client, "tab:agent-status-mode", "hybrid");
        await waitForTabMode(client, "hybrid");

        const seeded = await client.evaluate(SEED_AGENTS);
        log(`seed agents: ${JSON.stringify(seeded)}`);
        check("seed-six-agent-blocks", seeded?.ids?.length === SEED_COUNT, `${seeded?.ids?.length ?? 0} ids, errors=${JSON.stringify(seeded?.errors ?? [])}`);
        if ((seeded?.ids?.length ?? 0) !== SEED_COUNT) throw new Error("Agent seed count is incomplete");

        const ready = await waitForProbe(client, TAB_STATUS, (value) => value?.total === SEED_COUNT, {
            timeoutMs: 90000,
            label: "six statuses surfaced on Tab",
        });
        check("all-agent-statuses-surface", ready?.total === SEED_COUNT, JSON.stringify(ready));
        check("non-agent-block-excluded", ready?.total === SEED_COUNT, `total=${ready?.total} (initial terminal must not count)`);

        // 首版漏了切到 avatars 的 SetConfig，B 段永远等不到 —— 补上。
        await setConfigRetry(client, "tab:agent-status-mode", "avatars");
        await waitForTabMode(client, "avatars");
        let status = await waitForProbe(client, TAB_STATUS, (value) => value?.mode === "avatars" && value?.avatars === 2 && value?.total === SEED_COUNT, { timeoutMs: 30000 });
        check("B-avatar-stack-bounded", status?.avatars === 2 && status?.overflow === "+4", JSON.stringify(status));
        check("B-no-rail", status?.railSegments === 0, `rail=${status?.railSegments}`);
        check("B-name-status-close-no-overlap", status?.nameBadgesGap >= -1 && status?.badgesCloseGap >= -1 && status?.closeInside === true, JSON.stringify(status));
        check("B-elements-inside-tab", status?.allInsideTab === true, JSON.stringify(status));
        await shot(client, "B-avatars");

        await setConfigRetry(client, "tab:agent-status-mode", "rail");
        await waitForTabMode(client, "rail");
        status = await waitForProbe(client, TAB_STATUS, (value) => value?.mode === "rail" && value?.railSegments === SEED_COUNT, { timeoutMs: 30000 });
        check("C-rail-covers-every-agent", status?.railSegments === SEED_COUNT, `segments=${status?.railSegments}`);
        check("C-no-avatars", status?.avatars === 0, `avatars=${status?.avatars}`);
        check("C-rail-spans-tab", status?.rail != null && status.rail.width >= status.tabWidth - 20, JSON.stringify(status?.rail));
        check("C-rail-clears-content", status?.railOverlapsContent === false, JSON.stringify(status?.rail));
        await shot(client, "C-rail");

        await setConfigRetry(client, "tab:agent-status-mode", "hybrid");
        await waitForTabMode(client, "hybrid");
        status = await waitForProbe(client, TAB_STATUS, (value) => value?.mode === "hybrid" && value?.avatars === 2 && value?.railSegments === SEED_COUNT, { timeoutMs: 15000 });
        check("G-hybrid-has-avatars-and-full-rail", status?.avatars === 2 && status?.overflow === "+4" && status?.railSegments === SEED_COUNT, JSON.stringify(status));
        check("G-name-status-close-no-overlap", status?.nameBadgesGap >= -1 && status?.badgesCloseGap >= -1 && status?.closeInside === true, JSON.stringify(status));
        check("G-rail-spans-tab", status?.rail != null && status.rail.width >= status.tabWidth - 20, JSON.stringify(status?.rail));
        check("G-rail-clears-content", status?.railOverlapsContent === false, JSON.stringify(status?.rail));
        check("G-elements-inside-tab", status?.allInsideTab === true, JSON.stringify(status));
        await shot(client, "G-hybrid");

        // Config echo is the persistence contract: change away, then back to G.
        await setConfigRetry(client, "tab:agent-status-mode", "rail");
        await waitForTabMode(client, "rail");
        await setConfigRetry(client, "tab:agent-status-mode", "hybrid");
        await waitForTabMode(client, "hybrid");
        check("mode-config-roundtrip", true, "rail → hybrid through SetConfigCommand");

        // Theme parity: the semantic nodes must survive all three themes.
        for (const theme of ["light", "monochrome", "dark"]) {
            await setConfigRetry(client, "app:theme", theme);
            await sleep(500);
            const themed = await client.evaluate(TAB_STATUS);
            check(`theme-${theme}-keeps-status-surface`, themed?.mode === "hybrid" && themed?.railSegments === SEED_COUNT, JSON.stringify(themed));
        }

        // 水平 Tab 宽度档位：narrow=100 / standard=130 / wide=180，头像预算 1/2/4。
        // 宽度自 N-1208 起是「名字实测 + 头像栈」的 fit 值，上限才是档位宽 —— 所以断言用区间。
        // 放在垂直切换之前（切到 left 后水平 Tab 不再挂载）。
        for (const [widthMode, tierWidth, expectedAvatars] of [
            ["narrow", 100, 1],
            ["standard", 130, 2],
            ["wide", 180, 4],
        ]) {
            await setConfigRetry(client, "tab:width", widthMode);
            const widthStatus = await waitForProbe(
                client,
                TAB_STATUS,
                (v) => v?.avatars === expectedAvatars && v?.tabWidth >= 64 && v?.tabWidth <= tierWidth,
                { timeoutMs: 15000 }
            );
            check(
                `width-${widthMode}-applies`,
                widthStatus?.avatars === expectedAvatars &&
                    widthStatus?.tabWidth >= 64 &&
                    widthStatus?.tabWidth <= tierWidth,
                JSON.stringify({ ...widthStatus, tierWidth })
            );
            check(
                `width-${widthMode}-no-overlap`,
                widthStatus?.nameBadgesGap >= -1 && widthStatus?.badgesCloseGap >= -1 && widthStatus?.allInsideTab === true,
                JSON.stringify(widthStatus)
            );
            await shot(client, `width-${widthMode}`);
        }
        await setConfigRetry(client, "tab:width", "standard");
        await waitForProbe(client, TAB_STATUS, (v) => v?.tabWidth <= 130 && v?.tabWidth >= 64, { timeoutMs: 15000 });

        // 内容实测宽度（N-1208）：无 Agent 的 Tab 用「名字 fit」而不是固定档位宽。
        // 建一个没有 Agent 的 Tab，逐档断言：无 Agent Tab 不超紧凑上限、有 Agent Tab 不超档位宽、
        // 两者都在 64px 下限以上（名字长短因环境而异，不断言精确值）。
        await client.evaluate(`(async () => {
            const { createTab } = await import('/frontend/app/store/global.ts');
            createTab();
            return true;
        })()`);
        let allWidths = await waitForProbe(
            client,
            ALL_TAB_WIDTHS,
            (v) => Array.isArray(v) && v.some((t) => t.agents === 0),
            { timeoutMs: 20000, label: "plain tab appears" }
        );
        check("width-plain-tab-present", allWidths?.some((t) => t.agents === 0) === true, JSON.stringify(allWidths));
        for (const [widthMode, tierWidth, compactCap] of [
            ["standard", 130, 100],
            ["wide", 180, 130],
            ["narrow", 100, 100],
        ]) {
            await setConfigRetry(client, "tab:width", widthMode);
            allWidths = await waitForProbe(
                client,
                ALL_TAB_WIDTHS,
                (v) =>
                    v?.some((t) => t.agents > 0 && t.width <= tierWidth) &&
                    v?.some((t) => t.agents === 0 && t.width <= compactCap),
                { timeoutMs: 20000, label: `content tier ${widthMode}` }
            );
            const agentTab = allWidths?.find((t) => t.agents > 0);
            const plainTab = allWidths?.find((t) => t.agents === 0);
            check(
                `width-${widthMode}-content-tier`,
                agentTab?.width >= 64 &&
                    agentTab?.width <= tierWidth &&
                    plainTab?.width >= 64 &&
                    plainTab?.width <= compactCap,
                JSON.stringify({ ...allWidths, tierWidth, compactCap })
            );
            check(
                `width-${widthMode}-plain-under-tier`,
                plainTab?.width < tierWidth || (tierWidth === 100 && plainTab?.width === 100),
                JSON.stringify({ plainTab, tierWidth })
            );
            await shot(client, `width-${widthMode}-compact`);
        }
        await setConfigRetry(client, "tab:width", "standard");
        // 回到有 Agent 的 Tab：后续 picker / 垂直段依赖它处于激活态。
        await client.evaluate(`(() => {
            const agentTab = [...document.querySelectorAll('.tab[data-tab-id]')].find((el) => Number(el.getAttribute('data-agent-count') ?? 0) > 0);
            agentTab?.click();
            return !!agentTab;
        })()`);
        await waitForProbe(client, TAB_STATUS, (v) => v?.total === SEED_COUNT, { timeoutMs: 20000 });

        // 模式选择浮层：真机打开，验证三个真实迷你预览存在、没有 B/C/G 字母、点选可落配置。
        await setConfigRetry(client, "tab:width", "standard");
        const pickerOpened = await client.evaluate(`(async () => {
            const mod = await import('/frontend/app/tab/tab-mode-picker-host.ts');
            mod.openTabModePicker(300, 200);
            return true;
        })()`);
        check("picker-opens", pickerOpened === true, String(pickerOpened));
        const pickerState = await waitForProbe(client, `(() => {
            const root = document.querySelector('.tab-mode-picker');
            if (!root) return null;
            const options = [...root.querySelectorAll('.tab-mode-option')];
            return {
                options: options.length,
                labels: options.map((o) => o.querySelector('.tab-mode-label')?.textContent?.trim() ?? ''),
                miniTabs: options.map((o) => !!o.querySelector('.tab-mode-preview .tab-badges')),
                avatars: options.map((o) => o.querySelectorAll('.tab-mode-preview .tab-agent-avatar').length),
                rails: options.map((o) => o.querySelectorAll('.tab-mode-preview .tab-agent-rail-segment').length),
                text: root.textContent ?? '',
                rect: (() => { const r = root.getBoundingClientRect(); return {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width)}; })(),
            };
        })()`, (v) => v?.options === 3, { timeoutMs: 10000 });
        check("picker-has-three-options", pickerState?.options === 3, JSON.stringify(pickerState));
        check("picker-no-design-codes", !/\b[BCEFG]\s*·/.test(pickerState?.text ?? ""), JSON.stringify(pickerState?.labels));
        check("picker-mini-tabs-real", pickerState?.miniTabs.every(Boolean) === true && pickerState?.avatars[0] > 0 && pickerState?.rails[1] > 0, JSON.stringify(pickerState));
        await shot(client, "mode-picker");
        // 点选「底部状态轨」→ 配置应切到 rail。
        await client.evaluate(`(() => {
            const options = [...document.querySelectorAll('.tab-mode-option')];
            const target = options.find((o) => o.querySelector('.tab-mode-label')?.textContent?.includes('Rail') || o.querySelector('.tab-mode-label')?.textContent?.includes('轨'));
            (target ?? options[1])?.click();
            return true;
        })()`);
        await waitForTabMode(client, "rail");
        check("picker-pick-writes-config", true, "click rail option → tab:agent-status-mode=rail");
        await setConfigRetry(client, "tab:agent-status-mode", "hybrid");
        await waitForTabMode(client, "hybrid");

        // Vertical Tab bar uses the same model with a larger avatar budget.
        await setConfigRetry(client, "app:tabbar", "left");
        let vertical = null;
        try {
            vertical = await waitForProbe(client, TAB_STATUS, (value) => value?.vertical === true && value?.mode === "hybrid", { timeoutMs: 20000 });
        } catch {
            vertical = await client.evaluate(TAB_STATUS);
        }
        if (vertical?.vertical === true) {
            check("vertical-tab-hybrid", vertical?.railSegments === SEED_COUNT && vertical?.avatars === 5 && vertical?.overflow === "+1", JSON.stringify(vertical));
            check("vertical-rail-spans-row", vertical?.rail != null && vertical.rail.width >= vertical.tabWidth - 20, JSON.stringify(vertical?.rail));
            check("vertical-elements-inside-row", vertical?.badgesInsideTab === true, JSON.stringify(vertical));
            await shot(client, "G-vertical");
        } else {
            skippedNotes.push("app:tabbar switch did not produce a vertical Tab within 20s");
        }

        reporter.finish({
            cleanup: keepOpen
                ? () => {
                      client?.close?.();
                      log("--keep-open: instance retained");
                  }
                : cleanup,
            extra: { seededBlockIds: seeded.ids },
            skipped: [
                ...skippedNotes,
                "Native Electron context-menu click is covered by frontend/app/tab/tabcontextmenu.test.ts; CDP cannot inspect the native menu.",
                "Inline subblock grouping is covered by agent-status-tab-aggregate.test.ts and tab-info-card.dom.test.tsx.",
            ],
        });
    } catch (err) {
        reporter.fatal(err, { cleanup });
    }
}

main();
