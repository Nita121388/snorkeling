// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package datamigrate

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"sort"
)

// verify checks the staged copy under <target>/.migrating-tmp before commit:
//
//   - every migrated sqlite db passes PRAGMA integrity_check
//   - every snapshotted db has identical table sets and row counts vs source
//   - every raw-copied file has the same byte size as its source
//
// Returns (sessionCount, totalBytes, fileCount). Any failure aborts before
// commit, leaving sources untouched.
func verify(ctx context.Context, p *plan) (sessionCount int, totalBytes int64, fileCount int, err error) {
	for _, item := range p.items {
		if err := ctx.Err(); err != nil {
			return 0, 0, 0, err
		}
		if item.Kind != itemKindFile || item.Skipped {
			continue
		}
		if item.IsDB {
			if err := verifyDB(item.SrcPath, item.DestPath, item.Snapshotted); err != nil {
				return 0, 0, 0, err
			}
		} else {
			dstInfo, statErr := os.Stat(item.DestPath)
			if statErr != nil {
				return 0, 0, 0, fmt.Errorf("verify %q: %w", item.DestPath, statErr)
			}
			if dstInfo.Size() != item.Size {
				return 0, 0, 0, fmt.Errorf("verify %q: size mismatch (source %d bytes, copy %d bytes)", item.DestPath, item.Size, dstInfo.Size())
			}
		}
	}

	fileCount = 0
	totalBytes = 0
	for _, item := range p.items {
		if item.Kind != itemKindFile || item.Skipped {
			continue
		}
		fileCount++
		totalBytes += item.DestSize
	}

	if p.indexDBRel != "" {
		sessionCount = countSessions(filepath.Join(p.stagingDir, p.indexDBRel))
	}
	return sessionCount, totalBytes, fileCount, nil
}

// verifyDB runs integrity_check on the migrated db; when the db was produced
// by VACUUM INTO it also compares table sets and per-table row counts with
// the source.
func verifyDB(srcPath, destPath string, compareSrc bool) error {
	destDB, err := sql.Open("sqlite3", fmt.Sprintf("file:%s?mode=ro&_busy_timeout=5000", destPath))
	if err != nil {
		return fmt.Errorf("verify open %q: %w", destPath, err)
	}
	defer destDB.Close()
	var integrity string
	if err := destDB.QueryRow("PRAGMA integrity_check").Scan(&integrity); err != nil {
		return fmt.Errorf("integrity_check on migrated db %q: %w", destPath, err)
	}
	if integrity != "ok" {
		return fmt.Errorf("integrity_check on migrated db %q failed: %s", destPath, integrity)
	}
	if !compareSrc {
		return nil
	}
	srcDB, err := sql.Open("sqlite3", fmt.Sprintf("file:%s?mode=ro&_busy_timeout=5000", srcPath))
	if err != nil {
		return fmt.Errorf("verify open source %q: %w", srcPath, err)
	}
	defer srcDB.Close()
	srcTables, err := tableCounts(srcDB)
	if err != nil {
		return fmt.Errorf("verify read source tables %q: %w", srcPath, err)
	}
	destTables, err := tableCounts(destDB)
	if err != nil {
		return fmt.Errorf("verify read migrated tables %q: %w", destPath, err)
	}
	if len(srcTables) != len(destTables) {
		return fmt.Errorf("table set mismatch between %q and %q (%d vs %d tables)", srcPath, destPath, len(srcTables), len(destTables))
	}
	var names []string
	for name := range srcTables {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		if srcTables[name] != destTables[name] {
			return fmt.Errorf("row count mismatch for table %q: source %q has %d rows, migrated %q has %d rows", name, srcPath, srcTables[name], destPath, destTables[name])
		}
	}
	return nil
}

// tableCounts returns {table name -> row count} for all non-internal tables.
func tableCounts(db *sql.DB) (map[string]int64, error) {
	rows, err := db.Query(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)
	if err != nil {
		return nil, err
	}
	var names []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			return nil, err
		}
		names = append(names, name)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	out := make(map[string]int64, len(names))
	for _, name := range names {
		var n int64
		if err := db.QueryRow(fmt.Sprintf("SELECT count(*) FROM %q", name)).Scan(&n); err != nil {
			return nil, fmt.Errorf("count table %q: %w", name, err)
		}
		out[name] = n
	}
	return out, nil
}

// countSessions reports the ai_sessions row count of the migrated index db
// (0 when the db or table is absent).
func countSessions(indexDBPath string) int {
	db, err := sql.Open("sqlite3", fmt.Sprintf("file:%s?mode=ro&_busy_timeout=5000", indexDBPath))
	if err != nil {
		return 0
	}
	defer db.Close()
	var hasTable bool
	if err := db.QueryRow(`SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name='ai_sessions')`).Scan(&hasTable); err != nil || !hasTable {
		return 0
	}
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM ai_sessions`).Scan(&n); err != nil {
		return 0
	}
	return n
}
