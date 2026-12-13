//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/hero"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// withHeroConfigDir points the config layer at a scratch dir and restores
// every hero root global afterwards.
func withHeroConfigDir(t *testing.T, dir string) {
	t.Helper()
	oldCache := wavebase.ConfigHome_VarCache
	wavebase.ConfigHome_VarCache = dir
	oldRoot, oldSource := heroRoot, heroRootSource
	oldOut, oldErr := WrappedStdout, WrappedStderr
	t.Cleanup(func() {
		wavebase.ConfigHome_VarCache = oldCache
		heroRoot, heroRootSource = oldRoot, oldSource
		WrappedStdout, WrappedStderr = oldOut, oldErr
	})
}

func writeSettings(t *testing.T, dir, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, "settings.json"), []byte(content), 0644); err != nil {
		t.Fatal(err)
	}
}

func TestHeroRootFromSettingsDiag(t *testing.T) {
	dir := t.TempDir()
	withHeroConfigDir(t, dir)

	t.Run("valid hero:rootdir", func(t *testing.T) {
		writeSettings(t, dir, `{"hero:rootdir": "E:/primary/heros"}`)
		value, note := heroRootFromSettingsDiag()
		if value != "E:/primary/heros" {
			t.Fatalf("value = %q, want E:/primary/heros", value)
		}
		if note != "" {
			t.Fatalf("note = %q, want empty", note)
		}
	})

	t.Run("missing key means default, not an error", func(t *testing.T) {
		writeSettings(t, dir, `{"autoupdate": true}`)
		value, note := heroRootFromSettingsDiag()
		if value != "" || note != "" {
			t.Fatalf("value/note = %q/%q, want empty/empty", value, note)
		}
	})

	t.Run("missing file means default, not an error", func(t *testing.T) {
		os.Remove(filepath.Join(dir, "settings.json"))
		value, note := heroRootFromSettingsDiag()
		if value != "" || note != "" {
			t.Fatalf("value/note = %q/%q, want empty/empty", value, note)
		}
	})

	t.Run("malformed settings.json surfaces the parse error", func(t *testing.T) {
		writeSettings(t, dir, `{"hero:rootdir": "x",}`)
		value, note := heroRootFromSettingsDiag()
		if value != "" {
			t.Fatalf("value = %q, want empty", value)
		}
		if !strings.Contains(note, "json syntax error") {
			t.Fatalf("note = %q, want it to contain the json syntax error", note)
		}
	})

	t.Run("non-string hero:rootdir surfaces a type error", func(t *testing.T) {
		writeSettings(t, dir, `{"hero:rootdir": 42}`)
		value, note := heroRootFromSettingsDiag()
		if value != "" {
			t.Fatalf("value = %q, want empty", value)
		}
		if !strings.Contains(note, "expected string") {
			t.Fatalf("note = %q, want it to name the type mismatch", note)
		}
	})

	t.Run("empty config dir is diagnosed, not swallowed", func(t *testing.T) {
		withHeroConfigDir(t, "")
		value, note := heroRootFromSettingsDiag()
		if value != "" {
			t.Fatalf("value = %q, want empty", value)
		}
		if !strings.Contains(note, "config directory unknown") {
			t.Fatalf("note = %q, want the config-dir diagnosis", note)
		}
	})
}

// The stderr fallback line is the whole point of P0-2: an unreadable
// settings.json must be visible instead of silently using the default root.
func TestHeroResolveRootSourceDefaultDiag(t *testing.T) {
	dir := t.TempDir()
	withHeroConfigDir(t, "")
	writeSettings(t, dir, `{"hero:rootdir": "E:/primary/heros"}`) // exists but unreachable
	var stderr bytes.Buffer
	WrappedStderr = &stderr

	heroResolveRootSource()

	if heroRootSource != heroRootSourceDefault {
		t.Fatalf("source = %q, want default", heroRootSource)
	}
	line := stderr.String()
	if !strings.Contains(line, "source: default") {
		t.Fatalf("stderr = %q, want the source: default line", line)
	}
	if !strings.Contains(line, "settings.json unreadable") {
		t.Fatalf("stderr = %q, want the unreadable reason", line)
	}
}

func TestHeroResolveRootSourceLayers(t *testing.T) {
	dir := t.TempDir()
	withHeroConfigDir(t, dir)
	writeSettings(t, dir, `{"hero:rootdir": "E:/primary/heros"}`)

	t.Run("flag beats everything", func(t *testing.T) {
		heroRoot, heroRootSource = "--flag/root", ""
		heroResolveRootSource()
		if heroRootSource != heroRootSourceFlag {
			t.Fatalf("source = %q, want %q", heroRootSource, heroRootSourceFlag)
		}
	})

	t.Run("env beats settings", func(t *testing.T) {
		heroRoot, heroRootSource = "", ""
		t.Setenv(hero.EnvRoot, "/sandbox/heroes")
		heroResolveRootSource()
		if heroRootSource != heroRootSourceEnv {
			t.Fatalf("source = %q, want %q", heroRootSource, heroRootSourceEnv)
		}
		if heroRoot != "" {
			t.Fatalf("heroRoot = %q, want empty (ResolveRoot applies the env itself)", heroRoot)
		}
	})

	t.Run("settings when flag and env unset", func(t *testing.T) {
		heroRoot, heroRootSource = "", ""
		t.Setenv(hero.EnvRoot, "")
		heroResolveRootSource()
		if heroRootSource != heroRootSourceSettings {
			t.Fatalf("source = %q, want %q", heroRootSource, heroRootSourceSettings)
		}
		if heroRoot != "E:/primary/heros" {
			t.Fatalf("heroRoot = %q, want the settings value", heroRoot)
		}
	})
}
