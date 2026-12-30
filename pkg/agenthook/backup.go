// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// backup.go implements the pre-write safety net: every time the engine is
// about to modify a host config file through the admin install/uninstall
// path, the current bytes are snapshotted to
// <WaveDataDir>/hook-backups/<provider>/<ts>-<filename> atomically, and a
// restore copies the newest snapshot back. The legacy facade path (the
// original agentstatus.Install* entry points) deliberately stays backup-free
// so its long-standing behavior and tests are unchanged.

var backupsMu sync.Mutex
var backupsRootOverride string

// SetBackupsRootForTesting redirects the backup root (tests run in a
// t.TempDir(); production resolves <WaveDataDir>/hook-backups).
func SetBackupsRootForTesting(dir string) {
	backupsMu.Lock()
	defer backupsMu.Unlock()
	backupsRootOverride = dir
}

func hookBackupsRoot() string {
	backupsMu.Lock()
	override := backupsRootOverride
	backupsMu.Unlock()
	if override != "" {
		return override
	}
	dataDir := wavebase.GetWaveDataDir()
	if dataDir == "" {
		// A standalone wsh without a cached data home (no app spawned it):
		// fall back to the legacy home layout instead of writing to a
		// relative path by accident.
		home, err := os.UserHomeDir()
		if err != nil {
			return ""
		}
		dataDir = filepath.Join(home, ".snorkeling", "data")
	}
	return filepath.Join(dataDir, "hook-backups")
}

// backupTimestamp renders the sortable <ts> prefix of a backup file name.
func backupTimestamp(t time.Time) string {
	return t.Format("20060102-150405-000")
}

// backupNameRe matches the fixed-width <ts>- prefix of a backup file name
// ("20060102-150405-000-"). Matching the exact shape - not just a suffix -
// is what keeps a snapshot of my-config.toml from answering a query for
// config.toml ("-config.toml" is a suffix of "<ts>-my-config.toml").
var backupNameRe = regexp.MustCompile(`^\d{8}-\d{6}-\d{3}-`)

// backupBaseName reports whether name is a backup snapshot and returns the
// source file's base name (everything after the <ts>- prefix).
func backupBaseName(name string) (string, bool) {
	loc := backupNameRe.FindStringIndex(name)
	if loc == nil || len(name) <= loc[1] {
		return "", false
	}
	return name[loc[1]:], true
}

// isBackupFor reports whether name is a snapshot of exactly baseName.
func isBackupFor(name, baseName string) bool {
	got, ok := backupBaseName(name)
	return ok && got == baseName
}

// BackupFile snapshots sourcePath for provider. A missing source file is not
// an error ("" return): the "backup" is the absence of the file, and a
// restore then deletes. The returned path is the backup file that was written.
func BackupFile(provider string, sourcePath string) (string, error) {
	provider = sanitizeBackupName(provider)
	baseName := filepath.Base(sourcePath)
	if provider == "" || baseName == "" || baseName == "." || baseName == string(filepath.Separator) {
		return "", fmt.Errorf("invalid backup target %q", sourcePath)
	}
	root := hookBackupsRoot()
	if root == "" {
		return "", fmt.Errorf("hook backup root is not resolvable")
	}
	content, err := os.ReadFile(sourcePath)
	if err != nil {
		if os.IsNotExist(err) {
			return "", nil
		}
		return "", err
	}
	dir := filepath.Join(root, provider)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	dest := filepath.Join(dir, backupTimestamp(time.Now())+"-"+baseName)
	if err := writeFileAtomic(dest, content, 0o600); err != nil {
		return "", err
	}
	return dest, nil
}

// BackupInfo describes the newest snapshot of one file.
type BackupInfo struct {
	Path    string
	Base    string
	ModTime time.Time
}

// LatestBackup returns the newest snapshot for provider/baseName, or
// ok=false when none exists.
func LatestBackup(provider string, sourcePath string) (BackupInfo, bool) {
	provider = sanitizeBackupName(provider)
	baseName := filepath.Base(sourcePath)
	dir := filepath.Join(hookBackupsRoot(), provider)
	entries, err := os.ReadDir(dir)
	if err != nil {
		return BackupInfo{}, false
	}
	var best BackupInfo
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if !isBackupFor(name, baseName) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		if best.Path == "" || info.ModTime().After(best.ModTime) {
			best = BackupInfo{Path: filepath.Join(dir, name), Base: baseName, ModTime: info.ModTime()}
		}
	}
	return best, best.Path != ""
}

// ListBackups returns every snapshot for provider, newest first. Base is the
// snapshot's source base name, consistent with LatestBackup; non-snapshot
// stray files in the directory are not backups and are skipped.
func ListBackups(provider string) []BackupInfo {
	provider = sanitizeBackupName(provider)
	dir := filepath.Join(hookBackupsRoot(), provider)
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []BackupInfo
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		base, ok := backupBaseName(entry.Name())
		if !ok {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		out = append(out, BackupInfo{Path: filepath.Join(dir, entry.Name()), Base: base, ModTime: info.ModTime()})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ModTime.After(out[j].ModTime) })
	return out
}

// RestoreBackup copies the newest snapshot of sourcePath back over it. It
// returns the restored backup path. When the newest snapshot is a
// "file was absent" tombstone there is nothing to restore, and the caller
// (uninstall) already deleted the file we created.
func RestoreBackup(provider string, sourcePath string) (string, error) {
	backup, ok := LatestBackup(provider, sourcePath)
	if !ok {
		return "", fmt.Errorf("no backup found for %s/%s", provider, filepath.Base(sourcePath))
	}
	content, err := os.ReadFile(backup.Path)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(sourcePath), 0o755); err != nil {
		return "", err
	}
	if err := writeFileAtomic(sourcePath, content, 0o644); err != nil {
		return "", err
	}
	return backup.Path, nil
}

// writeFileAtomic writes data through a same-directory temp file + rename, so
// readers never observe a half-written config and a crash never truncates one.
func writeFileAtomic(path string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, "."+filepath.Base(path)+".tmp-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpName) }
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		cleanup()
		return err
	}
	if err := tmp.Chmod(perm); err != nil {
		tmp.Close()
		cleanup()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return err
	}
	if err := os.Rename(tmpName, path); err != nil {
		cleanup()
		return err
	}
	return nil
}

// sanitizeBackupName keeps provider-derived directory names filesystem-safe.
func sanitizeBackupName(provider string) string {
	provider = strings.ToLower(strings.TrimSpace(provider))
	repl := strings.NewReplacer("/", "-", "\\", "-", ":", "-", "*", "-", "?", "-", "\"", "-", "<", "-", ">", "-", "|", "-")
	out := repl.Replace(provider)
	if out == "" || out == "." || out == ".." {
		return ""
	}
	return out
}
