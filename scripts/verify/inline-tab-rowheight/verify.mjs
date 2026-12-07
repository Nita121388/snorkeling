#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 内联 Tab（Tab 化 Block）菜单行高统一。
//
// 背景：Tab 化 Block 里有两套下拉 —— 右侧「更多」（全部 Tab）与「＋」（往组里加 Widget）。
// 它们过去各写各的行高（26 → 24 → 28），与主 Tab 栏 TabMoreMenu 的 30px 也不一致。
// 本次把 `block.scss` 的 `.inline-tab-block-dropdown-item` 与 `.inline-tab-block-addmenu-item`
// 统一到 30px。判据是"用户在真机看到的那一眼"：单测跑不到 SCSS 计算值，必须真机量。
//
//   node scripts/verify/inline-tab-rowheight/verify.mjs              # 干净实例 → 跑 → 自动关
//   node scripts/verify/inline-tab-rowheight/verify.mjs --attach     # 复用已起实例（迭代主力）
//   node scripts/verify/inline-tab-rowheight/verify.mjs --keep-open  # 结束后留着手工看
//   node scripts/verify/inline-tab-rowheight/verify.mjs --dry        # 只解析参数/依赖，不启动 GUI
//
// 判据：
//   1. seed-group                 : 三个 preview 块被并成同一组（主栏出现 3 个 `.inline-tab-block-tab`）
//   2. dropdown-open              : 点「更多」后下拉真的开出来（每个 Tab 一行）
//   3. dropdown-row-height        : 每行 getBoundingClientRect().height == 30
//   4. addmenu-row-height         : 点「＋」后每行高度 == 30（与「更多」同值）
//   5. tabsrow-height             : Tab 标签行仍是 26（本次不动它，防止顺手把紧凑度改回大行高）
//   6. dropdown-overflow-row-height: 扩充到 15 个 Tab（15×30=450 > 300px）触发纵向溢出后，每行仍 == 30 且容器 scrollHeight > clientHeight（防止缺 flex-shrink: 0 被压成 ~16px 矮条）
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误。
//
// 覆盖说明（skipped）：主 Tab 栏「更多」（tab-more-menu.tsx 的 h-[30px]）需要主栏 Tab 溢出，
// 本台不造那个场景 —— 它的行高与折叠行为由 tab-collapse-cross-renderer 覆盖；
// 键盘导航/删除（inlinetab-dropdown.tsx）由 inlinetab-dropdown.test.tsx 覆盖。

import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectToTarget, listPageTargets } from "../lib/cdp.mjs";
import { ensureInstance } from "../lib/launch.mjs";
import { createReporter } from "../lib/report.mjs";
import { dismissOnboarding, pickLiveRenderer, sleep, waitForProbe } from "../lib/probes.mjs";

const AREA = "inline-tab-rowheight";
// 独立档位 + 独占端口（README「新增一个 area」第 6 条）：避免并行 agent 抢同一个 profile。
const PROFILE = "verify-inline-tab-rowheight";
const CDP_PORT = 9337;
const VITE_PORT = 51907;
const EXPECT_ROW_HEIGHT = 30;
const EXPECT_TABSROW_HEIGHT = 26;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const FIXTURE = path.join(REPO_ROOT, "fixtures", "verify", "inline-tab-rowheight", "fixture.md");

const argv = process.argv.slice(2);
const attach = argv.includes("--attach");
const keepOpen = argv.includes("--keep-open");
const dry = argv.includes("--dry");

const reporter = createReporter({
    area: AREA,
    endpoint: `http://127.0.0.1:${CDP_PORT}`,
    mode: attach ? "attach" : "launch+reset",
    meta: { fixture: path.relative(REPO_ROOT, FIXTURE), expectRowHeight: EXPECT_ROW_HEIGHT },
});
const { log, check, shot, finish, fatal } = reporter;
let instance = null;

