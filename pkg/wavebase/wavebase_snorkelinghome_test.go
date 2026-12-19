// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wavebase

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSnorkelingHomeEnvOverride(t *testing.T) {
	want := filepath.Clean(filepath.Join("/migrated", "root"))
	t.Setenv(WaveSnorkelingHomeEnvVar, want)
	if got := SnorkelingHome(); got != want {
		t.Fatalf("SnorkelingHome() = %q, want %q", got, want)
	}
}

func TestSnorkelingHomeBlankEnvFallsBackToDefault(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv(WaveSnorkelingHomeEnvVar, "   ")
	want := filepath.Join(home, RemoteWaveHomeDirName)
	if got := SnorkelingHome(); got != want {
		t.Fatalf("SnorkelingHome() = %q, want %q", got, want)
	}
}

func TestSnorkelingHomeDefaultMatchesLegacyPath(t *testing.T) {
	t.Setenv(WaveSnorkelingHomeEnvVar, "")
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		t.Skipf("UserHomeDir unavailable: %v", err)
	}
	want := filepath.Join(home, ".snorkeling")
	if got := SnorkelingHome(); got != want {
		t.Fatalf("SnorkelingHome() = %q, want %q", got, want)
	}
}
