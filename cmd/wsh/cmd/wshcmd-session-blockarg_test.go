// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import "testing"

// N-1228-wsh-this-block-env-fallback: wsh usually connects through the
// agent-rpc-sock discovery token, whose RPC context carries no block
// identity, so an explicit "this" must resolve client-side from
// WAVETERM_BLOCKID (exported into every block shell) before the request
// reaches the server.
func TestSessionBlockArgResolvesExplicitThis(t *testing.T) {
	t.Setenv("WAVETERM_BLOCKID", "blk123")
	cases := []struct {
		name  string
		input string
		want  string
	}{
		{"explicit this resolves from env", "this", "blk123"},
		{"explicit this with spaces resolves from env", "  this  ", "blk123"},
		{"empty falls back to env", "", "blk123"},
		{"other ids pass through", "blk999", "blk999"},
	}
	for _, c := range cases {
		if got := sessionBlockArg(c.input); got != c.want {
			t.Errorf("%s: sessionBlockArg(%q) = %q, want %q", c.name, c.input, got, c.want)
		}
	}
}

// Without the env var the literal "this" must survive so the server-side
// RPC-context resolution path (real block-scoped connections) still applies.
func TestSessionBlockArgKeepsThisWithoutEnv(t *testing.T) {
	t.Setenv("WAVETERM_BLOCKID", "")
	if got := sessionBlockArg("this"); got != "this" {
		t.Errorf("sessionBlockArg(\"this\") without env = %q, want \"this\"", got)
	}
}
