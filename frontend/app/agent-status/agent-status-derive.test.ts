// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeAll, describe, expect, it } from "vitest";
import { initI18n } from "@/i18n/config";
import {
    AgentStaleThresholdMs,
    AgentThinkStaleThresholdMs,
    aggregateAgentStatuses,
    aggregateStatusLabel,
    agentStatusDetailText,
    agentStatusPresentation,
    applyStaleness,
    deriveAgentStatus,
    formatAgentProvider,
    isInferredAgentStatus,
    presentAgentStatus,
} from "./agent-status-derive";
import type { AgentStatus } from "./agent-status-types";

// 状态徽章 label/title 改走 i18n 后必须先初始化实例并钉 en 基线（断言值不变，仍锁 en 行为）。
beforeAll(async () => {
    await initI18n("en");
});

const now = 1_790_000_000_000;

function controllerStatus(status: string): BlockControllerRuntimeStatus {
    return {
        blockid: "block-agent",
        version: now - 10_000,
        shellprocstatus: status,
        shellprocexitcode: 0,
    };
}

describe("deriveAgentStatus", () => {
    it("does not infer working when the controller is running and the session updated recently", () => {
        const status = deriveAgentStatus({
            blockId: "block-agent",
            provider: "codex",
            sessionId: "session-1",
            controllerStatus: controllerStatus("running"),
            sessionUpdatedAtMs: now - 20_000,
            viewedAtMs: now - 60_000,
            nowMs: now,
        });

        expect(status).toMatchObject({
            state: "idle",
            phase: "none",
            source: "controller",
            confidence: "low",
            reason: "controller-running-without-explicit-agent-report",
        });
    });

    it("marks unseen recent session activity as done when the controller is not running", () => {
        const status = deriveAgentStatus({
            blockId: "block-agent",
            provider: "claude",
            sessionId: "session-1",
            controllerStatus: controllerStatus("done"),
            sessionUpdatedAtMs: now - 60_000,
            viewedAtMs: now - 120_000,
            nowMs: now,
        });

        expect(status).toMatchObject({
            state: "done",
            phase: "none",
            source: "session",
            confidence: "low",
        });
    });

    it("does not mark unseen session activity done while a long-running agent terminal is open", () => {
        const status = deriveAgentStatus({
            blockId: "block-agent",
            provider: "claude",
            sessionId: "session-1",
            controllerStatus: controllerStatus("running"),
            sessionUpdatedAtMs: now - 120_000,
            viewedAtMs: now - 180_000,
            nowMs: now,
        });

        expect(status).toMatchObject({
            state: "idle",
            phase: "none",
            source: "controller",
            confidence: "low",
            reason: "controller-running-without-explicit-agent-report",
        });
    });

    it("does not call a long-running agent working without recent activity", () => {
        const status = deriveAgentStatus({
            blockId: "block-agent",
            provider: "codex",
            controllerStatus: controllerStatus("running"),
            sessionUpdatedAtMs: now - 10 * 60_000,
            viewedAtMs: now - 11 * 60_000,
            nowMs: now,
        });

        expect(status).toMatchObject({
            state: "idle",
            source: "controller",
            reason: "controller-running-without-explicit-agent-report",
        });
    });

    it("returns unknown when no runtime or session signal exists", () => {
        const status = deriveAgentStatus({
            blockId: "block-agent",
            provider: "gemini",
            nowMs: now,
        });

        expect(status).toMatchObject({
            state: "unknown",
            phase: "unknown",
            reason: "no-status-data",
        });
    });
});

