// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { agentDoneElapsedMs, formatDoneElapsed, isAgentDoneUnread } from "@/app/agent-status/agent-status-done-unread";
import { ackBumpAtom, agentStatusDoneAckStore } from "@/app/agent-status/agent-status-done-ack-store";
import { nowMinuteTickAtom } from "@/app/agent-status/agent-status-done-tick";
import { AgentStatusStore, agentStatusStoreBumpAtom } from "@/app/agent-status/agent-status-store";
import type { AgentStatus } from "@/app/agent-status/agent-status-types";
import { deriveAgentStatusView, type AgentStatusView } from "@/app/agent-status/agent-status-view";
import { isAgentStatusUnread, normalizeTimeMs, type AgentStatusFp } from "@/app/agent-status/agent-status-unread";
import { isAgentTerminalMeta } from "@/app/view/term/agent-meta";
import { makeAgentTraceId, pslogEvent } from "@/app/store/pslog-trace";
import { SessionOverviewModel } from "@/app/session-overview/session-overview-model";
import * as WOS from "@/store/wos";
import { expandBlockIdsWithSubblocks as expandBlockIdsWithSubblocksPure } from "@/app/tab/tab-block-collect";
import { atom, Atom, Getter } from "jotai";
import { useEffect } from "react";
import { useAtomValue } from "jotai";

/**
 * C 层 (顶部 app tab) agent status 聚合有两条管线：
 * - `getTabAgentStatusDotsAtom`：旧未阅提醒，只收 D / R.blocked / S.stale，供强制可见判定。
 * - `getTabAgentStatusEntriesAtom`：B / C / G 展示源，收 Tab 内全部 Agent 状态。
 * 两条管线都读 AgentStatusStore 的 presented atom，不新增 RPC，也不互相改变 read 语义。
 *
 * 旧未阅圆点设计要点：
 * - 不主动 acquire block；workspace 级 hook 已让相关 block 持有订阅。
 * - working/running 不进入旧圆点，避免把运行态误当未阅提醒。
 * - D(100) > blocked(70) > S.stale(40)，仅返回未阅信号。
 * - TabBadges 的 legacy 分支保留主图标 1 + 副点 2 的既有裁切。
 */

/** R = blocked/阻塞, D = done/完成未阅, S = stale/卡住(长时间无更新). */
export type TabAgentStatusDotKind = "R" | "D" | "S";

export interface TabAgentStatusDot {
    blockId: string;
    kind: TabAgentStatusDotKind;
    state: string;
    /** perceived display color — done=green, blocked=amber, stale=purple. working 不上 tab 圆点。 */
    color: string;
    /** elapsed label for D ("10m") and S ("no update for 12m"). R leaves this empty. */
    elapsedText: string;
    title: string;
}

/** All Agent states in a Tab, including idle / working / seen states. */
export interface TabAgentStatusEntry {
    blockId: string;
    status: AgentStatus;
    view: AgentStatusView;
    provider: string;
    sessionId?: string;
    /** Block meta is passed through for legacy persona / provider resolution. */
    meta: Record<string, unknown> | null;
}

// 按 tabId 缓存 derived atom — 见 getTabAgentStatusDotsAtom 注释 (回归修复 c2f8862a).
const TabAgentStatusDotAtomCache = new Map<string, Atom<TabAgentStatusDot[]>>();
const TabAgentStatusEntryAtomCache = new Map<string, Atom<TabAgentStatusEntry[]>>();

/**
 * 测试专用: 清掉 getTabAgentStatusDotsAtom 的 tab atom 缓存.
 * 生产代码不应调用 — 同一 tabId 在组件 mount/unmount 全周期内应返回同一 atom 引用,
 * 调用本函数会破坏 useAtomValue 内部 useEffect 的 dep `atom` 稳定性, 引发 setState 死循环.
 */
export function __resetTabAgentStatusDotAtomCacheForTests(): void {
    TabAgentStatusDotAtomCache.clear();
}

export function __resetTabAgentStatusEntryAtomCacheForTests(): void {
    TabAgentStatusEntryAtomCache.clear();
}


