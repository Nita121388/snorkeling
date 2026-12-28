// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package web

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// N66-1219 ② (socket unbind): wavesrv must publish its current wsh RPC listen
// address to the discovery file at every listener creation. On Windows the
// wsh RPC port is random per boot, so without this file every agent token
// minted before a restart points at a dead port.
func TestMakeWshRpcListenerWritesDiscoveryFile(t *testing.T) {
	home := t.TempDir()
	if runtime.GOOS == "windows" {
		t.Setenv("USERPROFILE", home)
	} else {
		t.Setenv("HOME", home)
	}
	oldDataHome := wavebase.DataHome_VarCache
	// The unix socket lives under DataHome_VarCache; keep it short to stay well
	// under the 104-byte sun_path limit on macOS (t.TempDir() paths are too long).
	shortDataHome, err := os.MkdirTemp("", "wt")
	if err != nil {
		t.Fatal(err)
	}
	wavebase.DataHome_VarCache = shortDataHome
	t.Cleanup(func() {
		wavebase.DataHome_VarCache = oldDataHome
		_ = os.RemoveAll(shortDataHome)
	})

	listener, err := MakeWshRpcListener()
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()

	// Pinned literally: wavesrv (writer) and wsh (reader) must agree on this
	// path, next to the default agent-token.json.
	discoveryPath := filepath.Join(home, ".config", "snorkeling", "agent-rpc-sock")
	data, err := os.ReadFile(discoveryPath)
	if err != nil {
		t.Fatalf("wsh rpc discovery file %s was not written: %v", discoveryPath, err)
	}
	if got := strings.TrimSpace(string(data)); got != listener.Addr().String() {
		t.Fatalf("discovery file = %q, want the listener address %q", got, listener.Addr().String())
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(discoveryPath)
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode().Perm() != 0o600 {
			t.Errorf("discovery file mode = %v, want 0600", info.Mode().Perm())
		}
	}
}
