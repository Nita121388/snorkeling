// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package filewatch

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hub"
)

type capturedWake struct {
	heroID string
	prompt string
}

func waitFor(t *testing.T, timeout time.Duration, cond func() bool, msg string) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for: %s", msg)
}

func TestFileWatchDebounceAndWake(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "tabshelf.json")
	if err := os.WriteFile(target, []byte(`{"v":0}`), 0o600); err != nil {
		t.Fatal(err)
	}

	var mu sync.Mutex
	var wakes []capturedWake
	disp := hub.NewTriggerDispatcher(50*time.Millisecond, nil)
	mgr := NewManager("", disp, func(_ context.Context, heroID, prompt string, _ *hub.ApplyResult) (string, error) {
		mu.Lock()
		wakes = append(wakes, capturedWake{heroID: heroID, prompt: prompt})
		mu.Unlock()
		return "run-1", nil
	})
	defer mgr.Close()

	info, err := mgr.Add(FileWatchSpec{
		ID:         "tabshelf-rule",
		Path:       target,
		HeroID:     "tabshelf-curator",
		Prompt:     "请整理新增书签",
		DebounceMs: 150,
	})
	if err != nil {
		t.Fatalf("Add failed: %v", err)
	}
	if info.Spec.ID != "tabshelf-rule" {
		t.Fatalf("unexpected id: %q", info.Spec.ID)
	}

	// Burst 4 writes within the debounce window -> should coalesce into 1 wake.
	for i := 1; i <= 4; i++ {
		content := []byte(`{"v":` + string(rune('0'+i)) + `}`)
		if err := os.WriteFile(target, content, 0o600); err != nil {
			t.Fatal(err)
		}
		time.Sleep(25 * time.Millisecond)
	}

	waitFor(t, 3*time.Second, func() bool {
		mu.Lock()
		defer mu.Unlock()
		return len(wakes) == 1
	}, "single coalesced wake")

	time.Sleep(250 * time.Millisecond)
	mu.Lock()
	defer mu.Unlock()
	if len(wakes) != 1 {
		t.Fatalf("expected exactly 1 wake after burst, got %d", len(wakes))
	}
	if wakes[0].heroID != "tabshelf-curator" {
		t.Fatalf("unexpected heroID: %q", wakes[0].heroID)
	}
	if !strings.Contains(wakes[0].prompt, "请整理新增书签") {
		t.Fatalf("prompt missing user instruction: %q", wakes[0].prompt)
	}
	if !strings.Contains(wakes[0].prompt, "[File Watch Triggered]") {
		t.Fatalf("prompt missing header: %q", wakes[0].prompt)
	}
	list := mgr.List("tabshelf-curator")
	if len(list) != 1 || list[0].Stats.FiredCount != 1 {
		t.Fatalf("unexpected stats: %+v", list)
	}
}

