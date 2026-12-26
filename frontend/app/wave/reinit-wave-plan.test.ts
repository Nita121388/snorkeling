// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// reinitWave 减负契约测试 (task 11-19-reinitwave-relief).
//
// 锁定四件事：
// 1. 开关 on：reload 按依赖分 2 批（3 + 2），顺序满足 window→workspace / tab→layout。
// 2. 开关 off：5 次逐项串行，与改造前逐项一致（回归锁）。
// 3. 两条路径的副作用清单同集同序，共 7 项，一项不少。
// 4. workspace tabs reload 只在 tabids 变化时发生；off 路径永远 reload（现状语义）。
//
// Run: npx vitest run frontend/app/wave/reinit-wave-plan.test.ts

import { describe, expect, it, vi } from "vitest";
import {
    forEachTabToReload,
    planReinitWave,
    planWorkspaceTabReload,
    REINITWAVE_RELIEF_ENABLED,
    SIDE_EFFECT_ORDER,
    type Deps,
} from "./reinit-wave-plan";

const DEPS: Deps = { clientId: "client-1", windowId: "window-1", tabId: "tab-1" };

const LEGACY_BATCHES = [["client"], ["window"], ["workspace"], ["tab"], ["layout"]];

describe("planReinitWave", () => {
    it("on：分批为 3 + 2，且同批内无依赖边", () => {
        const plan = planReinitWave(DEPS, true);
        expect(plan.batches).toEqual([
            ["client", "window", "tab"],
            ["workspace", "layout"],
        ]);
    });

    it("off：5 次逐项串行，与现状逐项一致（回归锁）", () => {
        const plan = planReinitWave(DEPS, false);
        expect(plan.batches).toEqual(LEGACY_BATCHES);
    });

    it("依赖边成立：workspace 在 window 之后，layout 在 tab 之后", () => {
        const plan = planReinitWave(DEPS, true);
        const flat = plan.batches.flat();
        expect(flat.indexOf("workspace")).toBeGreaterThan(flat.indexOf("window"));
        expect(flat.indexOf("layout")).toBeGreaterThan(flat.indexOf("tab"));
    });

    it("两条路径副作用同集同序，且 7 项齐全", () => {
        const on = planReinitWave(DEPS, true).sideEffects;
        const off = planReinitWave(DEPS, false).sideEffects;
        expect(on).toEqual(off);
        expect([...on].sort()).toEqual([...SIDE_EFFECT_ORDER].sort());
        expect(on).toHaveLength(7);
        expect(on).toEqual(SIDE_EFFECT_ORDER);
    });

    it("默认参数跟随模块开关（wave.ts 不传 enabled）", () => {
        const defaultPlan = planReinitWave(DEPS);
        expect(defaultPlan).toEqual(planReinitWave(DEPS, REINITWAVE_RELIEF_ENABLED));
        expect(defaultPlan.relief).toBe(REINITWAVE_RELIEF_ENABLED);
    });
});

describe("planWorkspaceTabReload", () => {
    const ids = ["tab-a", "tab-b"];

    it("on：tabids 未变 → null（跳过 N 个 RPC）", () => {
        expect(planWorkspaceTabReload(ids, [...ids], true)).toBeNull();
    });

    it("on：tabids 变化 → 返回新 id 列表（逐个 reload）", () => {
        expect(planWorkspaceTabReload(ids, ["tab-a", "tab-c"], true)).toEqual(["tab-a", "tab-c"]);
    });

    it("on：首帧 prev 为 undefined → 返回当前 id（保持现状语义）", () => {
        expect(planWorkspaceTabReload(undefined, ids, true)).toEqual(ids);
    });

    it("off：即使 tabids 未变也返回当前 id（现状语义）", () => {
        expect(planWorkspaceTabReload(ids, [...ids], false)).toEqual(ids);
    });

    it("on：tabids 未变 → reload 调用次数为 0（A3 字面判据）", () => {
        const reload = vi.fn();
        const decision = planWorkspaceTabReload(ids, [...ids], true);
        forEachTabToReload(decision, reload);
        expect(reload).toHaveBeenCalledTimes(0);
    });

    it("on：tabids 变化 → 逐个 reload", () => {
        const reload = vi.fn();
        const decision = planWorkspaceTabReload(ids, ["tab-a", "tab-c"], true);
        forEachTabToReload(decision, reload);
        expect(reload).toHaveBeenCalledTimes(2);
        expect(reload).toHaveBeenNthCalledWith(1, "tab-a");
        expect(reload).toHaveBeenNthCalledWith(2, "tab-c");
    });

    it("on：空 tabids 与空 prev 相等 → null", () => {
        expect(planWorkspaceTabReload([], [], true)).toBeNull();
    });

    it("默认参数跟随模块开关（wave.ts 不传 enabled）", () => {
        expect(planWorkspaceTabReload(ids, [...ids])).toEqual(
            planWorkspaceTabReload(ids, [...ids], REINITWAVE_RELIEF_ENABLED)
        );
    });
});

