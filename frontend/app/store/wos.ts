// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// WaveObjectStore

import { isPreviewWindow } from "@/app/store/windowtype";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { getWebServerEndpoint } from "@/util/endpoints";
import { fetch } from "@/util/fetchutil";
import { fireAndForget } from "@/util/util";
import { atom, Atom, Getter, PrimitiveAtom, Setter, useAtomValue } from "jotai";
import { globalStore } from "./jotaiStore";
import { makeAgentTraceId, makePslogSessionRef, pslogEnabled, pslogEvent, pslogTrace } from "./pslog-trace";
import { ObjectService } from "./services";

type WaveObjectDataItemType<T extends WaveObj> = {
    value: T;
    loading: boolean;
};

// pslog FE traces (the four pslogTrace calls below) mirror the backend
// ps-publish/ps-route chain into one file. Gated by the `debug:pslog` setting,
// injected via setPslogEnabledFn (see pslog-trace.ts). All trace sites funnel
// through pslogTrace() so the console.log + POST /wave/pslog + localStorage
// buffer pattern lives in one place.

// [ps-init] module-level probe: this runs once per module evaluation.
// If you see this line >1 time in pslog, vite HMR has hot-replaced wos.ts
// (which resets waveObjectValueCache = new Map()) — that's the suspected
// cause of "atom value regresses from v2 (with sid) back to v1 (no sid)".
(() => {
    if (globalThis.window == null) {
        return;
    }
    pslogTrace("ps-init", `[ps-init] wos module loaded at ${new Date().toISOString()}`);
})();

type WaveObjectValue<T extends WaveObj> = {
    pendingPromise: Promise<T>;
    dataAtom: PrimitiveAtom<WaveObjectDataItemType<T>>;
};

function splitORef(oref: string): [string, string] {
    const parts = oref.split(":");
    if (parts.length != 2) {
        throw new Error("invalid oref");
    }
    return [parts[0], parts[1]];
}

function isBlank(str: string): boolean {
    return str == null || str == "";
}

function isBlankNum(num: number): boolean {
    return num == null || isNaN(num) || num == 0;
}

function isValidWaveObj(val: WaveObj): boolean {
    if (val == null) {
        return false;
    }
    if (isBlank(val.otype) || isBlank(val.oid) || isBlankNum(val.version)) {
        return false;
    }
    return true;
}

function makeORef(otype: string, oid: string): string {
    if (isBlank(otype) || isBlank(oid)) {
        return null;
    }
    return `${otype}:${oid}`;
}

const previewMockObjects: Map<string, WaveObj> = new Map();

function mockObjectForPreview<T extends WaveObj>(oref: string, obj: T): void {
    if (!isPreviewWindow()) {
        throw new Error("mockObjectForPreview can only be called in a preview window");
    }
    previewMockObjects.set(oref, obj);
}

function GetObject<T>(oref: string): Promise<T> {
    if (isPreviewWindow()) {
        return Promise.resolve((previewMockObjects.get(oref) as T) ?? null);
    }
    return callBackendService("object", "GetObject", [oref], true);
}

function debugLogBackendCall(methodName: string, durationStr: string, args: any[]) {
    durationStr = "| " + durationStr;
    if (methodName == "object.UpdateObject" && args.length > 0) {
        console.log("[service] object.UpdateObject", args[0].otype, args[0].oid, durationStr, args[0]);
        return;
    }
    if (methodName == "object.GetObject" && args.length > 0) {
        console.log("[service] object.GetObject", args[0], durationStr);
        return;
    }
    if (methodName == "file.StatFile" && args.length >= 2) {
        console.log("[service] file.StatFile", args[1], durationStr);
        return;
    }
    console.log("[service]", methodName, durationStr);
}

function wpsSubscribeToObject(oref: string): () => void {
    return waveEventSubscribeSingle({
        eventType: "waveobj:update",
        scope: oref,
        handler: (event) => {
            updateWaveObject(event.data);
        },
    });
}