describe("presentAgentStatus", () => {
    it("uses canonical hook working status instead of runtime inference", () => {
        const canonical: AgentStatus = {
            blockId: "block-agent",
            provider: "codex",
            sessionId: "session-1",
            state: "working",
            phase: "tool",
            source: "hook",
            confidence: "high",
            reason: "explicit-report",
            toolName: "read",
            updatedAt: now - 1_000,
            activeSince: now - 5_000,
            seq: 20,
        };

        const status = presentAgentStatus({
            blockId: "block-agent",
            provider: "codex",
            sessionId: "session-1",
            canonicalStatus: canonical,
            controllerStatus: controllerStatus("running"),
            sessionUpdatedAtMs: now - 20_000,
            viewedAtMs: now - 60_000,
            nowMs: now,
        });

        expect(status).toMatchObject({
            state: "working",
            phase: "tool",
            source: "hook",
            confidence: "high",
            toolName: "read",
        });
    });

    it("presents canonical idle with unseen session activity as done", () => {
        const canonical: AgentStatus = {
            blockId: "block-agent",
            provider: "codex",
            sessionId: "session-1",
            state: "idle",
            phase: "none",
            source: "hook",
            confidence: "high",
            reason: "explicit-report",
            updatedAt: now - 1_000,
            activeSince: now - 60_000,
            seq: 21,
        };

        const status = presentAgentStatus({
            blockId: "block-agent",
            provider: "codex",
            sessionId: "session-1",
            canonicalStatus: canonical,
            controllerStatus: controllerStatus("running"),
            sessionUpdatedAtMs: now - 20_000,
            viewedAtMs: now - 60_000,
            nowMs: now,
        });

        expect(status).toMatchObject({
            state: "done",
            phase: "none",
            source: "session",
            confidence: "low",
            reason: "idle-with-unseen-session-update",
        });
    });
});

describe("aggregateAgentStatuses", () => {
    it("prioritizes working over done and idle", () => {
        const idle = deriveAgentStatus({
            blockId: "idle",
            provider: "codex",
            controllerStatus: controllerStatus("running"),
            nowMs: now,
        });
        const done = deriveAgentStatus({
            blockId: "done",
            provider: "claude",
            controllerStatus: controllerStatus("done"),
            sessionUpdatedAtMs: now - 60_000,
            viewedAtMs: now - 120_000,
            nowMs: now,
        });
        const working: AgentStatus = {
            blockId: "working",
            provider: "codex",
            state: "working",
            phase: "thinking",
            source: "hook",
            confidence: "high",
            reason: "explicit-report",
            updatedAt: now - 20_000,
            activeSince: now - 20_000,
        };

        const aggregate = aggregateAgentStatuses([idle, done, working]);

        expect(aggregate).toMatchObject({
            state: "working",
            count: 1,
            total: 3,
            inferredCount: 2,
        });
        expect(aggregateStatusLabel(aggregate)).toBe("1 working");
    });

    it("prioritizes stale over done (a stuck agent outranks a finished one)", () => {
        const done = deriveAgentStatus({
            blockId: "done",
            provider: "claude",
            controllerStatus: controllerStatus("done"),
            sessionUpdatedAtMs: now - 60_000,
            viewedAtMs: now - 120_000,
            nowMs: now,
        });
        const working: AgentStatus = {
            blockId: "stuck",
            provider: "pi",
            state: "working",
            phase: "tool",
            source: "hook",
            confidence: "high",
            reason: "explicit-report",
            updatedAt: now - 60_000,
            activeSince: now - 60_000,
        };
        // 超过 tool 阈值 (5min) 无续约 → stale
        const stale = applyStaleness(working, now + 6 * 60_000);
        expect(stale.state).toBe("stale");

        const aggregate = aggregateAgentStatuses([done, stale]);

        expect(aggregate).toMatchObject({
            state: "stale",
            count: 1,
            total: 2,
        });
        expect(aggregateStatusLabel(aggregate)).toBe("1 stale");
    });

    it("formats provider labels", () => {
        expect(formatAgentProvider("codex")).toBe("Codex");
        expect(formatAgentProvider("claude-code")).toBe("Claude");
        expect(formatAgentProvider("custom-agent")).toBe("Custom Agent");
    });

    it("labels opencode and pi providers", () => {
        expect(formatAgentProvider("opencode")).toBe("Opencode");
        expect(formatAgentProvider("open-code")).toBe("Opencode");
        expect(formatAgentProvider("pi")).toBe("Pi");
    });
});

