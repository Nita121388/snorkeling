// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// SessionRow 右侧运行徽章（细粒度）。
//
// 与左侧 `RunningDot` 分工：
//   RunningDot  粗粒度、不带文字，只回答「这个会话有活着的块」（点击跳转）。
//   本组件      细粒度、带状态词与跑时，回答「跑到哪一步 + 跑了多久」。
//
// 呈现数据全部来自 `buildSessionRunBadgeView()`（纯函数，React 无关），
// 本组件只把 view 装配成 DOM。文案来源是共享的 `agentStatusPresentation`，
// 所以与 block 头部徽章、Overview chip 不可能漂移。
//
// 为什么不用 `RunningDot` 那套 `shellprocstatus` 当唯一输入：进程活着 ≠ agent 在产出。
// `AgentStatus` 才有 phase（thinking / tool）与 activeSince，才能算出跑时。
//
// 布局约束（不要改）：
//   徽章是 `row-meta` 的 flex 子项 + `ml-auto`。元信息行本身是 flex-wrap，
//   默认 320px 宽度下左侧 5–6 个元素已占满 1 行，所以徽章会把该行撑成 2 行
//   （实测 15 → 38px）。这是已知代价，见
//   design/prototypes/aisessions-running-indicator/README.md。

import { useAgentSecondTick } from "@/app/agent-status/agent-status-second-tick";
import { AgentStatusStore } from "@/app/agent-status/agent-status-store";
import type { AgentStatus } from "@/app/agent-status/agent-status-types";
import { formatAgentChipRuntime } from "@/app/agent-status/agent-status-runtime";
import { Tooltip } from "@/app/element/tooltip";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import "@/app/view/aisessions/session-run-badge.scss";
import { cn, useAtomValueSafe } from "@/util/util";
import * as jotai from "jotai";
import * as React from "react";
import { buildSessionRunBadgeView } from "./session-run-badge-view";
import type { SessionRunningState } from "./use-sessions-running";

/**
 * 读取某个 block 的 canonical AgentStatus（presented = 含 staleness 翻转）。
 *
 * 与 `block.tsx` 的 `useInlineTabAgentStatus` 同一套 acquire/release 引用计数：
 * 行滚出视口即释放订阅，不会给长列表白付 N 份事件订阅。
 *
 * 先用 `peekPresentedStatusAtom` 探测：从未被订阅过的 block（比如这个 block
 * 从没打开过）不该因为出现在列表里就新建订阅 —— 那种情况走「进程存活」降级分支，
 * 不为了一个徽章给整个列表挂 N 份 agentstatus 事件监听。
 */
function useSessionAgentStatus(blockId: string | null): AgentStatus | null {
    const store = AgentStatusStore.getInstance();
    const [statusAtom, setStatusAtom] = React.useState<jotai.Atom<AgentStatus | null> | null>(null);

    React.useEffect(() => {
        if (blockId == null || blockId === "") {
            setStatusAtom(null);
            return;
        }
        const existing = store.peekPresentedStatusAtom(blockId);
        if (existing == null) {
            setStatusAtom(null);
            return;
        }
        const atom = store.acquire(blockId);
        setStatusAtom(atom);
        return () => {
            store.release(blockId);
        };
    }, [store, blockId]);

    return useAtomValueSafe(statusAtom);
}

export type SessionRunBadgeProps = {
    /** 该会话的活跃块（null = 没有活着的块）。 */
    runningState?: SessionRunningState | null;
    /** 该会话正在跑 GUI 对话（没有 block 时也能有这条信息）。 */
    chatRunning?: boolean;
    /** 后台无头运行态（agentrun，F-1213 Pack 5）：存在时优先于其它分支。 */
    run?: HeadlessAgentRun | null;
    onJumpToBlock: (runningState: SessionRunningState) => void;
};

/**
 * 后台无头运行态（wshrpc.AgentRunSnapshot 的最小形状，F-1213 Pack 5）。
 * 从 wps `agentrun` 事件流维护，不直接依赖生成的 gotypes（避免把 Go 生成物
 * 绑进组件 props）。 */
export type HeadlessAgentRun = {
    runId: string;
    source: string;
    sessionId?: string;
    state: string;
    phase?: string;
    toolName?: string;
    title?: string;
    error?: string;
    startedAt?: number;
    updatedAt?: number;
};

