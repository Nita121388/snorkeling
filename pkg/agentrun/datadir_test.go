// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentrun

import (
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

func TestDefaultLogDirUsesSnorkelingHomeEnv(t *testing.T) {
	root := t.TempDir()
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, root)
	want := filepath.Join(root, "agent-runs")
	if got := defaultLogDir(); got != want {
		t.Fatalf("defaultLogDir() = %q, want %q", got, want)
	}
}

func TestDefaultLogDirFallsBackToHomeDotSnorkeling(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, "")
	want := filepath.Join(home, ".snorkeling", "agent-runs")
	if got := defaultLogDir(); got != want {
		t.Fatalf("defaultLogDir() = %q, want %q", got, want)
	}
}
