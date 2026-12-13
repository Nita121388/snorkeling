// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package shellutil

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// setBinPathCacheForTest points the wsh bin directory at a fresh temp dir and
// restores the original value on cleanup. These tests must not run in
// parallel: AppPath_VarCache is a process-wide cache.
func setBinPathCacheForTest(t *testing.T) string {
	t.Helper()
	binDir := filepath.Join(t.TempDir(), wavebase.AppPathBinDir)
	if err := os.MkdirAll(binDir, 0755); err != nil {
		t.Fatalf("creating bin dir: %v", err)
	}
	orig := wavebase.AppPath_VarCache
	wavebase.AppPath_VarCache = filepath.Dir(binDir)
	t.Cleanup(func() { wavebase.AppPath_VarCache = orig })
	return binDir
}

func writeFile(t *testing.T, path string) {
	t.Helper()
	if err := os.WriteFile(path, []byte("fake-binary"), 0644); err != nil {
		t.Fatalf("writing %s: %v", path, err)
	}
}

// With a wsh-remote-* binary present for the platform, GetRemoteWshBinaryPath
// must prefer it over the full local wsh.
func TestGetRemoteWshBinaryPath_PrefersRemoteBinary(t *testing.T) {
	binDir := setBinPathCacheForTest(t)
	writeFile(t, filepath.Join(binDir, "wsh-remote-1.2.3-linux.x64"))
	writeFile(t, filepath.Join(binDir, "wsh-1.2.3-linux.x64"))

	got, err := GetRemoteWshBinaryPath("1.2.3", "linux", "amd64")
	if err != nil {
		t.Fatalf("GetRemoteWshBinaryPath: %v", err)
	}
	want := filepath.Join(binDir, "wsh-remote-1.2.3-linux.x64")
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

// Without a wsh-remote-* binary (dev environments, older packages), the
// resolver must fall back to the full local wsh — upload behavior stays
// compatible with the pre-wsh-remote world.
func TestGetRemoteWshBinaryPath_FallsBackToLocal(t *testing.T) {
	binDir := setBinPathCacheForTest(t)
	writeFile(t, filepath.Join(binDir, "wsh-1.2.3-linux.x64"))

	got, err := GetRemoteWshBinaryPath("1.2.3", "linux", "amd64")
	if err != nil {
		t.Fatalf("GetRemoteWshBinaryPath: %v", err)
	}
	want := filepath.Join(binDir, "wsh-1.2.3-linux.x64")
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

// Neither binary exists: still fall back to the local wsh path (path
// resolution never depends on the file being present; callers stat it).
func TestGetRemoteWshBinaryPath_FallbackWhenNothingExists(t *testing.T) {
	binDir := setBinPathCacheForTest(t)

	got, err := GetRemoteWshBinaryPath("9.9.9", "linux", "arm64")
	if err != nil {
		t.Fatalf("GetRemoteWshBinaryPath: %v", err)
	}
	want := filepath.Join(binDir, "wsh-9.9.9-linux.arm64")
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

// Windows adds .exe, aarch64 is normalized to arm64, and unsupported
// platforms error out on both resolvers.
func TestGetRemoteWshBinaryPath_NormalizationAndErrors(t *testing.T) {
	binDir := setBinPathCacheForTest(t)
	writeFile(t, filepath.Join(binDir, "wsh-remote-1.2.3-windows.arm64.exe"))

	got, err := GetRemoteWshBinaryPath("1.2.3", "windows", "aarch64")
	if err != nil {
		t.Fatalf("GetRemoteWshBinaryPath: %v", err)
	}
	want := filepath.Join(binDir, "wsh-remote-1.2.3-windows.arm64.exe")
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}

	if _, err := GetRemoteWshBinaryPath("1.2.3", "freebsd", "amd64"); err == nil {
		t.Fatalf("expected unsupported platform error, got nil")
	}
	if _, err := GetLocalWshBinaryPath("1.2.3", "freebsd", "amd64"); err == nil {
		t.Fatalf("GetLocalWshBinaryPath expected unsupported platform error, got nil")
	}
}

// The invariant behind the split: the local startup path always keeps the
// full binary, even when a wsh-remote-* file exists next to it.
func TestGetLocalWshBinaryPath_NeverReturnsRemoteBinary(t *testing.T) {
	binDir := setBinPathCacheForTest(t)
	writeFile(t, filepath.Join(binDir, "wsh-remote-1.2.3-linux.x64"))

	got, err := GetLocalWshBinaryPath("1.2.3", "linux", "x64")
	if err != nil {
		t.Fatalf("GetLocalWshBinaryPath: %v", err)
	}
	want := filepath.Join(binDir, "wsh-1.2.3-linux.x64")
	if got != want {
		t.Fatalf("GetLocalWshBinaryPath returned %q, want %q (never the remote variant)", got, want)
	}
	if filepath.Base(got) == "wsh-remote-1.2.3-linux.x64" {
		t.Fatalf("GetLocalWshBinaryPath must never resolve a wsh-remote-* binary")
	}
}
