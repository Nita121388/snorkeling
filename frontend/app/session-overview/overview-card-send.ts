// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Overview 列表卡的「└ 发给它」纯逻辑：请求组装 + 结果映射。无 React/jotai 依赖。
//
// 为什么单独成模块：这是"发一句话给 agent"的唯一入口，映射顺序错一位就会把
//   · 等回复超时显示成"发送失败"（用户会重发，重复投递），
//   · 或者把"未确认提交"显示成"已提交"（用户以为对方收到了，其实文本卡在输入框）。
// 后端 `AgentSendResult` 已经把 injected/submitted/submitconfirmed/replied/warnings
// 都给了，客户端只允许按 design §3 的固定顺序判定（见 outcomeFromSend）。
//
// 契约来源：`11-22-overview-card-send` design §3 / PRD R3；roundtrip 语义见
// `.trellis/spec/snorkeling-docs/backend/agent-roundtrip-contract.md`（超时不是错误）。

import { stringToBase64 } from "@/util/util";

/** 卡片行程状态（v1 三段 + 目标形态的等待/超时态）。 */
export type CardSendPhase =
    | "sending" // 请求在飞
    | "submitted" // ok && submitconfirmed
    | "unconfirmed" // ok && !submitconfirmed（文本在输入框里，没吃到回车）
    | "replied" // replied=true（已拿到回复）
    | "timeout" // warnings 含 reply-timeout / reply-rpc-deadline（不算失败）
    | "unknown" // 客户端超时/取消：请求可能已生效，结果未知（绝不能当 failed 让用户盲重试）
    | "waiting_user" // 启动门挂起（auth/trust/update/unknown）：一个字节都没写进 PTY，等人处理
    | "failed"; // 抛错（E_AGENT_NOT_READY 等）

export interface CardSendResult {
    phase: CardSendPhase;
    replyText: string;
    truncated: boolean;
    turn: number;
    waitedMs: number;
    warnings: string[];
    /** failed 时从 "E_XXX: ..." 里取；其余为 null。 */
    errorCode: string | null;
    errorMessage: string | null;
    /**
     * 启动门元数据（waiting_user 时有意义）：gateKind 决定徽章文案与提示条口径，
     * gateSummary 是一句话原因，screenExcerpt 是后端脱敏后的最后 ≤25 行屏幕。
     */
    gateKind: string | null;
    gateSummary: string | null;
    screenExcerpt: string[];
}

/** 徽章色调（UI 只按这个上色，不再各自判定 phase）。 */
export type CardSendTone = "neutral" | "pending" | "ok" | "warn" | "danger";

export const CardSendSubmitTimeoutWarnings: readonly string[] = ["reply-timeout", "reply-rpc-deadline"];

/**
 * 终态 agent 报错的 warning 契约（N-1208）。
 *
 * 后端 waitForReply 发现「本轮已以 hook:error 收口」时会立刻返回，并带上
 * `reply-agent-error`；能取到原因时再追加一条 `reply-agent-error-detail <摘要>`
 *（摘要已由 pkg/agentstatus 脱敏 + 按 rune 截断）。它与 reply-timeout 完全不同：
 * 超时是「不知道」，这是「明确失败且知道原因」。
 */
export const CardSendTurnErrorWarning = "reply-agent-error";
const CardSendTurnErrorDetailPrefix = "reply-agent-error-detail";
/** 终态 agent 报错在客户端侧的稳定错误码（服务端不新增 RPC 字段）。 */
export const CardSendTurnErrorCode = "E_AGENT_TURN_ERROR";

/**
 * 从 warnings 里取出终态报错摘要。返回 null = 不是终态报错；"" = 是终态报错但没带原因。
 */
function replyTurnErrorDetail(warnings: string[]): string | null {
    if (!warnings.includes(CardSendTurnErrorWarning)) {
        return null;
    }
    const raw = warnings.find((warning) => warning.startsWith(CardSendTurnErrorDetailPrefix));
    if (raw == null) {
        return "";
    }
    return raw.slice(CardSendTurnErrorDetailPrefix.length).replace(/\s+/g, " ").trim();
}

