//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"
	"time"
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

// N66-1219 ①: the CLI's default --ttl must mirror the raised server tiers —
// default 7d, cap 30d — otherwise the panel and `wsh auth grant` disagree
// about what a no-flag grant means, and the help still promises the old 24h
// cap.
func TestAuthGrantTTLFlagMatchesRaisedServerTiers(t *testing.T) {
	ttlFlag := authGrantCmd.Flags().Lookup("ttl")
	if ttlFlag == nil {
		t.Fatal("auth grant is missing the --ttl flag")
	}
	if ttlFlag.DefValue != "168h" {
		t.Errorf("--ttl default = %q, want 168h (7d)", ttlFlag.DefValue)
	}
	for _, want := range []string{"7d", "30d"} {
		if !strings.Contains(ttlFlag.Usage, want) {
			t.Errorf("--ttl help %q must mention the %s tier", ttlFlag.Usage, want)
		}
	}
	if got, err := parseTTL(""); err != nil || got != 7*24*3600 {
		t.Errorf("parseTTL(\"\") = %d, %v; want the 7d default tier", got, err)
	}
	if !strings.Contains(authGrantCmd.Long, "30 days") {
		t.Errorf("auth grant Long help must state the 30d cap, got:\n%s", authGrantCmd.Long)
	}
}

// INBOX L71: `wsh auth grant --ttl` must accept the day-suffixed tier names
// the panel and docs use ("7d", "30d") — time.ParseDuration rejects "d"
// outright, so the CLI used to turn the documented 7-day default spelling
// into an error. All pre-existing forms must keep working unchanged.
func TestAuthGrantTTL(t *testing.T) {
	okCases := []struct {
		raw  string
		want time.Duration
	}{
		{"7d", 7 * 24 * time.Hour},
		{"30d", 30 * 24 * time.Hour},
		{"168h", 168 * time.Hour},
		{"30m", 30 * time.Minute},
		{"1800", 1800 * time.Second},
		{"", 7 * 24 * time.Hour}, // default tier
	}
	for _, tc := range okCases {
		if got, err := parseAuthTTL(tc.raw); err != nil || got != tc.want {
			t.Errorf("parseAuthTTL(%q) = %v, %v; want %v", tc.raw, got, err, tc.want)
		}
	}
	for _, raw := range []string{"0d", "-1d", "0", "-5", "abc", "1.5d"} {
		if got, err := parseAuthTTL(raw); err == nil {
			t.Errorf("parseAuthTTL(%q) = %v, want an error", raw, got)
		}
	}
	// parseTTL (seconds view used by authGrantRun) stays consistent with
	// the duration parser, including the new day suffix.
	if got, err := parseTTL("7d"); err != nil || got != 7*24*3600 {
		t.Errorf("parseTTL(\"7d\") = %d, %v; want %d", got, err, 7*24*3600)
	}
	if got, err := parseTTL("30d"); err != nil || got != 30*24*3600 {
		t.Errorf("parseTTL(\"30d\") = %d, %v; want %d", got, err, 30*24*3600)
	}
	// The flag help must document every accepted spelling (7d/30d/168h/30m).
	ttlFlag := authGrantCmd.Flags().Lookup("ttl")
	if ttlFlag == nil {
		t.Fatal("auth grant is missing the --ttl flag")
	}
	for _, want := range []string{"7d", "30d", "168h", "30m"} {
		if !strings.Contains(ttlFlag.Usage, want) {
			t.Errorf("--ttl help %q must mention %s", ttlFlag.Usage, want)
		}
	}
}
