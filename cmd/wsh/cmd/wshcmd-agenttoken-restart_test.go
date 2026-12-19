//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentaccess"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wavejwt"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// N66-1219 ②: the core contract of this round. A Windows restart rebinds the
// random wsh RPC port, which used to kill every minted agent token (the token
// embedded the port at grant time). After the fix, wsh dials the discovery
// file wavesrv rewrites at every startup, so an existing token keeps working
// across the simulated restart below.

// startTestWshRpcServer stands up the real serving stack — root router with
// its control plane plus a TCP listener — the same way wavesrv serves wsh
// clients. setupRpcClientWithRawToken only exercises the control route
// (authenticatetoken), so no app-level command handlers are needed.
func startTestWshRpcServer(t *testing.T) string {
	t.Helper()
	keyPair, err := wavejwt.GenerateKeyPair()
	if err != nil {
		t.Fatal(err)
	}
	wavejwt.SetPrivateKey(keyPair.PrivateKey)
	wavejwt.SetPublicKey(keyPair.PublicKey)
	oldRouter := wshutil.DefaultRouter
	wshutil.DefaultRouter = wshutil.NewWshRouter()
	wshutil.DefaultRouter.SetAsRootRouter()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go wshutil.RunWshRpcOverListener(listener, nil)
	t.Cleanup(func() {
		listener.Close()
		// The link-grant registry is global, not per-router: a fresh router
		// reuses link ids, so a grant bound by an earlier test in this package
		// would leak onto this router's links and gate them as agent links.
		for linkId := baseds.LinkId(1); linkId <= 8; linkId++ {
			wshutil.ClearLinkGrant(linkId)
		}
		wshutil.DefaultRouter = oldRouter
	})
	return listener.Addr().String()
}

// redirectTestHome points os.UserHomeDir (and therefore the discovery file
// path) at a temp dir, so the test never touches a real
// ~/.config/snorkeling/agent-rpc-sock.
func redirectTestHome(t *testing.T) string {
	t.Helper()
	home := t.TempDir()
	if runtime.GOOS == "windows" {
		t.Setenv("USERPROFILE", home)
	} else {
		t.Setenv("HOME", home)
	}
	return home
}

func writeTestDiscoveryFile(t *testing.T, home, sockName string) {
	t.Helper()
	path := filepath.Join(home, ".config", "snorkeling", "agent-rpc-sock")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(sockName+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
}

// mintTestAgentToken signs a token shaped exactly like AgentAuthGrantCommand
// does. The token itself is the only secret here and never leaves the test.
func mintTestAgentToken(t *testing.T, sockName string, ttl time.Duration) (tokenStr, jti string) {
	t.Helper()
	jti = uuid.NewString()
	claims := &wavejwt.WaveJwtClaims{
		AgentName: "restart-test",
		Scope:     []string{"observe"},
		Sock:      sockName,
		RouteId:   "agent:restart-test:" + jti[:8],
	}
	claims.ID = jti
	claims.IssuedAt = jwt.NewNumericDate(time.Now())
	claims.ExpiresAt = jwt.NewNumericDate(time.Now().Add(ttl))
	tokenStr, err := wavejwt.Sign(claims)
	if err != nil {
		t.Fatal(err)
	}
	return tokenStr, jti
}

func resetRpcClientGlobals(t *testing.T) {
	t.Helper()
	t.Cleanup(func() {
		RpcClient = nil
		RpcContext = wshrpc.RpcContext{}
		RpcClientRouteId = ""
	})
}

func redirectAgentAccessRegistry(t *testing.T) {
	t.Helper()
	oldDataHome := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = t.TempDir()
	t.Cleanup(func() { wavebase.DataHome_VarCache = oldDataHome })
}

// The core contract: the token's embedded socket is dead (the pre-restart
// port), the discovery file carries the live post-restart address. The token
// must still authenticate.
func TestAgentTokenSurvivesRestartWithDiscoveryFile(t *testing.T) {
	addr := startTestWshRpcServer(t)
	redirectAgentAccessRegistry(t)
	resetRpcClientGlobals(t)
	home := redirectTestHome(t)
	token, _ := mintTestAgentToken(t, "127.0.0.1:1", time.Hour)
	writeTestDiscoveryFile(t, home, addr)

	rtn, err := setupRpcClientWithRawToken(token)
	if err != nil {
		t.Fatalf("token with a dead embedded socket must survive the simulated restart via the discovery file: %v", err)
	}
	if rtn.RouteId == "" {
		t.Fatalf("authenticate returned no routeid: %+v", rtn)
	}
	if RpcClientRouteId != rtn.RouteId {
		t.Fatalf("client routeid %q does not match the grant %q", RpcClientRouteId, rtn.RouteId)
	}
}

// New-style tokens carry no socket claim at all; the discovery file is their
// only dial hint.
func TestAgentTokenWithoutSockClaimUsesDiscoveryFile(t *testing.T) {
	addr := startTestWshRpcServer(t)
	redirectAgentAccessRegistry(t)
	resetRpcClientGlobals(t)
	home := redirectTestHome(t)
	token, _ := mintTestAgentToken(t, "", time.Hour)
	writeTestDiscoveryFile(t, home, addr)

	if _, err := setupRpcClientWithRawToken(token); err != nil {
		t.Fatalf("token without a sock claim must dial via the discovery file: %v", err)
	}
}

// Backwards compatibility: with no discovery file, the embedded socket keeps
// working exactly as before.
func TestAgentTokenWithoutDiscoveryFileStillUsesEmbeddedSock(t *testing.T) {
	addr := startTestWshRpcServer(t)
	redirectAgentAccessRegistry(t)
	resetRpcClientGlobals(t)
	redirectTestHome(t)
	token, _ := mintTestAgentToken(t, addr, time.Hour)

	if _, err := setupRpcClientWithRawToken(token); err != nil {
		t.Fatalf("token with a live embedded socket and no discovery file must keep working: %v", err)
	}
}

// Revocation must not regress: a revoked token is rejected even though the
// discovery dial itself reaches a live server.
func TestAgentTokenRevocationStillRejectedWithDiscoveryFile(t *testing.T) {
	addr := startTestWshRpcServer(t)
	redirectAgentAccessRegistry(t)
	resetRpcClientGlobals(t)
	home := redirectTestHome(t)
	token, jti := mintTestAgentToken(t, "127.0.0.1:1", time.Hour)
	now := time.Now().UnixMilli()
	if err := agentaccess.Record(agentaccess.Entry{
		Jti:       jti,
		Name:      "restart-test",
		Scopes:    []string{"observe"},
		CreatedAt: now,
		ExpiresAt: now + int64(time.Hour.Milliseconds()),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := agentaccess.RevokeByJti(jti); err != nil {
		t.Fatal(err)
	}
	writeTestDiscoveryFile(t, home, addr)

	_, err := setupRpcClientWithRawToken(token)
	if err == nil || !strings.Contains(err.Error(), "revoked") {
		t.Fatalf("revoked token must be rejected (and the rejection must say so), got %v", err)
	}
}