const ErrorCodePattern = /\bE_[A-Z_]+/;

export const CardSendReplyWaitMsMin = 5000;
export const CardSendReplyWaitMsMax = 300000;
export const CardSendReplyWaitMsDefault = 60000;
export const CardSendReplyCharsMin = 200;
export const CardSendReplyCharsMax = 8000;
export const CardSendReplyCharsDefault = 2000;

/**
 * 服务端 AgentSend 的最坏等待预算（agentsend.go：DefaultSendWaitMs 30s 安静等待
 * + DefaultSubmitWaitMs 180s 提交确认；等回复窗口只在 waitreply 时叠加）。
 * 客户端 RPC 超时必须覆盖它，否则会「已发出却报失败」（R8 假失败事故的根因）。
 */
export const AgentSendServerWorstCaseMs = {
    waitMs: 30_000,
    submitWaitMs: 180_000,
    marginMs: 20_000,
} as const;

/**
 * RPC timeout 预算：注入前的两段（安静等待 + 提交确认）始终存在，
 * 等回复窗口只在 waitReply 时叠加；上限 360s。
 * 默认 waitReply=true（60s 等回复 → 290s）；非等回复路径也不得低于 230s，
 * 否则 180s 提交确认会被客户端提前假杀。
 */
export function cardSendRpcTimeoutMs(replyWaitMs?: number, waitReply = true): number {
    const reply = waitReply
        ? clampInt(replyWaitMs ?? CardSendReplyWaitMsDefault, CardSendReplyWaitMsMin, CardSendReplyWaitMsMax)
        : 0;
    const total =
        AgentSendServerWorstCaseMs.waitMs +
        AgentSendServerWorstCaseMs.submitWaitMs +
        reply +
        AgentSendServerWorstCaseMs.marginMs;
    return Math.min(360_000, total);
}

function clampInt(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    const rounded = Math.round(value);
    if (rounded < min) return min;
    if (rounded > max) return max;
    return rounded;
}

function errorText(error: unknown): string {
    if (error == null) return "";
    if (error instanceof Error) return error.message ?? "";
    return String(error);
}

function emptyOutcome(phase: CardSendPhase): CardSendResult {
    return {
        phase,
        replyText: "",
        truncated: false,
        turn: 0,
        waitedMs: 0,
        warnings: [],
        errorCode: null,
        errorMessage: null,
        gateKind: null,
        gateSummary: null,
        screenExcerpt: [],
    };
}

/** Gate kinds the backend can report (pkg/agentgate Kind*). */
export const CardSendGateKinds = [
    "auth_required",
    "trust_prompt",
    "update_prompt",
    "onboarding",
    "unknown",
] as const;

export type CardSendGateKind = (typeof CardSendGateKinds)[number];

/**
 * Gate kind out of the wire error message. The backend error string is
 * `E_AGENT_GATE_BLOCKED: agent TUI startup gate (<kind>): <summary> — ...`
 * (see agentsend_gate.go); the bracket is the only structured part that
 * survives the error channel, so parse exactly it and default to unknown.
 */
export function gateKindFromSendMessage(message: string): CardSendGateKind {
    const match = /\(([a-z_]+)\)/i.exec(message ?? "");
    const kind = match?.[1] ?? "";
    return (CardSendGateKinds as readonly string[]).includes(kind) ? (kind as CardSendGateKind) : "unknown";
}

/**
 * 客户端侧超时/取消：请求可能已经生效，结果未知 —— 绝不能当成发送失败
 * （否则用户点 [重试] = 重复投递，R8 事故的另一半根因）。
 */
export function isSendOutcomeUnknownError(error: unknown): boolean {
    const msg = errorText(error);
    if (msg === "") return false;
    return (
        /EC-TIME: timeout waiting for response/i.test(msg) ||
        /context deadline exceeded/i.test(msg) ||
        /\bEC-CTXT\b/i.test(msg) ||
        /\bEC-CANCEL\b/i.test(msg)
    );
}

