// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// reinitWave 减负的纯决策层 (task 11-19-reinitwave-relief).
//
// 本文件只描述「该发哪些 reload、按什么依赖分批、要不要重刷 workspace tabs」，
// 不执行 RPC、不碰 DOM、不 import jotai / react / WOS，因此可以直接单测。
// 执行器在 frontend/wave.ts 的 reinitWave()。
//
// 回滚：把 REINITWAVE_RELIEF_ENABLED 改 false —— 批次数回到 5 次逐项串行，
// workspace tabs 永远重刷，逐项等价改造前的行为。

/** 主开关。false = 与改造前逐项一致的串行路径。 */
export const REINITWAVE_RELIEF_ENABLED = true;

export type ReloadKind = "client" | "window" | "workspace" | "tab" | "layout";

export type SideEffect =
    | "nohover"
    | "title"
    | "waveReady"
    | "reinitVersion"
    | "updaterSync"
    | "refocus"
    | "reloadWorkspaceTabs";

/**
 * 副作用执行顺序，与 wave.ts 的 reinitWave() 实际执行顺序一致。
 * nohover 在 reload 前；reloadWorkspaceTabs 在 reload 后、收尾副作用前。
 * 两条路径共用这一份清单，避免开关切换时漏掉某个副作用。
 */
export const SIDE_EFFECT_ORDER: readonly SideEffect[] = [
    "nohover",
    "reloadWorkspaceTabs",
    "title",
    "waveReady",
    "reinitVersion",
    "updaterSync",
    "refocus",
];

export interface Deps {
    clientId: string;
    windowId: string;
    tabId: string;
}

export interface Plan {
    /** 逐批执行；批内并行，批间串行。 */
    batches: ReloadKind[][];
    /** 必须保留的副作用清单（同集同序，两条路径一致）。 */
    sideEffects: readonly SideEffect[];
    /** 是否走减负路径。执行器可用它决定额外断言。 */
    relief: boolean;
}

/**
 * 规划 reload 批次。
 *
 * 依赖边只有两条：window → workspace（要 workspaceid）、tab → layout（要 layoutstate）。
 * client 独立。所以最优是 batch0=[client,window,tab] 并行，batch1=[workspace,layout] 并行。
 * off 路径退回 5 次逐项串行（改造前的顺序），作为回归锁。
 */
export function planReinitWave(deps: Deps, enabled: boolean = REINITWAVE_RELIEF_ENABLED): Plan {
    const batches: ReloadKind[][] = enabled
        ? [
              ["client", "window", "tab"],
              ["workspace", "layout"],
          ]
        : [["client"], ["window"], ["workspace"], ["tab"], ["layout"]];
    return { batches, sideEffects: SIDE_EFFECT_ORDER, relief: enabled };
}

/**
 * 执行决策：只对 planWorkspaceTabReload 给出的 id 发 reload。
 * tabIds 为 null 时一次都不发 —— 抽成函数是为了让「调用次数为 0」可单测。
 */
export function forEachTabToReload(
    tabIds: readonly string[] | null,
    reload: (tabId: string) => void
): void {
    if (tabIds == null) {
        return;
    }
    for (const tabId of tabIds) {
        reload(tabId);
    }
}

/**
 * 决定本次是否重刷 workspace 的所有 tab（每个 tab 一次 RPC）。
 *
 * - 返回 null：跳过（tabids 未变，无需重刷）。
 * - 返回数组：逐个 reload（首帧 / tabids 变化 / 开关 off）。
 *
 * 比较用浅层逐项相等，不排序：tabids 是物理序，顺序变化也算变化。
 */
export function planWorkspaceTabReload(
    prevWsTabIds: readonly string[] | undefined,
    wsTabIds: readonly string[] | undefined,
    enabled: boolean = REINITWAVE_RELIEF_ENABLED
): readonly string[] | null {
    if (!enabled) {
        return wsTabIds ?? [];
    }
    if (prevWsTabIds === undefined) {
        return wsTabIds ?? [];
    }
    const current = wsTabIds ?? [];
    if (prevWsTabIds.length !== current.length) {
        return current;
    }
    for (let i = 0; i < current.length; i++) {
        if (prevWsTabIds[i] !== current[i]) {
            return current;
        }
    }
    return null;
}

