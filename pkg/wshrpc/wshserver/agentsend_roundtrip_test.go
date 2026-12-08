// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Red-proof prerequisites for N-1208-pi-error-hook-and-reply §3.3:
// waitForReply must notice a *terminal* agent error (hook slot, persistent) and
// stop burning the 60-300s reply window, while a transient provider-slot error
// (pi retries those itself) must keep the wait alive.

func replyTestParams(waitMs int) sendParams {
	return sendParams{
		WaitReply:   true,
		ReplyWaitMs: waitMs,
		ReplyChars:  DefaultReplyChars,
		ReplyPollMs: MinReplyPollMs,
	}
}

func replyTestBaseline(seq int64) replyBaseline {
	return replyTestBaselineForSession(seq, "test-session")
}

func replyTestBaselineForSession(seq int64, sessionId string) replyBaseline {
	return replyBaseline{
		agentSeq:  seq,
		state:     agentstatus.StateWorking,
		turnCount: -1,
		sessionId: sessionId,
	}
}

func seedHookWorking(t *testing.T, blockId string, seq int64) {
	t.Helper()
	agentstatus.ResetForTesting()
	if _, _, err := agentstatus.Report(agentstatus.AgentStatusReport{
		BlockId: blockId,
		Provider: "pi",
		Source:   agentstatus.SourceHook,
		State:    agentstatus.StateWorking,
		Phase:    agentstatus.PhaseThinking,
		Seq:      seq,
	}, ""); err != nil {
		t.Fatalf("seed working report: %v", err)
	}
}

func warningList(warnings []string) string { return strings.Join(warnings, ",") }

func hasWarning(warnings []string, want string) bool {
	for _, warning := range warnings {
		if warning == want {
			return true
		}
	}
	return false
}

func errorDetailWarning(warnings []string) string {
	const prefix = "reply-agent-error-detail"
	for _, warning := range warnings {
		if strings.HasPrefix(warning, prefix) {
			return strings.TrimSpace(strings.TrimPrefix(warning, prefix))
		}
	}
	return ""
}

// A terminal hook error ends the wait immediately: replied=false plus the
// reply-agent-error warnings, never a plain reply-timeout.
func TestWaitForReplyReturnsEarlyOnTerminalHookError(t *testing.T) {
	const blockId = "block-reply-terminal-error"
	seedHookWorking(t, blockId, 10)

	// 5s window, 100ms poll: an early return must land far below the window.
	params := replyTestParams(5000)
	base := replyTestBaseline(10)

	if _, _, err := agentstatus.Report(agentstatus.AgentStatusReport{
		BlockId: blockId,
		Provider: "pi",
		Source:   agentstatus.SourceHook,
		State:    agentstatus.StateError,
		Reason:   "model-safety-check",
		Message:  "400: safety check failed",
		Seq:      11,
	}, ""); err != nil {
		t.Fatalf("seed terminal error report: %v", err)
	}

	rtn := &wshrpc.AgentSendResult{}
	start := time.Now()
	waitForReply(context.Background(), blockId, base, params, rtn)
	elapsed := time.Since(start)

	if elapsed >= 2*time.Second {
		t.Fatalf("waitForReply burned %s on a terminal error; it must return immediately", elapsed)
	}
	if rtn.Replied {
		t.Fatalf("a failed turn is not a reply: %+v", rtn.Warnings)
	}
	if !hasWarning(rtn.Warnings, "reply-agent-error") {
		t.Fatalf("expected reply-agent-error warning, got [%s]", warningList(rtn.Warnings))
	}
	if hasWarning(rtn.Warnings, "reply-timeout") {
		t.Fatalf("an explicit error must not be reported as a timeout: [%s]", warningList(rtn.Warnings))
	}
	detail := errorDetailWarning(rtn.Warnings)
	if !strings.Contains(detail, "safety check failed") {
		t.Fatalf("expected the error detail to carry the summary, got %q (warnings [%s])", detail, warningList(rtn.Warnings))
	}
}

// A provider-slot error is transient (pi retries it); the wait must NOT end
// early or a recovered turn would be surfaced as a failure.
func TestWaitForReplyIgnoresTransientProviderError(t *testing.T) {
	const blockId = "block-reply-provider-error"
	seedHookWorking(t, blockId, 10)

	params := replyTestParams(600)
	// No session id on purpose: this test only needs the status lane, so it must
	// not pay for (or depend on) the machine's session index.
	base := replyTestBaselineForSession(10, "")

	if _, _, err := agentstatus.Report(agentstatus.AgentStatusReport{
		BlockId: blockId,
		Provider: "pi",
		Source:   agentstatus.SourceProvider,
		State:    agentstatus.StateError,
		Reason:   "model-http-429",
		Seq:      20, // deliberately above base.agentSeq: only the source gate may stop the early return
	}, ""); err != nil {
		t.Fatalf("seed provider error report: %v", err)
	}

	rtn := &wshrpc.AgentSendResult{}
	waitForReply(context.Background(), blockId, base, params, rtn)

	if hasWarning(rtn.Warnings, "reply-agent-error") {
		t.Fatalf("transient provider error must not end the wait: [%s]", warningList(rtn.Warnings))
	}
	if !hasWarning(rtn.Warnings, "reply-timeout") {
		t.Fatalf("expected the wait to run to its timeout, got [%s]", warningList(rtn.Warnings))
	}
}

// A hook error from *before* the baseline belongs to the previous turn and must
// not abort the current wait (seq must advance).
func TestWaitForReplyIgnoresStaleHookError(t *testing.T) {
	const blockId = "block-reply-stale-error"
	agentstatus.ResetForTesting()
	if _, _, err := agentstatus.Report(agentstatus.AgentStatusReport{
		BlockId: blockId,
		Provider: "pi",
		Source:   agentstatus.SourceHook,
		State:    agentstatus.StateError,
		Message:  "old failure",
		Seq:      10,
	}, ""); err != nil {
		t.Fatalf("seed error report: %v", err)
	}
	base := replyTestBaselineForSession(10, "")
	params := replyTestParams(400)

	rtn := &wshrpc.AgentSendResult{}
	waitForReply(context.Background(), blockId, base, params, rtn)

	if hasWarning(rtn.Warnings, "reply-agent-error") {
		t.Fatalf("an error at the baseline seq is stale, not a new failure: [%s]", warningList(rtn.Warnings))
	}
}
