// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wavebase

import (
	"path/filepath"
	"testing"
)

// The standalone config-dir chain must mirror emain/emain-platform.ts
// getWaveConfigDir, otherwise `wsh` (plain shell / app terminal block) reads a
// different settings.json than the app writes — the hero-root bug.
func TestResolveConfigDirPrecedence(t *testing.T) {
	home := filepath.Join("/home", "tester")
	cases := []struct {
		name       string
		envConfig  string
		xdgConfig  string
		legacyHome bool
		want       string
	}{
		{
			name:       "WAVETERM_CONFIG_HOME wins over everything",
			envConfig:  "/custom/config",
			xdgConfig:  "/xdg",
			legacyHome: true,
			want:       "/custom/config",
		},
		{
			name:       "blank env falls through to xdg",
			envConfig:  "   ",
			xdgConfig:  "/xdg",
			legacyHome: false,
			want:       filepath.Join("/xdg", "snorkeling"),
		},
		{
			name:       "legacy home with wave.lock beats xdg",
			envConfig:  "",
			xdgConfig:  "/xdg",
			legacyHome: true,
			want:       filepath.Join(home, RemoteWaveHomeDirName, "config"),
		},
		{
			name:       "xdg beats the home default",
			envConfig:  "",
			xdgConfig:  "/xdg",
			legacyHome: false,
			want:       filepath.Join("/xdg", "snorkeling"),
		},
		{
			name:       "home default when nothing is set",
			envConfig:  "",
			xdgConfig:  "",
			legacyHome: false,
			want:       filepath.Join(home, ".config", "snorkeling"),
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := resolveConfigDir(home, c.envConfig, c.xdgConfig, c.legacyHome)
			if got != c.want {
				t.Fatalf("resolveConfigDir() = %q, want %q", got, c.want)
			}
		})
	}
}

// EnsureConfigHomeSet must never overwrite a dir the app already cached: the
// server path stays byte-identical.
func TestEnsureConfigHomeSetKeepsAppCache(t *testing.T) {
	old := ConfigHome_VarCache
	ConfigHome_VarCache = "/preset/config"
	t.Cleanup(func() { ConfigHome_VarCache = old })
	t.Setenv(WaveConfigHomeEnvVar, "/from-env")

	if got := EnsureConfigHomeSet(); got != "/preset/config" {
		t.Fatalf("EnsureConfigHomeSet() = %q, want the cached %q", got, "/preset/config")
	}
}

// A standalone process (empty cache) honours the env var the app exports.
func TestEnsureConfigHomeSetUsesEnv(t *testing.T) {
	old := ConfigHome_VarCache
	ConfigHome_VarCache = ""
	t.Cleanup(func() { ConfigHome_VarCache = old })
	t.Setenv(WaveConfigHomeEnvVar, "/from-env")

	if got := EnsureConfigHomeSet(); got != "/from-env" {
		t.Fatalf("EnsureConfigHomeSet() = %q, want %q", got, "/from-env")
	}
}