function callBackendService(service: string, method: string, args: any[], noUIContext?: boolean): Promise<any> {
    const startTs = Date.now();
    let uiContext: UIContext = null;
    if (!noUIContext && globalThis.window != null) {
        uiContext = globalStore.get(((window as any).globalAtoms as GlobalAtomsType).uiContext);
    }
    const waveCall: WebCallType = {
        service: service,
        method: method,
        args: args,
        uicontext: uiContext,
    };
    // usp is just for debugging (easier to filter URLs)
    const methodName = `${service}.${method}`;
    const usp = new URLSearchParams();
    usp.set("service", service);
    usp.set("method", method);
    const webEndpoint = getWebServerEndpoint();
    if (webEndpoint == null) throw new Error(`cannot call ${methodName}: no web endpoint`);
    const url = webEndpoint + "/wave/service?" + usp.toString();
    const fetchPromise = fetch(url, {
        method: "POST",
        body: JSON.stringify(waveCall),
    });
    const prtn = fetchPromise
        .then((resp) => {
            if (!resp.ok) {
                throw new Error(`call ${methodName} failed: ${resp.status} ${resp.statusText}`);
            }
            return resp.json();
        })
        .then((respData: WebReturnType) => {
            if (respData == null) {
                return null;
            }
            if (respData.updates != null) {
                updateWaveObjects(respData.updates);
            }
            if (respData.error != null) {
                throw new Error(`call ${methodName} error: ${respData.error}`);
            }
            const durationStr = Date.now() - startTs + "ms";
            debugLogBackendCall(methodName, durationStr, args);
            return respData.data;
        });
    // RPC 失败时若调用方没接住（fire-and-forget / atom 初始化路径很常见），
    // Node 会把它记成 Unhandled Rejection：测试直接整轮红，Electron 里只剩一条难查的 console 噪音。
    // 这里挂一条"影子 catch"只吸收告警 —— 真实 `prtn` 仍然 reject，await 它的人照旧拿到错误。
    void prtn.catch(() => {});
    return prtn;
}

const waveObjectValueCache = new Map<string, WaveObjectValue<any>>();

function reloadWaveObject<T extends WaveObj>(oref: string): Promise<T> {
    let wov = waveObjectValueCache.get(oref);
    if (wov === undefined) {
        wov = getWaveObjectValue<T>(oref, true);
        return wov.pendingPromise;
    }
    const prtn = GetObject<T>(oref);
    prtn.then((val) => {
        const curData: WaveObjectDataItemType<WaveObj> = globalStore.get(wov.dataAtom);
        // 与 createWaveValueObject 同一条 version guard：reload 是「重对账」入口
        // （悬浮卡打开、重启恢复都会调），迟到的旧快照不得把 atom 回退到旧版本。
        if (val != null && curData.value != null && curData.value.version >= val.version) {
            globalStore.set(wov.dataAtom, { value: curData.value, loading: false });
            return;
        }
        // 服务端 null（delete 事件未到 / 读己之写竞态）不得抹掉已有值。
        if (val == null && curData.value != null) {
            globalStore.set(wov.dataAtom, { value: curData.value, loading: false });
            return;
        }
        globalStore.set(wov.dataAtom, { value: val, loading: false });
    }).catch((error) => {
        // 同 callBackendService：atom 刷新失败不能变成 unhandled rejection。
        // 失败只解除 loading（保留已有值），下一次 reload 仍可重试。
        const curData: WaveObjectDataItemType<WaveObj> = globalStore.get(wov.dataAtom);
        globalStore.set(wov.dataAtom, { value: curData.value, loading: false });
        console.warn("WaveObj reload failed", oref, error);
    });
    return prtn;
}

