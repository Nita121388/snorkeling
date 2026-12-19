// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// N66-1219 ①: TTL tiers are raised (nita revision: uniform, not scope-tiered)
// so a long-lived external agent does not have to be re-minted in the app
// every day. Default 7 days, hard cap 30 days.
func TestAgentTokenTTLConstants(t *testing.T) {
	if defaultAgentTokenTTL != 7*24*time.Hour {
		t.Errorf("defaultAgentTokenTTL = %s, want 7d", defaultAgentTokenTTL)
	}
	if maxAgentTokenTTL != 30*24*time.Hour {
		t.Errorf("maxAgentTokenTTL = %s, want 30d", maxAgentTokenTTL)
	}
}

// The TTL tier check runs before the in-app / rpc-context guards, so calling
// the grant command directly exercises exactly the tier logic: a 30d TTL must
// get past it (it then fails at the no-rpc-context guard, which is NOT a
// E_USAGE tier error), and anything above 30d must be refused as E_USAGE.
func TestAgentGrantTTLAccepts30Days(t *testing.T) {
	_, err := (&WshServer{}).AgentAuthGrantCommand(context.Background(), wshrpc.AgentAuthGrantRequest{
		Name:       "ttl-tier-test",
		Scope:      []string{"observe"},
		TTLSeconds: 30 * 24 * 3600,
	})
	if err == nil {
		t.Fatal("expected the no-rpc-context guard to fire for a direct call")
	}
	if strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("30d TTL must pass the tier check, got %v", err)
	}
}

func TestAgentGrantTTLRejectsAboveCap(t *testing.T) {
	_, err := (&WshServer{}).AgentAuthGrantCommand(context.Background(), wshrpc.AgentAuthGrantRequest{
		Name:       "ttl-tier-test",
		Scope:      []string{"observe"},
		TTLSeconds: 30*24*3600 + 1,
	})
	if err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("31d TTL must be rejected with E_USAGE, got %v", err)
	}
	if !strings.Contains(err.Error(), "30d") {
		t.Fatalf("over-cap error must name the 30d cap, got %v", err)
	}
}

// N66-1219 ② (socket unbind): the claims must not embed the socket address of
// the issuing app, because on Windows that address is a random TCP port that
// changes at every restart. The dial endpoint travels in the discovery file.
func TestBuildAgentTokenClaimsOmitsSocket(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	claims := buildAgentTokenClaims("t", []string{"observe"}, "agent:t:abcd1234", "jti-1", now, 7*24*time.Hour)
	if claims.Sock != "" {
		t.Errorf("claims.Sock = %q, must stay empty (dial endpoint comes from the discovery file)", claims.Sock)
	}
	if claims.AgentName != "t" || claims.RouteId != "agent:t:abcd1234" || claims.ID != "jti-1" {
		t.Errorf("claims identity fields = %+v", claims)
	}
	if len(claims.Scope) != 1 || claims.Scope[0] != "observe" {
		t.Errorf("claims.Scope = %v, want [observe]", claims.Scope)
	}
	if claims.ExpiresAt == nil || !claims.ExpiresAt.Time.Equal(now.Add(7*24*time.Hour)) {
		t.Errorf("claims expiry = %v, want now+7d", claims.ExpiresAt)
	}
}