// ---------------------------------------------------------------------------
// N-1209-perf-tabswitch-fe-batch-reinit：热切轻量化的纯决策
// ---------------------------------------------------------------------------

import {
    buildColdInitBatchORefs,
    buildInitWavePrimeORefs,
    didReinitObjectsChange,
    REINITWAVE_COALESCE_ENABLED,
    ReinitRpcCooldownMs,
    shouldSkipReinitRpc,
    splitInitWavePrimeORefs,
    WAVE_INIT_BATCH_PRIME_ENABLED,
} from "./reinit-wave-plan";

describe("reinitWave 轻量化开关", () => {
    it("合并对账与冷切批量预热默认开启，冷却窗口 2s", () => {
        expect(REINITWAVE_COALESCE_ENABLED).toBe(true);
        expect(WAVE_INIT_BATCH_PRIME_ENABLED).toBe(true);
        expect(ReinitRpcCooldownMs).toBe(2000);
    });
});

describe("shouldSkipReinitRpc（2s 未断连短冷却）", () => {
    const base = { now: 100_000, lastSuccessTs: 99_000, wsOpen: true, wsReconnectedSinceLast: false };

    it("刚成功过且 WS 一直在线 → 跳过（0 次 HTTP）", () => {
        expect(shouldSkipReinitRpc(base)).toBe(true);
    });

    it("超过冷却窗口 → 不跳过", () => {
        expect(shouldSkipReinitRpc({ ...base, now: 101_500 })).toBe(false);
    });

    it("WS 断过/重连过 → 不跳过（必须重新对账）", () => {
        expect(shouldSkipReinitRpc({ ...base, wsReconnectedSinceLast: true })).toBe(false);
        expect(shouldSkipReinitRpc({ ...base, wsOpen: false })).toBe(false);
    });

    it("从未成功过（lastSuccessTs=0）或开关关闭 → 不跳过", () => {
        expect(shouldSkipReinitRpc({ ...base, lastSuccessTs: 0 })).toBe(false);
        expect(shouldSkipReinitRpc({ ...base, enabled: false })).toBe(false);
    });

    it("自定义冷却窗口生效", () => {
        expect(shouldSkipReinitRpc({ ...base, cooldownMs: 500 })).toBe(false);
        expect(shouldSkipReinitRpc({ ...base, now: 99_400, cooldownMs: 500 })).toBe(true);
    });
});

describe("didReinitObjectsChange（按需递增 reinitVersion）", () => {
    const obj = (otype: string, oid: string, version: number) => ({ otype, oid, version });

    it("prevVersions 为空 → 变化（首帧必须重排一次）", () => {
        expect(didReinitObjectsChange(new Map(), [obj("tab", "t1", 1)], false)).toBe(true);
    });

    it("所有版本一致且 tabids 未变 → 不变化（不递增 reinitVersion）", () => {
        const prev = new Map([
            ["tab:t1", 3],
            ["workspace:ws1", 7],
        ]);
        expect(
            didReinitObjectsChange(prev, [obj("tab", "t1", 3), obj("workspace", "ws1", 7)], false)
        ).toBe(false);
    });

    it("任一对象 version 变化 → 变化", () => {
        const prev = new Map([["tab:t1", 3]]);
        expect(didReinitObjectsChange(prev, [obj("tab", "t1", 4)], false)).toBe(true);
    });

    it("tabIds 变化 → 变化（即使对象版本没动）", () => {
        const prev = new Map([["tab:t1", 3]]);
        expect(didReinitObjectsChange(prev, [obj("tab", "t1", 3)], true)).toBe(true);
    });

    it("null / undefined 对象被忽略", () => {
        const prev = new Map([["tab:t1", 3]]);
        expect(didReinitObjectsChange(prev, [null, undefined, obj("tab", "t1", 3)], false)).toBe(false);
    });
});