function createWaveValueObject<T extends WaveObj>(oref: string, shouldFetch: boolean): WaveObjectValue<T> {
    const wov = { pendingPromise: null, dataAtom: null };
    wov.dataAtom = atom({ value: null, loading: true });
    if (!shouldFetch) {
        return wov;
    }
    const startTs = Date.now();
    const localPromise = GetObject<T>(oref);
    wov.pendingPromise = localPromise;
    localPromise
        .then((val) => {
            if (wov.pendingPromise != localPromise) {
                return;
            }
            const [otype, oid] = splitORef(oref);
            if (val != null) {
                if (val["otype"] != otype) {
                    throw new Error("GetObject returned wrong type");
                }
                if (val["oid"] != oid) {
                    throw new Error("GetObject returned wrong id");
                }
            }
            wov.pendingPromise = null;
            const curData: WaveObjectDataItemType<WaveObj> = globalStore.get(wov.dataAtom);
            // WPS 事件流可能已经把 atom 推进到比 HTTP 响应更新的版本(见
            // updateWaveObject 的 version guard)。迟到的 HTTP 响应(例如 block 创建
            // 瞬间、persist 前的旧快照)不得把 atom 回退到旧版本——否则新建 agent
            // block 的 agent:sessionid 会被旧快照覆盖,TermSessionTopBar 永不出现。
            if (val != null && curData.value != null && curData.value.version >= val.version) {
                globalStore.set(wov.dataAtom, { value: curData.value, loading: false });
                return;
            }
            // 同理：迟到的 null（读己之写竞态 / delete 事件先于 HTTP 回包）不得抹掉已有值。
            // 抹成 null 后这个 WOV 再也不会自动重拉 —— 该 renderer 里的这一块就永久"不存在"，
            // 悬浮卡/概览会长期显示 0 个 agent（每个 Tab 一个 renderer，各自一份 WOS 缓存）。
            if (val == null && curData.value != null) {
                globalStore.set(wov.dataAtom, { value: curData.value, loading: false });
                return;
            }
            globalStore.set(wov.dataAtom, { value: val, loading: false });
            console.log("WaveObj resolved", oref, Date.now() - startTs + "ms");
        })
        .catch((error) => {
            if (wov.pendingPromise != localPromise) {
                return;
            }
            wov.pendingPromise = null;
            // 失败不能把 loading 永久挂在 true（骨架/空态永远收不掉），也不能丢已有值。
            // 解除 loading 后 reloadWaveObject / primeWaveObjects 仍可重试。
            const curData: WaveObjectDataItemType<WaveObj> = globalStore.get(wov.dataAtom);
            globalStore.set(wov.dataAtom, { value: curData.value, loading: false });
            console.warn("WaveObj load failed", oref, error);
        });
    return wov;
}

function getWaveObjectValue<T extends WaveObj>(
    oref: string,
    createIfMissing = true,
    shouldFetch = true
): WaveObjectValue<T> {
    let wov = waveObjectValueCache.get(oref);
    if (wov === undefined && createIfMissing) {
        wov = createWaveValueObject(oref, shouldFetch);
        waveObjectValueCache.set(oref, wov);
    }
    return wov;
}

function loadAndPinWaveObject<T extends WaveObj>(oref: string): Promise<T> {
    const wov = getWaveObjectValue<T>(oref);
    if (wov.pendingPromise == null) {
        const dataValue = globalStore.get(wov.dataAtom);
        return Promise.resolve(dataValue.value);
    }
    return wov.pendingPromise;
}

const waveObjectDerivedAtomCache = new Map<string, Atom<any>>();

function getWaveObjectAtom<T extends WaveObj>(oref: string): Atom<T> {
    const cacheKey = oref + ":value";
    let cachedAtom = waveObjectDerivedAtomCache.get(cacheKey) as Atom<T>;
    if (cachedAtom != null) {
        return cachedAtom;
    }
    const wov = getWaveObjectValue<T>(oref);
    cachedAtom = atom((get) => get(wov.dataAtom).value);
    waveObjectDerivedAtomCache.set(cacheKey, cachedAtom);
    return cachedAtom;
}

