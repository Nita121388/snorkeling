// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestNormalizePropScope(t *testing.T) {
	cases := []struct {
		raw     string
		want    string
		wantErr bool
	}{
		{"", "session", false},
		{"session", "session", false},
		{" Agent ", "agent", false},
		{"all", "all", false},
		{"team", "", true},
	}
	for _, tc := range cases {
		got, err := normalizePropScope(tc.raw)
		if tc.wantErr {
			if err == nil {
				t.Fatalf("expected error for %q", tc.raw)
			}
			if !strings.Contains(err.Error(), tc.raw) && !strings.Contains(err.Error(), strings.TrimSpace(tc.raw)) {
				t.Fatalf("error should name the offending value, got %v", err)
			}
			continue
		}
		if err != nil {
			t.Fatalf("unexpected error for %q: %v", tc.raw, err)
		}
		if got != tc.want {
			t.Fatalf("normalizePropScope(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}
}

func TestParseCardPropAddOptions(t *testing.T) {
	got, err := parseCardPropAddOptions([]string{"status=闲置, 阻断", "status=闲置", "priority=P1,P1,p2"})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 {
		t.Fatalf("expected 2 keys, got %#v", got)
	}
	if strings.Join(got["status"], "|") != "闲置|阻断" {
		t.Fatalf("comma-split + trim + dedupe failed: %#v", got["status"])
	}
	if strings.Join(got["priority"], "|") != "P1|p2" {
		t.Fatalf("case-insensitive dedupe failed: %#v", got["priority"])
	}
	for _, invalid := range []string{"status", "status=", "=x", " =x"} {
		if _, err := parseCardPropAddOptions([]string{invalid}); err == nil {
			t.Fatalf("invalid entry %q must be rejected", invalid)
		}
	}
	if got, err := parseCardPropAddOptions(nil); err != nil || got != nil {
		t.Fatalf("no flags must stay a no-op, got (%#v, %v)", got, err)
	}
}

func TestMergeCardPropAddOptions(t *testing.T) {
	props := map[string]wshrpc.AgentCardPropPatch{"status": {Type: "status", Value: "Active"}}

	// Session scope refuses the append outright (E_USAGE at the CLI layer).
	if _, err := mergeCardPropAddOptions(props, []string{"status=闲置"}, "session"); err == nil ||
		!strings.Contains(err.Error(), "--prop-scope") {
		t.Fatalf("session scope must reject --prop-add-option, got %v", err)
	}

	// The property key must also be set with --prop in the same call.
	if _, err := mergeCardPropAddOptions(props, []string{"owner=nita"}, "agent"); err == nil ||
		!strings.Contains(err.Error(), "owner") {
		t.Fatalf("option without a matching --prop entry must be rejected, got %v", err)
	}

	merged, err := mergeCardPropAddOptions(props, []string{"status=闲置,阻断", "status=闲置"}, "agent")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(merged["status"].AddOptions, "|") != "闲置|阻断" {
		t.Fatalf("options must fold into the prop patch, got %#v", merged["status"].AddOptions)
	}
	if merged["status"].Type != "status" || merged["status"].Value != "Active" {
		t.Fatalf("the --prop entry must survive the merge, got %#v", merged["status"])
	}
}

func TestParseAgentCardBatchInput(t *testing.T) {
	valid := `{"operations":[
		{"identifier":"codex:a","note":"n1","tags":{"add":["patrolled"]},"expectedhash":"h1"},
		{"identifier":"codex:b","props":{"status":{"type":"select","value":"闲置","scope":"agent"}},"expectedupdatedat":123},
		{"identifier":"codex:c","note":""}
	]}`
	req, err := parseAgentCardBatchInput([]byte(valid))
	if err != nil {
		t.Fatal(err)
	}
	if len(req.Operations) != 3 {
		t.Fatalf("expected 3 operations, got %d", len(req.Operations))
	}
	if req.Operations[0].Identifier != "codex:a" || *req.Operations[0].Note != "n1" || req.Operations[0].ExpectedHash != "h1" {
		t.Fatalf("operation 0 parsed wrong: %#v", req.Operations[0])
	}
	if req.Operations[1].ExpectedUpdatedAt != 123 || len(req.Operations[1].Props) != 1 {
		t.Fatalf("operation 1 parsed wrong: %#v", req.Operations[1])
	}
	// An explicit empty note is a valid clear, not "nothing to set".
	if req.Operations[2].Note == nil || *req.Operations[2].Note != "" {
		t.Fatalf("operation 2 note must parse as an explicit clear, got %#v", req.Operations[2].Note)
	}

	invalid := map[string]string{
		"empty document":     `{}`,
		"empty operations":   `{"operations":[]}`,
		"no identifier":      `{"operations":[{"note":"x"}]}`,
		"nothing to set":     `{"operations":[{"identifier":"a"}]}`,
		"unknown field":      `{"operations":[{"identifier":"a","note":"x","bogus":1}]}`,
		"unknown prop field": `{"operations":[{"identifier":"a","props":{"k":{"typ":"text"}}}]}`,
		"trailing content":   valid + `garbage`,
		"not an object":      `[]`,
	}
	for name, input := range invalid {
		if _, err := parseAgentCardBatchInput([]byte(input)); err == nil {
			t.Fatalf("%s must be rejected, got a parsed request", name)
		}
	}
}

func TestAgentCardBatchConflictingFlags(t *testing.T) {
	cmd := &cobra.Command{Use: "set"}
	for _, name := range []string{"note", "title", "tags-set", "tags-add", "tags-remove", "prop", "prop-add-option", "prop-scope", "force", "expected-hash", "block", "dry-run", "yes"} {
		cmd.Flags().String(name, "", "")
	}
	if conflicts := agentCardBatchConflictingFlags(cmd); len(conflicts) != 0 {
		t.Fatalf("no flag changed, expected no conflicts, got %v", conflicts)
	}
	if err := cmd.Flags().Set("dry-run", "true"); err != nil {
		t.Fatal(err)
	}
	if conflicts := agentCardBatchConflictingFlags(cmd); len(conflicts) != 0 {
		t.Fatalf("--dry-run is a batch-level flag and must not conflict, got %v", conflicts)
	}
	for _, name := range []string{"note", "expected-hash", "prop-scope"} {
		if err := cmd.Flags().Set(name, "x"); err != nil {
			t.Fatal(err)
		}
	}
	conflicts := agentCardBatchConflictingFlags(cmd)
	if strings.Join(conflicts, ",") != "--note,--prop-scope,--expected-hash" {
		t.Fatalf("per-card flags must be listed as conflicts in flag order, got %v", conflicts)
	}
}
