// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package secretstore

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// resetSecretStoreState clears package-level singleton state so a test can
// drive initSecretStore/readSecretsFromFile from scratch.
func resetSecretStoreState(t *testing.T) {
	t.Helper()
	lock.Lock()
	initialized = false
	secrets = make(map[string]string)
	lastInitTryTime = time.Time{}
	lastInitErr = nil
	writeRequestChan = nil
	linuxStorageBackend = ""
	lock.Unlock()
}

// withTempConfigDir points wavebase.GetWaveConfigDir() at a temp dir for the
// duration of the test (in-package tests may set the cached var directly).
func withTempConfigDir(t *testing.T) string {
	t.Helper()
	old := wavebase.ConfigHome_VarCache
	dir := t.TempDir()
	wavebase.ConfigHome_VarCache = dir
	t.Cleanup(func() { wavebase.ConfigHome_VarCache = old })
	return dir
}

// A process without the wsh server router (only cmd/server and cmd/test-conn
// initialize wshutil.DefaultRouter) that finds an existing secrets.enc cannot
// decrypt it. GetSecret must return an error instead of panicking on a nil
// DefaultRouter inside GetBareRpcClient — and must NOT silently degrade to
// empty secrets (that would let a later SetSecret overwrite the whole file).
func TestGetSecretWithSecretsFileWithoutRouterReturnsError(t *testing.T) {
	if wshutil.DefaultRouter != nil {
		t.Skip("wsh router already initialized in this process")
	}
	dir := withTempConfigDir(t)
	resetSecretStoreState(t)
	t.Cleanup(func() { resetSecretStoreState(t) })
	if err := os.WriteFile(filepath.Join(dir, SecretsFileName), []byte("fake-ciphertext"), 0600); err != nil {
		t.Fatalf("write fake secrets file: %v", err)
	}

	_, exists, err := GetSecret("SomeMissingSecret")
	if err == nil {
		t.Fatal("GetSecret with an existing secrets.enc and no wsh router must return an error, not silently succeed")
	}
	if !strings.Contains(err.Error(), "router") {
		t.Fatalf("error should explain the missing wsh router, got: %v", err)
	}
	if exists {
		t.Fatal("GetSecret reported the secret as existing")
	}
}

// writeSecretsToFile has the same bare GetBareRpcClient call. It is reached
// asynchronously from writerLoop (1s debounce) after SetSecret on a process
// where secrets.enc was absent, so a nil router there crashes the process from
// a goroutine. It must return an error (writerLoop logs it) instead.
func TestWriteSecretsWithoutRouterReturnsError(t *testing.T) {
	if wshutil.DefaultRouter != nil {
		t.Skip("wsh router already initialized in this process")
	}
	withTempConfigDir(t)
	resetSecretStoreState(t)
	t.Cleanup(func() { resetSecretStoreState(t) })

	err := writeSecretsToFile()
	if err == nil {
		t.Fatal("writeSecretsToFile without a wsh router must return an error")
	}
	if !strings.Contains(err.Error(), "router") {
		t.Fatalf("error should explain the missing wsh router, got: %v", err)
	}
}
