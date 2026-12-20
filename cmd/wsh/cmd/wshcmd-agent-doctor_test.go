//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentaccess"
)

func TestAgentDoctorRegisteredAndMetadataChecks(t *testing.T) {
	found := false
	for _, sub := range agentCmd.Commands() {
		if sub.Name() == "doctor" {
			found = true
			break
		}
	}
	if !found {
		t.Fatal("agentCmd missing subcommand \"doctor\"")
	}

	tmp := t.TempDir()
	tokPath := filepath.Join(tmp, "agent-token.json")
	now := time.Date(2026, 12, 20, 23, 0, 0, 0, time.UTC)
	_, err := agentaccess.WriteTokenFile(tokPath, agentaccess.TokenFile{
		Version:   1,
		Name:      "test-agent",
		Token:     "super-secret-jwt-value",
		Socket:    "127.0.0.1:54321",
		Scopes:    []string{"observe", "data", "launch"},
		ExpiresAt: now.Add(2 * time.Hour).UnixMilli(),
	})
	if err != nil {
		t.Fatal(err)
	}

	t.Setenv("SNORKELING_AGENT_TOKEN_FILE", tokPath)
	rep := buildAgentDoctorReport(now, func() (string, error) {
		return "0.14.6-beta.0.snorkeling.0.0.156", nil
	})
	if !rep.OK || !rep.RpcReachable || rep.TokenName != "test-agent" || len(rep.TokenScopes) != 3 {
		t.Fatalf("expected healthy doctor report, got %+v", rep)
	}

	// Expired token must flag TokenExpired and provide actionable remediation hint.
	repExpired := buildAgentDoctorReport(now.Add(3*time.Hour), func() (string, error) {
		return "should-not-probe", nil
	})
	if repExpired.OK || !repExpired.TokenExpired || len(repExpired.Hints) == 0 {
		t.Fatalf("expected expired token detection with hint, got %+v", repExpired)
	}

	// Refused connection must surface actionable restart hint.
	repRefused := buildAgentDoctorReport(now, func() (string, error) {
		return "", fmt.Errorf("dial tcp 127.0.0.1:54321: connectex: connection refused")
	})
	if repRefused.OK || repRefused.RpcReachable || !strings.Contains(strings.Join(repRefused.Hints, " "), "restarted") {
		t.Fatalf("expected connection-refused remediation hint, got %+v", repRefused)
	}
}