/** 后台无头运行的展示形状（纯函数产出，供单测锁定）。 */
export type HeadlessRunBadgeView = {
    /** 主文案：Thinking / Tool: x / Replying / Running / Background / Error。 */
    label: string;
    /** 跑时文本，空串 = 不显示。 */
    runtime: string;
    /** 完整 tooltip。 */
    title: string;
    /** 徽章根元素 class 后缀（is-streaming / is-idle / is-error）。 */
    classSuffix: string;
    /** FA 图标名（流式态走圆点渲染，空串）。 */
    icon: string;
    /** 是否处于活跃产出态（决定是否订阅秒级跑时）。 */
    active: boolean;
};

/**
 * 后台无头运行态 → 徽章视图（纯函数，React 无关，单测锁定）。
 *
 * 分支：
 *   queued/sending/streaming → 状态词（phase/toolName）+ 跑时，活跃产出
 *   idle                     → 「后台保活」（区别于普通已结束会话）
 *   error                    → 出错
 *   aborted/closed           → null（历史会话不渲染）
 */
export function buildHeadlessRunBadgeView(
    run: HeadlessAgentRun | null | undefined,
    nowMs: number
): HeadlessRunBadgeView | null {
    if (run == null) return null;
    switch (run.state) {
        case "queued":
        case "sending":
        case "streaming": {
            let label = "Running";
            if (run.phase === "thinking") label = "Thinking";
            else if (run.phase === "reply") label = "Replying";
            else if (run.phase === "tool") label = run.toolName ? `Tool: ${run.toolName}` : "Tool";
            const since = run.startedAt ?? run.updatedAt ?? nowMs;
            return {
                label,
                runtime: formatAgentChipRuntime(since, nowMs),
                title: `Headless run in progress — ${label.toLowerCase()}; closing this view does not interrupt it`,
                classSuffix: "is-streaming",
                icon: "",
                active: true,
            };
        }
        case "idle":
            return {
                label: "Background",
                runtime: "",
                title: "Headless run finished its turn — the agent stays warm in the background",
                classSuffix: "is-idle",
                icon: "moon",
                active: false,
            };
        case "error":
            return {
                label: "Error",
                runtime: "",
                title: run.error || "Headless run failed",
                classSuffix: "is-error",
                icon: "triangle-exclamation",
                active: false,
            };
        default:
            return null;
    }
}

// ---------------------------------------------------------------------------
// wps agentrun 事件源（模块级，row/detail 共享，一次订阅全列表受益）
// ---------------------------------------------------------------------------

const agentRunsAtom = jotai.atom<Record<string, HeadlessAgentRun>>({});
let agentRunsSubscribed = false;

/** 终态运行从映射中剔除，避免历史 run 永远挂着徽章。 */
function applyAgentRunEvent(run: HeadlessAgentRun): void {
    jotai.getDefaultStore().set(agentRunsAtom, (current: Record<string, HeadlessAgentRun>) => {
        const key = run.sessionId ?? run.runId;
        if (run.state === "closed" || run.state === "aborted") {
            if (current[key] == null) return current;
            const next = { ...current };
            delete next[key];
            return next;
        }
        if (current[key] === run) return current;
        return { ...current, [key]: run };
    });
}

function ensureAgentRunSubscription(): void {
    if (agentRunsSubscribed) return;
    agentRunsSubscribed = true;
    waveEventSubscribeSingle({
        eventType: "agentrun",
        handler: (event) => {
            const run = event.data as HeadlessAgentRun | undefined;
            if (run == null || typeof run.runId !== "string" || run.runId === "") return;
            applyAgentRunEvent(run);
        },
    });
}

/** 订阅后台无头运行态（按 sessionId 键控；闭态自动剔除）。 */
export function useHeadlessAgentRuns(): Record<string, HeadlessAgentRun> {
    React.useEffect(() => {
        ensureAgentRunSubscription();
    }, []);
    return jotai.useAtomValue(agentRunsAtom);
}

/** 单个会话的后台无头运行态（null = 无）。 */
export function useSessionAgentRun(sessionId: string | null | undefined): HeadlessAgentRun | null {
    const runs = useHeadlessAgentRuns();
    if (sessionId == null || sessionId === "") return null;
    return runs[sessionId] ?? null;
}

