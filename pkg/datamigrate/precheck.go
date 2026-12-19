// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package datamigrate

import (
	"context"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const (
	itemKindDir  = "dir"
	itemKindFile = "file"
)

type planItem struct {
	Kind       string
	RootKind   string
	SrcPath    string
	DestRel    string
	Size       int64
	IsDB       bool
	BestEffort bool

	// Filled during migrate:
	Snapshotted bool // sqlite snapshot via VACUUM INTO (not raw copy)
	Skipped     bool // best-effort copy/snapshot failed -> warning
	DestPath    string
	DestSize    int64
}

type plan struct {
	targetDir  string
	stagingDir string
	roots      []sourceRoot
	items      []*planItem
	totalBytes int64
	fileCount  int
	indexDBRel string // DestRel of the ai-sessions sqlite index (if planned)
	warnings   []string
}

// isDBFileName reports whether a file name is a sqlite database handled via
// VACUUM INTO (the known app databases + any *.sqlite file).
func isDBFileName(name string) bool {
	lower := strings.ToLower(name)
	if strings.HasSuffix(lower, ".sqlite") {
		return true
	}
	return lower == "filestore.db" || lower == "waveterm.db"
}

func shouldSkipFile(rootKind, rel, name string) bool {
	if strings.HasSuffix(strings.ToLower(name), ".sock") {
		return true
	}
	if name == ".migrating-tmp" {
		return true
	}
	// Design §8: wave.lock is legacy residue in ~/.snorkeling; not migrated.
	if rootKind == rootKindHome && rel == "wave.lock" {
		return true
	}
	return false
}

// precheck validates all invariants and builds the copy plan. It must leave
// zero side effects when it fails (a target directory it created is removed
// again on failure).
func precheck(ctx context.Context, opts Options, roots []sourceRoot) (*plan, error) {
	target := cleanAbs(opts.TargetDir)
	if target == "" {
		return nil, fmt.Errorf("target directory is required")
	}

	// --- path relation checks (no filesystem mutation) ---
	if len(roots) == 0 || roots[0].Path == "" {
		return nil, fmt.Errorf("snorkeling home root could not be resolved")
	}
	for i := range roots {
		if roots[i].Path == "" {
			return nil, fmt.Errorf("source root %s resolved to an empty path", roots[i].Kind)
		}
	}
	// Pairwise root overlap check (home vs data vs electron).
	for i := 0; i < len(roots); i++ {
		for j := i + 1; j < len(roots); j++ {
			a, b := roots[i], roots[j]
			if a.Kind == rootKindData && b.Kind == rootKindHome {
				// data root equal to / nested in the home root means the legacy
				// waveHome layout; mapping it to <target>/data would mismatch
				// the injected WAVETERM_DATA_HOME, so refuse explicitly.
				if samePath(a.Path, b.Path) || isSubpath(b.Path, a.Path) {
					return nil, fmt.Errorf("data root %q is inside the snorkeling home root %q (legacy waveHome layout is not supported by migration; move the data home first)", a.Path, b.Path)
				}
				continue
			}
			if samePath(a.Path, b.Path) || isSubpath(a.Path, b.Path) || isSubpath(b.Path, a.Path) {
				return nil, fmt.Errorf("source roots %s (%q) and %s (%q) overlap", a.Kind, a.Path, b.Kind, b.Path)
			}
		}
	}
	// Target must not be the same as, inside, or a parent of any source root.
	for _, r := range roots {
		if samePath(target, r.Path) {
			return nil, fmt.Errorf("target directory %q is the same as source root %q (%s)", target, r.Path, r.Kind)
		}
		if isSubpath(r.Path, target) {
			return nil, fmt.Errorf("target directory %q is inside source root %q (%s)", target, r.Path, r.Kind)
		}
		if isSubpath(target, r.Path) {
			return nil, fmt.Errorf("target directory %q is a parent of source root %q (%s)", target, r.Path, r.Kind)
		}
	}

	// AI sessions paths: if an explicit env override points outside the home
	// root, the whole-home copy would silently leave that data behind.
	for _, ai := range effectiveAIPaths() {
		p := cleanAbs(ai.Path)
		if p == "" {
			continue
		}
		if samePath(p, roots[0].Path) || isSubpath(roots[0].Path, p) {
			continue
		}
		if _, err := os.Stat(p); err == nil {
			return nil, fmt.Errorf("%s=%q resolves outside the snorkeling home root %q; unset the override (or migrate that path manually) before migrating", ai.Env, p, roots[0].Path)
		}
	}

	// --- stat roots ---
	for i := range roots {
		info, err := os.Stat(roots[i].Path)
		if os.IsNotExist(err) {
			roots[i].Exists = false
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("stat source root %q: %w", roots[i].Path, err)
		}
		if !info.IsDir() {
			return nil, fmt.Errorf("source root %q is not a directory", roots[i].Path)
		}
		roots[i].Exists = true
	}

	// Top-level destination-subdir collisions in the home root (e.g. a real
	// ~/.snorkeling/data directory colliding with the mapped wavesrv data root).
	for _, r := range roots {
		if r.Kind == rootKindHome || !r.Exists || r.DestSubdir == "" || !roots[0].Exists {
			continue
		}
		if _, err := os.Stat(filepath.Join(roots[0].Path, r.DestSubdir)); err == nil {
			return nil, fmt.Errorf("snorkeling home root %q already has a top-level entry %q that collides with the %s root mapping to <target>/%s", roots[0].Path, r.DestSubdir, r.Kind, r.DestSubdir)
		}
	}

	// Existing .old siblings would break the rename during commit. The
	// electron root is best-effort and does not block here.
	for _, r := range roots {
		if !r.Exists || r.BestEffort {
			continue
		}
		if _, err := os.Stat(r.Path + ".old"); err == nil {
			return nil, fmt.Errorf("source root %q already has a %q directory; rename or remove %q before migrating", r.Path, filepath.Base(r.Path)+".old", r.Path+".old")
		}
	}

	// Target must not exist, or exist as an empty directory (a stale staging
	// dir from an interrupted run is tolerated and cleaned).
	targetCreated := false
	targetInfo, statErr := os.Stat(target)
	switch {
	case os.IsNotExist(statErr):
		// will create below
	case statErr != nil:
		return nil, fmt.Errorf("stat target directory %q: %w", target, statErr)
	case !targetInfo.IsDir():
		return nil, fmt.Errorf("target %q exists and is not a directory", target)
	default:
		entries, err := os.ReadDir(target)
		if err != nil {
			return nil, fmt.Errorf("read target directory %q: %w", target, err)
		}
		for _, e := range entries {
			if e.Name() == stagingDirName {
				continue
			}
			return nil, fmt.Errorf("target directory %q is not empty (found %q)", target, e.Name())
		}
	}

	// --- build plan (walks sources; still zero mutation) ---
	p := &plan{targetDir: target, roots: roots}
	if err := collectPlan(ctx, p); err != nil {
		return nil, err
	}

	// --- mutate target: create + write probe ---
	if os.IsNotExist(statErr) {
		if err := os.MkdirAll(target, 0o700); err != nil {
			return nil, fmt.Errorf("create target directory %q: %w", target, err)
		}
		targetCreated = true
	}
	cleanupTarget := func() {
		if targetCreated {
			_ = os.Remove(target)
		}
	}
	probe := filepath.Join(target, ".migrating-probe")
	if err := os.WriteFile(probe, []byte("probe"), 0o600); err != nil {
		cleanupTarget()
		return nil, fmt.Errorf("target directory %q is not writable: %w", target, err)
	}
	if err := os.Remove(probe); err != nil {
		cleanupTarget()
		return nil, fmt.Errorf("target directory %q is not writable (cannot remove probe): %w", target, err)
	}

	// --- disk space: need source total * 1.1 ---
	free, err := statDiskFree(target)
	if err != nil {
		cleanupTarget()
		return nil, fmt.Errorf("check free space at target %q: %w", target, err)
	}
	required := requiredSpace(p.totalBytes)
	if free < required {
		cleanupTarget()
		return nil, fmt.Errorf("insufficient disk space at target %q: need %d bytes (source %d * 1.1), have %d bytes", target, required, p.totalBytes, free)
	}

	return p, nil
}

// requiredSpace returns ceil(total * 1.1) without float rounding surprises.
func requiredSpace(total int64) uint64 {
	if total <= 0 {
		return 0
	}
	n := uint64(total)*11 + 9
	return n / 10
}

// collectPlan walks every existing source root and fills p.items with dirs
// and copyable files, applying skip rules (wave.lock, *.sock, sqlite WAL
// companions of snapshotted databases).
func collectPlan(ctx context.Context, p *plan) error {
	var raw []*planItem
	// Track db candidate basenames per directory so companions can be dropped
	// regardless of walk order.
	dbBases := map[string]bool{} // absolute dir + "\x00" + base name

	for _, root := range p.roots {
		if !root.Exists {
			continue
		}
		err := filepath.WalkDir(root.Path, func(path string, d fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if err := ctx.Err(); err != nil {
				return err
			}
			if path == root.Path {
				return nil
			}
			rel, err := filepath.Rel(root.Path, path)
			if err != nil {
				return err
			}
			if d.IsDir() {
				raw = append(raw, &planItem{
					Kind:       itemKindDir,
					RootKind:   root.Kind,
					SrcPath:    path,
					DestRel:    destRelFor(root, rel),
					BestEffort: root.BestEffort,
				})
				return nil
			}
			name := d.Name()
			if shouldSkipFile(root.Kind, rel, name) {
				return nil
			}
			info, err := d.Info()
			if err != nil {
				return err
			}
			item := &planItem{
				Kind:       itemKindFile,
				RootKind:   root.Kind,
				SrcPath:    path,
				DestRel:    destRelFor(root, rel),
				Size:       info.Size(),
				IsDB:       isDBFileName(name),
				BestEffort: root.BestEffort,
			}
			if item.IsDB {
				dbBases[filepath.Dir(path)+"\x00"+strings.ToLower(name)] = true
			}
			raw = append(raw, item)
			return nil
		})
		if err != nil {
			return fmt.Errorf("walk source root %q: %w", root.Path, err)
		}
	}

	// Drop WAL/SHM companions of VACUUM INTO candidates; they must not be
	// copied raw (the snapshot carries the consistent state).
	for _, item := range raw {
		if item.Kind == itemKindFile {
			lower := strings.ToLower(filepath.Base(item.SrcPath))
			if strings.HasSuffix(lower, "-wal") || strings.HasSuffix(lower, "-shm") {
				base := lower[:len(lower)-4]
				if dbBases[filepath.Dir(item.SrcPath)+"\x00"+base] {
					continue
				}
			}
			p.fileCount++
			p.totalBytes += item.Size
		}
		p.items = append(p.items, item)
	}

	// Locate the ai-sessions index db (for SessionCount report).
	indexAbs := cleanAbs(effectiveAIPaths()[1].Path)
	for _, item := range p.items {
		if item.Kind == itemKindFile && item.IsDB && samePath(item.SrcPath, indexAbs) {
			p.indexDBRel = item.DestRel
			break
		}
	}
	return nil
}

func destRelFor(root sourceRoot, rel string) string {
	if root.DestSubdir == "" {
		return rel
	}
	return filepath.Join(root.DestSubdir, rel)
}
