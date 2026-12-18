//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"
)

// N57-1218 (INBOX #29 ②): `wsh auth grant --help` must document every scope
// level the control surface actually enforces. launch is real (agent
// launch/send, session watch) but the flag help and the Long text used to stop
// at "data", so an agent minting a token for `wsh agent launch` got E_FORBIDDEN
// with no hint from the help that a scope exists for it.
func TestAuthGrantHelpDocumentsLaunchScope(t *testing.T) {
	scopeFlag := authGrantCmd.Flags().Lookup("scope")
	if scopeFlag == nil {
		t.Fatal("auth grant is missing the --scope flag")
	}
	for _, scope := range []string{"observe", "navigate", "data", "launch"} {
		if !strings.Contains(scopeFlag.Usage, scope) {
			t.Errorf("auth grant --scope help %q must list the %q scope", scopeFlag.Usage, scope)
		}
	}
	long := authGrantCmd.Long
	if !strings.Contains(long, "launch") {
		t.Errorf("auth grant Long help must say which commands need --scope launch, got:\n%s", long)
	}
}