// 对一组 tabIds 派生"本工作区该 acquire 的 blockId 全集 (顶层 + inline 子 block)".
// 缓存以 tabIds.join("") 为 key, 避免每次渲染都重建一个 derived atom.
// 反应式: 它订阅每个 tab/block 的 WOS atom, 任一变化 (tab.blockids 增删、block.subblockids 增删)
// 都会重 derive, 上层 useAtomValue 拿到新列表后重跑 acquire/release 配对.
const WorkspaceBlockIdsAtomCache = new Map<string, Atom<string[]>>();

// 对一组 tabIds 派生"有未阅 agent 状态点 (D 或 R.blocked) 的 tabId 集合".
// 供 TabBar/VTabBar 的 visibleTabIds 过滤使用: 即使某 tab 非激活、非悬停、非本次启动新开,
// 只要有未阅点就强制 keep 到 visibleTabIds — 否则该 TabInner 不挂载, dots 永远画不出来,
// 用户必须先点过去才看到状态 (这正是本次要修的 bug).
//
// 缓存: 以 tabIds.join(" ") 为 key. 每次调用都 new outer atom 会让 useAtomValue 重新订阅,
// 触发 TabBar/VTabBar 重 render, 重 render 又调 getTabsWithUnreadDotsAtom 又 new atom →
// 死循环 (Tooltip "Maximum update depth exceeded"). 用缓存复用同一个 outer atom.
//
// 但是单纯缓存会重蹈 stale 闭包的内层 atom snapshot bug —— 内层 `getTabAgentStatusDotsAtom`
// 仍每次 new, cached outer atom 闭包里持有的 `tabDotAtoms[i]` 是首次构建的 inner atom 实例,
// 那份 inner atom 不再被 bump 推动. 解法: outer atom 显式订阅 ackBumpAtom, 把 ack 写入
// (markDoneAcked / clearDoneAcked) 当作 outer 的 invalidation 信号; bump 会强制 outer 重 derive,
// 重新执行闭包读取内层 atom, 此时内层 atom 会重新读取 doneAckedAtAtom 最新值.
const TabsWithUnreadDotsAtomCache = new Map<string, Atom<Set<string>>>();

export function getTabsWithUnreadDotsAtom(tabIds: string[]): Atom<Set<string>> {
    const key = tabIds.join(" ");
    const cached = TabsWithUnreadDotsAtomCache.get(key);
    if (cached != null) return cached;
    const tabDotAtoms = tabIds.map((id) => getTabAgentStatusDotsAtom(id));
    const derived = atom<Set<string>>((get) => {
        // 订阅 ackBumpAtom 强制 outer 在任何 ack 写入 (markDoneAcked / clearDoneAcked /
        // markAgentStatusAcked 现在也 bump) 时重 derive, 走一遍内层 atom 拿最新 doneAckedAtAtom.
        // 否则 cached outer 闭包持有的 inner atom 实例在它首次被 inner 创建时已 "freeze",
        // 后续 outer 重 derive 不会让那份 inner 重新读 atom.
        get(ackBumpAtom);
        const out = new Set<string>();
        for (let i = 0; i < tabIds.length; i++) {
            const dots = get(tabDotAtoms[i]);
            if (dots != null && dots.length > 0) {
                out.add(tabIds[i]);
            }
        }
        return out;
    });
    TabsWithUnreadDotsAtomCache.set(key, derived);
    return derived;
}