describe("applyStaleness", () => {
    const working: AgentStatus = {
        blockId: "block-agent",
        provider: "pi",
        state: "working",
        phase: "thinking",
        source: "hook",
        confidence: "high",
        reason: "explicit-report",
        updatedAt: now - 1_000,
        activeSince: now - 1_000,
    };

    it("keeps a fresh working status unchanged", () => {
        const presented = applyStaleness(working, now);
        expect(presented).toBe(working);
        expect(presented.state).toBe("working");
    });

    it("decays a working thinking status past the think threshold to stale", () => {
        const old: AgentStatus = {
            ...working,
            updatedAt: now - AgentThinkStaleThresholdMs - 1_000,
            activeSince: now - AgentThinkStaleThresholdMs - 1_000,
        };
        const presented = applyStaleness(old, now);
        expect(presented.state).toBe("stale");
        expect(presented.phase).toBe("none");
        expect(presented.reason).toBe("explicit-report");
    });

    it("keeps a working tool status fresh past the think threshold", () => {
        // A long-running tool (4min, no renewal) must NOT flip to stale just
        // because the thinking threshold (2min) passed — tools get the wider
        // 5min window.
        const tool: AgentStatus = {
            ...working,
            phase: "tool",
            toolName: "bash",
            updatedAt: now - AgentThinkStaleThresholdMs - 60_000,
            activeSince: now - AgentThinkStaleThresholdMs - 60_000,
        };
        const presented = applyStaleness(tool, now);
        expect(presented.state).toBe("working");
        expect(presented.phase).toBe("tool");
    });

    it("decays a working tool status past the tool threshold to stale", () => {
        const tool: AgentStatus = {
            ...working,
            phase: "tool",
            updatedAt: now - AgentStaleThresholdMs - 1_000,
            activeSince: now - AgentStaleThresholdMs - 1_000,
        };
        expect(applyStaleness(tool, now).state).toBe("stale");
    });

    it("uses the wide threshold for non-thinking phases", () => {
        for (const phase of ["shell-command", "unknown", "none"] as const) {
            const status: AgentStatus = {
                ...working,
                phase,
                updatedAt: now - AgentThinkStaleThresholdMs - 60_000,
            };
            expect(applyStaleness(status, now).state).toBe("working");
        }
    });

    it("does not decay non-working states", () => {
        for (const state of ["blocked", "idle", "error", "rate-limited", "done", "unknown"] as const) {
            const status: AgentStatus = {
                ...working,
                state,
                updatedAt: now - AgentStaleThresholdMs - 60_000,
            };
            expect(applyStaleness(status, now).state).toBe(state);
        }
    });

    it("treats seconds-epoch updatedAt as seconds before comparing", () => {
        const secondsOld: AgentStatus = {
            ...working,
            updatedAt: Math.floor((now - AgentThinkStaleThresholdMs - 1_000) / 1000),
        };
        expect(applyStaleness(secondsOld, now).state).toBe("stale");
    });

    it("is applied by presentAgentStatus to a canonical working status", () => {
        const old: AgentStatus = {
            ...working,
            updatedAt: now - AgentThinkStaleThresholdMs - 1_000,
        };
        const status = presentAgentStatus({
            blockId: "block-agent",
            provider: "pi",
            canonicalStatus: old,
            controllerStatus: controllerStatus("running"),
            nowMs: now,
        });
        expect(status.state).toBe("stale");
    });
});

describe("error state presentation", () => {
    const base: AgentStatus = {
        blockId: "block-agent",
        provider: "pi",
        state: "error",
        phase: "unknown",
        source: "provider",
        confidence: "high",
        reason: "model-http-500",
        updatedAt: now,
    };

    it("presents error with a red warning icon and the reason in the title", () => {
        const p = agentStatusPresentation(base);
        expect(p.label).toBe("Error");
        expect(p.icon).toBe("triangle-exclamation");
        expect(p.title).toContain("model-http-500");
    });

    it("presents rate-limited separately", () => {
        const p = agentStatusPresentation({ ...base, state: "rate-limited", reason: "model-http-429" });
        expect(p.label).toBe("Rate limited");
    });

    it("does not mark provider-source reports as inferred", () => {
        expect(isInferredAgentStatus(base)).toBe(false);
    });

    it("aggregates error and rate-limited labels", () => {
        expect(aggregateStatusLabel(aggregateAgentStatuses([{ ...base, state: "error" }]))).toBe("1 error");
        expect(
            aggregateStatusLabel(aggregateAgentStatuses([{ ...base, state: "rate-limited" }]))
        ).toBe("1 rate limited");
    });
});

