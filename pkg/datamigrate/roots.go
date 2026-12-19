// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package datamigrate

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

const (
	rootKindHome     = "home"
	rootKindData     = "data"
	rootKindElectron = "electron"
)

type sourceRoot struct {
	Kind       string
	Path       string
	DestSubdir string // "" => contents go directly under the target root
	BestEffort bool   // copy/rename errors are warnings, not failures
	Exists     bool
}

// resolveDataHomeRoot resolves the wavesrv data home (where Data/db/*.db
// lives) with the same precedence the rest of the server uses:
//
//	wavebase.DataHome_VarCache (set by CacheAndRemoveEnvVars in the server)
//	> WAVETERM_DATA_HOME env (set in one-shot CLI mode where env vars are not cached)
//	> legacy ~/.snorkeling (SnorkelingHome) fallback
func resolveDataHomeRoot() string {
	if cache := strings.TrimSpace(wavebase.DataHome_VarCache); cache != "" {
		return filepath.Clean(cache)
	}
	if env := strings.TrimSpace(os.Getenv(wavebase.WaveDataHomeEnvVar)); env != "" {
		return filepath.Clean(env)
	}
	return filepath.Clean(wavebase.SnorkelingHome())
}

// resolveSourceRoots builds the ordered list of logical source roots:
//
//	home root     = wavebase.SnorkelingHome()      -> target top-level (whole ~/.snorkeling)
//	data root     = resolveDataHomeRoot()          -> target/data
//	electron root = Options.ElectronUserData       -> target/electron (optional)
func resolveSourceRoots(opts Options) []sourceRoot {
	roots := []sourceRoot{
		{
			Kind:       rootKindHome,
			Path:       cleanAbs(wavebase.SnorkelingHome()),
			DestSubdir: "",
		},
	}
	if dataRoot := cleanAbs(resolveDataHomeRoot()); dataRoot != "" {
		roots = append(roots, sourceRoot{
			Kind:       rootKindData,
			Path:       dataRoot,
			DestSubdir: "data",
		})
	}
	if electron := cleanAbs(opts.ElectronUserData); electron != "" {
		roots = append(roots, sourceRoot{
			Kind:       rootKindElectron,
			Path:       electron,
			DestSubdir: "electron",
			BestEffort: true,
		})
	}
	return roots
}

func cleanAbs(p string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return ""
	}
	abs, err := filepath.Abs(p)
	if err != nil {
		return filepath.Clean(p)
	}
	return filepath.Clean(abs)
}

// samePath compares two paths, case-insensitively on Windows.
func samePath(a, b string) bool {
	a, b = cleanAbs(a), cleanAbs(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

// isSubpath reports whether child is strictly inside parent.
func isSubpath(parent, child string) bool {
	parent, child = cleanAbs(parent), cleanAbs(child)
	if samePath(parent, child) {
		return false
	}
	if runtime.GOOS == "windows" {
		parent = strings.ToLower(parent)
		child = strings.ToLower(child)
	}
	rel, err := filepath.Rel(parent, child)
	if err != nil {
		return false
	}
	if rel == "." || rel == ".." {
		return false
	}
	return !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// effectiveAIPaths lists the four WAVETERM_AI_SESSIONS_* paths as the running
// app would resolve them (env override or default under ~/.snorkeling).
func effectiveAIPaths() []struct {
	Env  string
	Path string
} {
	return []struct {
		Env  string
		Path string
	}{
		{"WAVETERM_AI_SESSIONS_INDEX", aisessions.DefaultIndexPath()},
		{"WAVETERM_AI_SESSIONS_SQLITE_INDEX", aisessions.DefaultSQLiteIndexPath()},
		{"WAVETERM_AI_SESSIONS_META", aisessions.DefaultMetaPath()},
		{"WAVETERM_AI_SESSIONS_DELETED_DIR", aisessions.DefaultDeletedDir()},
	}
}