function getWaveObjectLoadingAtom(oref: string): Atom<boolean> {
    const cacheKey = oref + ":loading";
    let cachedAtom = waveObjectDerivedAtomCache.get(cacheKey) as Atom<boolean>;
    if (cachedAtom != null) {
        return cachedAtom;
    }
    const wov = getWaveObjectValue(oref);
    cachedAtom = atom((get) => {
        const dataValue = get(wov.dataAtom);
        return dataValue.loading;
    });
    waveObjectDerivedAtomCache.set(cacheKey, cachedAtom);
    return cachedAtom;
}

function isWaveObjectNullAtom(oref: string): Atom<boolean> {
    const cacheKey = oref + ":isnull";
    let cachedAtom = waveObjectDerivedAtomCache.get(cacheKey) as Atom<boolean>;
    if (cachedAtom != null) {
        return cachedAtom;
    }
    cachedAtom = atom((get) => get(getWaveObjectAtom(oref)) == null);
    waveObjectDerivedAtomCache.set(cacheKey, cachedAtom);
    return cachedAtom;
}

function useWaveObjectValue<T extends WaveObj>(oref: string): [T, boolean] {
    const wov = getWaveObjectValue<T>(oref);
    const atomVal = useAtomValue(wov.dataAtom);
    // [ps-use] confirm React subscriber actually re-ran and read this atom (paired with [ps-set])
    try {
        if (pslogEnabled() && typeof oref === "string" && oref.startsWith("block:")) {
            const blockId = oref.slice("block:".length);
            const readVer = (atomVal.value as any)?.version ?? null;
            const readSid = (atomVal.value as any)?.meta?.["agent:sessionid"] ?? null;
            const sessionRef = makePslogSessionRef(typeof readSid === "string" ? readSid : "");
            const line = `[ps-use] oref=block:${blockId} readVer=${readVer} readSidRef=${sessionRef}`;
            pslogTrace("ps-use", line, { bufferKey: "ps-use-buf" });
            if (sessionRef !== "") {
                pslogEvent(
                    {
                        event: "agent.pubsub",
                        stage: "use",
                        traceid: makeAgentTraceId(blockId, readSid),
                        blockid: blockId,
                        sessionref: sessionRef,
                        outcome: "ok",
                    },
                    { bufferKey: "ps-agent-top-buf" }
                );
            }
            // keep the legacy global name alive for DevTools/test observers
            (window as any).__psUseBuf = (window as any)["ps-use-buf"];
        }
    } catch {}
    return [atomVal.value, atomVal.loading];
}