if (dry) {
    log("dry-run: 依赖解析成功（未启动 GUI）");
    check("deps-resolve", true, "lib/{cdp,launch,report,probes}.mjs + fixture");
    finish({ cleanup: null, ledger: false });
}

/** 三个 preview 块 → 合并成一个内联 Tab 组（走 layout model 的 MergeInlineTab，与拖拽合并同一动作）。 */
const SETUP_GROUP_JS = `(async () => {
    const g = await import("/frontend/app/store/global.ts");
    const l = await import("/frontend/layout/index.ts");
    const lm = l.getLayoutModelForStaticTab();
    if (lm == null) return { ok: false, err: "no-layout-model" };
    const file = ${JSON.stringify(FIXTURE)};
    const ids = [];
    for (let i = 0; i < 3; i++) {
        ids.push(await g.createBlock({ meta: { view: "preview", file } }, false, false));
        await new Promise((r) => setTimeout(r, 200));
    }
    const nodeOf = (bid) => lm.getNodeByBlockId(bid)?.id ?? null;
    const target = nodeOf(ids[0]);
    if (target == null) return { ok: false, err: "no-target-node", ids };
    const merged = [];
    for (const bid of ids.slice(1)) {
        const src = nodeOf(bid);
        if (src == null) { merged.push({ bid, ok: false, why: "no-node" }); continue; }
        try {
            lm.treeReducer(
                { type: l.LayoutTreeActionType.MergeInlineTab, targetNodeId: target, sourceNodeId: src },
                true
            );
            merged.push({ bid, ok: true });
        } catch (err) {
            merged.push({ bid, ok: false, why: String(err && err.message ? err.message : err) });
        }
        await new Promise((r) => setTimeout(r, 200));
    }
    return { ok: true, ids, target, merged };
})()`;

const TAB_LABEL_COUNT = `document.querySelectorAll(".inline-tab-block-tab").length`;

const OPEN_MORE_JS = `(() => {
    const btn = document.querySelector(".inline-tab-block-more-btn");
    if (btn == null) return { ok: false, err: "no-more-btn" };
    btn.click();
    return { ok: true, hiddenTrigger: getComputedStyle(btn).display === "none" };
})()`;

const DROPDOWN_ROWS_JS = `[...document.querySelectorAll(".inline-tab-block-dropdown-item")].map((e) => {
    const r = e.getBoundingClientRect();
    return {
        title: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40),
        height: Math.round(r.height * 100) / 100,
        cssHeight: getComputedStyle(e).height,
    };
})`;

const OPEN_ADD_JS = `(() => {
    const btn = document.querySelector(".inline-tab-block-addbtn");
    if (btn == null) return { ok: false, err: "no-add-btn" };
    btn.click();
    return { ok: true };
})()`;

const ADDMENU_ROWS_JS = `[...document.querySelectorAll(".inline-tab-block-addmenu-item")].map((e) => {
    const r = e.getBoundingClientRect();
    return {
        label: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40),
        height: Math.round(r.height * 100) / 100,
        cssHeight: getComputedStyle(e).height,
    };
})`;

const OVERFLOW_EXTRA_COUNT = 12;
const OVERFLOW_TOTAL_COUNT = 3 + OVERFLOW_EXTRA_COUNT;

const ADD_OVERFLOW_TABS_JS = `(async (targetNodeId) => {
    const g = await import("/frontend/app/store/global.ts");
    const l = await import("/frontend/layout/index.ts");
    const lm = l.getLayoutModelForStaticTab();
    if (lm == null) return { ok: false, err: "no-layout-model" };
    const file = ${JSON.stringify(FIXTURE)};
    const merged = [];
    for (let i = 0; i < ${OVERFLOW_EXTRA_COUNT}; i++) {
        const bid = await g.createBlock({ meta: { view: "preview", file } }, false, false);
        await new Promise((r) => setTimeout(r, 120));
        const src = lm.getNodeByBlockId(bid)?.id ?? null;
        if (src == null) { merged.push({ bid, ok: false, why: "no-node" }); continue; }
        lm.treeReducer(
            { type: l.LayoutTreeActionType.MergeInlineTab, targetNodeId, sourceNodeId: src },
            true
        );
        merged.push({ bid, ok: true });
        await new Promise((r) => setTimeout(r, 120));
    }
    return { ok: true, added: merged.filter((m) => m.ok).length };
})`;

