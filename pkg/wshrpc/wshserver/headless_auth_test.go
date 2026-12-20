// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentaccess"
	"github.com/wavetermdev/waveterm/pkg/agentscope"
	"github.com/wavetermdev/waveterm/pkg/wavejwt"
)

func TestMintHeadlessScopedTokenFileAndCleanup(t *testing.T) {
	tmp := t.TempDir()
	t.Setenv("WAVETERM_SNORKELING_HOME", tmp)

	kp, err := wavejwt.GenerateKeyPair()
	if err != nil {
		t.Fatalf("GenerateKeyPair: %v", err)
	}
	if err := wavejwt.SetPrivateKey(kp.PrivateKey); err != nil {
		t.Fatalf("SetPrivateKey: %v", err)
	}
	if err := wavejwt.SetPublicKey(kp.PublicKey); err != nil {
		t.Fatalf("SetPublicKey: %v", err)
	}

	origDirFn := headlessTokenDirFn
	origSockFn := headlessMainSocketFn
	headlessTokenDirFn = func() string { return filepath.Join(tmp, "headless-tokens") }
	headlessMainSocketFn = func() string { return "127.0.0.1:49999" }
	t.Cleanup(func() {
		headlessTokenDirFn = origDirFn
		headlessMainSocketFn = origSockFn
	})

	tokenPath, cleanup, err := MintHeadlessScopedTokenFile("hero-nita", 30*time.Minute)
	if err != nil {
		t.Fatalf("MintHeadlessScopedTokenFile failed: %v", err)
	}
	if tokenPath == "" || cleanup == nil {
		t.Fatalf("expected non-empty tokenPath and cleanup")
	}

	raw, err := os.ReadFile(tokenPath)
	if err != nil {
		t.Fatalf("expected token file on disk: %v", err)
	}
	var tf agentaccess.TokenFile
	if err := json.Unmarshal(raw, &tf); err != nil {
		t.Fatalf("unmarshal token file: %v", err)
	}
	if tf.Token == "" || tf.Socket != "127.0.0.1:49999" {
		t.Fatalf("unexpected token file payload: %+v", tf)
	}
	// Verify least-privilege scopes: observe + data ONLY (never launch or destructive).
	if len(tf.Scopes) != 2 || tf.Scopes[0] != agentscope.Observe || tf.Scopes[1] != agentscope.Data {
		t.Fatalf("unexpected scopes: %v", tf.Scopes)
	}
	claims, err := wavejwt.ValidateAndExtract(tf.Token)
	if err != nil {
		t.Fatalf("minted JWT invalid: %v", err)
	}
	if agentaccess.IsRevoked(claims.ID) {
		t.Fatalf("expected grant %q active (not revoked) before cleanup", claims.ID)
	}
	if !strings.HasPrefix(claims.RouteId, "agent:hero-nita:") {
		t.Fatalf("unexpected routeId %q", claims.RouteId)
	}

	// Cleanup must remove the file and immediately revoke the jti.
	cleanup()
	if _, err := os.Stat(tokenPath); !os.IsNotExist(err) {
		t.Fatalf("expected token file removed after cleanup, stat err=%v", err)
	}
	if !agentaccess.IsRevoked(claims.ID) {
		t.Fatalf("expected grant %q revoked after cleanup", claims.ID)
	}
}
