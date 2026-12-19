// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hero

import (
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

func TestDefaultRootDirUsesSnorkelingHomeEnv(t *testing.T) {
	root := t.TempDir()
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, root)
	got, err := DefaultRootDir()
	if err != nil {
		t.Fatalf("DefaultRootDir: %v", err)
	}
	want := filepath.Join(root, "heroes")
	if got != want {
		t.Fatalf("DefaultRootDir() = %q, want %q", got, want)
	}
}

func TestDefaultRootDirFallsBackToHomeDotSnorkeling(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, "")
	t.Setenv(EnvRoot, "")
	got, err := DefaultRootDir()
	if err != nil {
		t.Fatalf("DefaultRootDir: %v", err)
	}
	want := filepath.Join(home, ".snorkeling", "heroes")
	if got != want {
		t.Fatalf("DefaultRootDir() = %q, want %q", got, want)
	}
}

func TestResolveRootPrecedence(t *testing.T) {
	root := t.TempDir()
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, root)

	// HERO_ROOT beats WAVETERM_SNORKELING_HOME
	heroEnv := t.TempDir()
	t.Setenv(EnvRoot, heroEnv)
	got, err := ResolveRoot("")
	if err != nil {
		t.Fatalf("ResolveRoot: %v", err)
	}
	if got != heroEnv {
		t.Fatalf("ResolveRoot() = %q, want HERO_ROOT %q", got, heroEnv)
	}

	// explicit beats HERO_ROOT
	explicit := t.TempDir()
	got, err = ResolveRoot(explicit)
	if err != nil {
		t.Fatalf("ResolveRoot explicit: %v", err)
	}
	if got != explicit {
		t.Fatalf("ResolveRoot(explicit) = %q, want %q", got, explicit)
	}

	// without HERO_ROOT and explicit → <snorkeling home>/heroes
	t.Setenv(EnvRoot, "")
	got, err = ResolveRoot("")
	if err != nil {
		t.Fatalf("ResolveRoot default: %v", err)
	}
	want := filepath.Join(root, "heroes")
	if got != want {
		t.Fatalf("ResolveRoot default = %q, want %q", got, want)
	}
}