describe("buildInitWavePrimeORefs（冷切一次性预热）", () => {
    it("汇总 tabids + pinnedtabids（去掉初始 tab）+ 初始 tab 的全部 block", () => {
        const orefs = buildInitWavePrimeORefs(
            { tabids: ["t1", "t2", "t3"], pinnedtabids: ["t9"] },
            { oid: "t2", blockids: ["b1", "b2"] }
        );
        expect(orefs).toEqual(["tab:t1", "tab:t3", "tab:t9", "block:b1", "block:b2"]);
    });

    it("去重、过滤空 id、缺字段时不炸", () => {
        expect(
            buildInitWavePrimeORefs({ tabids: ["t1", "t1", "", null as any], pinnedtabids: ["t1"] }, null)
        ).toEqual(["tab:t1"]);
        expect(buildInitWavePrimeORefs(null, null)).toEqual([]);
        expect(buildInitWavePrimeORefs({}, { blockids: [""] })).toEqual([]);
    });
});

describe("splitInitWavePrimeORefs（cold-tab-switch-perf Pack 2：冷切首屏 prime 拆分）", () => {
    it("block:* 全进首屏必需集，其他 Tab 的 tab:* 全进首帧后补齐集", () => {
        const plan = splitInitWavePrimeORefs(
            { tabids: ["t1", "t2", "t3"], pinnedtabids: ["t9"] },
            { oid: "t2", blockids: ["b1", "b2"] }
        );
        expect(plan.firstScreenORefs).toEqual(["block:b1", "block:b2"]);
        expect(plan.deferredORefs).toEqual(["tab:t1", "tab:t3", "tab:t9"]);
    });

    it("保序切分：deferred + firstScreen 恒等于 buildInitWavePrimeORefs 的完整清单", () => {
        const ws = { tabids: ["t1", "t2", "t3", "t4"], pinnedtabids: ["t9", "t8"] };
        const initialTab = { oid: "t3", blockids: ["b2", "b1", "b1", "b3"] };
        const plan = splitInitWavePrimeORefs(ws, initialTab);
        // 原清单序：tab:* 在前、block:* 在后；拆分是按 otype 分桶，拼接回原序恒等
        expect([...plan.deferredORefs, ...plan.firstScreenORefs]).toEqual(buildInitWavePrimeORefs(ws, initialTab));
    });

    it("空输入退化为两个空集（primeWaveObjects 对空集直接 no-op）", () => {
        expect(splitInitWavePrimeORefs(null, null)).toEqual({ firstScreenORefs: [], deferredORefs: [] });
        expect(splitInitWavePrimeORefs({}, { oid: "t1" })).toEqual({ firstScreenORefs: [], deferredORefs: [] });
    });

    it("只有当前 Tab（无其他 Tab、无块）时两个集合均为空", () => {
        const plan = splitInitWavePrimeORefs({ tabids: ["t1"] }, { oid: "t1" });
        expect(plan.firstScreenORefs).toEqual([]);
        expect(plan.deferredORefs).toEqual([]);
    });
});

describe("buildColdInitBatchORefs（Stage 1 渲染前单次批量预热）", () => {
    it("按 layout → 当前 Tab block:* → 其他 Tab tab:* 优先级合并且去重", () => {
        const orefs = buildColdInitBatchORefs(
            { tabids: ["t1", "t2", "t3"], pinnedtabids: ["t9", "t1"] },
            { oid: "t2", layoutstate: "lay-2", blockids: ["b1", "b2", "b1"] }
        );
        expect(orefs).toEqual(["layout:lay-2", "block:b1", "block:b2", "tab:t1", "tab:t3", "tab:t9"]);
    });

    it("缺少 layoutstate 或空输入时安全降级", () => {
        expect(buildColdInitBatchORefs({ tabids: ["t1", "t2"] }, { oid: "t1" })).toEqual(["tab:t2"]);
        expect(buildColdInitBatchORefs(null, null)).toEqual([]);
    });
});