// ---------------------------------------------------------------------------
// N-1209-perf-tabswitch-fe-batch-reinit：热切轻量化 + 冷切批量预热的纯决策
// ---------------------------------------------------------------------------

/** 冷切 initWave：一次批量 GetObjects 预热 Workspace Tabs + 当前页 Blocks。 */
export const WAVE_INIT_BATCH_PRIME_ENABLED = true;

/** 热切 reinitWave：5 核心对象单批合并 + 2s 未断连短冷却。 */
export const REINITWAVE_COALESCE_ENABLED = true;

/** 未断连短冷却窗口：窗口内连续热切 0 次 HTTP 对账请求。 */
export const ReinitRpcCooldownMs = 2000;

/**
 * 2s 冷却判定：只有「上次对账成功、WS 一直在线、期间没断连重连」时才跳过本次 RPC。
 * WS 断过/重连过必须重新对账（后端可能重启换端口、对象可能变化）。
 */
export function shouldSkipReinitRpc(opts: {
    now: number;
    lastSuccessTs: number;
    wsOpen: boolean;
    wsReconnectedSinceLast: boolean;
    cooldownMs?: number;
    enabled?: boolean;
}): boolean {
    const enabled = opts.enabled ?? REINITWAVE_COALESCE_ENABLED;
    const cooldownMs = opts.cooldownMs ?? ReinitRpcCooldownMs;
    if (!enabled) {
        return false;
    }
    if (!opts.wsOpen) {
        return false;
    }
    if (opts.wsReconnectedSinceLast) {
        return false;
    }
    if (!(opts.lastSuccessTs > 0)) {
        return false;
    }
    return opts.now - opts.lastSuccessTs < cooldownMs;
}

/**
 * 按需重排判定：只有核心对象 version 真变化（或 tabids 变化、或首帧）才值得
 * 递增 atoms.reinitVersion（每次递增都会触发 TabBar.setSizeAndPosition 同步 DOM 测量）。
 */
export function didReinitObjectsChange(
    prevVersions: ReadonlyMap<string, number>,
    nextObjects: readonly ({ otype?: string; oid?: string; version?: number } | null | undefined)[],
    tabIdsChanged: boolean
): boolean {
    if (tabIdsChanged) {
        return true;
    }
    if (prevVersions.size === 0) {
        return true;
    }
    for (const obj of nextObjects) {
        if (obj == null || obj.otype == null || obj.oid == null) {
            continue;
        }
        const key = `${obj.otype}:${obj.oid}`;
        if (prevVersions.get(key) !== obj.version) {
            return true;
        }
    }
    return false;
}

/**
 * 冷切 initWave 的一次性预热清单：
 * - Workspace 全部 tabids + pinnedtabids（去掉初始 tab 自己）的 tab:<id>
 * - 初始 tab 的全部 block:<id>
 * 去重、过滤空 id。旧路径是 16 次散装 GetObject("tab:*") + 挂载时 N 次 GetObject("block:*")。
 */
export function buildInitWavePrimeORefs(
    ws: { tabids?: string[]; pinnedtabids?: string[] } | null | undefined,
    initialTab: { oid?: string; blockids?: string[] } | null | undefined
): string[] {
    const orefs: string[] = [];
    const seen = new Set<string>();
    const initialTabId = initialTab?.oid;
    const addORef = (otype: string, id: unknown) => {
        if (typeof id !== "string" || id === "") {
            return;
        }
        if (otype === "tab" && id === initialTabId) {
            return;
        }
        const oref = `${otype}:${id}`;
        if (seen.has(oref)) {
            return;
        }
        seen.add(oref);
        orefs.push(oref);
    };
    for (const tabId of ws?.tabids ?? []) {
        addORef("tab", tabId);
    }
    for (const tabId of ws?.pinnedtabids ?? []) {
        addORef("tab", tabId);
    }
    for (const blockId of initialTab?.blockids ?? []) {
        addORef("block", blockId);
    }
    return orefs;
}

