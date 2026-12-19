// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package datamigrate

import (
	"context"
	"fmt"
	"os"
)

// commit moves the staged entries into the target (atomic renames within the
// same volume) and renames each source root to <root>.old. The electron
// userData root is best-effort: a running Electron may hold handles on
// Windows, so its rename failure is a warning, not an error.
func commit(ctx context.Context, p *plan) (renamed []string, warnings []string, err error) {
	entries, err := os.ReadDir(p.stagingDir)
	if err != nil {
		return nil, nil, fmt.Errorf("read staging dir %q: %w", p.stagingDir, err)
	}
	for _, e := range entries {
		if err := ctx.Err(); err != nil {
			return nil, nil, err
		}
		src := fmt.Sprintf("%s%c%s", p.stagingDir, os.PathSeparator, e.Name())
		dst := fmt.Sprintf("%s%c%s", p.targetDir, os.PathSeparator, e.Name())
		if _, statErr := os.Lstat(dst); statErr == nil {
			return nil, nil, fmt.Errorf("commit: target entry %q already exists", dst)
		}
		if err := os.Rename(src, dst); err != nil {
			return nil, nil, fmt.Errorf("commit: move %q into place: %w", src, err)
		}
	}
	if err := os.Remove(p.stagingDir); err != nil {
		return nil, nil, fmt.Errorf("commit: remove staging dir %q: %w", p.stagingDir, err)
	}

	for _, root := range p.roots {
		if err := ctx.Err(); err != nil {
			return nil, nil, err
		}
		if _, statErr := os.Stat(root.Path); statErr != nil {
			if os.IsNotExist(statErr) {
				continue
			}
			return nil, nil, fmt.Errorf("commit: stat source root %q: %w", root.Path, statErr)
		}
		oldPath := root.Path + ".old"
		if _, statErr := os.Stat(oldPath); statErr == nil {
			if root.BestEffort {
				warnings = append(warnings, fmt.Sprintf("electron root %q was copied but could not be renamed (%q already exists)", root.Path, oldPath))
				continue
			}
			return nil, nil, fmt.Errorf("commit: %q already exists", oldPath)
		}
		if err := os.Rename(root.Path, oldPath); err != nil {
			if root.BestEffort {
				warnings = append(warnings, fmt.Sprintf("electron root %q was copied but could not be renamed (running Electron may hold handles): %v", root.Path, err))
				continue
			}
			return nil, nil, fmt.Errorf("commit: rename source root %q to %q: %w", root.Path, oldPath, err)
		}
		renamed = append(renamed, oldPath)
	}
	return renamed, warnings, nil
}
