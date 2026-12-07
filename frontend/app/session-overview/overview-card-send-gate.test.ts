// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// `overview-card-send` 的启动门锁（F-1207 Pack 4）：
//   · 同步错误 E_AGENT_GATE_BLOCKED → waiting_user（不是 failed，绝不引导用户重发 = 重复投递）；
//   · rtn.waitinguser → waiting_user，gate 元数据透传；
//   · kind 从错误消息的 `startup gate (<kind>)` 括号里提取，缺省 unknown；
//   · tone = warn（挂起不是失败）；文案 key 按 kind 区分（auth/trust/update/onboarding/unknown）。
//
// 后端契约见 F-1207 Pack 2（agentsend_gate.go）：门命中时 NOTHING 被写进 PTY，消息保留在
// dispatch 记录里，用户处理完弹窗后可续投 —— 所以这里渲染成「等待用户」而不是「失败」。

import { describe, expect, it } from "vitest";
import {
    CardSendPhaseTone,
    cardSendWaitingLabelKey,
    outcomeFromSend,
    type CardSendPhase,
} from "./overview-card-send";

function rtn(over: Record<string, any> = {}) {
    return {
        version: 1,
        ok: true,
        blockid: "b1",
        view: "term",
        injected: false,
        submitted: false,
        waitedms: 1500,
        quietms: 400,
        submitdelayms: 150,
        submitconfirmed: false,
        ...over,
    } as any;
}

describe("outcomeFromSend: startup gate（F-1207 Pack 4）", () => {
    it("E_AGENT_GATE_BLOCKED 错误 → waiting_user，绝不判 failed（重发 = 重复投递）", () => {
        const r = outcomeFromSend(
            null,
            new Error(
                "E_AGENT_GATE_BLOCKED: agent TUI startup gate (auth_required): Login / authentication required — the message was kept and NOT injected"
            )
        );
        expect(r.phase).toBe("waiting_user");
        expect(r.errorCode).toBe("E_AGENT_GATE_BLOCKED");
        expect(r.gateKind).toBe("auth_required");
        expect(r.gateSummary).toContain("Login");
    });

    it("kind 从括号提取：trust_prompt / update_prompt / onboarding / unknown", () => {
        const cases: Array<[string, string]> = [
            ["(trust_prompt)", "trust_prompt"],
            ["(update_prompt)", "update_prompt"],
            ["(onboarding)", "onboarding"],
            ["(unknown)", "unknown"],
        ];
        for (const [fragment, kind] of cases) {
            const r = outcomeFromSend(null, new Error(`E_AGENT_GATE_BLOCKED: agent TUI startup gate ${fragment}: whatever`));
            expect(r.phase).toBe("waiting_user");
            expect(r.gateKind).toBe(kind);
        }
    });

    it("缺 kind 的门错误 → unknown（挂起仍成立，只是说不清是哪类）", () => {
        const r = outcomeFromSend(null, new Error("E_AGENT_GATE_BLOCKED: startup gate"));
        expect(r.phase).toBe("waiting_user");
        expect(r.gateKind).toBe("unknown");
    });

    it("rtn.waitinguser=true → waiting_user 且 gate 元数据透传", () => {
        const r = outcomeFromSend(
            rtn({
                waitinguser: true,
                gatekind: "update_prompt",
                gatesummary: "CLI update prompt",
                screenexcerpt: ["Update available!", "1. Update now", "2. Skip"],
            })
        );
        expect(r.phase).toBe("waiting_user");
        expect(r.gateKind).toBe("update_prompt");
        expect(r.gateSummary).toBe("CLI update prompt");
        expect(r.screenExcerpt).toHaveLength(3);
    });

    it("waiting_user 不算失败：warnings 保留、不产 errorCode 之外的状态", () => {
        const r = outcomeFromSend(rtn({ waitinguser: true, warnings: ["agent-gate-blocked"] }));
        expect(r.phase).toBe("waiting_user");
        expect(r.warnings).toContain("agent-gate-blocked");
    });

    it("tone: waiting_user = warn（挂起不是失败）", () => {
        expect(CardSendPhaseTone.waiting_user).toBe("warn");
    });
});

describe("cardSendWaitingLabelKey: 文案按 kind 区分", () => {
    it("五种 kind 各有自己的 i18n key，缺省 unknown", () => {
        expect(cardSendWaitingLabelKey("auth_required")).toBe("session-overview:panel.cardSendWaitingAuth");
        expect(cardSendWaitingLabelKey("trust_prompt")).toBe("session-overview:panel.cardSendWaitingTrust");
        expect(cardSendWaitingLabelKey("update_prompt")).toBe("session-overview:panel.cardSendWaitingUpdate");
        expect(cardSendWaitingLabelKey("onboarding")).toBe("session-overview:panel.cardSendWaitingOnboarding");
        expect(cardSendWaitingLabelKey("unknown")).toBe("session-overview:panel.cardSendWaitingUnknown");
        expect(cardSendWaitingLabelKey(null)).toBe("session-overview:panel.cardSendWaitingUnknown");
        expect(cardSendWaitingLabelKey("whatever-else")).toBe("session-overview:panel.cardSendWaitingUnknown");
    });
});

describe("phase 类型完整性", () => {
    it("waiting_user 是合法 phase 且有兜底文案 key", async () => {
        const mod = await import("./overview-card-send");
        const phases: CardSendPhase[] = [
            "sending",
            "submitted",
            "unconfirmed",
            "replied",
            "timeout",
            "unknown",
            "failed",
            "waiting_user",
        ];
        for (const phase of phases) {
            expect(mod.CardSendPhaseLabelKey[phase as keyof typeof mod.CardSendPhaseLabelKey]).toBeTruthy();
        }
    });
});