export function getWorkspaceBlockIdsAtom(tabIds: string[]): Atom<string[]> {
    const key = tabIds.join("");
    const cached = WorkspaceBlockIdsAtomCache.get(key);
    if (cached != null) return cached;
    const derived = atom<string[]>((get) => {
        const out: string[] = [];
        const seen = new Set<string>();
        // W2-2: 与消费侧 (getTabAgentStatusEntriesAtom) 同一份 isAgentTerminalMeta 判定 ——
        // 普通终端 / preview / webview 块永远不会有 agent 状态, 逐块 acquire 只会白发
        // GetAgentStatus RPC + agentstatus WPS 订阅.
        const considerBlock = (blockId: string): void => {
            if (seen.has(blockId)) return;
            seen.add(blockId);
            const block = get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", blockId)));
            if (isAgentTerminalMeta(block?.meta ?? null)) {
                out.push(blockId);
            }
        };
        for (const tabId of tabIds) {
            const tab = get(WOS.getWaveObjectAtom<Tab>(WOS.makeORef("tab", tabId)));
            const topIds = tab?.blockids;
            if (topIds == null) continue;
            for (const topId of topIds) {
                considerBlock(topId);
                const block = get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", topId)));
                const sub = block?.subblockids;
                if (sub == null) continue;
                for (const subId of sub) {
                    considerBlock(subId);
                }
            }
        }
        return out;
    });
    WorkspaceBlockIdsAtomCache.set(key, derived);
    return derived;
}

function rankPriority(kind: TabAgentStatusDotKind, state: string): number {
    if (kind === "D") return 100;
    if (state === "blocked") return 70;
    // S (stale) 上圆点但排最后 (决策 1-(a)): 只在没有 D/blocked 时进主槽, 否则落副槽小点.
    if (kind === "S") return 40;
    // working 不上 tab 圆点 (collectBlockDots 已过滤); 仅 30 兜底.
    return 30;
}

function updatedAtMs(status: AgentStatus): number {
    const u = status.updatedAt;
    if (typeof u === "number") return u < 1e12 ? u * 1000 : u;
    return 0;
}

/**
 * 把 tab.blockids 顶层 block 展开成"顶层 + 各自 inline 子 block"全集.
 * inline-tab 子 block 列在父 Block.subblockids, 用户从未切到的 tab 里这些子 block
 * 不会被 InlineTabBlock 渲染, 也不会触发 useInlineTabAgentStatus 的 acquire;
 * C 层聚合若只走 tab.blockids 就会漏掉它们的 agent 状态, 所以这里一并并入.
 */
// 展开逻辑已收口到 tab/tab-block-collect（与「更多」菜单、Tab 悬浮卡同口径）。
// 这里只保留 Getter 适配的薄包装，判定顺序与输出保持等价：
//  - 空输入原样返回（不新建数组）
//  - 顶层在前、子块紧随、首次出现优先去重
function expandBlockIdsWithSubblocks(get: Getter, blockIds: string[]): string[] {
    if (blockIds.length === 0) return blockIds;
    return expandBlockIdsWithSubblocksPure(blockIds, (blockId) =>
        get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", blockId))) as Block | null
    );
}