function updateWaveObject(update: WaveObjUpdate) {
    if (update == null) {
        return;
    }
    const oref = makeORef(update.otype, update.oid);
    // N-1209-perf-tabswitch Pack 2：无效 update 必须在建缓存之前早返回。
    // 旧写法先 getWaveObjectValue(oref)（createIfMissing 默认 true + shouldFetch 默认 true）→
    // 未缓存 oref 会 createWaveValueObject(oref, true)，在后台发一次 object.GetObject；
    // 然后才校验 isValidWaveObj 返回 —— 既发了幽灵请求，又在缓存里留下一个
    // loading:true 但没有 pendingPromise 的空壳。
    if (update.updatetype !== "delete" && !isValidWaveObj(update.obj)) {
        console.log("invalid wave object update", update);
        return;
    }
    // update 路径只写缓存，永不发单件 GetObject：数据已经在手里（
    // primeWaveObjects 的批量结果 / wps 广播 / RPC updates），懒加载只属于显式读路径。
    // 旧写法在 prime 之后会对每个未缓存 oref 再发 N 次单件请求（与批量结果重复）。
    const wov = getWaveObjectValue(oref, true, false);
    if (update.updatetype == "delete") {
        console.log("WaveObj deleted", oref);
        globalStore.set(wov.dataAtom, { value: null, loading: false });
    } else {
        const curValue: WaveObjectDataItemType<WaveObj> = globalStore.get(wov.dataAtom);
        // [ps-recv] trace whether waveobj updates arrive at the client (paired with [ps-publish]/[ps-route] on backend)
        if (pslogEnabled() && update.otype === "block") {
            const curVer = curValue.value?.version ?? null;
            const newVer = update.obj?.version ?? null;
            const curSid = (curValue.value as any)?.meta?.["agent:sessionid"] ?? null;
            const newSid = (update.obj as any)?.meta?.["agent:sessionid"] ?? null;
            const willSkip = curValue.value != null && curVer != null && newVer != null && curVer >= newVer;
            const curSessionRef = makePslogSessionRef(typeof curSid === "string" ? curSid : "");
            const newSessionRef = makePslogSessionRef(typeof newSid === "string" ? newSid : "");
            const line = `[ps-recv] oref=block:${update.oid} curVer=${curVer} newVer=${newVer} curSidRef=${curSessionRef} newSidRef=${newSessionRef} willSkip=${willSkip}`;
            pslogTrace("ps-recv", line, { bufferKey: "ps-recv-buf" });
            if (newSessionRef !== "") {
                pslogEvent(
                    {
                        event: "agent.pubsub",
                        stage: "recv",
                        traceid: makeAgentTraceId(update.oid, newSid),
                        blockid: update.oid,
                        sessionref: newSessionRef,
                        outcome: willSkip ? "skipped" : "ok",
                        reason: willSkip ? "stale-version" : undefined,
                    },
                    { bufferKey: "ps-agent-top-buf" }
                );
            }
            // keep the legacy global name alive for DevTools/test observers
            (window as any).__psRecvBuf = (window as any)["ps-recv-buf"];
        }
        if (curValue.value != null && curValue.value.version >= update.obj.version) {
            return;
        }
        console.log("WaveObj updated", oref);
        globalStore.set(wov.dataAtom, { value: update.obj, loading: false });
        // [ps-set] confirm atom.set was actually called (after the version-guard above did NOT skip)
        if (pslogEnabled() && update.otype === "block") {
            const newSid = (update.obj as any)?.meta?.["agent:sessionid"] ?? null;
            const newVer = update.obj?.version ?? null;
            const sessionRef = makePslogSessionRef(typeof newSid === "string" ? newSid : "");
            const line = `[ps-set] oref=block:${update.oid} newVer=${newVer} newSidRef=${sessionRef}`;
            pslogTrace("ps-set", line, { bufferKey: "ps-set-buf" });
            if (sessionRef !== "") {
                pslogEvent(
                    {
                        event: "agent.pubsub",
                        stage: "set",
                        traceid: makeAgentTraceId(update.oid, newSid),
                        blockid: update.oid,
                        sessionref: sessionRef,
                        outcome: "ok",
                    },
                    { bufferKey: "ps-agent-top-buf" }
                );
            }
            // keep the legacy global name alive for DevTools/test observers
            (window as any).__psSetBuf = (window as any)["ps-set-buf"];
        }
    }
    return;
}

function updateWaveObjects(vals: WaveObjUpdate[]) {
    for (const val of vals) {
        updateWaveObject(val);
    }
}

// 单批 oref 上限：19 Tab × ~10 块 ≈ 190 → 首屏一次批量即可；超大 workspace 才分批。
const PrimeWaveObjectsBatchSize = 400;

/**
 * 批量预热 wov cache（读路径的旁路，不改变任何服务端状态）。
 *
 * 动机（2026-11-22 真机）：Overview 首屏对每个 tab/block 各发一次 `GetObject`，
 * 19 Tab ≈ 190 次单件 RPC，首帧全是 null → 组被「空组过滤」删掉，用户看到
 * "没打开过的 Tab 不显示"。这里用 `ObjectService.GetObjects` 一次拉一批。
 *
 * 契约：
 * - 已解析（loading === false 且有对象）的 oref 跳过 —— 幂等，切换 workspace/重开不重复拉；
 *   需要「已解析也重拉」的对账场景（悬浮卡打开时修正陈旧快照）传 `{ force: true }`；
 * - 按 400/批调 `GetObjects`，超出分批 await；
 * - 每个返回对象走 `updateWaveObject`（复用 version guard，不回退新版本）；
 * - 服务端 null 的对象跳过（不写缓存）；失败静默 —— prime 只是旁路，单件懒加载仍是兜底。
 */