/**
 * 右侧运行徽章。返回 null 表示该行**不渲染**徽章 —— 调用方直接丢进 JSX 即可。
 * 分支判定见 `buildSessionRunBadgeView` 的注释。
 */
export function SessionRunBadge({
    runningState = null,
    chatRunning = false,
    run = null,
    onJumpToBlock,
}: SessionRunBadgeProps): React.ReactElement | null {
    const status = useSessionAgentStatus(runningState?.blockId ?? null);

    // 后台无头运行优先：它是独立子进程在产出，比 GUI chat / 块状态更具体。
    // 先算 active（不看跑时）供 hook 门控，tick 之后再拼 view（避免 TDZ）。
    const headlessActive =
        run != null && (run.state === "queued" || run.state === "sending" || run.state === "streaming");

    // 秒级跑时：只有确实需要显示跑时的分支才订阅，其余情况不白付 1Hz 代价。
    // 注意：必须走 `useAgentSecondTick`（hook 数量恒定）。写成条件 hook 会在 status 翻转时
    // 改变 hook 数量 → React #310 → 整窗白屏（N-1109）。无头分支同样遵守。
    const tickEnabled =
        headlessActive ||
        (status != null
            ? buildSessionRunBadgeView({ runningState, status, chatRunning, nowMs: 0 })?.runtime !== ""
            : false);
    const tick = useAgentSecondTick(tickEnabled);

    const headlessView = buildHeadlessRunBadgeView(run, Math.max(Date.now(), tick));

    const view = buildSessionRunBadgeView({
        runningState,
        status,
        chatRunning,
        nowMs: Math.max(Date.now(), tick),
    });
    if (view == null && headlessView == null) {
        return null;
    }

    // 后台无头运行分支：非交互（无块可跳），流式态走圆点，idle/error 走图标。
    if (headlessView != null) {
        const content = (
            <>
                {headlessView.classSuffix === "is-streaming" ? (
                    <span className="session-run-badge-dot" aria-hidden="true" />
                ) : (
                    <i
                        className={cn(
                            "fa-sharp fa-solid",
                            `fa-${headlessView.icon}`,
                            "session-run-badge-icon"
                        )}
                    />
                )}
                <span className="session-run-badge-label">{headlessView.label}</span>
                {headlessView.runtime !== "" ? (
                    <span className="session-run-badge-runtime">{headlessView.runtime}</span>
                ) : null}
            </>
        );
        return (
            <Tooltip
                content={headlessView.title}
                placement="top"
                openDelay={200}
                hideOnClick
                divClassName="inline-flex"
            >
                <span
                    className={cn("session-run-badge", "session-run-badge--headless", headlessView.classSuffix)}
                    data-run-tone="headless"
                    aria-label={headlessView.title}
                >
                    {content}
                </span>
            </Tooltip>
        );
    }
    // 其余分支交给现有 view（TS: view 已非空）。

    const click = (event: React.MouseEvent) => {
        event.stopPropagation();
        if (runningState != null) {
            onJumpToBlock(runningState);
        }
    };

    const content = (
        <>
            {view.tone === "live" ? (
                <span className="session-run-badge-dot" aria-hidden="true" />
            ) : (
                <i className={cn("fa-sharp fa-solid", `fa-${view.icon}`, "session-run-badge-icon")} />
            )}
            <span className="session-run-badge-label">{view.label}</span>
            {view.runtime !== "" ? <span className="session-run-badge-runtime">{view.runtime}</span> : null}
        </>
    );

    const shared = {
        className: view.className,
        "aria-label": view.title,
        "data-run-tone": view.tone,
    } as const;

    // chat 态没有 block 可跳，渲染成非交互 span（嵌在行 div 里，不该出现无效按钮）。
    if (!view.clickable) {
        return (
            <span {...shared} title={view.title}>
                {content}
            </span>
        );
    }

    return (
        <Tooltip content={view.title} placement="top" openDelay={200} hideOnClick divClassName="inline-flex">
            <button type="button" {...shared} onClick={click}>
                {content}
            </button>
        </Tooltip>
    );
}