function collectBlockDots(
    get: Getter,
    blockIds: string[],
    ackedFpMap: Record<string, string>,
    doneAckedAtMap: Record<string, number>
): TabAgentStatusDot[] {
    const store = AgentStatusStore.getInstance();
    // expand: 每个 tab.blockids 顶层 block, 若其含 inline 子 block (subblockids), 一并纳入聚合,
    // 否则非激活 inline 子 block 的 D 点在任何 tab 上都会缺失.
    const expanded = expandBlockIdsWithSubblocks(get, blockIds);
    const dots: TabAgentStatusDot[] = [];
    for (const blockId of expanded) {
        // 读 presented atom 而不是 raw: stale 是 applyStaleness 在前端按阈值现算出来的
        // (working 超 2min/5min 无续约), raw atom 里永远只有 working, 拿不到 stale.
        const statusAtom = store.peekPresentedStatusAtom(blockId);
        if (statusAtom == null) continue;
        const status = get(statusAtom);
        if (status == null) continue;
        // [DIAG] D 复活排查探针: 进入每个 block 的判定循环时, 记录 doneAckedAtMap 的来源,
        // 用于排查 derive 是不是从 stale atom 读到 0. 排查完后删除.
        // 触发条件: state=idle 且 prevState 非 idle (即可能产生 D 的状态), 每次循环都打一条,
        // 确认 map 在 derive 入口处 selfVal 是否真的为 0 还是说已经被写入.
        if (
            (status.state === "idle" || status.state === "done") &&
            status.prevState != null &&
            status.prevState !== "idle" &&
            status.prevState !== "unknown"
        ) {
            const selfVal = doneAckedAtMap[blockId] ?? 0;
            const updatedAtMs = normalizeTimeMs(status.updatedAt);
            pslogEvent({
                event: "agent.status",
                stage: "transition",
                blockid: blockId,
                traceid: makeAgentTraceId(blockId, status.sessionId ?? ""),
                reason: "D-derive-entry",
                outcome: `${status.state}|prev=${status.prevState ?? ""}|selfAck=${selfVal}|upd=${updatedAtMs}`,
                durationms: updatedAtMs,
            });
        }
        // ackedFpMap[blockId] 在写入时由 statusFingerprint(status) 产出 (state|phase|source),
        // 结构上必为 AgentStatusFp 模板字面量类型; 但 localStorage 反序列化与 Record<string,string>
        // 索引会让 TS 拿到宽 string, 这里窄化回 AgentStatusFp 以满足 isAgentStatusUnread 形参类型.
        const ackedFpRaw = ackedFpMap[blockId] ?? null;
        const ackedFp: AgentStatusFp | null = ackedFpRaw == null ? null : (ackedFpRaw as AgentStatusFp);
        const doneAckedAt = doneAckedAtMap[blockId] ?? 0;
        const unread = isAgentStatusUnread(status, ackedFp);
        const doneUnread = isAgentDoneUnread(status, doneAckedAt);
        if (!unread && !doneUnread) continue;
        if (doneUnread) {
            // D 与 R 是两条独立事件流, 各自有独立 ack map (doneAckedAtAtom vs ackedFpAtom).
            // 用户点 header 同时写两边只是"当下清显示", 不应让上一轮 R 的 fp 残留把
            // 下一轮 D 永久压死 — 否则一旦 block 在 ack 后又 working→idle 再跳一次,
            // ackedFpMap[blockId] 永驻不清 (markAgentStatusAcked 只覆盖不删, transition
            // 也只清 doneAckedAt), D 被这条 sticky fp 长期 silence, C 永远不亮完成态.
            // D 是否已读全权交给 isAgentDoneUnread (updatedAt vs doneAckedAt) 判定即可.
            const elapsedMs = agentDoneElapsedMs(status, Date.now());
            // [DIAG] D 复活排查探针: 每次 tab 圆点 derive 出一个 D 时, 打一份关键数值
            // (updatedAt, doneAckedAt, prevState, 当前 state) 进 pslog, 让我能反推
            // D 是"用户新一轮完成" (updatedAt > doneAckedAt 且 prevState=working) 还是
            // "ack 丢失 / atom 重建漏 prev" 等场景. reason="D-derive", outcome=state,
            // durationms=updatedAt(ms); doneAckedAt 与 prevState 因 pslog 字段定型放进
            // trace 后缀 (用 trace 字段为控制零字符量限制,够 grep 即可). 排查完后删除.
            const updatedAtMs = normalizeTimeMs(status.updatedAt);
            pslogEvent({
                event: "agent.status",
                stage: "transition",
                blockid: blockId,
                traceid: makeAgentTraceId(blockId, status.sessionId ?? ""),
                reason: "D-derive",
                outcome: `${status.state}|prev=${status.prevState ?? ""}|ack=${doneAckedAt}|upd=${updatedAtMs}`,
                durationms: updatedAtMs,
            });
            dots.push({
                blockId,
                kind: "D",
                state: status.state,
                // D 完成 tab 圆点走主题感知 --agent-done-color (与 success 解耦), 回退 #22c55e,
                // 不再硬编码绿 — 之前硬 #22c55e 在深色主题下与 accent 绿撞色.
                color: "var(--agent-done-color, #22c55e)",
                elapsedText: formatDoneElapsed(elapsedMs),
                title: `Agent done ${formatDoneElapsed(elapsedMs)} ago — switch to block to dismiss`,
            });
        } else if (status.state === "blocked") {
            // R 类仅收 blocked: working/running 不上顶部 tab 圆点 (用户拍板: "完成、阻塞这样的状态
            // 才显示状态到 app 的 tab"). 已阅判定仍走 isAgentStatusUnread.
            dots.push({
                blockId,
                kind: "R",
                state: status.state,
                color: "var(--warning-color, #f59e0b)",
                elapsedText: "",
                title: `Agent blocked — click tab to view`,
            });
        } else if (status.state === "stale") {
            // S 类 (stale/卡住): 决策 1-(a) —— 上顶部 tab 圆点, 但优先级最低
            // (rankPriority S=40), 只在没有 D/blocked 时才进主槽, 否则落 TabBadges 副槽小紫点.
            // 已阅判定沿用 isAgentStatusUnread (决策 2: stale 可 ack).
            const staleMs = agentDoneElapsedMs(status, Date.now());
            const staleText = formatDoneElapsed(staleMs);
            dots.push({
                blockId,
                kind: "S",
                state: status.state,
                color: "var(--agent-stale-color, #a855f7)",
                elapsedText: staleText,
                title: `Agent stale — no update for ${staleText} — click tab to view`,
            });
        }
        // 其它 R 状态 (working/running/unknown) 不收, 避免在跑的 agent 把顶部 tab 涂成一片
        // accent 绿与 D 完成态绿撞色. 这些状态走 A 头部徽章与 Session Overview chip 已足够提示.
    }
    dots.sort((a, b) => {
        const pa = rankPriority(a.kind, a.state);
        const pb = rankPriority(b.kind, b.state);
        if (pa !== pb) return pb - pa;
        // 同优先级按 updatedAt 倒序: 新的更靠前
        const ua = updatedAtFromBlockId(get, a.blockId);
        const ub = updatedAtFromBlockId(get, b.blockId);
        return ub - ua;
    });
    return dots;
}