const DROPDOWN_OVERFLOW_STATE_JS = `(() => {
    const menu = document.querySelector(".inline-tab-block-dropdown-menu");
    if (menu == null) return null;
    const rows = [...menu.querySelectorAll(".inline-tab-block-dropdown-item")].map((e) => {
        const r = e.getBoundingClientRect();
        return {
            title: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40),
            height: Math.round(r.height * 100) / 100,
        };
    });
    return {
        clientHeight: Math.round(menu.clientHeight),
        scrollHeight: Math.round(menu.scrollHeight),
        rows,
    };
})()`;

const TABSROW_JS = `(() => {
    const row = document.querySelector(".inline-tab-block-tabsrow");
    if (row == null) return null;
    const r = row.getBoundingClientRect();
    const cs = getComputedStyle(row);
    return { height: Math.round(r.height * 100) / 100, minHeight: cs.minHeight, maxHeight: cs.maxHeight };
})()`;

const heightSummary = (rows) =>
    rows.length === 0 ? "（无行）" : `${rows.length} 行 / 高度 ${[...new Set(rows.map((r) => r.height))].join(", ")}px`;

try {
    const endpoint = `http://127.0.0.1:${CDP_PORT}`;
    instance = await ensureInstance({
        attach,
        resetProfile: !attach,
        profile: PROFILE,
        cdpPort: CDP_PORT,
        vitePort: VITE_PORT,
    });
    let client = instance.client;

    // 多 Tab 时 ensureInstance 连到的可能是空壳 renderer —— 重新挑一个真工作区。
    const pages = await listPageTargets(endpoint);
    if (pages.length > 1) {
        client = (await pickLiveRenderer(pages, connectToTarget, endpoint)).client;
    }
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    log(`instance ready (${attach ? "attach" : "launch"})`);
    await dismissOnboarding(client, { log });

    // ── 1. 组出三个内联 Tab ────────────────────────────────────────────────
    const setup = await client.evaluate(SETUP_GROUP_JS);
    const labelCount = await waitForProbe(
        client,
        TAB_LABEL_COUNT,
        (n) => typeof n === "number" && n >= 3,
        { timeoutMs: 30000 }
    ).catch(() => null);
    check(
        "seed-group",
        setup?.ok === true && labelCount != null && labelCount >= 3,
        `setup=${JSON.stringify(setup)} labels=${labelCount ?? "timeout"}`
    );
    await sleep(400);

    // ── 2. 「更多」下拉 ────────────────────────────────────────────────────
    const openMore = await client.evaluate(OPEN_MORE_JS);
    const dropdownRows = await waitForProbe(
        client,
        DROPDOWN_ROWS_JS,
        (rows) => Array.isArray(rows) && rows.length >= 3,
        { timeoutMs: 15000 }
    ).catch(() => null);
    check(
        "dropdown-open",
        openMore?.ok === true && Array.isArray(dropdownRows) && dropdownRows.length >= 3,
        `open=${JSON.stringify(openMore)} rows=${Array.isArray(dropdownRows) ? dropdownRows.length : "timeout"}`
    );
    await shot(client, "01-more-dropdown");

    const dropdownHeights = (dropdownRows ?? []).map((r) => r.height);
    const dropdownAllExpected =
        dropdownHeights.length >= 3 && dropdownHeights.every((h) => Math.abs(h - EXPECT_ROW_HEIGHT) < 0.5);
    check(
        "dropdown-row-height",
        dropdownAllExpected,
        `期望每行 ${EXPECT_ROW_HEIGHT}px；实测 ${heightSummary(dropdownRows ?? [])}`
    );

    // ── 3. 「＋」菜单（与「更多」同值） ────────────────────────────────────
    await client.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => {});
    await client.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => {});
    await sleep(300);
    const openAdd = await client.evaluate(OPEN_ADD_JS);
    const addRows = await waitForProbe(
        client,
        ADDMENU_ROWS_JS,
        (rows) => Array.isArray(rows) && rows.length > 0,
        { timeoutMs: 15000 }
    ).catch(() => null);
    await shot(client, "02-addmenu");
    const addHeights = (addRows ?? []).map((r) => r.height);
    check(
        "addmenu-row-height",
        openAdd?.ok === true && addHeights.length > 0 && addHeights.every((h) => Math.abs(h - EXPECT_ROW_HEIGHT) < 0.5),
        `期望每行 ${EXPECT_ROW_HEIGHT}px；实测 ${heightSummary(addRows ?? [])}`
    );

    // ── 4. Tab 标签行仍紧凑（26px），不被顺手放大 ──────────────────────────
    const tabsrow = await client.evaluate(TABSROW_JS);
    check(
        "tabsrow-height",
        tabsrow != null && Math.abs(tabsrow.height - EXPECT_TABSROW_HEIGHT) < 0.5,
        `期望 ${EXPECT_TABSROW_HEIGHT}px；实测 ${JSON.stringify(tabsrow)}`
    );

    // ── 5. 溢出场景（15 个 Tab > max-height 300px）：每行仍 30px 且走滚动不压矮 ──
    await client.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => {});
    await client.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => {});
    await sleep(200);
    const overflowSetup = setup?.target != null ? await client.evaluate(`(${ADD_OVERFLOW_TABS_JS})(${JSON.stringify(setup.target)})`) : null;
    await sleep(400);
    const openMoreOverflow = await client.evaluate(OPEN_MORE_JS);
    const overflowState = await waitForProbe(
        client,
        DROPDOWN_OVERFLOW_STATE_JS,
        (s) => s != null && Array.isArray(s.rows) && s.rows.length >= OVERFLOW_TOTAL_COUNT,
        { timeoutMs: 20000 }
    ).catch(() => null);
    await shot(client, "03-more-dropdown-overflow");
    const overflowRows = overflowState?.rows ?? [];
    const overflowHeightsOk =
        overflowRows.length >= OVERFLOW_TOTAL_COUNT &&
        overflowRows.every((r) => Math.abs(r.height - EXPECT_ROW_HEIGHT) < 0.5);
    const overflowScrolls =
        overflowState != null && overflowState.scrollHeight > overflowState.clientHeight;
    check(
        "dropdown-overflow-row-height",
        overflowSetup?.ok === true && openMoreOverflow?.ok === true && overflowHeightsOk && overflowScrolls,
        `期望 >=${OVERFLOW_TOTAL_COUNT} 行每行 ${EXPECT_ROW_HEIGHT}px 且 scrollHeight>clientHeight；实测 ${heightSummary(overflowRows)} scroll=${overflowState?.scrollHeight ?? "n/a"}/${overflowState?.clientHeight ?? "n/a"}`
    );

    finish({
        skipped: [
            "主 Tab 栏「更多」行高（tab-more-menu.tsx h-[30px]）：需要主栏 Tab 溢出场景，由 tab-collapse-cross-renderer 覆盖其行为",
            "下拉键盘导航/删除：由 frontend/app/block/inlinetab-dropdown.test.tsx 覆盖",
        ],
        cleanup: () => {
            client.close?.();
            if (instance?.spawned && !keepOpen) instance.cleanup?.();
        },
    });
} catch (err) {
    fatal(err, { cleanup: () => instance?.cleanup?.() });
}