/**
 * 把一次 `AgentSendCommand` 的结果映射成卡片行程状态。
 *
 * 映射顺序（design §5.2，顺序即契约，测试锁死；不可调换）：
 *   1. 客户端超时/取消类抛错 → unknown（结果未知，不给盲重试）
 *   2. 其余抛错 → failed（errorCode 取消息里的 `E_[A-Z_]+` 前缀）
 *   3. replied === true → replied
 *   4. warnings 含 reply-timeout / reply-rpc-deadline → timeout（不算失败）
 *   5. submitconfirmed === true → submitted
 *   6. 其余 ok → unconfirmed
 */
export function outcomeFromSend(rtn: AgentSendResult | null, error?: unknown): CardSendResult {
    if (error != null) {
        const message = errorText(error);
        // ① 客户端超时/取消：请求可能已生效（文本已注入/已提交），结果未知。
        if (isSendOutcomeUnknownError(error)) {
            return { ...emptyOutcome("unknown"), errorMessage: message.trim() };
        }
        const code = ErrorCodePattern.exec(message)?.[0] ?? null;
        // ①.5 启动门挂起（F-1207）：一个字节都没写进 PTY，消息保留；不是失败。
        if (code === "E_AGENT_GATE_BLOCKED") {
            return {
                ...emptyOutcome("waiting_user"),
                errorCode: code,
                errorMessage: message.trim(),
                gateKind: gateKindFromSendMessage(message),
                gateSummary: message.replace(/^\s*E_AGENT_GATE_BLOCKED\s*:?\s*/, "").trim(),
            };
        }
        // 去掉 "E_XXX:" 前缀，只留人话；code 单独给 UI 徽章用。
        const detail = code == null ? message : message.replace(new RegExp(`^\\s*${code}\\s*:?\\s*`), "");
        return {
            ...emptyOutcome("failed"),
            errorCode: code,
            errorMessage: detail.trim() !== "" ? detail.trim() : message.trim(),
        };
    }
    if (rtn == null) {
        return { ...emptyOutcome("failed"), errorMessage: "empty send result" };
    }
    const warnings = Array.isArray(rtn.warnings) ? rtn.warnings : [];
    const base: CardSendResult = {
        ...emptyOutcome("submitted"),
        replyText: rtn.replytext ?? "",
        truncated: rtn.truncated === true,
        turn: rtn.turn ?? 0,
        // replywaitedms 只覆盖等回复窗口，waitedms 是服务端总等待；优先前者（更贴近 UI 显示）。
        waitedMs: rtn.replywaitedms ?? rtn.waitedms ?? 0,
        warnings,
    };
    // ②.5 启动门挂起（服务端结构化字段；同步 partial result 或未来的 waitreply 场景）
    if (rtn.waitinguser === true) {
        return {
            ...base,
            phase: "waiting_user",
            gateKind: (rtn.gatekind as CardSendGateKind | undefined) ?? "unknown",
            gateSummary: rtn.gatesummary ?? "",
            screenExcerpt: Array.isArray(rtn.screenexcerpt) ? rtn.screenexcerpt : [],
        };
    }
    if (rtn.replied === true) {
        return { ...base, phase: "replied" };
    }
    // 终态 agent 报错（N-1208）：明确失败且带原因，必须排在 timeout 之前——否则用户看到的
    // 是“等回复超时”，既不重试也不知道是风控/限流/断流。
    const turnErrorDetail = replyTurnErrorDetail(warnings);
    if (turnErrorDetail !== null) {
        return {
            ...base,
            phase: "failed",
            errorCode: CardSendTurnErrorCode,
            errorMessage: turnErrorDetail,
        };
    }
    if (warnings.some((warning) => CardSendSubmitTimeoutWarnings.includes(warning))) {
        return { ...base, phase: "timeout" };
    }
    if (rtn.submitconfirmed === true) {
        return { ...base, phase: "submitted" };
    }
    return { ...base, phase: "unconfirmed" };
}