function updatedAtFromBlockId(get: Getter, blockId: string): number {
    const store = AgentStatusStore.getInstance();
    const statusAtom = store.peekStatusAtom(blockId);
    if (statusAtom == null) return 0;
    const status = get(statusAtom);
    return status == null ? 0 : updatedAtMs(status);
}

/**
 * 返回该 app tab 下"未阅 agent 状态点"的聚合 atom. D (完成态未阅) 走 agent-status 自有通道,
 * 与 R 共用一份 ack map; 渲染时由 TabBadges 主槽 + 2 副点裁切, 不进 store/badge.ts 管线.
 */
export function getTabAgentStatusDotsAtom(tabId: string): Atom<TabAgentStatusDot[]> {
    if (tabId == null) {
        const empty = atom<TabAgentStatusDot[]>([]);
        return empty;
    }
    // 缓存按 tabId — 每次返回同一 atom 引用. 原因 (回归修复 c2f8862a):
    // 不缓存时每次组件 render 都 new atom, useAtomValue 的内部 useEffect dep `[store, atom, delay]`
    // 看到 atom 引用变化 → 旧 effect cleanup (unsub) → 新 effect 立刻 rerender() →
    // 组件 rerender → 又调 getTabAgentStatusDotsAtom → 又 new atom → 又 rerender →
    // 嵌套 50 次后 React 报 "Maximum update depth exceeded" (chunk-6FTAPBNO:87).
    //
    // c2f8862a 担心的 "unmount 后复 mount 拿 stale snapshot" 在 jotai v2 不成立:
    // derived atom 重新被订阅时会重新执行 derive 读最新 ackedFpAtom / doneAckedAtAtom /
    // ackBumpAtom 值, 不会停在旧快照.  ackBumpAtom 订阅已覆盖曾经的 "no subscribers → 不重算"
    // 盲区.
    let rtn = TabAgentStatusDotAtomCache.get(tabId);
    if (rtn != null) return rtn;
    const tabOref = WOS.makeORef("tab", tabId);
    const tabAtom = WOS.getWaveObjectAtom<Tab>(tabOref);
    const overview = SessionOverviewModel.getInstance();
    rtn = atom((get) => {
        const tab = get(tabAtom);
        const blockIds = tab?.blockids ?? [];
        if (blockIds.length === 0) return [];
        const ackedFpMap = get(overview.agentStatusAckedFpAtom) ?? {};
        const doneAckedAtMap = get(agentStatusDoneAckStore.doneAckedAtAtom) ?? {};
        // Force re-derive on any ack write/clear — see agent-status-done-ack-store
        // comment on ackBumpAtom for the reasoning (bypasses jotai "no subscribers
        // → don't recompute" blind spot when VTabWrapper unmounts then remounts).
        // Both R-class (ackedFpAtom) and D-class (doneAckedAtAtom) writes are covered.
        get(ackBumpAtom);
        // Also subscribe to the R-class ack atom directly — markAgentStatusAcked
        // writes to agentStatusAckedFpAtom but does NOT bump ackBumpAtom, so
        // R-class stale snapshots survive tab switch-back when the derived atom
        // was unsubscribed (VTabWrapper unmount) and the jotai snapshot was
        // retained across the unmount boundary.  The R-class has no minute-tick
        // to force a re-derive either (only D-class opts into nowMinuteTickAtom).
        // Reading ackedFpAtom here creates the dependency so any write to it
        // (markAgentStatusAcked) invalidates and re-renders this derived atom.
        get(overview.agentStatusAckedFpAtom);
        // N-1210: 订阅 store 侧「entry 诞生/消亡」信号。聚合 atom 用 peek 只偷看已 acquire 的
        // entry，若某个 block 是在本 atom 首次派生之后才被 acquire（新建 agent / 非激活 tab 的
        // inline 子 block），没有这条依赖就永不重派生 → 该 agent 在 Tab 栏永久缺员。
        get(agentStatusStoreBumpAtom);
        const dots = collectBlockDots(get, blockIds, ackedFpMap, doneAckedAtMap);
        // 仅在有 D/S 点亮时才订阅 nowMinuteTickAtom — 不必让无点亮的 tab 跟着分钟刷新空跑.
        // 把 get 放在后面, 没有产生 D/S 的就跳过这次订阅, 减少无谓 rederive.
        // D 需要它刷新 "done 10m ago"; S 需要它刷新 "no update for 12m".
        // (working→stale 的翻转本身不靠这里: presented atom 在 raw.state==="working" 时
        // 已自己订阅了 tick, 见 AgentStatusStore.)
        if (dots.some((d) => d.kind === "D" || d.kind === "S")) {
            get(nowMinuteTickAtom);
        }
        return dots;
    });
    TabAgentStatusDotAtomCache.set(tabId, rtn);
    return rtn;
}