async function primeWaveObjects(orefs: string[], opts?: { force?: boolean }): Promise<void> {
    if (orefs == null || orefs.length === 0) {
        return;
    }
    const force = opts?.force === true;
    const pendingOrefs: string[] = [];
    const seen = new Set<string>();
    for (const oref of orefs) {
        if (typeof oref !== "string" || oref === "" || seen.has(oref)) {
            continue;
        }
        seen.add(oref);
        if (!force) {
            // 默认语义（首屏预热）：已解析的跳过，幂等。
            const wov = getWaveObjectValue(oref, false);
            if (wov != null) {
                const curData: WaveObjectDataItemType<WaveObj> = globalStore.get(wov.dataAtom);
                if (curData.loading === false && curData.value != null) {
                    continue;
                }
            }
        }
        pendingOrefs.push(oref);
    }
    for (let i = 0; i < pendingOrefs.length; i += PrimeWaveObjectsBatchSize) {
        const batch = pendingOrefs.slice(i, i + PrimeWaveObjectsBatchSize);
        let objs: WaveObj[];
        try {
            objs = await ObjectService.GetObjects(batch);
        } catch (error) {
            console.warn("primeWaveObjects failed", error);
            return;
        }
        if (objs == null) {
            continue;
        }
        for (const obj of objs) {
            if (obj == null || !isValidWaveObj(obj)) {
                continue;
            }
            updateWaveObject({ updatetype: "update", otype: obj.otype, oid: obj.oid, obj });
        }
    }
}

// gets the value of a WaveObject from the cache.
// should provide getFn if it is available (e.g. inside of a jotai atom)
// otherwise it will use the globalStore.get function
function getObjectValue<T extends WaveObj>(oref: string, getFn?: Getter): T {
    const wov = getWaveObjectValue<T>(oref);
    if (getFn == null) {
        getFn = globalStore.get;
    }
    const atomVal = getFn(wov.dataAtom);
    return atomVal.value;
}

// sets the value of a WaveObject in the cache.
// should provide setFn if it is available (e.g. inside of a jotai atom)
// otherwise it will use the globalStore.set function
function setObjectValue<T extends WaveObj>(value: T, setFn?: Setter, pushToServer?: boolean) {
    const oref = makeORef(value.otype, value.oid);
    const wov = getWaveObjectValue(oref, false);
    if (wov === undefined) {
        return;
    }
    if (setFn === undefined) {
        setFn = globalStore.set;
    }
    setFn(wov.dataAtom, { value: value, loading: false });
    if (pushToServer) {
        fireAndForget(() => ObjectService.UpdateObject(value, false));
    }
}

export {
    callBackendService,
    getObjectValue,
    getWaveObjectAtom,
    getWaveObjectLoadingAtom,
    isWaveObjectNullAtom,
    loadAndPinWaveObject,
    makeORef,
    mockObjectForPreview,
    primeWaveObjects,
    reloadWaveObject,
    setObjectValue,
    splitORef,
    updateWaveObject,
    updateWaveObjects,
    useWaveObjectValue,
    wpsSubscribeToObject,
};

/**
 * 命名空间形态的同一套 API（`import { WOS } from "./wos"`）。
 *
 * 面板/测试都用 `WOS.xxx` 读，与 `global.ts` 的 `import * as WOS` 同源，
 * 避免调用方在两种 import 风格之间分叉。
 */
export const WOS = {
    callBackendService,
    getObjectValue,
    getWaveObjectAtom,
    getWaveObjectLoadingAtom,
    isWaveObjectNullAtom,
    loadAndPinWaveObject,
    makeORef,
    mockObjectForPreview,
    primeWaveObjects,
    reloadWaveObject,
    setObjectValue,
    splitORef,
    updateWaveObject,
    updateWaveObjects,
    useWaveObjectValue,
    wpsSubscribeToObject,
};
