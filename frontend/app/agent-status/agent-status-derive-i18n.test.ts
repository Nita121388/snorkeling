// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1102f-agentstatus-i18n（2027-01-03 第 147 轮）：agent 状态徽章文案 i18n 契约。
//
// 回归背景：agent-status-derive.ts 的 agentStatusPresentation 把 7 状态 label/title、
// working 三相（Thinking/Working/Tools）、`Tool: x` 模板和 ` (inferred)` 后缀全部写成
// 对象字面量/模板串硬编码英文（.ts 模型文件无 JSX，逃过 scan-hardcoded——i18n 盲区
// 根因）。本契约锁两件事：
//   1. 源码不再含这些硬编码英文串，且 agentStatusPresentation 输出走 tab:agentStatus.state.*；
//   2. en/zh state 键组齐、en 与原文逐字一致、zh 为中文且与 en 不同、{{name}} 占位符不丢。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { initI18nSync } from "@/i18n/config";
import en from "@/i18n/locales/en/tab.json";
import zh from "@/i18n/locales/zh/tab.json";
import { agentStatusPresentation } from "./agent-status-derive";
import type { AgentStatus } from "./agent-status-types";

initI18nSync("en");

const deriveSource = readFileSync(join(import.meta.dirname, "agent-status-derive.ts"), "utf8");
// 文档注释里的英文状态名（如第 257 行 the "Done" label）是文档性引用非 UI 串：
// 断言前先剥离行注释（// 与块注释内部的 *），只锁代码里的硬编码。
const deriveCodeOnly = deriveSource
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line) && !/^\s*\*/.test(line))
    .join("\n");

// 改前 13 处硬编码原文（7 状态 label + working 三相 + Tool: 模板 + inferred 后缀）。
const HARD_CODED_LITERALS = [
    '"Blocked"',
    '"Error"',
    '"Rate limited"',
    '"Done"',
    '"Idle"',
    '"Stale"',
    '"No data"',
    '"Thinking"',
    '"Working"',
    '"Tools"',
    '" (inferred)"',
];
const HARD_CODED_TEMPLATE = "`Tool: ${status.toolName}`";

const STATE_KEYS = [
    "blocked",
    "error",
    "rateLimited",
    "done",
    "idle",
    "stale",
    "noData",
    "thinking",
    "working",
    "tools",
    "toolWith",
    "inferredSuffix",
] as const;

// en 键 → 改前原文（逐字，含前导空格/冒号）。
const EN_ORIGINALS: Record<(typeof STATE_KEYS)[number], string> = {
    blocked: "Blocked",
    error: "Error",
    rateLimited: "Rate limited",
    done: "Done",
    idle: "Idle",
    stale: "Stale",
    noData: "No data",
    thinking: "Thinking",
    working: "Working",
    tools: "Tools",
    toolWith: "Tool: {{name}}",
    inferredSuffix: " (inferred)",
};

function baseStatus(overrides: Partial<AgentStatus> = {}): AgentStatus {
    return {
        blockId: "block-agent",
        provider: "codex",
        sessionId: "session-1",
        state: "idle",
        phase: "none",
        source: "hook",
        confidence: "high",
        updatedAt: 1_790_000_000_000,
        ...overrides,
    };
}

describe("agent 状态徽章文案 i18n 契约", () => {
    it("源码契约：13 处状态串不走硬编码英文，改走 tab:agentStatus.state.*", () => {
        for (const literal of HARD_CODED_LITERALS) {
            expect(deriveCodeOnly, `agent-status-derive.ts 不应再含硬编码 ${literal}`).not.toContain(literal);
        }
        expect(deriveCodeOnly).not.toContain(HARD_CODED_TEMPLATE);
        for (const key of STATE_KEYS) {
            expect(deriveSource, `源码应引用 status.${key}`).toContain(`"tab:agentStatus.state.${key}"`);
        }
        // en 基线下的行为锁：展示值等于 en 原文（7 状态 + working 两相）。
        expect(agentStatusPresentation(baseStatus({ state: "blocked" })).label).toBe(EN_ORIGINALS.blocked);
        expect(agentStatusPresentation(baseStatus({ state: "error" })).label).toBe(EN_ORIGINALS.error);
        expect(agentStatusPresentation(baseStatus({ state: "rate-limited" })).label).toBe(EN_ORIGINALS.rateLimited);
        expect(agentStatusPresentation(baseStatus({ state: "done" })).label).toBe(EN_ORIGINALS.done);
        expect(agentStatusPresentation(baseStatus({ state: "idle" })).label).toBe(EN_ORIGINALS.idle);
        expect(agentStatusPresentation(baseStatus({ state: "stale" })).label).toBe(EN_ORIGINALS.stale);
        expect(agentStatusPresentation(baseStatus({ state: "unknown" })).label).toBe(EN_ORIGINALS.noData);
        expect(agentStatusPresentation(baseStatus({ state: "working", phase: "thinking" })).label).toBe(
            EN_ORIGINALS.thinking
        );
        expect(agentStatusPresentation(baseStatus({ state: "working", phase: "none" })).label).toBe(
            EN_ORIGINALS.working
        );
        expect(agentStatusPresentation(baseStatus({ state: "working", phase: "tool", toolName: undefined })).label).toBe(
            EN_ORIGINALS.tools
        );
        expect(agentStatusPresentation(baseStatus({ state: "working", phase: "tool", toolName: "Bash" })).label).toBe(
            "Tool: Bash"
        );
        // (inferred) 后缀经 i18n 拼接（en 逐字含前导空格；推断来源 = controller/session/shell-integration）。
        const inferred = agentStatusPresentation(baseStatus({ state: "idle", source: "controller" }));
        expect(inferred.title.startsWith(EN_ORIGINALS.idle)).toBe(true);
        expect(inferred.title).toContain(EN_ORIGINALS.inferredSuffix);
    });

    it("locale 契约：en/zh state 键组齐、en 逐字一致、zh 为中文且与 en 不同、{{name}} 占位符不丢", () => {
        expect(Object.keys(en.agentStatus.state).sort()).toEqual([...STATE_KEYS].sort());
        expect(Object.keys(zh.agentStatus.state).sort()).toEqual([...STATE_KEYS].sort());
        for (const key of STATE_KEYS) {
            expect(en.agentStatus.state[key], `en.${key} 应为逐字原文`).toBe(EN_ORIGINALS[key]);
            expect(zh.agentStatus.state[key], `zh.${key} 应为非空中文翻译`).toMatch(/[\u4e00-\u9fff]/);
            expect(zh.agentStatus.state[key] !== en.agentStatus.state[key], `zh.${key} 不应照抄 en`).toBe(true);
        }
        expect(en.agentStatus.state.toolWith).toContain("{{name}}");
        expect(zh.agentStatus.state.toolWith).toContain("{{name}}");
    });
});