/**
 * 返回该 app tab 下全部 Agent 的呈现状态，而不是只返回未阅提醒。
 *
 * B / C / G 三种 Tab 编码共享这一份数据。旧 getTabAgentStatusDotsAtom 仍只负责
 * D / R / S 未阅提醒与「强制可见」判定，两条管线刻意分开：working 可见不等于未阅。
 */
export function getTabAgentStatusEntriesAtom(tabId: string): Atom<TabAgentStatusEntry[]> {
    if (tabId == null) {
        return atom<TabAgentStatusEntry[]>([]);
    }
    const cached = TabAgentStatusEntryAtomCache.get(tabId);
    if (cached != null) return cached;

    const tabAtom = WOS.getWaveObjectAtom<Tab>(WOS.makeORef("tab", tabId));
    const overview = SessionOverviewModel.getInstance();
    const store = AgentStatusStore.getInstance();
    const derived = atom<TabAgentStatusEntry[]>((get) => {
        const tab = get(tabAtom);
        const blockIds = tab?.blockids ?? [];
        if (blockIds.length === 0) return [];

        const ackedFpMap = get(overview.agentStatusAckedFpAtom) ?? {};
        const doneAckedAtMap = get(agentStatusDoneAckStore.doneAckedAtAtom) ?? {};
        get(ackBumpAtom);
        get(overview.agentStatusAckedFpAtom);
        // N-1210: 同上，entries 是 B / C / G 三个展示面的数据源，缺了这条依赖
        // 后 acquire 的 agent 永远不会出现在头像栈 / 状态轨 / +N 计数里。
        get(agentStatusStoreBumpAtom);

        const expanded = expandBlockIdsWithSubblocks(get, blockIds);
        const entries: TabAgentStatusEntry[] = [];
        for (const blockId of expanded) {
            const block = get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", blockId)));
            if (!isAgentTerminalMeta(block?.meta ?? null)) continue;
            const statusAtom = store.peekPresentedStatusAtom(blockId);
            if (statusAtom == null) continue;
            const status = get(statusAtom);
            if (status == null) continue;

            const ackedFpRaw = ackedFpMap[blockId] ?? null;
            const ackedFp: AgentStatusFp | null = ackedFpRaw == null ? null : (ackedFpRaw as AgentStatusFp);
            const view = deriveAgentStatusView({
                status,
                blockId,
                ackedFp,
                doneAckedAt: doneAckedAtMap[blockId] ?? 0,
                nowMs: Date.now(),
            });
            if (view == null) continue;

            entries.push({
                blockId,
                status,
                view,
                provider: status.provider,
                sessionId: status.sessionId,
                meta: (block?.meta ?? null) as Record<string, unknown> | null,
            });
        }

        if (entries.some((entry) => entry.view.state === "done" || entry.view.state === "stale")) {
            get(nowMinuteTickAtom);
        }
        return entries;
    });
    TabAgentStatusEntryAtomCache.set(tabId, derived);
    return derived;
}

