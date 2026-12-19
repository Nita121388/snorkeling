// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package scheduler

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

func TestWriteRunLogUsesSnorkelingHomeEnv(t *testing.T) {
	root := t.TempDir()
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, root)
	path, err := writeRunLog("task-1", "hello")
	if err != nil {
		t.Fatalf("writeRunLog: %v", err)
	}
	wantDir := filepath.Join(root, "scheduledtask-runs")
	if dir := filepath.Dir(path); dir != wantDir {
		t.Fatalf("writeRunLog dir = %q, want %q", dir, wantDir)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read run log: %v", err)
	}
	if string(data) != "hello" {
		t.Fatalf("run log content = %q, want %q", string(data), "hello")
	}
}

func TestWriteRunLogFallsBackToHomeDotSnorkeling(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, "")
	path, err := writeRunLog("task-2", "out")
	if err != nil {
		t.Fatalf("writeRunLog: %v", err)
	}
	wantDir := filepath.Join(home, ".snorkeling", "scheduledtask-runs")
	if !strings.HasPrefix(path, wantDir+string(filepath.Separator)) {
		t.Fatalf("writeRunLog path = %q, want prefix %q", path, wantDir)
	}
}
