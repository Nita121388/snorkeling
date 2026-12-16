// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build linux

package secretstore

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// A Linux process without the wsh server router (CLI tools, tests) must get
// a graceful "secret missing" answer instead of a nil-pointer panic when the
// secrets file is absent. This is the exact path that panicked in CI run
// 49854945385 (TestResolveAPIToken/missing_secret,
// TestFetchModels_MissingSecretExplains401): GetSecret -> initSecretStore ->
// readSecretsFromFile (no secrets.enc) -> getLinuxStorageBackend ->
// GetBareRpcClient -> DefaultRouter.RegisterTrustedLeaf on a nil router.
func TestGetSecretWithoutRouterDoesNotPanic(t *testing.T) {
	if wshutil.DefaultRouter != nil {
		t.Skip("wsh router already initialized in this process")
	}
	// Must not panic; a missing secret reports exists=false.
	_, exists, err := GetSecret("SomeMissingSecret")
	if err != nil {
		t.Fatalf("GetSecret returned error without a router: %v", err)
	}
	if exists {
		t.Fatal("GetSecret reported the secret as existing")
	}
}