/**
 * 让本工作区所有 tab 的顶层 block 及 inline 子 block 都在 AgentStatusStore 持有一份订阅
 * (acquire), 即使该 tab 没被切到、InlineTabBlock 没挂载也照常订阅.
 *
 * 必要性: C 层聚合用 peekStatusAtom 只看"已 acquire 过的 blockId", 对从未切到过的 tab,
 * 其 inline 子 block 的 useInlineTabAgentStatus / TermViewModel 都没跑过 acquire, peekStatusAtom
 * 会返回 null → 该 tab 的"未阅 agent 状态点"在 Tab 栏永远不显示, 必须先切到该 tab 才浮现.
 * 在 TabBar/VTabBar 层 (始终挂载) 调本 hook 把本工作区所有相关 block 都 acquire 一遍,
 * 让 store 全程持有订阅, peekStatusAtom 才有数据可读 — 非激活 tab 也能在 Tab 栏显示状态.
 *
 * 引用计数由 AgentStatusStore.acquire/release 配对维护; Strict Mode 下 cleanup→remount 之间
 * 的零 refCount 窗口由 store 内部 TEARDOWN_DELAY_MS 兜底 (acquire 抵达会取消 teardown),
 * 这里只管按 effect 生命周期配对 acquire/release 即可.
 */
export function useAcquireWorkspaceBlockStatuses(tabIds: string[]): void {
    const store = AgentStatusStore.getInstance();
    // 反应式取得本工作区所有相关 block (顶层 + inline 子 block) 的全集; 任一 tab/block 变化会重 derive,
    // 上层 useAtomValue 触发 re-render.
    const blockIds = useAtomValue(getWorkspaceBlockIdsAtom(tabIds));
    // 仅在 blockIds 实际集合变化时重做 acquire/release, 避免每次 derive 产生新数组引用就重新订阅
    // (否则会触发 store 的 teardown 兜底逻辑反复 un/subscribe 同一批 block, 浪费 GetAgentStatus 请求).
    const blockKey = blockIds.join(" ");
    useEffect(() => {
        for (const blockId of blockIds) {
            store.acquire(blockId);
        }
        return () => {
            for (const blockId of blockIds) {
                store.release(blockId);
            }
        };
        // 依赖用稳定的 blockKey 字符串而不是 blockIds 数组本身; effect body 里仍按 blockIds 配对.
        // blockIds 在每次 derive 是新引用, blockKey 在内容不变时是同一字符串.
    }, [store, blockKey]);
}
