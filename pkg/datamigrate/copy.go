// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package datamigrate

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	_ "github.com/mattn/go-sqlite3"
)

const copyBufferSize = 1024 * 1024

// migrate copies everything into the staging directory
// (<target>/.migrating-tmp). Nothing is written outside the staging dir, so
// any failure cleans up with a single RemoveAll.
func migrate(ctx context.Context, p *plan, emit func(Event) error) error {
	// Idempotent re-run: a stale staging dir is removed and rebuilt fresh.
	if err := os.RemoveAll(p.stagingDir); err != nil {
		return fmt.Errorf("clean stale staging dir %q: %w", p.stagingDir, err)
	}
	if err := os.MkdirAll(p.stagingDir, 0o700); err != nil {
		return fmt.Errorf("create staging dir %q: %w", p.stagingDir, err)
	}

	var bytesDone int64
	for _, item := range p.items {
		if err := ctx.Err(); err != nil {
			return err
		}
		item.DestPath = filepath.Join(p.stagingDir, item.DestRel)
		if item.Kind == itemKindDir {
			if err := os.MkdirAll(item.DestPath, 0o700); err != nil {
				return copyErr(p, item, err)
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(item.DestPath), 0o700); err != nil {
			return copyErr(p, item, err)
		}
		var copied int64
		var err error
		if item.IsDB {
			copied, err = copyDB(ctx, item)
		} else {
			copied, err = copyFileStream(ctx, item.SrcPath, item.DestPath)
		}
		if err != nil {
			if item.BestEffort {
				item.Skipped = true
				p.warnings = append(p.warnings, fmt.Sprintf("skipped %s (best-effort root): %v", item.SrcPath, err))
				_ = os.Remove(item.DestPath)
			} else {
				return copyErr(p, item, err)
			}
		} else {
			item.DestSize = copied
		}
		bytesDone += item.DestSize
		if err := emit(Event{Phase: "migrate", File: item.DestRel, BytesDone: bytesDone, BytesTotal: p.totalBytes}); err != nil {
			return err
		}
	}
	return nil
}

func copyErr(p *plan, item *planItem, err error) error {
	return fmt.Errorf("migrate %q -> %q: %w", item.SrcPath, item.DestPath, err)
}

// copyDB snapshots a sqlite database with VACUUM INTO (consistent, includes
// committed WAL data). A file that is not actually a sqlite database falls
// back to a raw copy so verify can report the corruption later instead of
// failing with an opaque driver error.
func copyDB(ctx context.Context, item *planItem) (int64, error) {
	_ = os.Remove(item.DestPath)
	snapErr := sqliteSnapshot(ctx, item.SrcPath, item.DestPath)
	if snapErr == nil {
		item.Snapshotted = true
	} else if !isNotADatabaseErr(snapErr) {
		return 0, snapErr
	} else {
		// raw fallback (verified later)
		item.Snapshotted = false
		_ = os.Remove(item.DestPath)
	}
	n, err := copyFileStream(ctx, item.SrcPath, item.DestPath)
	if err != nil {
		return 0, err
	}
	return n, nil
}

// sqliteSnapshot runs VACUUM INTO on a read-only connection (repo precedent:
// pkg/aisessions/sqlite_index.go backupSQLiteBeforeMigration, pkg/agentdata
// backupSQLite).
func sqliteSnapshot(ctx context.Context, srcPath, dstPath string) error {
	db, err := sql.Open("sqlite3", fmt.Sprintf("file:%s?mode=ro&_busy_timeout=5000", srcPath))
	if err != nil {
		return err
	}
	defer db.Close()
	if _, err := db.ExecContext(ctx, `VACUUM INTO ?`, dstPath); err != nil {
		return err
	}
	return nil
}

func isNotADatabaseErr(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "not a database") || strings.Contains(msg, "file is not a database")
}

// copyFileStream streams src to dst preserving the source permission bits
// where supported.
func copyFileStream(ctx context.Context, srcPath, dstPath string) (int64, error) {
	srcInfo, err := os.Stat(srcPath)
	if err != nil {
		return 0, err
	}
	src, err := os.Open(srcPath)
	if err != nil {
		return 0, err
	}
	defer src.Close()
	dst, err := os.OpenFile(dstPath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, srcInfo.Mode().Perm())
	if err != nil {
		return 0, err
	}
	buf := make([]byte, copyBufferSize)
	var written int64
	for {
		if err := ctx.Err(); err != nil {
			dst.Close()
			_ = os.Remove(dstPath)
			return 0, err
		}
		nr, er := src.Read(buf)
		if nr > 0 {
			nw, ew := dst.Write(buf[0:nr])
			if nw > 0 {
				written += int64(nw)
			}
			if ew != nil {
				dst.Close()
				_ = os.Remove(dstPath)
				return 0, ew
			}
			if nr != nw {
				dst.Close()
				_ = os.Remove(dstPath)
				return 0, io.ErrShortWrite
			}
		}
		if er == io.EOF {
			break
		}
		if er != nil {
			dst.Close()
			_ = os.Remove(dstPath)
			return 0, er
		}
	}
	if err := dst.Close(); err != nil {
		_ = os.Remove(dstPath)
		return 0, err
	}
	// Permission bits are best-effort (e.g. read-only source attributes on
	// Windows map differently); the data itself is what verify checks.
	_ = os.Chmod(dstPath, srcInfo.Mode().Perm())
	return written, nil
}