// --- 报错原文透出（N-1208-agent-error-message-ui） ---
//
// 后端 Pack A 已把终态报错持久写在 hook 槽（reason + 已脱敏截断的 message）。
// 前端此前只认 reason 甚至只认状态词，于是用户看到的永远是干瘪的 "Error"。
// 这一组锁三件事：
//   1. error / rate-limited / blocked 的 tooltip 优先用 message，缺了才回退 reason；
//   2. 其余状态（working / done / idle / stale / unknown）文案**逐字节不变**——
//      message 绝不能漏进非错误文案；
//   3. label 保持紧凑状态词，长报错不许塞进胶囊。

describe("agentStatusDetailText — 详情取值优先级", () => {
    const base: AgentStatus = {
        blockId: "block-detail",
        provider: "pi",
        state: "error",
        phase: "none",
        source: "hook",
        confidence: "high",
        reason: "model-safety-check",
        message: "400: safety check failed",
        updatedAt: now,
    };

    it("error / rate-limited / blocked 优先 message", () => {
        for (const state of ["error", "rate-limited", "blocked"] as const) {
            expect(agentStatusDetailText({ ...base, state })).toBe("400: safety check failed");
        }
    });

    it("message 为空（或纯空白）时回退 reason", () => {
        expect(agentStatusDetailText({ ...base, message: "" })).toBe("model-safety-check");
        expect(agentStatusDetailText({ ...base, message: "   " })).toBe("model-safety-check");
    });

    it("非错误状态只认 reason，message 一律不参与", () => {
        for (const state of ["working", "idle", "done", "stale", "unknown"] as const) {
            expect(agentStatusDetailText({ ...base, state })).toBe("model-safety-check");
        }
    });

    it("message 与 reason 都为空时返回空串（tooltip 不留空冒号）", () => {
        expect(agentStatusDetailText({ ...base, message: "", reason: "" })).toBe("");
    });
});

describe("agentStatusPresentation — 报错摘要进 tooltip", () => {
    const base: AgentStatus = {
        blockId: "block-present",
        provider: "pi",
        state: "error",
        phase: "none",
        source: "hook",
        confidence: "high",
        reason: "model-safety-check",
        message: "400: safety check failed",
        updatedAt: now,
    };

    it("error：title 用 message 而不是 reason，label 仍是紧凑 Error", () => {
        const p = agentStatusPresentation(base);
        expect(p.label).toBe("Error");
        expect(p.title).toBe("Error: 400: safety check failed");
    });

    it("rate-limited：同样透出 message", () => {
        const p = agentStatusPresentation({ ...base, state: "rate-limited", message: "429: rate limit exceeded" });
        expect(p.label).toBe("Rate limited");
        expect(p.title).toBe("Rate limited: 429: rate limit exceeded");
    });

    it("blocked：同样透出 message（例如 ui prompt 标题）", () => {
        const p = agentStatusPresentation({ ...base, state: "blocked", message: "Allow this command?" });
        expect(p.title).toBe("Blocked: Allow this command?");
    });

    it("无 message 时 title 与旧实现完全一致（只回退 reason）", () => {
        const p = agentStatusPresentation({ ...base, message: "" });
        expect(p.title).toBe("Error: model-safety-check");
    });

    it("非错误状态即使带 message，title 也逐字节不变", () => {
        const cases: Array<[AgentStatus["state"], string]> = [
            ["working", "Thinking: explicit-report"],
            ["idle", "Idle: explicit-report"],
            ["done", "Done: explicit-report"],
            ["stale", "Stale: explicit-report"],
            ["unknown", "No data: explicit-report"],
        ];
        for (const [state, want] of cases) {
            const p = agentStatusPresentation({
                ...base,
                state,
                phase: "thinking",
                reason: "explicit-report",
                message: "must-not-leak-into-non-error-tooltips",
            });
            expect(p.title).toBe(want);
        }
    });
});
