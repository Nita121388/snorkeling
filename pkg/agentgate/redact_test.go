// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"strings"
	"testing"
)

func TestRedactCredentialPatterns(t *testing.T) {
	cases := []struct {
		in   string
		want string // must appear
		leak string // must NOT appear
	}{
		{"Paste your API key: sk-abcdefgh12345678", "***", "sk-abcdefgh12345678"},
		{"api_key=plainvalue123", "***", "plainvalue123"},
		{"API Key: supersecret42", "***", "supersecret42"},
		{"Secret: dontleakme99", "***", "dontleakme99"},
		{"Authorization: Bearer abcdefghijklmnop", "***", "abcdefghijklmnop"},
		{"token = ghp_abcdefghijklmnopqrstuvwxyz0123", "***", "ghp_abcdefghijklmnopqrstuvwxyz0123"},
		{"using github_pat_11ABCDEFG0123456789_abcdefghij", "***", "github_pat_11ABCDEFG0123456789_abcdefghij"},
		{"slack xoxb-1234567890-abcdef", "***", "xoxb-1234567890-abcdef"},
		{"aws AKIAIOSFODNN7EXAMPLE here", "***", "AKIAIOSFODNN7EXAMPLE"},
		{"jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U", "***", "eyJhbGciOiJIUzI1NiJ9"},
		{"https://host/cb?token=supersecret&x=1", "token=***", "supersecret"},
		{"password: hunter2hunter2", "***", "hunter2hunter2"},
	}
	for _, c := range cases {
		got := RedactLine(c.in)
		if !strings.Contains(got, c.want) {
			t.Fatalf("redact %q => %q, want substring %q", c.in, got, c.want)
		}
		if strings.Contains(got, c.leak) {
			t.Fatalf("redact %q leaked %q => %q", c.in, c.leak, got)
		}
	}
}

func TestRedactDoesNotMangleOrdinaryText(t *testing.T) {
	keep := []string{
		"commit 3f95f0c7e1b2a4d5f6a7b8c9d0e1f2a3b4c5d6e7",
		"version v1.2.3 installed",
		"2 tokens used",
		"risk-assessment notes",
		"task-secret-agent flow", // "sk-secret..." must not match inside a word
		"Update available! 0.42.0 -> 0.43.0",
		"working tree clean",
	}
	for _, line := range keep {
		if got := RedactLine(line); got != line {
			t.Fatalf("false positive: %q => %q", line, got)
		}
	}
}

func TestRedactScreenLinesCopiesInput(t *testing.T) {
	in := []string{"token=supersecret", "plain"}
	out := RedactScreenLines(in)
	if in[0] != "token=supersecret" {
		t.Fatalf("input was mutated: %#v", in)
	}
	if strings.Contains(out[0], "supersecret") {
		t.Fatalf("output not redacted: %#v", out)
	}
	if out[1] != "plain" {
		t.Fatalf("clean line changed: %#v", out)
	}
	// bare "key=" is deliberately NOT redacted (false-positive control: help
	// text like "Key: Enter" must survive); credential words are.
	if RedactLine("key=whatever") != "key=whatever" {
		t.Fatal("bare key= must not be redacted (false-positive control)")
	}
}

func TestRenderSnapshotRedactsAtExit(t *testing.T) {
	snap := RenderSnapshot([]byte("Paste your API key: sk-abcdefgh12345678"), 3, 120)
	if len(snap.Lines) != 1 {
		t.Fatalf("expected 1 line, got %#v", snap.Lines)
	}
	if strings.Contains(snap.Lines[0], "sk-abcdefgh12345678") {
		t.Fatalf("RenderSnapshot must redact: %q", snap.Lines[0])
	}
}