export interface CardSendRequestArgs {
    blockId: string;
    text: string;
    /** true = waitreply 同步等回复（绝不能带 async，服务端 E_USAGE）。 */
    waitReply: boolean;
    replyWaitMs?: number;
    replyChars?: number;
    /**
     * 派发模式（失败后的「改为不等待」用它）：async:true 后台投递，立即返回 queued。
     * waitReply=true 时被忽略——等回复与异步派发互斥。
     */
    dispatch?: boolean;
}

export type CardSendRequestOutcome = { ok: true; req: AgentSendRequest } | { ok: false; error: string };

/** 组装一次发送请求。空文本直接拒绝（UI 据此禁发送），其余全部有夹取与互斥保护。 */
export function buildCardSendRequest(args: CardSendRequestArgs): CardSendRequestOutcome {
    const text = args.text ?? "";
    if (text.trim() === "") {
        return { ok: false, error: "empty" };
    }
    const req: AgentSendRequest = {
        blockid: args.blockId,
        // 走 text64：多字节/换行经过 JSON 的裸 text 会被服务端按字节截断。
        text64: stringToBase64(text),
        submit: true,
        requester: "desktop",
    };
    if (args.waitReply) {
        req.waitreply = true;
        req.replywaitms = clampInt(
            args.replyWaitMs ?? CardSendReplyWaitMsDefault,
            CardSendReplyWaitMsMin,
            CardSendReplyWaitMsMax
        );
        req.replychars = clampInt(
            args.replyChars ?? CardSendReplyCharsDefault,
            CardSendReplyCharsMin,
            CardSendReplyCharsMax
        );
        // 绝不给 waitreply 请求带 async（服务端 E_USAGE）。
        delete req.async;
    } else if (args.dispatch === true) {
        req.async = true;
    }
    return { ok: true, req };
}

/** phase → i18n key（文案只在这里定义一次，UI 直接 t(key)）。 */
export const CardSendPhaseLabelKey = {
    sending: "session-overview:panel.cardSendSending",
    submitted: "session-overview:panel.cardSendSubmitted",
    unconfirmed: "session-overview:panel.cardSendUnconfirmed",
    replied: "session-overview:panel.cardSendReplied",
    timeout: "session-overview:panel.cardSendTimeout",
    unknown: "session-overview:panel.cardSendUnknown",
    waiting_user: "session-overview:panel.cardSendWaitingUser",
    failed: "session-overview:panel.cardSendFailed",
} as const satisfies Record<CardSendPhase, string>;

/** waiting_user 的文案按 GateKind 区分（design §4.13）；未知 kind 用兜底 key。 */
export const CardSendWaitingLabelKey = {
    auth_required: "session-overview:panel.cardSendWaitingAuth",
    trust_prompt: "session-overview:panel.cardSendWaitingTrust",
    update_prompt: "session-overview:panel.cardSendWaitingUpdate",
    onboarding: "session-overview:panel.cardSendWaitingOnboarding",
    unknown: "session-overview:panel.cardSendWaitingUnknown",
} as const satisfies Record<CardSendGateKind, string>;

export type CardSendWaitingLabelKeyValue =
    (typeof CardSendWaitingLabelKey)[keyof typeof CardSendWaitingLabelKey];

export function cardSendWaitingLabelKey(kind: string | null | undefined): CardSendWaitingLabelKeyValue {
    if (kind != null && (CardSendGateKinds as readonly string[]).includes(kind)) {
        return CardSendWaitingLabelKey[kind as CardSendGateKind];
    }
    return CardSendWaitingLabelKey.unknown;
}

export const CardSendPhaseTone: Record<CardSendPhase, CardSendTone> = {
    sending: "pending",
    submitted: "ok",
    unconfirmed: "warn",
    replied: "ok",
    timeout: "warn",
    // 不是 danger：没失败，只是不知道（可能已送达）。
    unknown: "warn",
    // 挂起不是失败：需要用户处理，但消息与草稿都还在（绝不是重发的理由）。
    waiting_user: "warn",
    failed: "danger",
};

/** 只有 `E_AGENT_NOT_READY` 才给「改为不等待」逃生口（其余失败重试同一路径即可）。 */
export function isAgentNotReadyCode(code: string | null): boolean {
    return code === "E_AGENT_NOT_READY";
}
