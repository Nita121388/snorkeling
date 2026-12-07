// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"strings"
	"testing"
)

// Red probe for the diagnostic pack formatter (F-1207 Pack 2).
func TestFormatDiagnosticForAgent(t *testing.T) {
	diag := GateDiagnostic{
		Provider:    "codex",
		Profile:     "codex",
		BlockId:     "blk-diag",
		TabId:       "tab-diag",
		DispatchId:  "d-diag",
		ElapsedMs:   6200,
		QuietMs:     1600,
		HookSeen:    false,
		HookState:   "",
		InAltScreen: true,
		Decision: GateDecision{
			State:    StateBlocked,
			Kind:     KindUnknown,
			Summary:  "unrecognized gate",
			Detector: "builtin:generic-auth-required",
			Trace:    []TraceEntry{{Detector: "builtin:generic-auth-required", Matched: false}},
		},
		ScreenLines:  []string{"Paste your API key: sk-abcdefgh12345678"},
		RulesDir:     "/tmp/rules",
		DetectorsDir: "/tmp/detectors",
	}
	out := FormatDiagnosticForAgent(diag)
	for _, want := range []string{"codex", "blk-diag", "/tmp/rules", "/tmp/detectors", "allContains", "Detector trace", "waiting_user"} {
		if !strings.Contains(out, want) {
			t.Fatalf("diagnostic missing %q:\n%s", want, out)
		}
	}
	if strings.Contains(out, "sk-abcdefgh12345678") {
		t.Fatalf("diagnostic leaked the credential:\n%s", out)
	}
}