func TestFileWatchAtomicRename(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "export.json")
	if err := os.WriteFile(target, []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}

	var mu sync.Mutex
	var wakes []capturedWake
	mgr := NewManager("", hub.NewTriggerDispatcher(50*time.Millisecond, nil), func(_ context.Context, heroID, prompt string, _ *hub.ApplyResult) (string, error) {
		mu.Lock()
		wakes = append(wakes, capturedWake{heroID: heroID, prompt: prompt})
		mu.Unlock()
		return "run-rename", nil
	})
	defer mgr.Close()

	if _, err := mgr.Add(FileWatchSpec{
		ID:         "rename-rule",
		Path:       target,
		HeroID:     "curator",
		Prompt:     "handle rename",
		DebounceMs: 120,
	}); err != nil {
		t.Fatalf("Add failed: %v", err)
	}

	tmp := target + ".tmp"
	if err := os.WriteFile(tmp, []byte("new-content"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(tmp, target); err != nil {
		t.Fatal(err)
	}

	waitFor(t, 3*time.Second, func() bool {
		mu.Lock()
		defer mu.Unlock()
		return len(wakes) == 1
	}, "wake on atomic rename")
}

func TestFileWatchNoLoopUnchangedAndCooldown(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "state.json")
	if err := os.WriteFile(target, []byte("alpha"), 0o600); err != nil {
		t.Fatal(err)
	}

	now := time.Date(2026, 12, 26, 4, 0, 0, 0, time.UTC)
	var clockMu sync.Mutex
	clock := func() time.Time {
		clockMu.Lock()
		defer clockMu.Unlock()
		return now
	}
	advance := func(d time.Duration) {
		clockMu.Lock()
		now = now.Add(d)
		clockMu.Unlock()
	}

	var mu sync.Mutex
	wakeCount := 0
	disp := hub.NewTriggerDispatcher(10*time.Second, clock)
	mgr := NewManager("", disp, func(_ context.Context, _, _ string, _ *hub.ApplyResult) (string, error) {
		mu.Lock()
		wakeCount++
		mu.Unlock()
		return "run-noloop", nil
	})
	mgr.SetNowFn(clock)
	defer mgr.Close()

	if _, err := mgr.Add(FileWatchSpec{
		ID:         "noloop",
		Path:       target,
		HeroID:     "steward",
		DebounceMs: 100,
	}); err != nil {
		t.Fatal(err)
	}

	// 1. Rewrite identical bytes -> unchanged guard skips wake.
	if err := os.WriteFile(target, []byte("alpha"), 0o600); err != nil {
		t.Fatal(err)
	}
	waitFor(t, 2*time.Second, func() bool {
		list := mgr.List("steward")
		return len(list) == 1 && list[0].Stats.UnchangedCount >= 1
	}, "unchangedCount incremented")
	mu.Lock()
	if wakeCount != 0 {
		mu.Unlock()
		t.Fatalf("expected 0 wakes for unchanged content, got %d", wakeCount)
	}
	mu.Unlock()

	// 2. Real change -> fires once.
	if err := os.WriteFile(target, []byte("beta"), 0o600); err != nil {
		t.Fatal(err)
	}
	waitFor(t, 2*time.Second, func() bool {
		mu.Lock()
		defer mu.Unlock()
		return wakeCount == 1
	}, "first real wake")

	// 3. Another change inside cooldown -> skipped by TriggerDispatcher cooldown.
	if err := os.WriteFile(target, []byte("gamma"), 0o600); err != nil {
		t.Fatal(err)
	}
	waitFor(t, 2*time.Second, func() bool {
		list := mgr.List("steward")
		return len(list) == 1 && list[0].Stats.SkippedCooldown >= 1
	}, "cooldown suppression")
	mu.Lock()
	if wakeCount != 1 {
		mu.Unlock()
		t.Fatalf("expected cooldown to hold wakeCount at 1, got %d", wakeCount)
	}
	mu.Unlock()

	// 4. Advance clock past cooldown + write new content -> fires again.
	advance(11 * time.Second)
	if err := os.WriteFile(target, []byte("delta"), 0o600); err != nil {
		t.Fatal(err)
	}
	waitFor(t, 2*time.Second, func() bool {
		mu.Lock()
		defer mu.Unlock()
		return wakeCount == 2
	}, "wake after cooldown expires")
}

func TestFileWatchStorePersistenceAndCancel(t *testing.T) {
	dir := t.TempDir()
	storePath := filepath.Join(dir, "file-watches.json")
	target := filepath.Join(dir, "data.json")
	if err := os.WriteFile(target, []byte("init"), 0o600); err != nil {
		t.Fatal(err)
	}

	mgr1 := NewManager(storePath, hub.NewTriggerDispatcher(50*time.Millisecond, nil), nil)
	if _, err := mgr1.Add(FileWatchSpec{
		ID:         "persist-1",
		Path:       target,
		HeroID:     "tabshelf-curator",
		Prompt:     "sync",
		DebounceMs: 250,
	}); err != nil {
		t.Fatal(err)
	}
	if err := mgr1.Close(); err != nil {
		t.Fatal(err)
	}

	// Reload into a fresh manager instance.
	mgr2 := NewManager(storePath, hub.NewTriggerDispatcher(50*time.Millisecond, nil), nil)
	if err := mgr2.Start(); err != nil {
		t.Fatal(err)
	}
	defer mgr2.Close()

	list := mgr2.List("")
	if len(list) != 1 || list[0].Spec.ID != "persist-1" || list[0].Spec.DebounceMs != 250 {
		t.Fatalf("expected persisted rule after reload, got %+v", list)
	}

	removed, err := mgr2.Cancel("persist-1")
	if err != nil || !removed {
		t.Fatalf("expected Cancel to remove rule, got removed=%v err=%v", removed, err)
	}
	// Cancel is idempotent.
	removed2, err2 := mgr2.Cancel("persist-1")
	if err2 != nil || removed2 {
		t.Fatalf("expected second Cancel to be no-op, got removed=%v err=%v", removed2, err2)
	}
	if got := mgr2.List(""); len(got) != 0 {
		t.Fatalf("expected empty list after cancel, got %+v", got)
	}
}