// ---------------------------------------------------------------------------
// cold-tab-switch-perf Pack 2：冷切首屏 prime 拆分（纯决策）
// ---------------------------------------------------------------------------

export interface InitWavePrimePlan {
    /** 首屏阻塞集：当前 initialTab 的 block:*（TileLayout 挂载时逐块读，
     *  缺失会闪空组过滤/报错，必须 root.render 前就位）。 */
    firstScreenORefs: string[];
    /** 首帧后补齐集：workspace 其他未打开 Tab 的 tab:*（TabBar 悬浮卡/切换预热的
     *  旁路数据，缺失时单件懒加载仍是兜底）。 */
    deferredORefs: string[];
}

/**
 * 把 buildInitWavePrimeORefs 的清单拆成「首屏必需」与「首帧后补齐」两段：
 * - block:* → 首屏必需（首屏渲染的是当前 Tab 的块）
 * - tab:*（workspace 其他 Tab）→ 首帧后补齐（当前 Tab 本体已由 core objects 批次拉过）
 *
 * 拆分是按 otype 分桶（无重复无遗漏）：deferredORefs + firstScreenORefs 按原序拼接
 * 还原出 buildInitWavePrimeORefs(ws, initialTab)（tab:* 在前、block:* 在后）。
 */
export function splitInitWavePrimeORefs(
    ws: { tabids?: string[]; pinnedtabids?: string[] } | null | undefined,
    initialTab: { oid?: string; blockids?: string[] } | null | undefined
): InitWavePrimePlan {
    const firstScreenORefs: string[] = [];
    const deferredORefs: string[] = [];
    for (const oref of buildInitWavePrimeORefs(ws, initialTab)) {
        if (oref.startsWith("block:")) {
            firstScreenORefs.push(oref);
        } else {
            deferredORefs.push(oref);
        }
    }
    return { firstScreenORefs, deferredORefs };
}

/**
 * 冷切阶段 1（root.render 之前）的单次批量预热清单（cold-tab-switch-perf）：
 *
 * 实测发现若把 ws.tabids 推迟到 Stage 2 再 prime，Stage 1 挂载 <TabBar> 会立刻触发
 * 22+ 个散装 GetObject("tab:*") 塞满 6 连接池，反手把 Stage 2 的 layout 加载堵死 773~1395ms。
 * 改为在 root.render 前合并进单次 ObjectService.GetObjects 批量 RPC（本地 SQLite ~10ms）：
 *   1. layout:<layoutstate>（最优先：Stage 1 骨架按真实分栏渲染 + Stage 2 免二次 reload）
 *   2. block:<id>（当前 Tab 的块：Stage 2 打开闸门 0ms 缓存命中）
 *   3. tab:<id>（Workspace 其他 Tab：TabBar 渲染 0 次散装请求、0 次二次重绘）
 *
 * 即使超大型工作区（>64 对象）需要分批，layout 与当前 Tab 的 block:* 仍保证排在第 1 批。
 */
export function buildColdInitBatchORefs(
    ws: { tabids?: string[]; pinnedtabids?: string[] } | null | undefined,
    initialTab: { oid?: string; layoutstate?: string; blockids?: string[] } | null | undefined
): string[] {
    const orefs: string[] = [];
    const seen = new Set<string>();
    const add = (oref: string) => {
        if (!oref || seen.has(oref)) {
            return;
        }
        seen.add(oref);
        orefs.push(oref);
    };
    if (typeof initialTab?.layoutstate === "string" && initialTab.layoutstate !== "") {
        add(`layout:${initialTab.layoutstate}`);
    }
    const plan = splitInitWavePrimeORefs(ws, initialTab);
    for (const oref of plan.firstScreenORefs) {
        add(oref);
    }
    for (const oref of plan.deferredORefs) {
        add(oref);
    }
    return orefs;
}
