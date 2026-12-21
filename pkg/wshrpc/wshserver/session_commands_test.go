// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The CLI advertises `--marked true|false`, the index filter speaks
// starred/unstarred. A missing normalization silently returns every row
// (verify-run 20261121T17220: 500 rows for --marked true).
func TestNormalizeMarkedFilter(t *testing.T) {
	cases := map[string]string{
		"true":      "starred",
		"TRUE":      "starred",
		"yes":       "starred",
		"1":         "starred",
		"false":     "unstarred",
		"no":        "unstarred",
		"0":         "unstarred",
		"starred":   "starred",
		"unstarred": "unstarred",
		"":          "",
	}
	for in, want := range cases {
		if got := normalizeMarkedFilter(in); got != want {
			t.Errorf("normalizeMarkedFilter(%q) = %q, want %q", in, got, want)
		}
	}
}

// TestSessionWaitCapRaised (N57-1218, INBOX #29 ③): the server-side cap must
// match the CLI's raised limit (1800000ms = 30m); otherwise a CLI wait longer
// than 300000ms fails with an E_USAGE error instead of a matched=false result.
// The cap check runs before the session lookup, so no registry is needed.
func TestSessionWaitCapRaised(t *testing.T) {
	if sessionWaitMaxTimeoutMs != 1800000 {
		t.Errorf("sessionWaitMaxTimeoutMs = %d, want 1800000", sessionWaitMaxTimeoutMs)
	}
	_, err := (&WshServer{}).SessionWaitCommand(context.Background(), wshrpc.SessionWaitRequest{
		Identifier: "some-session",
		Until:      "idle",
		TimeoutMs:  sessionWaitMaxTimeoutMs + 1,
	})
	if err == nil {
		t.Fatal("over-cap timeoutms must be rejected with E_USAGE")
	}
	if !strings.Contains(err.Error(), "E_USAGE") || !strings.Contains(err.Error(), "1800000") {
		t.Errorf("over-cap error should be E_USAGE naming the 1800000 cap, got %v", err)
	}
}
