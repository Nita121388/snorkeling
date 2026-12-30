// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestBackupFileAndRestoreRoundTrip(t *testing.T) {
	root := t.TempDir()
	SetBackupsRootForTesting(root)
	defer SetBackupsRootForTesting("")

	source := filepath.Join(t.TempDir(), "settings.json")
	original := "{\n  \"model\": \"opus\"\n}\n"
	if err := os.WriteFile(source, []byte(original), 0o644); err != nil {
		t.Fatal(err)
	}

	backupPath, err := BackupFile("claude", source)
	if err != nil {
		t.Fatalf("BackupFile: %v", err)
	}
	if !strings.HasPrefix(backupPath, filepath.Join(root, "claude")) {
		t.Fatalf("backup landed outside root: %q", backupPath)
	}
	if filepath.Base(backupPath) == "settings.json" {
		t.Fatalf("backup name must carry the <ts>- prefix: %q", backupPath)
	}
	if !strings.Contains(backupPath, "-settings.json") {
		t.Fatalf("unexpected backup name: %q", backupPath)
	}

	// Overwrite the source, then restore must be byte-equal.
	if err := os.WriteFile(source, []byte("changed"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := RestoreBackup("claude", source); err != nil {
		t.Fatalf("RestoreBackup: %v", err)
	}
	content, err := os.ReadFile(source)
	if err != nil {
		t.Fatal(err)
	}
	if string(content) != original {
		t.Fatalf("restore not byte-equal: %q", string(content))
	}

	info, ok := LatestBackup("claude", source)
	if !ok || info.Path != backupPath {
		t.Fatalf("LatestBackup mismatch: %+v (want %q)", info, backupPath)
	}
	if time.Since(info.ModTime) > time.Minute {
		t.Fatalf("backup mod time implausible: %+v", info)
	}
}

func TestBackupMissingFileIsTombstone(t *testing.T) {
	SetBackupsRootForTesting(t.TempDir())
	defer SetBackupsRootForTesting("")
	backup, err := BackupFile("codex", filepath.Join(t.TempDir(), "absent.toml"))
	if err != nil {
		t.Fatalf("missing source must be a tombstone, got error: %v", err)
	}
	if backup != "" {
		t.Fatalf("missing source must not create a backup, got %q", backup)
	}
}

func TestListBackupsNewestFirst(t *testing.T) {
	root := t.TempDir()
	SetBackupsRootForTesting(root)
	defer SetBackupsRootForTesting("")
	sourceDir := t.TempDir()
	// Two backups of the same file: the newer one (later mod time) must win.
	for i, content := range []string{"v1", "v2"} {
		source := filepath.Join(sourceDir, "hooks.json")
		if err := os.WriteFile(source, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			time.Sleep(10 * time.Millisecond)
		}
		if _, err := BackupFile("antigravity", source); err != nil {
			t.Fatal(err)
		}
	}
	source := filepath.Join(sourceDir, "hooks.json")
	info, ok := LatestBackup("antigravity", source)
	if !ok {
		t.Fatal("expected a backup")
	}
	content, err := os.ReadFile(info.Path)
	if err != nil {
		t.Fatal(err)
	}
	if string(content) != "v2" {
		t.Fatalf("LatestBackup should return the newest snapshot, got %q", string(content))
	}
}

// TestLatestBackupSuffixAmbiguityNoCrossMatch pins the exact-shape matching
// contract: a query for config.toml must never match a snapshot of
// my-config.toml, even though "-config.toml" is a suffix of that snapshot's
// name (<ts>-my-config.toml). Suffix matching alone is ambiguous.
func TestLatestBackupSuffixAmbiguityNoCrossMatch(t *testing.T) {
	root := t.TempDir()
	SetBackupsRootForTesting(root)
	defer SetBackupsRootForTesting("")

	sourceDir := t.TempDir()
	myConfig := filepath.Join(sourceDir, "my-config.toml")
	if err := os.WriteFile(myConfig, []byte("mine = true\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := BackupFile("codex", myConfig); err != nil {
		t.Fatalf("BackupFile(my-config.toml): %v", err)
	}

	// The ambiguity under test: a config.toml query must not be answered by
	// the my-config.toml snapshot (strings.HasSuffix would match it).
	if info, ok := LatestBackup("codex", filepath.Join(sourceDir, "config.toml")); ok {
		t.Fatalf("LatestBackup(config.toml) must not match the my-config.toml snapshot, got %q", info.Path)
	}

	// Positive control (guards against over-fixing): a real config.toml
	// snapshot is still found.
	cfg := filepath.Join(sourceDir, "config.toml")
	if err := os.WriteFile(cfg, []byte("real = true\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := BackupFile("codex", cfg); err != nil {
		t.Fatalf("BackupFile(config.toml): %v", err)
	}
	info, ok := LatestBackup("codex", cfg)
	if !ok {
		t.Fatal("LatestBackup must still find an exact config.toml snapshot")
	}
	if filepath.Base(info.Path) == "my-config.toml" || !strings.HasSuffix(filepath.Base(info.Path), "-config.toml") {
		t.Fatalf("unexpected snapshot picked: %q", info.Path)
	}
}

// TestLatestBackupSuffixAmbiguityRestorePicksRightFile pins the restore
// consequence of the suffix ambiguity: with snapshots of both config.toml
// and my-config.toml present (my-config.toml snapshotted last, i.e. the
// newest entry), RestoreBackup(config.toml) must restore the config.toml
// bytes, never the my-config.toml bytes.
func TestLatestBackupSuffixAmbiguityRestorePicksRightFile(t *testing.T) {
	root := t.TempDir()
	SetBackupsRootForTesting(root)
	defer SetBackupsRootForTesting("")

	sourceDir := t.TempDir()
	cfg := filepath.Join(sourceDir, "config.toml")
	myCfg := filepath.Join(sourceDir, "my-config.toml")
	if err := os.WriteFile(cfg, []byte("cfg = original\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := BackupFile("codex", cfg); err != nil {
		t.Fatalf("BackupFile(config.toml): %v", err)
	}
	// Make the my-config.toml snapshot strictly newer (mtime decides "best").
	time.Sleep(20 * time.Millisecond)
	if err := os.WriteFile(myCfg, []byte("other = file\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := BackupFile("codex", myCfg); err != nil {
		t.Fatalf("BackupFile(my-config.toml): %v", err)
	}

	// Clobber the source so the restore has a visible effect.
	if err := os.WriteFile(cfg, []byte("cfg = changed\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := RestoreBackup("codex", cfg); err != nil {
		t.Fatalf("RestoreBackup: %v", err)
	}
	content, err := os.ReadFile(cfg)
	if err != nil {
		t.Fatal(err)
	}
	if string(content) != "cfg = original\n" {
		t.Fatalf("RestoreBackup(config.toml) must restore config.toml bytes, got %q", string(content))
	}
}
