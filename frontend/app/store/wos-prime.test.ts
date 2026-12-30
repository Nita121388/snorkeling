// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// `primeWaveObjects` 的锁：批量取块。
//
// 为什么值得锁：Overview 首屏会把一个 workspace 的 tab+block 全部走一遍
// `GetObject`（实测 19 Tab ≈ 190 次单件 RPC），首帧全是 null → Tab 组被
// 「空组过滤」删掉，用户看到的就是"没打开过的 Tab 不显示"。
// prime 的契约：一批 oref 只发一次 `ObjectService.GetObjects`；已解析的跳过（幂等）；
// 服务端 null 的对象跳过（不写缓存）；写缓存走 version guard（不回退新版本）。

import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchCalls } = vi.hoisted(() => ({ fetchCalls: [] as { url: string; body: any }[] }));

// wos.ts 内部的单件 GetObject 走 callBackendService → fetchutil.fetch（不是 ObjectService），
// 所以幽灵请求只能在这一层抓到。
vi.mock("@/util/fetchutil", () => ({
    fetch: vi.fn(async (url: string, init?: any) => {
        const body = init?.body ? JSON.parse(init.body) : null;
        fetchCalls.push({ url: String(url), body });
        return { ok: true, json: async () => ({ data: null }) } as any;
    }),
}));

vi.mock("./services", () => {
    const state = { calls: [] as string[][], singleCalls: [] as string[], result: {} as Record<string, any> };
    const ObjectService = {
        GetObjects: vi.fn(async (orefs: string[]) => {
            state.calls.push(orefs);
            return orefs.map((oref) => state.result[oref] ?? null);
        }),
        GetObject: vi.fn(async (oref: string) => {
            state.singleCalls.push(oref);
            return state.result[oref] ?? null;
        }),
        // 测试用 `(ObjectService as any).__primeTestState` 读状态，所以挂在对象上
        // （挂模块顶层 export 的话那条读路径取不到）。断言不受影响。
        __primeTestState: state,
    };
    return { ObjectService };
});

import { ObjectService } from "./services";
import { WOS } from "./wos";

const state = (ObjectService as any).__primeTestState;

function oref(i: number) {
    return `block:blk-${String(i).padStart(4, "0")}`;
}

beforeEach(() => {
    state.calls = [];
    state.singleCalls = [];
    state.result = {};
    fetchCalls.length = 0;
});

describe("primeWaveObjects", () => {
    it("190 个未解析 oref → 恰好 1 次 GetObjects（400 上限内不分批）", async () => {
        // 乱序安全（N-1230-vitest-shuffle-order-fix）：独占 id 段 5000–5189，
        // 避免与其它用例的 oref(0)/oref(1) 等重叠（乱序时它们可能已进 WOV 缓存，
        // 把 190 个未解析变成 189）。
        await WOS.primeWaveObjects(Array.from({ length: 190 }, (_, i) => oref(5000 + i)));
        expect(state.calls.length).toBe(1);
        expect(state.calls[0].length).toBe(190);
    });

    it("已解析的 oref 跳过（幂等，第二次不再拉）", async () => {
        state.result[oref(1)] = { otype: "block", oid: "blk-0001", version: 1, meta: {} };
        await WOS.primeWaveObjects([oref(0), oref(1)]);
        expect(state.calls.length).toBe(1);
        // 第二次：全都已解析 → 一次都不发
        await WOS.primeWaveObjects([oref(1)]);
        expect(state.calls.length).toBe(1);
    });

    it("服务端返回 null 的对象不写缓存、不抛错", async () => {
        state.result[oref(0)] = null;
        await expect(WOS.primeWaveObjects([oref(0)])).resolves.toBeUndefined();
    });

    it("超过 400 分批", async () => {
        // 独立 id 段：不与前面用例重叠。前面的用例会把 blk-0001 解析并写入 WOV 缓存，
        // 这里再包含它就会被幂等语义跳过（401→400，不再分批），断言就测不准了。
        await WOS.primeWaveObjects(Array.from({ length: 401 }, (_, i) => oref(1000 + i)));
        expect(state.calls.length).toBe(2);
        expect(state.calls[0].length).toBe(400);
        expect(state.calls[1].length).toBe(1);
    });
});

// ---------------------------------------------------------------------------
// N-1209-perf-tabswitch-fe-batch-reinit：幽灵单件 GetObject 修复
// ---------------------------------------------------------------------------
//
// 根因：primeWaveObjects 批量取回 N 个对象后逐个 updateWaveObject，而 updateWaveObject
// 调 getWaveObjectValue(oref)（默认 createIfMissing=true 且 shouldFetch=true）——
// 未缓存的 oref 会 createWaveValueObject(oref, true)，在后台又发 N 次独立
// object.GetObject。既有断言只 mock 了 GetObjects，单件请求被静默吞掉，所以一直没被发现。
describe("primeWaveObjects 不得触发幽灵单件 GetObject", () => {
    it("20 个未缓存 oref：GetObjects 1 次、单件 GetObject 0 次", async () => {
        const orefs = Array.from({ length: 20 }, (_, i) => oref(2000 + i));
        for (const o of orefs) {
            const [otype, oid] = o.split(":");
            state.result[o] = { otype, oid, version: 1, meta: {} };
        }
        await WOS.primeWaveObjects(orefs);
        expect(state.calls.length).toBe(1);
        expect(fetchCalls.filter((c) => c.body?.method === "GetObject")).toEqual([]);
    });

    it("force 路径（对账重拉）同样 0 次单件 GetObject", async () => {
        const orefs = Array.from({ length: 5 }, (_, i) => oref(2100 + i));
        for (const o of orefs) {
            const [otype, oid] = o.split(":");
            state.result[o] = { otype, oid, version: 2, meta: {} };
        }
        await WOS.primeWaveObjects(orefs, { force: true });
        expect(state.calls.length).toBe(1);
        expect(fetchCalls.filter((c) => c.body?.method === "GetObject")).toEqual([]);
    });

    it("预热后再 getObjectValue 直接命中缓存，仍 0 次单件请求", async () => {
        const o = oref(2200);
        const [otype, oid] = o.split(":");
        state.result[o] = { otype, oid, version: 3, meta: {} };
        await WOS.primeWaveObjects([o]);
        const value = WOS.getObjectValue<any>(o);
        expect(value?.version).toBe(3);
        expect(fetchCalls.filter((c) => c.body?.method === "GetObject")).toEqual([]);
    });

    it("无效对象的 update 不建缓存、不发单件 GetObject（不留 loading:true 空壳）", () => {
        WOS.updateWaveObject({
            updatetype: "update",
            otype: "block",
            oid: "blk-invalid",
            obj: { otype: "block", oid: "blk-invalid" } as any, // 缺 version → isValidWaveObj false
        } as any);
        expect(fetchCalls.filter((c) => c.body?.method === "GetObject")).toEqual([]);
        expect(state.calls).toEqual([]);
    });
});
